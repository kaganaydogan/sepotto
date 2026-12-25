/**
 * Arayüz testi verisinin izolasyonu (karar #72): `ui-test-data.ts` yalnız TEST veritabanına yazar ve yalnız
 * kendi turunun kimliklerini siler. Denenenler: aynı anda iki tur, yarıda kalmış tur, uzun süren (eski) tur, bozuk / yarım /
 * başka kayıtları gösteren kayıt dosyası, kayıt dosyası olmayan klasör, benzer adlı ilgisiz kayıt, başka turun
 * hesabında "süresi geçmiş bağlantı" komutu. Betik gerçek süreç olarak çalıştırılır (Playwright'ın çağırdığı gibi).
 */
import { execSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { CATEGORY_AUDIT } from '../../src/categories/categories.service.js';
import { assertTestTarget, testTarget } from '../test-target.js';

const BACKEND = fileURLToPath(new URL('../..', import.meta.url));
const target = testTarget();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.databaseUrl }) });
const runs = mkdtempSync(path.join(tmpdir(), 'sepotto-ui-runs-'));

/** Bir turun kurduğu hesap sayısı (`ui-test-data.ts` › hesaplar; yeni hesap eklenince burası da artar) */
const ACCOUNTS = 12;
const newRun = () => path.join(runs, randomBytes(4).toString('hex'));
const script = (args: string, env: Record<string, string> = {}) =>
  execSync(`pnpm exec tsx test/ui/ui-test-data.ts ${args}`, { cwd: BACKEND, env: { ...process.env, ...env }, stdio: 'pipe' });
/** Kurulumdan hemen sonraki kayıt dosyaları: bir test bozduğu dosyayı düzeltemeden kırılırsa tur sonu bunlarla temizler */
const originals = new Map<string, string>();
const setup = (dir: string, ownerPid = process.pid) => {
  script(`setup "${dir}" ${ownerPid}`);
  originals.set(dir, readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
};
const cleanup = (dir: string) => script(`cleanup "${dir}"`);
const manifestFile = (dir: string) => path.join(dir, 'manifest.json');
const manifest = (dir: string) =>
  JSON.parse(readFileSync(manifestFile(dir), 'utf8')) as { userIds: string[]; categoryIds: string[]; emails: string[] };
const usersLeft = (ids: string[]) => prisma.user.count({ where: { id: { in: ids } } });
const categoriesLeft = (ids: string[]) => prisma.category.count({ where: { id: { in: ids } } });

describe('Arayüz testi verisi: test hedefi ve tur izolasyonu', () => {
  const tag = randomBytes(3).toString('hex');
  // Eski temizliğin önekine uyan ama hiçbir tura ait olmayan kayıtlar: dokunulmamalı
  const unrelatedEmail = `ui-test-ilgisiz-${tag}@sepotto.test`;
  let unrelatedCategory = '';

  beforeAll(async () => {
    await assertTestTarget(prisma, target);
    await prisma.user.create({
      data: { email: unrelatedEmail, passwordHash: 'x', firstName: 'İlgisiz', lastName: 'Kayıt', status: 'ACTIVE' },
    });
    unrelatedCategory = (await prisma.category.create({ data: { name: `UI Test ilgisiz ${tag}`, sortOrder: 998 } })).id;
  });

  afterAll(async () => {
    // Bir test yarıda kırılsa da açtığı turlar kalmasın: kayıt dosyası olan her turu kendi kimlikleriyle temizle. Kırılan test
    // kendi bozduğu durumu (yabancı kategori, karışık kayıt) geri alamamış olabilir; temizlik o zaman bilerek reddeder. Bu
    // sessizce yutulmaz: uyarı yazılır ve tur klasörleri SİLİNMEZ (kayıt dosyası olmadan kalan veri hiçbir araçla bulunamazdı).
    const left: string[] = [];
    for (const name of readdirSync(runs)) {
      const dir = path.join(runs, name);
      if (!existsSync(path.join(dir, 'manifest.json'))) continue; // testin kendisi temizledi (ya da kurulum hiç başlamadı)
      try {
        const original = originals.get(dir);
        if (original && existsSync(dir)) writeFileSync(path.join(dir, 'manifest.json'), original);
        cleanup(dir);
      } catch (e) {
        left.push(`${dir}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
      }
    }
    await prisma.user.deleteMany({ where: { email: unrelatedEmail } });
    await prisma.category.deleteMany({ where: { id: unrelatedCategory } });
    await prisma.$disconnect();
    if (left.length) {
      console.warn(`Temizlenemeyen arayüz testi turları (klasörler bırakıldı, elle: test:ui-data cleanup <klasör>):\n${left.join('\n')}`);
    } else {
      rmSync(runs, { recursive: true, force: true });
    }
  }, 120_000);

  it('iki tur aynı anda: biri kurulurken ve temizlenirken öbürüne ve benzer adlı ilgisiz kayda dokunmaz', async () => {
    const a = newRun();
    const b = newRun();
    setup(a);
    setup(b); // A'nın sahibi (bu süreç) çalışıyor: B'nin kurulumu A'yı "yarıda kalmış" saymaz
    const ma = manifest(a);
    const mb = manifest(b);
    expect(ma.userIds).toHaveLength(ACCOUNTS);
    expect(await usersLeft(ma.userIds)).toBe(ACCOUNTS);
    expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);

    cleanup(a);
    expect(await usersLeft(ma.userIds)).toBe(0);
    expect(await categoriesLeft(ma.categoryIds)).toBe(0);
    expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);
    expect(await categoriesLeft(mb.categoryIds)).toBe(4);
    expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);
    expect(await categoriesLeft([unrelatedCategory])).toBe(1);

    cleanup(b);
    expect(await usersLeft(mb.userIds)).toBe(0);
    expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);
  }, 120_000);

  it('yarıda kalmış tur (sahibi kapanmış) sonraki turun kurulumunda kendi kimlikleriyle temizlenir; süren tur kalır', async () => {
    const dead = spawnSync(process.execPath, ['-e', '']).pid; // çıkmış süreç: artık yok
    expect(dead).toBeGreaterThan(0);
    const halfDone = newRun();
    setup(halfDone, dead);
    const mh = manifest(halfDone);
    // Testlerin kayıt formunda kullandığı adres de turundur (tam adresle): yarım turda açılmış gibi kur
    const registered = await prisma.user.create({
      data: { email: mh.emails.at(-2)!, passwordHash: 'x', firstName: 'Kayıt', lastName: 'Formu', status: 'PENDING' },
    });

    // Sonraki tur kurulurken yarım tur temizlenir (sahibi yok)
    const running = newRun();
    setup(running);
    expect(await usersLeft([...mh.userIds, registered.id])).toBe(0);
    expect(await categoriesLeft(mh.categoryIds)).toBe(0);
    const mr = manifest(running);

    // Bir sonraki tur, sahibi hâlâ çalışan turu temizlemez
    const next = newRun();
    setup(next);
    expect(await usersLeft(mr.userIds)).toBe(ACCOUNTS);
    expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);

    cleanup(running);
    cleanup(next);
  }, 120_000);

  it('sahibi çalışan tur ne kadar eski olursa olsun silinmez (yaşa bakılmaz)', async () => {
    const old = newRun();
    setup(old);
    // Tur 3 gün önce başlamış gibi: sahibi (bu süreç) hâlâ çalışıyor
    const m = JSON.parse(readFileSync(manifestFile(old), 'utf8')) as { startedAt: string; userIds: string[] };
    writeFileSync(manifestFile(old), JSON.stringify({ ...m, startedAt: new Date(Date.now() - 3 * 24 * 3600_000).toISOString() }));
    const next = newRun();
    setup(next);
    expect(await usersLeft(m.userIds)).toBe(ACCOUNTS);
    expect(existsSync(old)).toBe(true);
    cleanup(old);
    cleanup(next);
  }, 120_000);

  it('kayıt dosyası bozuk, yarım ya da başka kayıtları gösteriyorsa hiçbir şey silinmez', async () => {
    const dead = spawnSync(process.execPath, ['-e', '']).pid;
    // (a) yarım yazılmış JSON, (b) ilgisiz hesabın e-postası ve kimliği, (c) kayıt dosyası olmayan klasör: üçünün de sahibi kapanmış
    const half = newRun();
    setup(half, dead);
    const mh = manifest(half);
    writeFileSync(manifestFile(half), readFileSync(manifestFile(half), 'utf8').slice(0, 40));
    const foreign = newRun();
    setup(foreign, dead);
    const mf = manifest(foreign);
    const unrelated = await prisma.user.findUniqueOrThrow({ where: { email: unrelatedEmail }, select: { id: true } });
    writeFileSync(
      manifestFile(foreign),
      JSON.stringify({ ...mf, emails: [...mf.emails, unrelatedEmail], userIds: [...mf.userIds, unrelated.id] }),
    );
    const empty = newRun();
    mkdirSync(empty, { recursive: true });

    // Sonraki tur kurulurken üçüne de dokunulmaz
    const next = newRun();
    setup(next);
    expect(await usersLeft(mh.userIds)).toBe(ACCOUNTS);
    expect(await usersLeft(mf.userIds)).toBe(ACCOUNTS);
    expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);
    for (const dir of [half, foreign, empty]) expect(existsSync(dir)).toBe(true);
    // Kendi turunun temizliği de bozuk kayıt dosyasıyla silmez, hata verir (Playwright tur klasörünü yerinde bırakır)
    expect(() => cleanup(foreign)).toThrow();
    expect(() => cleanup(half)).toThrow();
    expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);
    expect(await usersLeft(mf.userIds)).toBe(ACCOUNTS);

    // İnceleme sonrası (kayıt dosyası düzeltilince) temizlenir
    writeFileSync(manifestFile(half), JSON.stringify(mh));
    writeFileSync(manifestFile(foreign), JSON.stringify(mf));
    cleanup(half);
    cleanup(foreign);
    cleanup(next);
    expect(await usersLeft([...mh.userIds, ...mf.userIds])).toBe(0);
  }, 180_000);

  it('kayıt dosyasına başka turun (biçimce geçerli) kimliği karışırsa ilk silmeden önce durur: iki turdan da bir şey silinmez', async () => {
    const a = newRun();
    const b = newRun();
    setup(a);
    setup(b);
    const ma = manifest(a);
    const mb = manifest(b);
    const unrelated = await prisma.user.findUniqueOrThrow({ where: { email: unrelatedEmail }, select: { id: true } });
    // (1) B'nin hesabı, (2) ilgisiz gerçek hesap, (3) B'nin kategorisi A'nın kayıt dosyasına karışmış: e-postalar A'nın, biçim geçerli
    for (const intruder of [
      { userIds: [...ma.userIds, mb.userIds[0]!] },
      { userIds: [...ma.userIds, unrelated.id] },
      { categoryIds: [...ma.categoryIds, mb.categoryIds[1]!] },
      { categoryIds: [...ma.categoryIds, unrelatedCategory] },
    ]) {
      writeFileSync(manifestFile(a), JSON.stringify({ ...JSON.parse(originals.get(a)!), ...intruder }));
      expect(() => cleanup(a)).toThrow();
      expect(await usersLeft(ma.userIds)).toBe(ACCOUNTS); // A'nın kendi kayıtları da silinmedi (ilk silmeden önce durdu)
      expect(await categoriesLeft(ma.categoryIds)).toBe(4);
      expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);
      expect(await categoriesLeft(mb.categoryIds)).toBe(4);
      expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);
      expect(await categoriesLeft([unrelatedCategory])).toBe(1);
      expect(existsSync(a)).toBe(true); // klasör incelenmek üzere yerinde
    }
    // Sahibi kapanmış sayılsa da (yarıda kalmış tur temizliği) karışık kayıt dosyası silinmez
    writeFileSync(
      manifestFile(a),
      JSON.stringify({ ...JSON.parse(originals.get(a)!), ownerPid: spawnSync(process.execPath, ['-e', '']).pid, userIds: [...ma.userIds, mb.userIds[0]!] }),
    );
    const next = newRun();
    setup(next);
    expect(await usersLeft([...ma.userIds, ...mb.userIds])).toBe(2 * ACCOUNTS);
    expect(existsSync(a)).toBe(true);

    // Düzeltilince her tur yalnız kendini temizler; klasörü de ancak başarılı temizlikten sonra kalkar
    writeFileSync(manifestFile(a), originals.get(a)!);
    cleanup(a);
    expect(await usersLeft(ma.userIds)).toBe(0);
    expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);
    expect(existsSync(a)).toBe(false);
    cleanup(b);
    cleanup(next);
  }, 180_000);

  it('A\'nın kökü altına başkasınca açılmış ya da taşınmış kategori: kayıt dosyasında olsun olmasın ilk silmeden önce durur', async () => {
    // Gerileme testi: aidiyet şu anki üst kategoriden çıkarılıyordu; A'nın kökü altındaki yabancı kategori (kayıtta olmasa da
    // "üstü A'nın kökü" diye) silinip temizlik sürüyordu. Silme ON DELETE SET NULL olduğu için onu kopartabilirdi de.
    const a = newRun();
    const b = newRun();
    setup(a);
    setup(b);
    const ma = manifest(a);
    const mb = manifest(b);
    const [aRoot] = ma.categoryIds;
    const [bRoot, bChild] = mb.categoryIds;
    const stranger = (
      await prisma.category.create({ data: { name: `Yabancı ${path.basename(a)}`, parentId: aRoot! }, select: { id: true } })
    ).id;
    const untouched = async (foreign: string) => {
      expect(await usersLeft(ma.userIds)).toBe(ACCOUNTS);
      expect(await categoriesLeft(ma.categoryIds)).toBe(4);
      expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);
      expect(await categoriesLeft(mb.categoryIds)).toBe(4);
      expect(await prisma.category.findUnique({ where: { id: foreign }, select: { parentId: true } })).toEqual({ parentId: aRoot });
      expect(existsSync(a)).toBe(true);
    };
    const tryBoth = async (foreign: string) => {
      for (const listed of [false, true]) {
        const m = JSON.parse(originals.get(a)!);
        writeFileSync(manifestFile(a), JSON.stringify(listed ? { ...m, categoryIds: [...m.categoryIds, foreign] } : m));
        expect(() => cleanup(a)).toThrow();
        await untouched(foreign);
      }
    };
    // (1) başka biri A'nın kökü altında açmış; (2) B'nin kategorisi A'nın köküne taşınmış
    await tryBoth(stranger);
    await prisma.category.delete({ where: { id: stranger } });
    await prisma.category.update({ where: { id: bChild! }, data: { parentId: aRoot! } });
    await tryBoth(bChild!);
    await prisma.category.update({ where: { id: bChild! }, data: { parentId: bRoot! } });

    // Meşru yarıda kalmış tur hâlâ temizlenir: kategoriler kayda yazılamadan kalmış olsa da kimlikleri turdan türetildiği için bulunur
    writeFileSync(
      manifestFile(a),
      JSON.stringify({ ...JSON.parse(originals.get(a)!), ownerPid: spawnSync(process.execPath, ['-e', '']).pid, categoryIds: [] }),
    );
    const next = newRun();
    setup(next);
    expect(await usersLeft(ma.userIds)).toBe(0);
    expect(await categoriesLeft(ma.categoryIds)).toBe(0);
    expect(existsSync(a)).toBe(false);
    expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);
    expect(await categoriesLeft(mb.categoryIds)).toBe(4);
    // Normal tur sonu
    cleanup(b);
    expect(await categoriesLeft(mb.categoryIds)).toBe(0);
    expect(existsSync(b)).toBe(false);
    cleanup(next);
  }, 180_000);

  it('temizlik yarıda kesilirse (dosya silinemedi) yeniden denenir: ikinci deneme kalanı bulur, tur klasörü ancak o zaman kalkar', async () => {
    // Gerileme testi: ilan ve işlem geçmişi kayıtları fotoğraf klasörlerinden ÖNCE siliniyordu. Dosya silme hata verince ikinci
    // deneme ilanı ve yöneticinin açtığı kategoriyi bulduran kaydı bulamıyor, "başarılı" bitip fotoğraf klasörünü ve kategoriyi
    // sahipsiz bırakıyor, tur klasörünü de siliyordu.
    const a = newRun();
    const b = newRun();
    setup(a);
    setup(b);
    const ma = manifest(a);
    const mb = manifest(b);
    const roleIn = (ids: string[], role: 'ADMIN' | 'MEMBER') =>
      prisma.user.findFirstOrThrow({ where: { id: { in: ids }, role }, select: { id: true } });
    const [ownerA, adminA, ownerB] = await Promise.all([roleIn(ma.userIds, 'MEMBER'), roleIn(ma.userIds, 'ADMIN'), roleIn(mb.userIds, 'MEMBER')]);
    // A: iki fotoğraflı ilan + yöneticinin "arayüzden" açtığı kategori (aidiyeti yalnız işlem geçmişinde); B: bir fotoğraflı ilan
    const photoDir = (id: string) => path.join(target.storageDir, 'listings', id);
    const listingWithPhoto = async (ownerId: string) => {
      const { id } = await prisma.listing.create({ data: { ownerId, title: `Temizlik denemesi ${path.basename(a)}` }, select: { id: true } });
      mkdirSync(photoDir(id), { recursive: true });
      writeFileSync(path.join(photoDir(id), 'foto-lg.webp'), 'x');
      return id;
    };
    const listingsA = [await listingWithPhoto(ownerA.id), await listingWithPhoto(ownerA.id)];
    const listingB = await listingWithPhoto(ownerB.id);
    const adminCategory = (await prisma.category.create({ data: { name: `Yönetici kategorisi ${path.basename(a)}` }, select: { id: true } })).id;
    await prisma.auditLog.create({
      data: { actorId: adminA.id, action: CATEGORY_AUDIT.CREATE, targetType: 'category', targetId: adminCategory },
    });
    // Yöneticinin "arayüzden" açtığı rol (karar #104): turla gider; yerleşik Moderatör rolü kalır
    const roleName = `Temizlik rolü ${path.basename(a)}`;
    const adminRole = (await prisma.staffRole.create({ data: { name: roleName, nameKey: roleName, permissions: ['listing.view'] }, select: { id: true } })).id;
    await prisma.auditLog.create({ data: { actorId: adminA.id, action: 'role.create', targetType: 'role', targetId: adminRole } });

    // 1. deneme: ilk fotoğraf klasörü silindikten sonra hata (Windows'un kilitlediği dosya gibi)
    expect(() => script(`cleanup "${a}"`, { UI_TEST_DATA_FAULT: 'after-first-photo-dir' })).toThrow();
    expect(existsSync(a)).toBe(true); // tur klasörü yerinde
    expect(listingsA.filter((id) => existsSync(photoDir(id)))).toHaveLength(1); // biri silindi, öbürü kaldı
    // Veritabanına hiç dokunulmadı: yeniden deneme her şeyi yeniden bulabilir
    expect(await prisma.listing.count({ where: { id: { in: listingsA } } })).toBe(2);
    expect(await usersLeft(ma.userIds)).toBe(ACCOUNTS);
    expect(await categoriesLeft([...ma.categoryIds, adminCategory])).toBe(5);
    expect(await prisma.auditLog.count({ where: { targetId: adminCategory } })).toBe(1);

    // 2. deneme: kalan klasör, ilanlar, yöneticinin kategorisi ve hesaplar temizlenir; tur klasörü ancak şimdi kalkar
    cleanup(a);
    expect(listingsA.filter((id) => existsSync(photoDir(id)))).toHaveLength(0);
    expect(await prisma.listing.count({ where: { id: { in: listingsA } } })).toBe(0);
    expect(await categoriesLeft([...ma.categoryIds, adminCategory])).toBe(0);
    expect(await prisma.auditLog.count({ where: { targetId: { in: [adminCategory, adminRole] } } })).toBe(0);
    expect(await prisma.staffRole.count({ where: { id: adminRole } })).toBe(0);
    expect(await prisma.staffRole.count({ where: { builtIn: true } })).toBe(1);
    expect(await usersLeft(ma.userIds)).toBe(0);
    expect(existsSync(a)).toBe(false);
    // B'ye dokunulmadı
    expect(existsSync(photoDir(listingB))).toBe(true);
    expect(await prisma.listing.count({ where: { id: listingB } })).toBe(1);
    expect(await usersLeft(mb.userIds)).toBe(ACCOUNTS);
    expect(await categoriesLeft(mb.categoryIds)).toBe(4);
    cleanup(b);
    expect(existsSync(photoDir(listingB))).toBe(false);
    expect(await prisma.listing.count({ where: { id: listingB } })).toBe(0);
  }, 180_000);

  it('kayıt dosyası olmayan turun klasörü tur sonunda silinmez', async () => {
    const empty = newRun();
    mkdirSync(empty, { recursive: true });
    writeFileSync(path.join(empty, 'oturum.json'), '{}');
    cleanup(empty); // hata vermez (kurulum hiç başlamadı) ama hiçbir şey silmez
    expect(existsSync(path.join(empty, 'oturum.json'))).toBe(true);
  }, 60_000);

  it('kurulumdan sonra klasörde geçici (yarım) dosya kalmaz; kayıt dosyası her an bütün JSON', async () => {
    const run = newRun();
    setup(run);
    try {
      expect(readdirSync(run).filter((f) => f.endsWith('.tmp'))).toEqual([]);
      expect(() => manifest(run)).not.toThrow();
    } finally {
      cleanup(run);
    }
  }, 120_000);

  it('"süresi geçmiş bağlantı" komutu yalnız bu turun hesabına uygulanır', async () => {
    const run = newRun();
    setup(run);
    try {
      expect(() => script(`expire-reset "${run}" "${unrelatedEmail}"`)).toThrow();
    } finally {
      cleanup(run);
    }
  }, 120_000);
});
