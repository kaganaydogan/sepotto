/**
 * Kısıtlı veritabanı kullanıcısı (karar #113) ve yedekten dönüş (karar #114). Kendi geçici veritabanlarını ve kullanıcısını açar, sonunda
 * siler; öteki testlerin veritabanına dokunmaz.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { copyPhotos, createBackup, restoreBackup } from '../src/live/backup.js';
import { applySiteRole, assertSiteRole, excessPrivileges, siteRoleFrom } from '../src/live/site-role.js';
import { APPLIED_VAR, testTarget } from './test-target.js';

const BACKEND = fileURLToPath(new URL('..', import.meta.url));
const PRISMA = path.join(path.dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
const id = randomBytes(4).toString('hex');
const name = (part: string) => `sepotto_${part}_${id}_test`;
const role = `sepotto_e2e_${id}`;
const PARTS = ['kaynak', 'hedef', 'eksik'];
const connect = (connectionString: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
function urlOf(database: string, asSite = false) {
  const url = new URL(testTarget().databaseUrl);
  url.pathname = `/${database}`;
  if (asSite) {
    url.username = role;
    url.password = password;
  }
  return url.toString();
}
const password = randomBytes(24).toString('base64url');

describe('Kısıtlı kullanıcı ve yedek (e2e, karar #113 ve #114)', () => {
  const server = connect(testTarget().databaseUrl);
  const owner = connect(urlOf(name('kaynak')));
  const site = connect(urlOf(name('kaynak'), true));
  const folder = mkdtempSync(path.join(tmpdir(), 'sepotto-yedek-'));
  const from = { databaseUrl: urlOf(name('kaynak')), storageDir: path.join(folder, 'foto') };
  const to = { databaseUrl: urlOf(name('hedef')), storageDir: path.join(folder, 'donen') };
  let backup = '';
  let userId = '';

  beforeAll(async () => {
    // Adlar yukarıda yalnız [a-z0-9_] olarak üretildi; CREATE DATABASE parametre almaz
    for (const part of PARTS) await server.$executeRawUnsafe(`CREATE DATABASE "${name(part)}"`);
    execFileSync(process.execPath, [PRISMA, 'migrate', 'deploy', '--config', 'test/prisma.test.config.ts'], {
      cwd: BACKEND,
      stdio: 'pipe',
      env: {
        ...process.env,
        DATABASE_URL: from.databaseUrl,
        TEST_DATABASE_URL: from.databaseUrl,
        [APPLIED_VAR]: process.env[APPLIED_VAR] ?? 'yedek',
      },
    });
    await applySiteRole(owner, siteRoleFrom({ DATABASE_URL: urlOf(name('kaynak'), true), DATABASE_OWNER_URL: from.databaseUrl }));
  }, 120_000);

  afterAll(async () => {
    await Promise.all([owner.$disconnect(), site.$disconnect()]);
    for (const part of PARTS) await server.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name(part)}" WITH (FORCE)`);
    await server.$executeRawUnsafe(`DROP ROLE IF EXISTS "${role}"`);
    await server.$disconnect();
    rmSync(folder, { recursive: true, force: true });
  }, 60_000);

  it('site kayıt okur, yazar, siler; sıra numarası alır', async () => {
    const user = await site.user.create({
      data: {
        email: 'biri@sepotto.test',
        passwordHash: 'x',
        firstName: 'Çağla',
        lastName: 'Şen',
        sessions: { create: { tokenHash: 'x', expiresAt: new Date() } },
      },
    });
    userId = user.id;
    await site.auditLog.create({
      data: { actorId: userId, action: 'USER_SUSPENDED', targetType: 'User', targetId: userId, metadata: { ad: 'Çağla' } },
    });
    await site.systemSetting.create({ data: { key: 'gecici', value: 1 } });
    await site.systemSetting.delete({ where: { key: 'gecici' } });
    expect(await site.user.count()).toBe(1);
    await expect(site.$queryRaw`SELECT nextval(pg_get_serial_sequence('"Listing"', 'number'))::int AS n`).resolves.toHaveLength(1);
  });

  it.each([
    ['tablo silemez', 'DROP TABLE "User"'],
    ['tablo açamaz', 'CREATE TABLE kotu (a int)'],
    ['tetikleyici kapatamaz', 'ALTER TABLE "AuditLog" DISABLE TRIGGER ALL'],
    ['tabloyu boşaltamaz', 'TRUNCATE "User" CASCADE'],
    ['migration kayıtlarını okuyamaz', 'SELECT * FROM "_prisma_migrations"'],
    ['kullanıcı açamaz', 'CREATE ROLE kotu_kullanici'],
    ['sunucudan dosya okuyamaz', "SELECT pg_read_file('postgresql.conf')"],
  ])('site %s', async (_name, sql) => {
    await expect(site.$executeRawUnsafe(sql)).rejects.toThrow(/42501|permission|must be owner|yetki|izin|sahib/i);
  });

  it('bakım iznini kendisi açsa da işlem geçmişini silemez, işlemi değiştiremez; yalnız kişisel bilgiyi çıkarabilir', async () => {
    const withMode = (mode: string, sql: string) =>
      site.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('sepotto.audit_maintenance', ${mode}, true)`;
        return tx.$executeRawUnsafe(sql);
      });
    await expect(withMode('on', 'DELETE FROM "AuditLog"')).rejects.toThrow();
    await expect(withMode('on', `UPDATE "AuditLog" SET action = 'X'`)).rejects.toThrow();
    await expect(withMode('anonymize', `UPDATE "AuditLog" SET metadata = '{}'`)).resolves.toBe(1);
    expect(await owner.auditLog.findMany({ select: { action: true, metadata: true } })).toEqual([
      { action: 'USER_SUSPENDED', metadata: {} },
    ]);
  });

  it('canlıda sunucu geniş yetkili kullanıcıyla açılmaz, kısıtlıyla açılır', async () => {
    expect(await excessPrivileges(site)).toEqual([]);
    await expect(assertSiteRole(site)).resolves.toBeUndefined();
    await expect(assertSiteRole(owner)).rejects.toThrow(/geniş yetkili/);
  });

  it('yedek alınır; boş yere dönünce kayıtlar ve fotoğraflar aynıdır, oturumlar geri gelmez', async () => {
    mkdirSync(path.join(from.storageDir, 'listings'), { recursive: true });
    writeFileSync(path.join(from.storageDir, 'listings', 'a.webp'), randomBytes(2000));
    writeFileSync(path.join(from.storageDir, '.gitkeep'), '');
    const { dir, summary } = await createBackup(from, path.join(folder, 'yedekler'));
    backup = dir;
    expect(summary.tables.User.rows).toBe(1);
    expect(Object.keys(summary.photos)).toEqual(['listings/a.webp']);
    expect(readFileSync(path.join(dir, 'ozet.json'), 'utf8')).not.toContain('biri@sepotto.test');

    expect((await restoreBackup(backup, to)).missingPhotos).toBe(0);
    const restored = connect(to.databaseUrl);
    try {
      expect(await restored.user.findUnique({ where: { id: userId } })).toEqual(await owner.user.findUnique({ where: { id: userId } }));
      expect(await owner.session.count()).toBe(1);
      expect(await restored.session.count()).toBe(0);
      // Kurallar da döner: geçmiş yine değişmez
      await expect(restored.auditLog.deleteMany()).rejects.toThrow();
    } finally {
      await restored.$disconnect();
    }
    expect(readFileSync(path.join(to.storageDir, 'listings', 'a.webp'))).toEqual(
      readFileSync(path.join(from.storageDir, 'listings', 'a.webp')),
    );
  }, 120_000);

  it('yedek alınırken silinen fotoğraf yedeği iptal etmez (karar #120)', async () => {
    const target = path.join(folder, 'kopya');
    await copyPhotos(from.storageDir, target, ['listings/silindi.webp', 'listings/a.webp']);
    expect(readdirSync(path.join(target, 'listings'))).toEqual(['a.webp']);
  });

  it('kayıtta olup klasörde olmayan fotoğraf yedekte ve geri dönüşte sayılır; hiçbiri yoksa yedek alınmaz (karar #120)', async () => {
    const { id: listingId } = await owner.listing.create({ data: { ownerId: userId }, select: { id: true } });
    await owner.listingPhoto.create({
      data: { listingId, storageKey: 'listings/a.webp', thumbKey: 'listings/yok.webp', width: 1, height: 1 },
    });
    const parent = path.join(folder, 'eksik');
    const { dir, summary } = await createBackup(from, parent);
    expect(summary.missingPhotos).toBe(1);
    // Eski yedeklerin özetinde sayı yoktur: dönen kayıtlardan sayılır
    writeFileSync(path.join(dir, 'ozet.json'), JSON.stringify({ ...summary, missingPhotos: undefined }));
    const target = { databaseUrl: urlOf(name('eksik')), storageDir: path.join(folder, 'eksik-donen') };
    expect((await restoreBackup(dir, target)).missingPhotos).toBe(1);
    const wrong = createBackup({ ...from, storageDir: path.join(folder, 'yanlis-klasor') }, parent, new Date(0));
    await expect(wrong).rejects.toThrow(/STORAGE_DIR/);
    expect(readdirSync(parent)).toHaveLength(1);
    await owner.listing.delete({ where: { id: listingId } });
  }, 120_000);

  it('dolu veritabanının ya da klasörün üstüne dönülmez', async () => {
    await expect(restoreBackup(backup, { ...to, storageDir: path.join(folder, 'bos') })).rejects.toThrow(/boş veritabanına/);
    await expect(restoreBackup(backup, to)).rejects.toThrow(/boş değil/);
  });

  it('bozuk yedek hiçbir şey yazmadan reddedilir; yarım yedek klasörü kalmaz', async () => {
    const empty = { databaseUrl: to.databaseUrl, storageDir: path.join(folder, 'bos') };
    writeFileSync(path.join(backup, 'fotograflar', 'listings', 'a.webp'), 'değişti');
    await expect(restoreBackup(backup, empty)).rejects.toThrow(/1 fotoğraf/);
    writeFileSync(path.join(backup, 'veritabani.dump'), 'değişti');
    await expect(restoreBackup(backup, empty)).rejects.toThrow(/Yedek bozuk/);
    await expect(restoreBackup(folder, empty)).rejects.toThrow(/yedek klasörü değil/);
    expect(readdirSync(path.join(folder, 'yedekler')).filter((f) => f.endsWith('.yarim'))).toEqual([]);
  });
});
