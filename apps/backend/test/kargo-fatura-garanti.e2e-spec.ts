/**
 * Karar #81 · İlan Detay alt bölümü, 1. adım: ilanda kargo (kim öder + ücret), fatura ve garanti.
 * Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini ve ilanlarını oluşturur, sonunda hepsini siler.
 *
 * Kontrol listesi:
 *   1. Taslakta varsayılan "Ücretsiz kargo", fatura ve garanti boş; geçersiz değer alan adıyla reddedilir.
 *   2. Satıcı öderse ücret saklanmaz; alıcı öderse onaya gönderirken ücret zorunlu.
 *   3. Yayındaki ilanda kargo değişirse yeniden onaya gider; moderatör eski ve yeni tutarı ve alanları görür.
 *   4. Veritabanı kısıtı uygulama dışından gelen tutarsız kargo kaydını da reddeder.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { type AdminCategoryDetail, type AdminListingDetail, type ListingDetail, type MyListing } from '@sepotto/shared';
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
const cat = (name: string) => `E2E ${runId} ${name}`;
const word = (name: string) => `x${runId}${name}`;
const PASSWORD = 'Dogru1234';
const MY = '/api/v1/my/listings';
const ADMIN = '/api/v1/admin/listings';
const CATEGORIES = '/api/v1/admin/categories';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const jpeg = () => sharp({ create: { width: 640, height: 480, channels: 3, background: '#2a7a6a' } }).jpeg().toBuffer();

/** Onaya gönderilebilir ilanın içeriği; testler yalnız değişeni yazar */
const CONTENT = {
  description: 'Kutusu ve faturası duruyor, ekranında çizik yok.',
  price: 4500,
  condition: 'USED',
  city: 'İzmir',
  brand: 'Apple',
};

describe('Karar #81 · Kargo, fatura, garanti (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', phone: '', laptop: '' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(PhotoStorage);

    const passwordHash = await hashPassword(PASSWORD);
    const accounts = [
      ['yonetici', 'ADMIN'],
      ['moderator', 'MODERATOR'],
      ['satici', 'MEMBER'],
      ['baska', 'MEMBER'],
    ] as const;
    for (const [name, role] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }
    const create = async (name: string, parentId?: string) =>
      ((await as('yonetici').post(CATEGORIES, { name: cat(name), ...(parentId && { parentId }) }).expect(201))
        .body as AdminCategoryDetail).id;
    category.main = await create('Elektronik');
    category.phone = await create('Telefon', category.main);
    category.laptop = await create('Bilgisayar', category.main);
  });

  afterAll(async () => {
    // Yalnız bu testin oluşturduğu kimlikler silinir (önekle arama başka verilere dokunabilir)
    const userIds = Object.values(userId);
    const categoryIds = [category.phone, category.laptop, category.main].filter(Boolean);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    const listingIds = listings.map((l) => l.id);
    await prisma.auditLog.deleteMany({ where: { targetId: { in: [...listingIds, ...userIds, ...categoryIds] } } });
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    for (const id of listingIds) await rm(path.join(storage.root, 'listings', id), { recursive: true, force: true });
    await prisma.category.deleteMany({ where: { id: { in: [category.phone, category.laptop].filter(Boolean) } } });
    await prisma.category.deleteMany({ where: { id: category.main } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (p: string) => http().get(p).set('Cookie', `sid=${sid[who]}`),
    post: (p: string, body: object = {}) => http().post(p).set('Cookie', `sid=${sid[who]}`).send(body),
    patch: (p: string, body: object = {}) => http().patch(p).set('Cookie', `sid=${sid[who]}`).send(body),
    upload: (p: string, file: Buffer) =>
      http().post(p).set('Cookie', `sid=${sid[who]}`).attach('photo', file, { filename: 'foto.jpg', contentType: 'image/jpeg' }),
  });
  const me = as('satici');
  /** İlanın sunucudaki içerik sürümü (art arda taslak kayıtları için; karar #73) */
  const contentVersion = async (id: string) => ((await me.get(`${MY}/${id}`).expect(200)).body as MyListing).contentVersion;
  const mod = as('moderator');

  const mine = async (id: string) => (await me.get(`${MY}/${id}`).expect(200)).body as MyListing;
  const review = async (id: string) => (await mod.get(`${ADMIN}/${id}`).expect(200)).body as AdminListingDetail;
  /** Gerçek akışla ilan: taslak → fotoğraf → onaya gönder → (onay) */
  async function listing(
    title: string,
    to: 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED',
    body: Record<string, unknown> = {},
  ): Promise<MyListing> {
    const l = (await me.post(MY, { createKey: randomUUID(), categoryId: category.phone, title, ...CONTENT, ...body }).expect(201))
      .body as MyListing;
    if (to === 'DRAFT') return l;
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(201);
    await me.post(`${MY}/${l.id}/submit`).expect(200);
    if (to === 'PUBLISHED') await mod.post(`${ADMIN}/${l.id}/approve`, { version: (await review(l.id)).updatedAt }).expect(200);
    return mine(l.id);
  }

  /** Yayındaki ilanın düzenleme gövdesi: ilanın şimdiki hâli + değişenler */
  const editBody = (l: MyListing, changes: Record<string, unknown>) => ({
    categoryId: category.phone,
    title: l.title,
    ...CONTENT,
    shippingPayer: l.shippingPayer,
    shippingFee: l.shippingFee,
    hasInvoice: l.hasInvoice,
    warranty: l.warranty,
    ...changes,
    version: l.updatedAt,
    photoOrder: l.photos.map((p) => p.id),
    editSession: randomUUID(),
  });

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. taslakta varsayılan ücretsiz kargo, fatura ve garanti boş; seçilenler kaydedilir ve okunur', async () => {
    const plain = await listing(`${word('varsayilan')} telefon`, 'DRAFT');
    expect(plain).toMatchObject({ shippingPayer: 'SELLER', shippingFee: null, hasInvoice: null, warranty: null });

    const l = await listing(`${word('secili')} telefon`, 'DRAFT', {
      shippingPayer: 'BUYER',
      shippingFee: 149.9,
      hasInvoice: true,
      warranty: 'ACTIVE',
    });
    expect(l).toMatchObject({ shippingPayer: 'BUYER', shippingFee: 149.9, hasInvoice: true, warranty: 'ACTIVE' });
    // Taslak kaydı da yazar (formun kendiliğinden kaydı)
    const saved = (
      await me
        .patch(`${MY}/${l.id}`, {
          categoryId: category.phone,
          title: l.title,
          ...CONTENT,
          shippingPayer: 'BUYER',
          shippingFee: 75,
          hasInvoice: false,
          warranty: 'EXPIRED',
          contentVersion: l.contentVersion,
        })
        .expect(200)
    ).body as MyListing;
    expect(saved).toMatchObject({ shippingFee: 75, hasInvoice: false, warranty: 'EXPIRED' });
  });

  it('1. geçersiz kargo, fatura ve garanti değerleri alan adıyla reddedilir', async () => {
    const bad = async (body: object, field: string) => {
      const res = await me.post(MY, { createKey: randomUUID(), ...body }).expect(400);
      expect(Object.keys(res.body.fieldErrors)).toContain(field);
    };
    await bad({ shippingPayer: 'POST' }, 'shippingPayer');
    await bad({ shippingPayer: 'BUYER', shippingFee: 0 }, 'shippingFee');
    await bad({ shippingPayer: 'BUYER', shippingFee: 2000.01 }, 'shippingFee');
    await bad({ shippingPayer: 'BUYER', shippingFee: 10.555 }, 'shippingFee');
    await bad({ shippingPayer: 'BUYER', shippingFee: '50' }, 'shippingFee');
    await bad({ hasInvoice: 'var' }, 'hasInvoice');
    await bad({ warranty: 'LIFETIME' }, 'warranty');
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. satıcı öderse yazılan ücret saklanmaz; alıcı öderse onaya gönderirken ücret zorunlu', async () => {
    const free = await listing(`${word('ucretsizkargo')} telefon`, 'DRAFT', { shippingPayer: 'SELLER', shippingFee: 90 });
    expect(free.shippingFee).toBeNull();
    const row = await prisma.listing.findUniqueOrThrow({ where: { id: free.id }, select: { shippingFee: true } });
    expect(row.shippingFee).toBeNull();

    const l = await listing(`${word('alicioder')} telefon`, 'DRAFT', { shippingPayer: 'BUYER', shippingFee: null });
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(201);
    const res = await me.post(`${MY}/${l.id}/submit`).expect(400);
    expect(res.body).toMatchObject({ code: 'LISTING_INCOMPLETE', fieldErrors: { shippingFee: ['Kargo ücretini girin'] } });
    expect((await mine(l.id)).status).toBe('DRAFT');

    await me
      .patch(`${MY}/${l.id}`, { categoryId: category.phone, title: l.title, ...CONTENT, shippingPayer: 'BUYER', shippingFee: 120, contentVersion: l.contentVersion })
      .expect(200);
    expect((await me.post(`${MY}/${l.id}/submit`).expect(200)).body).toMatchObject({ status: 'PENDING_REVIEW', shippingFee: 120 });
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. yayındaki ilanda kargo ücreti değişirse yeniden onaya gider; moderatör eski ve yeni tutarı görür', async () => {
    const l = await listing(`${word('kargoduzenle')} telefon`, 'PUBLISHED', { shippingPayer: 'BUYER', shippingFee: 120 });
    expect(l.status).toBe('PUBLISHED');
    const saved = (await me.post(`${MY}/${l.id}/edit`, editBody(l, { shippingFee: 900 })).expect(200)).body as MyListing;
    expect(saved).toMatchObject({ status: 'PENDING_REVIEW', shippingPayer: 'BUYER', shippingFee: 900 });
    const detail = await review(l.id);
    expect(detail.history[0].reason).toBe('Kargo (Kargo 120 TL (alıcı öder) → Kargo 900 TL (alıcı öder))');
    expect(detail).toMatchObject({ shippingPayer: 'BUYER', shippingFee: 900, hasInvoice: null, warranty: null });
  });

  it('3. fatura ve garanti de değişiklik sayılır; yalnız alıcı öderken ücret değişmesi yoksa değişiklik yok', async () => {
    const l = await listing(`${word('faturaduzenle')} telefon`, 'PUBLISHED', { hasInvoice: false });
    // Satıcı öderken gönderilen ücret atılır: değişiklik sayılmaz
    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l, { shippingFee: 50 })).expect(400)).body.code).toBe('NO_CHANGES');
    await me.post(`${MY}/${l.id}/edit`, editBody(l, { hasInvoice: true, warranty: 'ACTIVE' })).expect(200);
    const detail = await review(l.id);
    expect(detail.history[0].reason).toBe('Fatura, Garanti');
    expect(detail).toMatchObject({ hasInvoice: true, warranty: 'ACTIVE', shippingPayer: 'SELLER', shippingFee: null });
  });

  it('3. yayındaki ilanı "alıcı öder"e çevirip ücret yazmamak kabul edilmez (ilan yayında kalır)', async () => {
    const l = await listing(`${word('ucretsiz')} telefon`, 'PUBLISHED');
    const res = await me.post(`${MY}/${l.id}/edit`, editBody(l, { shippingPayer: 'BUYER', shippingFee: null })).expect(400);
    expect(res.body).toMatchObject({ code: 'LISTING_INCOMPLETE', fieldErrors: { shippingFee: ['Kargo ücretini girin'] } });
    expect((await mine(l.id)).status).toBe('PUBLISHED');
  });

  it('3. ilan sayfası kargo, fatura, garantiyi gösterir; taksit sınırı alt ve ana kategorinin düşüğü (yoksa 12)', async () => {
    const l = await listing(`${word('sayfa')} telefon`, 'PUBLISHED', { shippingPayer: 'BUYER', shippingFee: 75, hasInvoice: true, warranty: 'EXPIRED' });
    const detail = async () => (await http().get(`/api/v1/listings/${l.number}`).expect(200)).body as ListingDetail;
    expect(await detail()).toMatchObject({ shippingPayer: 'BUYER', shippingFee: 75, hasInvoice: true, warranty: 'EXPIRED', maxInstallments: 12 });
    const limits = async (phone: number | null, main: number | null) => {
      await prisma.category.update({ where: { id: category.phone }, data: { maxInstallments: phone } });
      await prisma.category.update({ where: { id: category.main }, data: { maxInstallments: main } });
      return (await detail()).maxInstallments;
    };
    try {
      expect(await limits(0, null)).toBe(0); // yasaklı alt kategori
      expect(await limits(null, 6)).toBe(6); // ana kategoriden
      expect(await limits(9, 4)).toBe(4); // düşük olan
      expect(await limits(9, null)).toBe(9);
    } finally {
      await limits(null, null);
    }
  });

  it('3. veritabanı kısıtı: kategori taksit sınırı 0–12 dışında yazılamaz', async () => {
    for (const bad of [-1, 13]) {
      await expect(prisma.category.update({ where: { id: category.phone }, data: { maxInstallments: bad } })).rejects.toThrow(/Category_max_installments/);
    }
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. veritabanı kısıtı: satıcı öderken ücret ya da sınır dışı ücret yazılamaz (uygulama dışından da)', async () => {
    const l = await listing(`${word('kisit')} telefon`, 'DRAFT');
    await expect(prisma.listing.update({ where: { id: l.id }, data: { shippingPayer: 'SELLER', shippingFee: 50 } })).rejects.toThrow();
    await expect(prisma.listing.update({ where: { id: l.id }, data: { shippingPayer: 'BUYER', shippingFee: 2500 } })).rejects.toThrow();
    await expect(prisma.listing.update({ where: { id: l.id }, data: { shippingPayer: 'BUYER', shippingFee: 0 } })).rejects.toThrow();
    await prisma.listing.update({ where: { id: l.id }, data: { shippingPayer: 'BUYER', shippingFee: 2000 } });
    await prisma.listing.update({ where: { id: l.id }, data: { shippingPayer: 'BUYER', shippingFee: null } });
  });
});
