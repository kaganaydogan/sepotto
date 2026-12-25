import { createHash, randomBytes } from 'node:crypto';
import { TWO_FACTOR_PENDING_MINUTES } from '@sepotto/shared';

export const SESSION_COOKIE = 'sid';

/** Tarayıcıya verilecek rastgele oturum token'ı (veritabanına yalnız özeti yazılır). */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Token'ın SHA-256 özeti. Veritabanı sızsa bile token'lar kullanılamaz. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Doğrulama kodu bekleyen (yarım) oturumun sonu (karar #110) */
export const halfSessionExpiry = (now = new Date()): Date => new Date(now.getTime() + TWO_FACTOR_PENDING_MINUTES * 60_000);

export function sessionExpiry(now = new Date()): Date {
  const days = Number(process.env.SESSION_DAYS?.trim() || 7); // boş satır da varsayılandır (0 gün değil)
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Site HTTPS ile mi yayında? Adres çözümlenerek bakılır: "HTTPS://…" ya da başındaki boşluk korumayı sessizce kapatmasın. */
export function isHttpsSite(webUrl = process.env.WEB_URL): boolean {
  return webUrl !== undefined && URL.canParse(webUrl) && new URL(webUrl).protocol === 'https:';
}

/**
 * Oturum cookie'si ayarları. Fonksiyon olmasının sebebi: .env, modüller yüklendikten SONRA okunur;
 * sabit olsaydı WEB_URL henüz boşken hesaplanırdı.
 */
export function sessionCookieOptions() {
  return {
    httpOnly: true, // JavaScript okuyamaz
    sameSite: 'lax' as const, // başka sitelerden gelen POST isteklerinde gönderilmez
    // Site HTTPS ile yayındaysa cookie yalnız HTTPS üzerinden gönderilir
    secure: isHttpsSite(),
    path: '/',
  };
}
