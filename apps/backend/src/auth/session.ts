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

export const cookieOptions = {
  httpOnly: true, // JavaScript okuyamaz
  sameSite: 'lax' as const, // başka sitelerden gelen POST isteklerinde gönderilmez
  secure: process.env.NODE_ENV === 'production', // canlıda yalnız HTTPS
  path: '/',
};
