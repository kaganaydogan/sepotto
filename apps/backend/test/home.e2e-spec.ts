/**
 * Ana Sayfa "Son eklenen ilanlar" (karar #55). Ayrı uç yok: ana sayfa İlan Ara'nın filtresiz ilk sayfasını
 * ister (`GET /listings?sort=newest&page=1`). Burada o isteğin sözü denetlenir: yeni onaylanan en başta, yayından çıkan
 * hemen yok, düzenlenip yeniden onaylanan öne çıkamaz, askıdaki sahibin ilanı yok, misafir de görür (karar #63).
 * Gerçek veritabanını kullanır; kendi kayıtlarını oluşturur ve sonunda siler. E2E dosyaları sırayla çalıştığı için
 * bu sırada başka ilan yayımlanmaz; yine de yalnız bu turun ilanlarına bakılır.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { AdminCategoryDetail, AdminListingDetail, HomeShelvesResponse, ListingSearchResponse, MyListing } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const LATEST = '/api/v1/listings?sort=newest&page=1';
const MY = '/api/v1/my/listings';
const ADMIN = '/api/v1/admin/listings';

describe('Ana Sayfa (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  let categoryId: string;
  let mainId: string;
  let photo: Buffer;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(PhotoStorage);
    photo = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#3366aa' } }).jpeg().toBuffer();

    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, role] of [
      ['yonetici', 'ADMIN'],
      ['moderator', 'MODERATOR'],
      ['satici', 'MEMBER'],
      ['uye', 'MEMBER'],
    ] as const) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: 'Kişi', role, status: 'ACTIVE' },
      });
      userId[name] = u.id;
      await login(name);
    }
    const create = async (name: string, parentId?: string) => {
      const body = { name: `E2E ${runId} ${name}`, ...(parentId && { parentId }) };
      return ((await as('yonetici').post('/api/v1/admin/categories', body).expect(201)).body as AdminCategoryDetail).id;
    };
    mainId = await create('Elektronik');
    categoryId = await create('Telefon', mainId);
  });

  afterAll(async () => {
    const owners = { owner: { email: { startsWith: `e2e-${runId}-` } } };
    const listings = await prisma.listing.findMany({ where: owners, select: { id: true } });
    const mine = { name: { startsWith: `E2E ${runId}` } };
    const categories = await prisma.category.findMany({ where: mine, select: { id: true } });
    const targets = [...listings.map((x) => x.id), ...categories.map((x) => x.id), ...Object.values(userId)];
    await prisma.auditLog.deleteMany({ where: { targetId: { in: targets } } });
    await prisma.listing.deleteMany({ where: owners });
    for (const l of listings) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
    await prisma.category.deleteMany({ where: { ...mine, parentId: { not: null } } });
    await prisma.category.deleteMany({ where: mine });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  async function login(name: string) {
    const res = await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }).expect(200);
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    sid[name] = (cookie as string).split(';')[0];
  }
  const as = (who: string) => ({
    get: (p: string) => http().get(p).set('Cookie', sid[who]),
    post: (p: string, body: object = {}) => http().post(p).set('Cookie', sid[who]).send(body),
  });

  async function decide(id: string, action: 'approve' | 'remove', reason?: string) {
    const { updatedAt: version } = (await as('moderator').get(`${ADMIN}/${id}`).expect(200)).body as AdminListingDetail;
    await as('moderator').post(`${ADMIN}/${id}/${action}`, { version, reason }).expect(200);
  }

  /** Gerçek akışla onay bekleyen ilan */
  async function pending(title: string): Promise<MyListing> {
    const body = { createKey: randomUUID(), categoryId, title, description: 'Kutusu ve faturası duruyor, çizik yok.', price: 4500, condition: 'USED', city: 'İstanbul' };
    const l = (await as('satici').post(MY, body).expect(201)).body as MyListing;
    await http()
      .post(`${MY}/${l.id}/photos`)
      .set('Cookie', sid.satici)
      .attach('photo', photo, { filename: 'foto.jpg', contentType: 'image/jpeg' })
      .expect(201);
    await as('satici').post(`${MY}/${l.id}/submit`).expect(200);
    return l;
  }
  async function published(title: string): Promise<MyListing> {
    const l = await pending(title);
    await decide(l.id, 'approve');
    return l;
  }

  /** Ana sayfanın isteği */
  const latest = async (who = 'uye') => ((await as(who).get(LATEST).expect(200)).body as ListingSearchResponse).items;
  const latestIds = async (who?: string) => (await latest(who)).map((i) => i.id);

  it('1. onay bekleyen görünmez; onaylanınca bütün rollerde en başta ve detayı açılır', async () => {
    const l = await pending('Yeni onaylanan');
    for (const who of ['uye', 'satici', 'moderator', 'yonetici']) expect(await latestIds(who)).not.toContain(l.id);
    await decide(l.id, 'approve');
    for (const who of ['uye', 'satici', 'moderator', 'yonetici']) expect((await latestIds(who))[0]).toBe(l.id);
    const [card] = await latest();
    await as('uye').get(`/api/v1/listings/${card.number}`).expect(200);
  });

  it('1. en yeniden eskiye sıralanır; kartta satıcı bilgisi yok', async () => {
    const a = await published('Önce onaylanan');
    const b = await published('Sonra onaylanan');
    const items = await latest();
    expect(items.slice(0, 2).map((i) => i.id)).toEqual([b.id, a.id]);
    expect(items.length).toBeLessThanOrEqual(24);
    expect(JSON.stringify(items)).not.toContain(userId.satici);
    expect(JSON.stringify(items)).not.toContain(testEmail('satici'));
  });

  it('1. pasife alınıp yeniden onaylanan eski ilan öne çıkamaz (karar #43)', async () => {
    const old = await published('Eski ilan');
    const recent = await published('Yeni ilan');
    await as('satici').post(`${MY}/${old.id}/deactivate`).expect(200);
    expect(await latestIds()).not.toContain(old.id);
    await as('satici').post(`${MY}/${old.id}/submit`).expect(200);
    await decide(old.id, 'approve');
    expect((await latestIds()).slice(0, 2)).toEqual([recent.id, old.id]);
  });

  it('3. kaldırılan ilan hemen çıkar; sahibi ve moderatör de ana sayfada görmez', async () => {
    const l = await published('Kaldırılacak');
    expect((await latestIds())[0]).toBe(l.id);
    await decide(l.id, 'remove', 'Yasaklı ürün satılamaz.');
    for (const who of ['uye', 'satici', 'moderator']) expect(await latestIds(who)).not.toContain(l.id);
  });

  it('askıya alınan üyenin ilanı çıkar, etkinleşince geri gelir (karar #23)', async () => {
    const l = await published('Askıdaki satıcının ilanı');
    await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200); // karar #93: hassas işlem
    await as('yonetici').post(`/api/v1/admin/users/${userId.satici}/suspend`, { reason: 'Kurallara aykırı davranış' }).expect(200);
    expect(await latestIds()).not.toContain(l.id);
    await as('yonetici').post(`/api/v1/admin/users/${userId.satici}/activate`).expect(200);
    expect((await latestIds())[0]).toBe(l.id);
  });

  it('misafir de aynı listeyi görür; kendi ilanı işareti hiç yoktur (karar #63)', async () => {
    const guest = (await http().get(LATEST).expect(200)).body.items as { id: string; isOwn: boolean }[];
    expect(guest.length).toBeGreaterThan(0);
    expect(guest.map((i) => i.id)).toEqual(await latestIds());
    expect(guest.some((i) => i.isOwn)).toBe(false);
  });

  describe('kategori rafları: GET /listings/home (karar #67)', () => {
    const HOME = '/api/v1/listings/home';
    const home = async (who = 'uye') => (await as(who).get(HOME).expect(200)).body as HomeShelvesResponse;
    // Askı testi satıcının oturumunu kapatmıştı
    beforeAll(() => login('satici'));
    const shelf = (r: HomeShelvesResponse) => r.shelves.find((s) => s.categoryId === mainId);

    it('ana kategorinin en yeni 5 ilanı ve sayıları; onay bekleyen, kaldırılan ve pasife alınan yok', async () => {
      const waiting = await pending('Rafta bekleyen');
      const removed = await published('Raftan kaldırılan');
      await decide(removed.id, 'remove', 'Yasaklı ürün satılamaz.');
      const inactive = await published('Raftan pasife alınan');
      await as('satici').post(`${MY}/${inactive.id}/deactivate`).expect(200);
      const made: string[] = [];
      for (let i = 0; i < 6; i++) made.unshift((await published(`Raf ilanı ${i}`)).id);

      const r = await home();
      const s = shelf(r)!;
      expect(s.items.map((i) => i.id)).toEqual(made.slice(0, 5));
      const visible = await prisma.listing.count({ where: { categoryId, status: 'PUBLISHED', owner: { status: 'ACTIVE' } } });
      expect(s.total).toBe(visible);
      expect(r.counts[mainId]).toBe(visible);
      expect(r.counts[categoryId]).toBe(visible);
      const all = JSON.stringify(r);
      for (const l of [waiting, removed, inactive]) expect(all).not.toContain(l.id);
      // Satıcı bilgisi yok
      expect(all).not.toContain(userId.satici);
      expect(all).not.toContain(testEmail('satici'));

      // Kategori görseli (üst menünün paneli, karar #76): en yeni fotoğraflı ilanın kapağı
      expect(r.covers[categoryId]).toBe(s.items[0].coverThumbUrl);
      // Rafın 5 ilanından bağımsız: bir alt kategorinin tek ilanı raf dışında kalsa da kapağı gelir
      const other = await prisma.category.create({ data: { name: `E2E ${runId} Tablet`, parentId: mainId } });
      const oldest = made[5];
      await prisma.listing.update({ where: { id: oldest }, data: { categoryId: other.id } });
      const cover = await prisma.listingPhoto.findFirstOrThrow({ where: { listingId: oldest }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] });
      const r2 = await home();
      expect(shelf(r2)!.items.map((i) => i.id)).not.toContain(oldest);
      expect(r2.covers[other.id]).toContain(cover.id);
      // Görünmeyen ilanın (onay bekleyen, kaldırılan, pasif) fotoğrafı kapak olmaz
      const hidden = await prisma.listingPhoto.findMany({ where: { listingId: { in: [waiting.id, removed.id, inactive.id] } }, select: { id: true } });
      for (const p of hidden) expect(JSON.stringify(r2.covers)).not.toContain(p.id);
      await prisma.listing.update({ where: { id: oldest }, data: { categoryId } });
      await prisma.category.delete({ where: { id: other.id } });
    });

    it('misafir de görür; "Sizin ilanınız" yalnız sahibinde; ara sunucular saklamaz', async () => {
      const guest = await http().get(HOME).expect(200);
      expect(guest.headers['cache-control']).toBe('private, no-cache');
      expect(shelf(guest.body as HomeShelvesResponse)!.items.some((i) => i.isOwn)).toBe(false);
      expect(shelf(await home('satici'))!.items.every((i) => i.isOwn)).toBe(true);
    });

    it('sahibi askıdaysa ya da kategori pasifse raf ve sayılar çıkmaz', async () => {
      await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200); // karar #93: hassas işlem
      await as('yonetici').post(`/api/v1/admin/users/${userId.satici}/suspend`, { reason: 'Kurallara aykırı davranış' }).expect(200);
      let r = await home();
      expect(shelf(r)).toBeUndefined();
      expect(r.counts[mainId]).toBeUndefined();
      await as('yonetici').post(`/api/v1/admin/users/${userId.satici}/activate`).expect(200);
      expect(shelf(await home())).toBeDefined();

      await prisma.category.update({ where: { id: categoryId }, data: { isActive: false } });
      r = await home();
      expect(shelf(r)).toBeUndefined();
      expect(r.counts[categoryId]).toBeUndefined();
      await prisma.category.update({ where: { id: categoryId }, data: { isActive: true } });
    });
  });
});
