import { randomBytes, randomUUID } from 'node:crypto';
import { BACKUP_CODE_ALPHABET, normalizeBackupCode } from '@sepotto/shared';
import { base32, codeHash, matchTotp, newBackupCode, newEmailCode, newSecret, otpauthUri, parseTwoFactorKey, seal, stepAt, totp, unseal } from './crypto.js';
import { lockFor } from './two-factor.service.js';
import { stageOf } from './stage.js';

const env = { ...process.env };
beforeEach(() => {
  process.env.WEB_URL = 'http://localhost:5173';
  delete process.env.TWO_FACTOR_KEY;
});
afterEach(() => {
  process.env = { ...env };
});

describe('iki adımlı girişin hesapları (karar #110)', () => {
  // RFC 6238 ek B (SHA-1); belgedeki 8 haneli değerlerin son 6 hanesi
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('standarttaki örnek: %i. saniyede %s', (seconds, code) => {
    expect(totp(Buffer.from('12345678901234567890'), stepAt(new Date(seconds * 1000)))).toBe(code);
  });

  it('bir önceki ve sonraki adım geçer, iki adım ötesi geçmez; kullanılmış adım işaretlenir', () => {
    const secret = newSecret();
    const now = new Date();
    const step = stepAt(now);
    for (const d of [-1, 0, 1]) expect(matchTotp(secret, totp(secret, step + d), now, 0)?.step).toBeDefined();
    for (const d of [-2, 2]) {
      const code = totp(secret, step + d);
      // Uzak adımın kodu rastlantıyla yakın adımınkine eşit olabilir (milyonda bir)
      if (![-1, 0, 1].some((n) => totp(secret, step + n) === code)) expect(matchTotp(secret, code, now, 0)).toBeNull();
    }
    expect(matchTotp(secret, totp(secret, step), now, step)).toMatchObject({ used: true });
  });

  it('anahtar şifreli durur; değiştirilen, başka hesaba taşınan ya da başka anahtarla açılan değer okunmaz', () => {
    const user = randomUUID();
    const secret = newSecret();
    const sealed = seal(secret, user);
    expect(unseal(sealed, user).equals(secret)).toBe(true);
    expect(seal(secret, user)).not.toBe(sealed);
    expect(() => unseal(sealed, randomUUID())).toThrow();
    const parts = sealed.split('.');
    parts[3] = Buffer.from(randomBytes(20)).toString('base64url');
    expect(() => unseal(parts.join('.'), user)).toThrow();
    process.env.TWO_FACTOR_KEY = randomBytes(32).toString('base64');
    expect(() => unseal(sealed, user)).toThrow();
  });

  it('canlıda anahtarsız çalışmaz; hatalı anahtar yerelde de reddedilir', () => {
    delete process.env.TWO_FACTOR_KEY;
    process.env.WEB_URL = 'https://ornek.com';
    expect(() => seal(newSecret(), randomUUID())).toThrow(/TWO_FACTOR_KEY/);
    process.env.WEB_URL = 'http://localhost:5173';
    process.env.TWO_FACTOR_KEY = 'kisa';
    expect(() => seal(newSecret(), randomUUID())).toThrow(/TWO_FACTOR_KEY/);
  });

  it('anahtar biçimi: 32 bayt base64; yer tutucu ve kısa değer geçmez', () => {
    expect(parseTwoFactorKey(randomBytes(32).toString('base64'))).toHaveLength(32);
    for (const bad of [undefined, '', 'abc', randomBytes(16).toString('base64'), Buffer.alloc(32).toString('base64')]) {
      expect(parseTwoFactorKey(bad)).toBeNull();
    }
  });

  it('karekod bağlantısı ve anahtar uygulamaların okuduğu biçimde', () => {
    expect(base32(Buffer.from('12345678901234567890'))).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    const uri = new URL(otpauthUri(Buffer.from('12345678901234567890'), 'ali+is@ornek.com'));
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.searchParams.get('secret')).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(uri.searchParams.get('issuer')).toBe('Sepotto');
    expect(uri.href).toContain('ali%2Bis%40ornek.com');
  });

  it('yedek kod ve e-posta kodu biçimi; özet kişiye ve türe bağlı', () => {
    const code = newBackupCode();
    expect(code).toMatch(new RegExp(`^[${BACKUP_CODE_ALPHABET}]{5}-[${BACKUP_CODE_ALPHABET}]{5}$`));
    expect(normalizeBackupCode(` ${code.toLowerCase().replace('-', ' ')} `)).toBe(code.replace('-', ''));
    expect(newEmailCode()).toMatch(/^\d{6}$/);
    const [a, b] = [randomUUID(), randomUUID()];
    expect(new Set([codeHash('email', a, '1'), codeHash('backup', a, '1'), codeHash('email', b, '1')]).size).toBe(3);
  });

  it('kilit: 5 yanlışta 15 dakika, 10 yanlışta 1 saat, 15 ve sonrası her yanlışta 24 saat', () => {
    // Bir günde iki kez kilitlenmiş hesapta sayaç sıfırlanmış olsa da kilit uzundur; sınıra varmayan yanlış yine kilitlemez
    expect([lockFor(5, 1), lockFor(5, 2), lockFor(4, 9)].map((ms) => ms / 60_000)).toEqual([15, 1440, 0]);
    const minutes = Array.from({ length: 17 }, (_, i) => lockFor(i + 1) / 60_000);
    expect(minutes).toEqual([0, 0, 0, 0, 15, 0, 0, 0, 0, 60, 0, 0, 0, 0, 1440, 1440, 1440]);
  });

  it('kurulum canlıda zorunlu; ayar yalnız sıkılaştırır, kaldıramaz', () => {
    const at = new Date();
    process.env.WEB_URL = 'https://ornek.com';
    for (const v of ['0', 'false', '']) {
      process.env.REQUIRE_TWO_FACTOR = v;
      expect(stageOf('ADMIN', null, null)).toBe('setup');
    }
    process.env.WEB_URL = 'http://localhost:5173';
    process.env.NODE_ENV = 'test';
    expect(stageOf('MODERATOR', null, null)).toBe('none');
    process.env.REQUIRE_TWO_FACTOR = '1';
    expect(stageOf('MODERATOR', null, null)).toBe('setup');
    expect(stageOf('MODERATOR', at, null)).toBe('code');
    expect(stageOf('MODERATOR', at, at)).toBe('on');
    expect(stageOf('MEMBER', null, null)).toBe('none');
  });
});
