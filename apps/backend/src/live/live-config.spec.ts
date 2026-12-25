import { adminPasswordProblem } from './install-live.js';
import { isLocalWebUrl, liveEnvReason, type RawReader } from './live.js';
import { assertDatabaseMatches, assertLiveConfig, liveConfigProblems } from './live-config.js';

const LOCAL = { WEB_URL: 'http://localhost:5173' };
const LIVE = {
  NODE_ENV: 'production',
  WEB_URL: 'https://ornek.com',
  SMTP_HOST: 'smtp.ornek.com',
  SMTP_PORT: '465',
  SMTP_USER: 'gonderen@ornek.com',
  SMTP_PASS: 'gizli-deger',
  MAIL_FROM: 'Sepotto <gonderen@ornek.com>',
  TRUST_PROXY: '1',
  TWO_FACTOR_KEY: Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('base64'),
  ALERT_EMAIL: 'haber@ornek.com',
};

/** Veritabanı yerine: tablo var mı, damga ne */
const db = (stamp: string | null, tables = true): RawReader => ({
  $queryRaw: <T>(query: TemplateStringsArray) =>
    Promise.resolve((query.join('').includes('to_regclass') ? [{ ready: tables }] : stamp ? [{ value: JSON.stringify(stamp) }] : []) as T),
});

describe('canlı mı? (karar #106)', () => {
  it('ortam: yalnız yerel adres "canlı değil" sayılır; tanımsız ve bozuk adres güvenli tarafta kalır', () => {
    expect(liveEnvReason(LOCAL)).toBeNull();
    expect(liveEnvReason({ WEB_URL: 'http://127.0.0.1:5180', NODE_ENV: 'test' })).toBeNull();
    expect(liveEnvReason({ ...LOCAL, NODE_ENV: ' Production ' })).toBe('NODE_ENV=production');
    expect(liveEnvReason({})).toBe('WEB_URL tanımlı değil');
    for (const WEB_URL of ['https://ornek.com', 'http://localhost.ornek.com', 'localhost:5173', 'bozuk']) {
      expect(liveEnvReason({ WEB_URL }), WEB_URL).toBe('WEB_URL yerel bir adres değil');
      expect(isLocalWebUrl(WEB_URL), WEB_URL).toBe(false);
    }
  });
});

describe('canlı ayarlarının denetimi (karar #106)', () => {
  it('eksiksiz ayar geçer; yerel geliştirmede hiçbir ayar aranmaz', () => {
    expect(liveConfigProblems(LIVE)).toEqual([]);
    expect(() => assertLiveConfig(LIVE)).not.toThrow();
    expect(() => assertLiveConfig(LOCAL)).not.toThrow();
  });

  it.each([
    ['HTTPS olmayan adres', { WEB_URL: 'http://ornek.com' }, /https/],
    ['adreste yol', { WEB_URL: 'https://ornek.com/site' }, /yalnız alan adı/],
    ['NODE_ENV unutulmuş', { NODE_ENV: undefined }, /NODE_ENV/],
    ['e-posta ayarı yok', { SMTP_HOST: '' }, /SMTP_HOST/],
    ['e-posta şifresi yok', { SMTP_PASS: '' }, /SMTP_PASS/],
    ['proxy ayarı yok', { TRUST_PROXY: '' }, /TRUST_PROXY/],
    ['proxy ayarı hatalı', { TRUST_PROXY: 'true' }, /TRUST_PROXY/],
    ['oturum süresi sıfır', { SESSION_DAYS: '0' }, /SESSION_DAYS/],
    ['oturum süresi çok uzun', { SESSION_DAYS: '365' }, /SESSION_DAYS/],
    ['haber gidecek adres yok', { ALERT_EMAIL: '' }, /ALERT_EMAIL/],
    ['sahip kullanıcı sitenin ortamında', { DATABASE_OWNER_URL: 'postgresql://a:b@localhost/c' }, /\.env\.owner/],
    ['iki adımlı girişin anahtarı yok', { TWO_FACTOR_KEY: '' }, /TWO_FACTOR_KEY/],
    ['iki adımlı girişin anahtarı kısa', { TWO_FACTOR_KEY: 'YWJj' }, /TWO_FACTOR_KEY/],
    ['test posta klasörü açık kalmış', { MAIL_OUTBOX_DIR: 'posta' }, /MAIL_OUTBOX_DIR/],
  ])('%s → sunucu açılmaz, nedeni yazar', (_name, change, expected) => {
    const env = { ...LIVE, ...change };
    expect(liveConfigProblems(env)).toHaveLength(1);
    expect(() => assertLiveConfig(env)).toThrow(expected);
  });

  it('bütün eksikler birlikte söylenir, değerler yazılmaz', () => {
    const run = () => assertLiveConfig({ ...LIVE, TRUST_PROXY: '', SESSION_DAYS: '999', MAIL_FROM: '' });
    expect(run).toThrow(/TRUST_PROXY[\s\S]*SESSION_DAYS|SESSION_DAYS[\s\S]*TRUST_PROXY/);
    expect(run).not.toThrow(/gizli-deger/);
  });
});

describe('ayar ile veritabanı aynı yeri göstermeli (karar #106)', () => {
  const STAMP = '2027-01-01T00:00:00.000Z';

  it('damgalı veritabanı yerel ayarla, damgasız veritabanı canlı ayarla açılmaz', async () => {
    await expect(assertDatabaseMatches(db(STAMP), LOCAL)).rejects.toThrow(/canlı olarak kurulmuş/);
    await expect(assertDatabaseMatches(db(null), LIVE)).rejects.toThrow(/live:setup/);
    await expect(assertDatabaseMatches(db(null, false), LIVE)).rejects.toThrow(/live:setup/);
    await expect(assertDatabaseMatches(db(STAMP), LIVE)).resolves.toBeUndefined();
    await expect(assertDatabaseMatches(db(null), LOCAL)).resolves.toBeUndefined();
  });

  it('damga okunamıyorsa sunucu açılmaz', async () => {
    const broken: RawReader = { $queryRaw: () => Promise.reject(new Error('bağlantı yok')) };
    await expect(assertDatabaseMatches(broken, LOCAL)).rejects.toThrow('bağlantı yok');
  });
});

describe('ilk yöneticinin şifresi (karar #106)', () => {
  const problem = (password: string) =>
    adminPasswordProblem({ password, email: 'kemal.aslan@ornek.com', firstName: 'Kemal', lastName: 'Aslan' });

  it('uzun ve özgün şifre geçer', () => {
    expect(problem('Yagmurlu7Pencere')).toBeNull();
  });

  it.each([
    ['kısa', 'Kisa12345ab'],
    ['rakamsız', 'YagmurluPencere'],
    ['tekrarlı', 'Aa1Aa1Aa1Aa1Aa1'],
    ['bilinen deneme şifresi', 'Test12345678x'],
    ['bilinen kalıp', 'BenimSifrem2027'],
    ['Türkçe harfli bilinen kalıp', 'BenimŞİFREM2027'],
    ['adını içeriyor', 'Kemal2027Pencere'],
    ['e-postasını içeriyor', 'xkemal.aslan2027Q'],
  ])('%s şifre reddedilir', (_name, password) => {
    expect(problem(password)).not.toBeNull();
  });
});
