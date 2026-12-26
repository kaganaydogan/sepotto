/**
 * Canlı veritabanının kurulumu ve korunması (karar #106). Kendi geçici veritabanını açar (test veritabanıyla aynı sunucuda), sonunda siler:
 * canlı damgası öteki testlerin veritabanına hiç yazılmaz.
 *   1. Kurulum yalnız tabloları hazır, hesapsız veritabanına, bir kez yapılır; aynı anda iki kurulumdan biri geçer.
 *   2. Kurulmuş veritabanında silen / deneme verisi yazan komutlar durur; elle yazılan `prisma` komutu da.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { verifyPassword } from '../src/auth/password.js';
import { LiveSetupError, installLive, type FirstAdmin } from '../src/live/install-live.js';
import { assertDatabaseMatches } from '../src/live/live-config.js';
import { LIVE_KEY, readLiveStamp } from '../src/live/live.js';
import { APPLIED_VAR, testTarget } from './test-target.js';

const BACKEND = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
/** Komutlar kabuk olmadan, doğrudan node ile çalışır */
const PRISMA = path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js');
const TSX = path.join(path.dirname(require.resolve('tsx/package.json')), 'dist/cli.mjs');

const name = `sepotto_kurulum_${randomBytes(4).toString('hex')}_test`;
const url = new URL(testTarget().databaseUrl);
url.pathname = `/${name}`;
const DATABASE_URL = url.toString();
const connect = (connectionString: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const LOCAL = { WEB_URL: 'http://localhost:5173' };
const LIVE = { WEB_URL: 'https://ornek.com' };
const ADMIN: FirstAdmin = { email: 'ilk.kisi@ornek.com', firstName: 'Kemal', lastName: 'Aslan', password: 'Yagmurlu7Pencere' };

describe('Canlı ilk kurulum ve koruma (e2e, karar #106)', () => {
  const server = connect(testTarget().databaseUrl);
  const db = connect(DATABASE_URL);

  beforeAll(async () => {
    // Ad yukarıda yalnız [a-z0-9_] olarak üretildi; CREATE DATABASE parametre almaz
    await server.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  }, 60_000);

  afterAll(async () => {
    await db.$disconnect();
    await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.$disconnect();
  }, 60_000);

  /** Geliştiricinin terminalde yazacağı komut: gerçek `prisma.config.ts` ile */
  function run(file: string, args: string[], env: Record<string, string>) {
    const r = spawnSync(process.execPath, [file, ...args], {
      cwd: BACKEND,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, DATABASE_URL, NODE_ENV: 'development', ...env },
    });
    return { code: r.status, output: `${r.stdout}${r.stderr}` };
  }
  const counts = async () => ({ users: await db.user.count(), categories: await db.category.count(), settings: await db.systemSetting.count() });

  it('1. tablolar yokken kurulmaz; ne yapılacağını söyler', async () => {
    await expect(installLive(db, ADMIN)).rejects.toThrow(/db:deploy/);
  });

  it('1. zayıf şifreyle hiçbir şey yazılmaz', async () => {
    execFileSync(process.execPath, [PRISMA, 'migrate', 'deploy', '--config', 'test/prisma.test.config.ts'], {
      cwd: BACKEND,
      stdio: 'pipe',
      env: { ...process.env, DATABASE_URL, TEST_DATABASE_URL: DATABASE_URL, [APPLIED_VAR]: process.env[APPLIED_VAR] ?? 'kurulum' },
    });
    const before = await counts();
    await expect(installLive(db, { ...ADMIN, password: 'Test12345678' })).rejects.toThrow(LiveSetupError);
    expect(await counts()).toEqual(before);
    expect(await readLiveStamp(db)).toBeNull();
  }, 120_000);

  it('1. hesabı olan veritabanına kurulmaz (deneme hesapları yayına çıkmaz)', async () => {
    const user = await db.user.create({ data: { email: 'deneme@ornek.com', passwordHash: 'x', firstName: 'D', lastName: 'D' }, select: { id: true } });
    await expect(installLive(db, ADMIN)).rejects.toThrow(/1 hesap var/);
    expect(await readLiveStamp(db)).toBeNull();
    await db.user.delete({ where: { id: user.id } });
  });

  it('1. yalnız örnek hesap varsa kurulur ve hepsinin girişi kapanır (karar #114); hata verirse geri alınır', async () => {
    const user = await db.user.create({
      data: { email: 'ornek-kurulum@sepotto.test', role: 'ADMIN', passwordHash: 'eski', firstName: 'D', lastName: 'D', sessions: { create: { tokenHash: 'x', expiresAt: new Date(Date.now() + 60_000) } } },
      select: { id: true },
    });
    const undo = new Error('geri al');
    await db
      .$transaction(async (tx) => {
        // Kurulum kendi işlemini açar: burada o işlemin yerine bu işlem verilir ve sonunda geri alınır
        await installLive(new Proxy(db, { get: (t, k) => (k === '$transaction' ? (work: (x: typeof tx) => unknown) => work(tx) : Reflect.get(t, k)) }), ADMIN);
        const after = await tx.user.findUniqueOrThrow({ where: { id: user.id }, include: { sessions: true } });
        expect(after.passwordHash).toMatch(/^\$argon2/);
        expect(after.sessions).toEqual([]);
        expect(after.role).toBe('MEMBER');
        expect(await tx.user.count({ where: { role: 'ADMIN' } })).toBe(1);
        throw undo;
      })
      .catch((e: unknown) => {
        if (e !== undo) throw e;
      });
    expect(await readLiveStamp(db)).toBeNull();
    await db.user.delete({ where: { id: user.id } });
  }, 60_000);

  it('1. kurulum yarıda hata verirse hiçbir parçası kalmaz', async () => {
    const before = await counts();
    // Damganın değeri tarih değil: son yazma hata verir
    await expect(installLive(db, ADMIN, new Date(Number.NaN))).rejects.toThrow();
    expect(await counts()).toEqual(before);
  });

  it('1. aynı anda iki kurulum: biri geçer, öteki durur; tek yönetici, kategoriler, ayarlar ve damga yazılır', async () => {
    const other = connect(DATABASE_URL);
    const results = await Promise.allSettled([installLive(db, ADMIN), installLive(other, { ...ADMIN, email: 'ikinci@ornek.com' })]);
    await other.$disconnect();
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(LiveSetupError);

    const users = await db.user.findMany();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: null });
    expect(await verifyPassword(users[0].passwordHash, ADMIN.password)).toBe(true);
    expect((await counts()).categories).toBeGreaterThan(0);
    expect(await db.systemSetting.count({ where: { key: { not: LIVE_KEY } } })).toBeGreaterThan(0);
    expect(await readLiveStamp(db)).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('2. kurulmuş veritabanı yeniden kurulmaz, yerel ayarla sunucuya açılmaz, canlı ayarla açılır', async () => {
    await expect(installLive(db, ADMIN)).rejects.toThrow(/zaten canlı/);
    await expect(assertDatabaseMatches(db, LOCAL)).rejects.toThrow(/yerel ayarlarla açılmaz/);
    await expect(assertDatabaseMatches(db, LIVE)).resolves.toBeUndefined();
  });

  it.each([
    ['prisma migrate reset --force', LOCAL],
    ['prisma db push --force-reset', LOCAL],
    ['prisma migrate dev --name x', LOCAL],
    ['prisma migrate reset --force', LIVE],
  ])('2. "%s" durur, veri yerinde kalır', async (command, env) => {
    const before = await counts();
    const { code, output } = run(PRISMA, command.split(' ').slice(1), env);
    expect(output).toContain('Durduruldu:');
    expect(code).not.toBe(0);
    // Veritabanı adresi (ve içindeki parola) hata metnine sızmaz. GitHub'daki geçici veritabanının parolası yoktur.
    expect(output).not.toContain('postgresql://');
    if (url.password) expect(output).not.toContain(url.password);
    expect(await counts()).toEqual(before);
  }, 60_000);

  it('2. deneme verisi betiği damgalı veritabanına yazmaz', async () => {
    const before = await counts();
    const { code, output } = run(TSX, ['prisma/seed.ts'], { ...LOCAL, SEED_EXPECT_DATABASE: name });
    expect(output).toContain('Durduruldu:');
    expect(code).not.toBe(0);
    expect(await counts()).toEqual(before);
  }, 60_000);

  it('2. canlıda gereken komutlar çalışır (güncelleme, durum)', () => {
    expect(run(PRISMA, ['migrate', 'deploy'], LIVE)).toMatchObject({ code: 0 });
    expect(run(PRISMA, ['migrate', 'status'], LIVE)).toMatchObject({ code: 0 });
  }, 60_000);
});
