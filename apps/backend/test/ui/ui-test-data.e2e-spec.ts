/**
 * Arayüz testi verisinin izolasyonu (karar #72): `ui-test-data.ts` yalnız TEST veritabanına yazar ve yalnız
 * kendi turunun kimliklerini siler. Denenenler: aynı anda iki tur, yarıda kalmış tur, benzer adlı ilgisiz kayıt, başka turun
 * hesabında "süresi geçmiş bağlantı" komutu. Betik gerçek süreç olarak çalıştırılır (Playwright'ın çağırdığı gibi).
 */
import { execSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { assertTestTarget, testTarget } from '../test-target.js';

const BACKEND = fileURLToPath(new URL('../..', import.meta.url));
const target = testTarget();
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.databaseUrl }) });
const runs = mkdtempSync(path.join(tmpdir(), 'sepotto-ui-runs-'));

const newRun = () => path.join(runs, randomBytes(4).toString('hex'));
const script = (args: string) =>
  execSync(`pnpm exec tsx test/ui/ui-test-data.ts ${args}`, { cwd: BACKEND, env: process.env, stdio: 'pipe' });
const setup = (dir: string, ownerPid = process.pid) => script(`setup "${dir}" ${ownerPid}`);
const cleanup = (dir: string) => script(`cleanup "${dir}"`);
const manifest = (dir: string) =>
  JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as { userIds: string[]; categoryIds: string[]; emails: string[] };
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
    // Bir test yarıda kırılsa da açtığı turlar kalmasın: kayıt dosyası olan her turu kendi kimlikleriyle temizle
    for (const name of readdirSync(runs)) {
      try {
        cleanup(path.join(runs, name));
      } catch {
        // kurulumu hiç başlamamış tur
      }
    }
    await prisma.user.deleteMany({ where: { email: unrelatedEmail } });
    await prisma.category.deleteMany({ where: { id: unrelatedCategory } });
    await prisma.$disconnect();
    rmSync(runs, { recursive: true, force: true });
  });

  it('iki tur aynı anda: biri kurulurken ve temizlenirken öbürüne ve benzer adlı ilgisiz kayda dokunmaz', async () => {
    const a = newRun();
    const b = newRun();
    setup(a);
    setup(b); // A'nın sahibi (bu süreç) çalışıyor: B'nin kurulumu A'yı "yarıda kalmış" saymaz
    const ma = manifest(a);
    const mb = manifest(b);
    expect(ma.userIds).toHaveLength(10);
    expect(await usersLeft(ma.userIds)).toBe(10);
    expect(await usersLeft(mb.userIds)).toBe(10);

    cleanup(a);
    expect(await usersLeft(ma.userIds)).toBe(0);
    expect(await categoriesLeft(ma.categoryIds)).toBe(0);
    expect(await usersLeft(mb.userIds)).toBe(10);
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
    expect(await usersLeft(mr.userIds)).toBe(10);
    expect(await prisma.user.count({ where: { email: unrelatedEmail } })).toBe(1);

    cleanup(running);
    cleanup(next);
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
