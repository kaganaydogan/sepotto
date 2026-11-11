import { createHash, randomBytes } from 'node:crypto';

export const SESSION_COOKIE = 'sid';

/** Tarayıcıya verilecek rastgele oturum token'ı (veritabanına yalnız özeti yazılır). */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Token'ın SHA-256 özeti. Veritabanı sızsa bile token'lar kullanılamaz. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionExpiry(now = new Date()): Date {
  const days = Number(process.env.SESSION_DAYS ?? 7);
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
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
    secure: process.env.WEB_URL?.startsWith('https://') ?? false,
    path: '/',
  };
}
