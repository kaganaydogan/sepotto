import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { BACKUP_CODE_ALPHABET, TWO_FACTOR_DIGITS } from '@sepotto/shared';
import { liveEnvReason } from '../../live/live.js';

/*
 * Karar #110 · iki adımlı girişin hesapları. Tek kullanımlık kod RFC 6238 (SHA-1, 6 hane, 30 saniye: doğrulama uygulamalarının ortak
 * dili). Veritabanı tek başına sızarsa işe yaramaz: anahtarlar şifreli, kısa kodların özeti de sunucudaki anahtarla alınır (düz özet
 * birkaç rakamda deneyerek bulunurdu).
 */

const STEP_SECONDS = 30;
/** Telefonun saati bir adım ileri ya da geri olabilir */
const DRIFT = 1;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** `TWO_FACTOR_KEY`: base64 ile yazılmış 32 bayt. Biçimi bozuksa null. */
export function parseTwoFactorKey(value: string | undefined): Buffer | null {
  const v = value?.trim() ?? '';
  if (!/^[A-Za-z0-9+/]{43}=$/.test(v)) return null;
  const key = Buffer.from(v, 'base64');
  // Tek baytın tekrarı (hepsi sıfır gibi) yer tutucudur, anahtar değildir
  return key.length === 32 && key.some((b) => b !== key[0]) ? key : null;
}

function masterKey(): Buffer {
  const raw = process.env.TWO_FACTOR_KEY;
  const key = parseTwoFactorKey(raw);
  if (key) return key;
  // Yerelde ayar istenmez; canlıda anahtarsız sunucu zaten açılmaz (live-config.ts), burada da ikinci kilit
  if (raw?.trim() || liveEnvReason()) throw new Error('TWO_FACTOR_KEY eksik ya da hatalı');
  return Buffer.from('sepotto-yalniz-yerel-gelistirme!');
}

const subKey = (use: 'secret' | 'code') => Buffer.from(hkdfSync('sha256', masterKey(), '', `sepotto:two-factor:${use}`, 32));

/** Anahtarı saklamak için şifreler. Kullanıcıya bağlıdır: başka hesabın satırına kopyalanan değer açılmaz. */
export function seal(secret: Buffer, userId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', subKey('secret'), iv);
  cipher.setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(secret), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), body].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function unseal(sealed: string, userId: string): Buffer {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !body) throw new Error('İki adımlı giriş anahtarı okunamadı');
  const decipher = createDecipheriv('aes-256-gcm', subKey('secret'), Buffer.from(iv, 'base64url'), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]);
}

export const newSecret = () => randomBytes(20);

export function base32(bytes: Buffer): string {
  let out = '';
  let value = 0;
  let bits = 0;
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xfff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(value >> bits) & 31];
    }
  }
  return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out;
}

export const stepAt = (now: Date) => Math.floor(now.getTime() / 1000 / STEP_SECONDS);

export function totp(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const n = mac.readUInt32BE(mac[mac.length - 1]! & 15) & 0x7fffffff;
  return String(n % 10 ** TWO_FACTOR_DIGITS).padStart(TWO_FACTOR_DIGITS, '0');
}

/** Kodun ait olduğu adım; tutmuyorsa null. `lastStep` ve öncesi daha önce kullanılmıştır. */
export function matchTotp(secret: Buffer, code: string, now: Date, lastStep: number): { step: number; used: boolean } | null {
  const current = stepAt(now);
  let found: number | null = null;
  for (let step = current - DRIFT; step <= current + DRIFT; step++) if (same(totp(secret, step), code)) found = step;
  return found === null ? null : { step: found, used: found <= lastStep };
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Karekodun içeriği */
export function otpauthUri(secret: Buffer, email: string): string {
  const label = `Sepotto:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${base32(secret)}&issuer=Sepotto&algorithm=SHA1&digits=${TWO_FACTOR_DIGITS}&period=${STEP_SECONDS}`;
}

export const newEmailCode = () => String(randomInt(10 ** TWO_FACTOR_DIGITS)).padStart(TWO_FACTOR_DIGITS, '0');

/** "M4QK7-X2RVA" */
export function newBackupCode(): string {
  const code = Array.from(randomBytes(10), (b) => BACKUP_CODE_ALPHABET[b & 31]).join('');
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

export const codeHash = (kind: 'email' | 'backup', userId: string, code: string) =>
  createHmac('sha256', subKey('code')).update(`${kind}\n${userId}\n${code}`).digest('hex');

export const sameHash = same;
