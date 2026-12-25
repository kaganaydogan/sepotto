/** Sitenin veritabanı kullanıcısı (karar #113): bağlantı açılmaz, adresler uydurmadır. */
import { migrationUrl, scramVerifier, siteRoleFrom } from './site-role.js';

const PASSWORD = 'k9TqLw2ZxVb7NmRc4HsYd';
const site = (user = 'sepotto_site', password = PASSWORD, rest = 'localhost:5432/magaza') => `postgresql://${user}:${password}@${rest}`;
const OWNER = 'postgresql://sahip:sahip-parolasi@127.0.0.1/magaza';

describe('Site kullanıcısı', () => {
  it('ad ve parola sitenin adresinden okunur', () => {
    expect(siteRoleFrom({ DATABASE_URL: site(), DATABASE_OWNER_URL: OWNER })).toEqual({
      name: 'sepotto_site',
      password: PASSWORD,
      database: 'magaza',
    });
  });

  it.each([
    ['sahip tanımlı değil', { DATABASE_URL: site() }, /\.env\.owner/],
    ['ikisi aynı kullanıcı', { DATABASE_URL: site('sahip'), DATABASE_OWNER_URL: OWNER }, /aynı kullanıcı/],
    ['kısa parola', { DATABASE_URL: site('sepotto_site', 'kisa'), DATABASE_OWNER_URL: OWNER }, /parola/],
    ['tekdüze parola', { DATABASE_URL: site('sepotto_site', 'a'.repeat(30)), DATABASE_OWNER_URL: OWNER }, /parola/],
    ['geçersiz ad', { DATABASE_URL: site('Site%22x'), DATABASE_OWNER_URL: OWNER }, /kullanıcı adı/],
  ])('%s: reddedilir, parola mesajda görünmez', (_name, env, reason) => {
    let message = '';
    try {
      siteRoleFrom(env);
    } catch (e) {
      message = String(e);
    }
    expect(message).toMatch(reason);
    for (const secret of [PASSWORD, 'sahip-parolasi', 'kisa@']) expect(message).not.toContain(secret);
  });

  it('tablo komutları sahiple çalışır; adresler ayrı veritabanını gösteriyorsa durur', () => {
    expect(migrationUrl({ DATABASE_URL: site() })).toBe(site());
    expect(migrationUrl({ DATABASE_URL: site(), DATABASE_OWNER_URL: OWNER })).toBe(OWNER);
    expect(() => migrationUrl({ DATABASE_URL: site(undefined, undefined, 'localhost/baska'), DATABASE_OWNER_URL: OWNER })).toThrow(
      /aynı veritabanını/,
    );
  });

  it('parolanın kendisi değil özeti gider; her seferinde başka tuz', () => {
    expect(scramVerifier(PASSWORD)).toMatch(/^SCRAM-SHA-256\$4096:[\w+/]+=*\$[\w+/]{43}=:[\w+/]{43}=$/);
    expect(scramVerifier(PASSWORD)).not.toBe(scramVerifier(PASSWORD));
  });
});
