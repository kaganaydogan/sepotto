import type { AccountEventType } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { hashToken, isHttpsSite, newToken } from '../auth/session.js';

type Db = Pick<Prisma.TransactionClient, 'knownDevice' | 'accountEvent'>;

/** Tarayıcıyı tanıyan çerez (karar #91): rastgele, HttpOnly, bir yıl. Kimlik değildir; yalnız "bu cihaz daha önce girdi mi" sorusu için. */
export const DEVICE_COOKIE = 'did';
const DEVICE_COOKIE_DAYS = 365;

export function deviceCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isHttpsSite(),
    path: '/',
    maxAge: DEVICE_COOKIE_DAYS * 24 * 60 * 60 * 1000,
  };
}

/** Çerez değerinin biçimi (newToken: 32 bayt base64url = 43 karakter); bozuk değer yok sayılır, yenisi verilir */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function readDeviceToken(value: unknown): string | null {
  return typeof value === 'string' && TOKEN_SHAPE.test(value) ? value : null;
}

export const newDeviceToken = newToken;

/**
 * Tarayıcının kısa adı: "Chrome · Windows". Yalnız bilinen adlar okunur (sürüm, cihaz modeli yazılmaz); tanınmazsa "Bilinmeyen tarayıcı".
 * Sıra önemli: Edge ve Opera "Chrome" da yazar, Chrome "Safari" de yazar.
 */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser/.test(ua)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : null;
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'macOS'
            : /CrOS/.test(ua)
              ? 'ChromeOS'
              : /Linux/.test(ua)
                ? 'Linux'
                : null;
  if (!browser && !os) return 'Bilinmeyen tarayıcı';
  return [browser ?? 'Tarayıcı', os].filter(Boolean).join(' · ');
}

/** Hesap hareketi yazar (çağıranın işleminde ya da tek başına) */
export async function recordEvent(
  db: Pick<Prisma.TransactionClient, 'accountEvent'>,
  userId: string,
  type: AccountEventType,
  device: string | null,
  count?: number,
): Promise<void> {
  await db.accountEvent.create({ data: { userId, type, device: device?.slice(0, 60) ?? null, count: count ?? null }, select: { id: true } });
}

/**
 * Şifre değişti ya da yenilendi (karar #107): eski şifreyle tanınmış cihazlar ayrı giriş sayacını kaybeder. Eski şifreyi bilen birinin
 * tarayıcısı fazladan deneme hakkıyla kalmasın. `keep`: değişikliği yapan tarayıcının çerezi.
 */
export async function forgetDevices(db: Pick<Prisma.TransactionClient, 'knownDevice'>, userId: string, keep?: string | null): Promise<void> {
  await db.knownDevice.deleteMany({ where: { userId, ...(keep && { deviceHash: { not: hashToken(keep) } }) } });
}

/**
 * Girişte cihazı tanır. Dönen `isNew`: bu hesapta bu cihaz ilk kez görüldü VE hesabın daha önce tanınan bir cihazı vardı (ilk girişte
 * "yeni cihaz" uyarısı anlamsız). Tanınan cihazın son görülme zamanı ileri alınır.
 */
export async function registerDevice(db: Db, userId: string, token: string, now = new Date()): Promise<{ isNew: boolean }> {
  const deviceHash = hashToken(token);
  const known = await db.knownDevice.findUnique({ where: { userId_deviceHash: { userId, deviceHash } }, select: { id: true } });
  if (known) {
    await db.knownDevice.update({ where: { id: known.id }, data: { lastSeenAt: now }, select: { id: true } });
    return { isNew: false };
  }
  const others = await db.knownDevice.count({ where: { userId } });
  await db.knownDevice.createMany({ data: [{ userId, deviceHash, lastSeenAt: now }], skipDuplicates: true });
  return { isNew: others > 0 };
}
