import { assertCommandAllowed, assertNotLive, isAllowedOnLive } from './not-live.js';

/** Bağlanılamayan adres: komut veritabanına ulaşmadan reddedilmeli, ulaşırsa hata iletisi başka olur */
const DATABASE_URL = 'postgresql://kimse:gizli-deger@127.0.0.1:1/yok';
const LIVE = { WEB_URL: 'https://ornek.com', DATABASE_URL };
const LOCAL = { WEB_URL: 'http://localhost:5173', DATABASE_URL };
const args = (command: string) => command.split(' ');

describe('canlıda veritabanı komutları (karar #106)', () => {
  it.each(['migrate deploy', 'migrate status', 'migrate resolve --applied x', 'generate', 'validate', '--version'])('"%s" çalışır', async (command) => {
    expect(isAllowedOnLive(args(command))).toBe(true);
    await expect(assertCommandAllowed(args(command), LIVE)).resolves.toBeUndefined();
  });

  it.each(['migrate reset', 'migrate reset --force', 'migrate dev', 'migrate diff', 'migrate', 'db push', 'db push --force-reset', 'db seed', 'db execute', 'studio', '--config x migrate reset', 'yeni-komut'])(
    '"%s" durur',
    async (command) => {
      expect(isAllowedOnLive(args(command))).toBe(false);
      await expect(assertCommandAllowed(args(command), LIVE)).rejects.toThrow(/canlı veritabanında çalıştırılmaz/);
    },
  );

  it('adres komut satırından verilemez (denetlenen ile yazılan veritabanı ayrı olurdu)', async () => {
    for (const command of [`db push --url ${DATABASE_URL}`, `migrate dev --url=${DATABASE_URL}`, `migrate deploy --url=${DATABASE_URL}`]) {
      const run = assertCommandAllowed(args(command), LOCAL);
      await expect(run).rejects.toThrow(/komut satırından verilemez/);
      await expect(run).rejects.not.toThrow(/gizli-deger/);
    }
  });

  it('yerelde canlı olup olmadığı okunamıyorsa durur; adres ve parola iletide yok', async () => {
    const run = assertCommandAllowed(args('migrate reset'), LOCAL);
    await expect(run).rejects.toThrow(/okunamadı/);
    await expect(run).rejects.not.toThrow(/gizli-deger|127\.0\.0\.1/);
  });

  it('deneme verisi betikleri: canlı ayarda da, damgalı veritabanında da durur', async () => {
    const stamped = {
      $queryRaw: <T>(q: TemplateStringsArray) =>
        Promise.resolve((q.join('').includes('to_regclass') ? [{ ready: true }] : [{ value: '"2027-01-01"' }]) as T),
    };
    const empty = {
      $queryRaw: <T>(q: TemplateStringsArray) => Promise.resolve((q.join('').includes('to_regclass') ? [{ ready: true }] : []) as T),
    };
    await expect(assertNotLive(empty, 'db:seed', LIVE)).rejects.toThrow(/Durduruldu/);
    await expect(assertNotLive(stamped, 'db:seed', LOCAL)).rejects.toThrow(/2027-01-01/);
    await expect(assertNotLive(empty, 'db:seed', LOCAL)).resolves.toBeUndefined();
  });
});
