/**
 * Ürün bilgisi (karar #69): ürün durumu, marka, şehir, stok; yalnız TL; kapatılan kategorideki ilan.
 * Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini ve ilanlarını oluşturur, sonunda hepsini siler.
 * Her test aramasını bu tura özel bir kelimeyle (`word(...)`) daraltır; genel sayılara bakılmaz.
 *
 * Kontrol listesi:
 *   1. Onaya gönderilen ilanda ürün durumu ve şehir zorunlu; şehir listeden, fiyat yalnız TL ve en az 1 TL.
 *   2. Stok yeniden onaya düşürmez ve ilanın sürümünü değiştirmez; stoğu biten ilan listelerden çıkar, sayfası açılır.
 *   3. Kapatılan kategorideki ilan herkese kapanır (fotoğrafı dahil), kategori açılınca geri gelir; onaylanamaz.
 *   4. Arama süzgeçleri (durum, şehir, marka), marka seçenekleri ve seçenek sayıları (karar #71) sunucuda doğru hesaplanır.
 *   5. Fiyat yardımcısı (İlan Ver): yalnız başka satıcıların listelenen ilanları; en az 5 ilan; durum yetmezse kategori.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  PRICE_BUCKET_EDGES,
  PRICE_HINT_MIN_LISTINGS,
  type PriceHintResponse,
  type AdminCategoryDetail,
  type AdminListingDetail,
  type HomeShelvesResponse,
  type ListingDetail,
  type ListingSearchResponse,
  type MyListing,
  type MyListingListResponse,
} from '@sepotto/shared';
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
const LISTINGS = '/api/v1/listings';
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

describe('Ürün bilgisi (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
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
      await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
      });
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
    const owners = { owner: { email: { startsWith: `e2e-${runId}-` } } };
    const listings = await prisma.listing.findMany({ where: owners, select: { id: true } });
    const users = await prisma.user.findMany({ where: { email: { startsWith: `e2e-${runId}-` } }, select: { id: true } });
    const mine = { name: { startsWith: `E2E ${runId}` } };
    const created = await prisma.category.findMany({ where: mine, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: [...listings, ...users, ...created].map((x) => x.id) } } });
    await prisma.listing.deleteMany({ where: owners });
    for (const l of listings) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
    await prisma.category.deleteMany({ where: { ...mine, parentId: { not: null } } });
    await prisma.category.deleteMany({ where: mine });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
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
  /** Arama (seçenek sayılarıyla, İlan Ara'nın istediği gibi); `who` verilmezse misafir olarak */
  const search = async (params: Record<string, string | number> = {}, who?: string) => {
    const qs = new URLSearchParams(Object.entries({ facets: '1', ...params }).map(([k, v]) => [k, String(v)]));
    const url = `${LISTINGS}?${qs}`;
    return (await (who ? as(who).get(url) : http().get(url)).expect(200)).body as ListingSearchResponse;
  };
  const titles = (res: ListingSearchResponse) => res.items.map((i) => i.title);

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

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. onaya gönderirken ürün durumu ve şehir zorunlu; taslakta boş kalabilir', async () => {
    const l = await listing(`${word('zorunlu')} telefon`, 'DRAFT', { condition: null, city: null, brand: null });
    expect(l).toMatchObject({ condition: null, city: null, brand: null, stock: 1, currency: 'TRY' });
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(201);
    const res = await me.post(`${MY}/${l.id}/submit`).expect(400);
    expect(res.body.fieldErrors).toMatchObject({ condition: ['Ürün durumunu seçin'], city: ['Şehir seçin'] });

    // Stok 0 olan taslak da satışa çıkamaz
    await me.patch(`${MY}/${l.id}`, { categoryId: category.phone, title: l.title, ...CONTENT, stock: 0, contentVersion: await contentVersion(l.id) }).expect(200);
    expect((await me.post(`${MY}/${l.id}/submit`).expect(400)).body.fieldErrors.stock).toBeDefined();

    await me.patch(`${MY}/${l.id}`, { categoryId: category.phone, title: l.title, ...CONTENT, stock: 3, contentVersion: await contentVersion(l.id) }).expect(200);
    expect((await me.post(`${MY}/${l.id}/submit`).expect(200)).body).toMatchObject({ status: 'PENDING_REVIEW', stock: 3 });
  });

  it('1. şehir listeden, fiyat yalnız TL ve en az 1 TL; marka biçimi sunucuda da denetlenir', async () => {
    const bad = async (body: object, field: string) => {
      const res = await me.post(MY, { createKey: randomUUID(), ...body }).expect(400);
      expect(Object.keys(res.body.fieldErrors)).toContain(field);
    };
    await bad({ city: 'Istanbul' }, 'city');
    await bad({ city: 'Gotham' }, 'city');
    await bad({ currency: 'USD' }, 'currency');
    await bad({ price: -1 }, 'price');
    await bad({ condition: 'BROKEN' }, 'condition');
    await bad({ brand: '<b>Apple</b>' }, 'brand');
    await bad({ brand: 'x'.repeat(41) }, 'brand');
    await bad({ stock: 1000 }, 'stock');
    await bad({ stock: -1 }, 'stock');
    await bad({ stock: 2.5 }, 'stock');

    // Marka sadeleşir; süzgeç anahtarı Türkçe küçük harftir ("İ" → "i"), arama metnine de girer
    const l = await listing(`${word('marka')} kılıf`, 'DRAFT', { brand: '  İKEA   Home ' });
    expect(l.brand).toBe('İKEA Home');
    const row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, select: { brandKey: true, searchText: true } });
    expect(row.brandKey).toBe('ikea home');
    expect(row.searchText).toContain('ikea home');
  });

  it('1. Karar #69 öncesinin "Ücretsiz" (0) taslağı kaydedilebilir; en az 1 TL yalnız onaya gönderirken aranır', async () => {
    const l = await listing(`${word('ucretsiz')} kitap`, 'DRAFT', { price: 0 });
    expect(l.price).toBe(0);
    await me.patch(`${MY}/${l.id}`, { categoryId: category.phone, title: `${l.title} (yeni)`, ...CONTENT, price: 0, contentVersion: l.contentVersion }).expect(200);
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(201);
    const res = await me.post(`${MY}/${l.id}/submit`).expect(400);
    expect(res.body.fieldErrors.price).toEqual(['Fiyat en az 1 TL olmalı']);
  });

  it('1. kayıtlı taslak formdan geçmeden (İlanlarım) gönderilse de şehir listeden, fiyat TL olmalı; durum ve geçmiş değişmez', async () => {
    const l = await listing(`${word('eskitaslak')} telefon`, 'DRAFT');
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(201);
    const history = () => prisma.listingStatusHistory.count({ where: { listingId: l.id } });
    const before = await history();

    // Karar #69 öncesinin dövizli taslağını taklit et (uygulama artık yazamaz)
    await prisma.listing.update({ where: { id: l.id }, data: { currency: 'USD' } });
    let res = await me.post(`${MY}/${l.id}/submit`).expect(400);
    expect(res.body).toMatchObject({ code: 'LISTING_INCOMPLETE', fieldErrors: { price: ['Fiyatı TL olarak yeniden girin'] } });

    // Liste dışı şehir (eski ya da elle bozulmuş kayıt)
    await prisma.listing.update({ where: { id: l.id }, data: { currency: 'TRY', city: 'Atlantis' } });
    res = await me.post(`${MY}/${l.id}/submit`).expect(400);
    expect(res.body).toMatchObject({ code: 'LISTING_INCOMPLETE', fieldErrors: { city: ['Şehri listeden seçin'] } });

    // Reddedilen gönderimler hiçbir şey yazmaz
    expect((await mine(l.id)).status).toBe('DRAFT');
    expect(await history()).toBe(before);

    // Geçerli TL kaydı geçer
    await prisma.listing.update({ where: { id: l.id }, data: { city: 'Ankara' } });
    expect((await me.post(`${MY}/${l.id}/submit`).expect(200)).body).toMatchObject({ status: 'PENDING_REVIEW', currency: 'TRY' });
  });

  it('1. Karar #69 öncesinin dolar ilanı (artık verilemez) TL listelerine ve fiyat sıralamasına karışmaz; ilan sayfası açılır', async () => {
    const w = word('doviz');
    const tl = await listing(`${w} TL`, 'PUBLISHED', { price: 5000 });
    const usd = await listing(`${w} dolar`, 'PUBLISHED', { price: 4500 });
    // Eski kaydı taklit et: fiyatı dolar (uygulama artık bunu yazamaz)
    await prisma.listing.update({ where: { id: usd.id }, data: { currency: 'USD' } });
    for (const sort of ['newest', 'price_asc', 'price_desc']) {
      expect(titles(await search({ q: w, sort }))).toEqual([tl.title]);
    }
    expect((await http().get(`${LISTINGS}/${usd.number}`).expect(200)).body).toMatchObject({ currency: 'USD', price: 4500 });
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. stok değişince yayındaki ilan yeniden onaya düşmez, sürümü değişmez; moderatörün kararı geçerli kalır', async () => {
    const l = await listing(`${word('stok')} kulaklık`, 'PUBLISHED');
    const before = await mine(l.id);

    const after = (await me.patch(`${MY}/${l.id}/stock`, { stock: 7 }).expect(200)).body as MyListing;
    expect(after).toMatchObject({ status: 'PUBLISHED', stock: 7, updatedAt: before.updatedAt });
    // Durum geçmişine yeni satır yazılmaz (stok içerik değildir)
    expect(await prisma.listingStatusHistory.count({ where: { listingId: l.id } })).toBe(3); // taslak, gönder, onay

    // Onay bekleyen ilanın stoğu değişse de moderatörün açık ekranındaki sürümle karar verilebilir
    const pending = await listing(`${word('stok')} bekleyen`, 'PENDING_REVIEW');
    const { updatedAt: version } = await review(pending.id);
    await me.patch(`${MY}/${pending.id}/stock`, { stock: 2 }).expect(200);
    await mod.post(`${ADMIN}/${pending.id}/approve`, { version }).expect(200);
    expect((await review(pending.id)).stock).toBe(2);
  });

  it('2. yayındaki ilanın düzenlemesi stoğu değiştirmez; yeni bilgiler "neler değişti"ye yazılır', async () => {
    const l = await listing(`${word('duzenle')} telefon`, 'PUBLISHED', { stock: 4 });
    const body = {
      categoryId: category.phone,
      title: l.title,
      ...CONTENT,
      condition: 'NEW',
      city: 'Ankara',
      brand: 'Samsung',
      stock: 99, // şemada yok: atılır
      version: l.updatedAt,
      photoOrder: l.photos.map((p) => p.id),
      editSession: randomUUID(),
    };
    const saved = (await me.post(`${MY}/${l.id}/edit`, body).expect(200)).body as MyListing;
    expect(saved).toMatchObject({ status: 'PENDING_REVIEW', stock: 4, condition: 'NEW', city: 'Ankara', brand: 'Samsung' });
    const last = (await review(l.id)).history[0];
    expect(last.reason).toBe('Ürün durumu, Marka, Şehir');
  });

  it('2. taslak kaydı stok göndermezse stoğa dokunmaz: açık form İlanlarım\'dan değiştirilen stoğu ezmez', async () => {
    const l = await listing(`${word('ezme')} telefon`, 'DRAFT', { stock: 3 });
    // Başka sekmede İlanlarım'dan "tükendi" yapıldı
    await me.patch(`${MY}/${l.id}/stock`, { stock: 0 }).expect(200);
    // Açık formun kendiliğinden kaydı: içerik değişti, stok gönderilmedi → 0 kalır (eskiden varsayılan 1 yazılırdı)
    const content = { categoryId: category.phone, title: l.title, ...CONTENT, description: `${CONTENT.description} Şarj aleti de var.` };
    // Stok değişikliği içerik sürümünü değiştirmez: formun açılıştaki sürümüyle kayıt geçer
    const first = (await me.patch(`${MY}/${l.id}`, { ...content, contentVersion: l.contentVersion }).expect(200)).body as MyListing;
    expect(first).toMatchObject({ stock: 0, description: content.description });
    // Kullanıcı stoğu formda değiştirdiyse gönderilir ve yazılır
    expect((await me.patch(`${MY}/${l.id}`, { ...content, stock: 5, contentVersion: first.contentVersion }).expect(200)).body).toMatchObject({ stock: 5 });
    // Stok yine sınırlar içinde olmalı
    await me.patch(`${MY}/${l.id}`, { ...content, stock: 1000, contentVersion: first.contentVersion + 1 }).expect(400);
  });

  it('2. stoğu biten ilan arama, ana sayfa ve benzer ilanlardan çıkar; ilan sayfası açılır ("Tükendi")', async () => {
    const w = word('tukendi');
    const l = await listing(`${w} saat`, 'PUBLISHED');
    const neighbour = await listing(`${w} komşu`, 'PUBLISHED');
    const inHome = async () =>
      ((await http().get(`${LISTINGS}/home`).expect(200)).body as HomeShelvesResponse).shelves
        .flatMap((s) => s.items)
        .some((i) => i.id === l.id);
    const similarIds = async () =>
      ((await http().get(`${LISTINGS}/${neighbour.number}`).expect(200)).body as ListingDetail).similar.map((s) => s.id);

    expect(titles(await search({ q: w }))).toContain(l.title);
    expect(await inHome()).toBe(true);
    expect(await similarIds()).toContain(l.id);

    await me.patch(`${MY}/${l.id}/stock`, { stock: 0 }).expect(200);
    expect(titles(await search({ q: w }))).toEqual([neighbour.title]);
    expect(await inHome()).toBe(false);
    expect(await similarIds()).not.toContain(l.id);
    const page = (await http().get(`${LISTINGS}/${l.number}`).expect(200)).body as ListingDetail;
    expect(page.stock).toBe(0);
    // Fotoğrafı da açık kalır (ilan herkese açık, yalnız satılamıyor)
    await http().get(page.photos[0].thumbUrl).expect(200);

    await me.patch(`${MY}/${l.id}/stock`, { stock: 1 }).expect(200);
    expect(titles(await search({ q: w }))).toContain(l.title);
  });

  it('2. stok ucu: başkasının ilanı 404, oturumsuz 401, fazla alan 400, kapanmış ilan 409; veritabanı sınırı', async () => {
    const l = await listing(`${word('stokguv')} telefon`, 'PUBLISHED', { stock: 5 });
    await as('baska').patch(`${MY}/${l.id}/stock`, { stock: 0 }).expect(404);
    await http().patch(`${MY}/${l.id}/stock`).send({ stock: 0 }).expect(401);
    await me.patch(`${MY}/${randomUUID()}/stock`, { stock: 1 }).expect(404);
    await me.patch(`${MY}/abc/stock`, { stock: 1 }).expect(400);
    // Yalnız stok yazılır: fiyat, durum veya sahip bu yoldan değiştirilemez (z.strictObject)
    const extra = await me.patch(`${MY}/${l.id}/stock`, { stock: 1, price: 1, status: 'DRAFT' }).expect(400);
    expect(extra.body.code).toBe('VALIDATION_ERROR');
    for (const stock of [-1, 1000, 1.5, '3', null]) await me.patch(`${MY}/${l.id}/stock`, { stock }).expect(400);
    expect((await mine(l.id)).stock).toBe(5);

    // Tamamlanan ilanın stoğu değişmez (bir daha satışa çıkmaz)
    await me.post(`${MY}/${l.id}/complete`).expect(200);
    await me.patch(`${MY}/${l.id}/stock`, { stock: 3 }).expect(409);

    // Uygulamayı atlayan bir yazma bile stoğu eksiye düşüremez (CHECK kısıtı, sipariş için güvence)
    await expect(prisma.$executeRaw`UPDATE "Listing" SET "stock" = -1 WHERE "id" = ${l.id}::uuid`).rejects.toThrow();
    await expect(prisma.$executeRaw`UPDATE "Listing" SET "stock" = 1000 WHERE "id" = ${l.id}::uuid`).rejects.toThrow();
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. pasife alma penceresinin sayısı yalnız şu an görünen ilanlar: sahibi askıdaki ilan sayılmaz', async () => {
    const temp = ((await as('yonetici').post(CATEGORIES, { name: cat('Sayım'), parentId: category.main }).expect(201))
      .body as AdminCategoryDetail).id;
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('baska') }, select: { id: true } });
    const base = { categoryId: temp, title: word('sayim'), status: 'PUBLISHED' as const, publishedAt: new Date() };
    await prisma.listing.create({ data: { ...base, ownerId: owner.id } });
    const visible = async () =>
      ((await as('yonetici').get(`${CATEGORIES}/${temp}`).expect(200)).body as AdminCategoryDetail).publishedCount;
    expect(await visible()).toBe(1);
    // Askı (veritabanından: oturumu düşmesin, sonraki testler kullanıyor) → ilan zaten görünmüyor, kapanacaklar arasında sayılmaz
    await prisma.user.update({ where: { id: owner.id }, data: { status: 'SUSPENDED' } });
    expect(await visible()).toBe(0);
    await prisma.user.update({ where: { id: owner.id }, data: { status: 'ACTIVE' } });
  });

  it('3. kategori kapatılınca ilan ve fotoğrafı herkese kapanır; sahibi görür; açılınca geri gelir', async () => {
    const w = word('kapali');
    const l = await listing(`${w} dizüstü`, 'PUBLISHED', { categoryId: category.laptop });
    const photo = l.photos[0].thumbUrl;
    const listItem = async () =>
      ((await me.get(`${MY}?q=${encodeURIComponent(w)}`).expect(200)).body as MyListingListResponse).items[0];
    expect((await listItem()).categoryActive).toBe(true);

    for (const closed of [category.laptop, category.main]) {
      await as('yonetici').post(`${CATEGORIES}/${closed}/deactivate`).expect(200);
      expect((await search({ q: w })).total).toBe(0);
      await http().get(`${LISTINGS}/${l.number}`).expect(404);
      await http().get(photo).expect(404); // misafir
      await as('baska').get(photo).expect(404); // başka üye
      await me.get(photo).expect(200); // sahibi kendi ilanının fotoğrafını görür
      await mod.get(photo).expect(200); // yönetim de
      expect((await listItem()).categoryActive).toBe(false);
      await as('yonetici').post(`${CATEGORIES}/${closed}/activate`).expect(200);
    }
    // İlanın durumu hiç değişmedi; kategori açılınca kendiliğinden geri geldi
    expect((await mine(l.id)).status).toBe('PUBLISHED');
    expect(titles(await search({ q: w }))).toEqual([l.title]);
    await http().get(photo).expect(200);
  });

  it('3. kapalı kategorideki ilan onaylanamaz (onaylansa kimse göremezdi); reddedilebilir', async () => {
    const temp = ((await as('yonetici').post(CATEGORIES, { name: cat('Geçici'), parentId: category.main }).expect(201))
      .body as AdminCategoryDetail).id;
    const l = await listing(`${word('onay')} telefon`, 'PENDING_REVIEW', { categoryId: temp });
    await as('yonetici').post(`${CATEGORIES}/${temp}/deactivate`).expect(200);

    const detail = await review(l.id);
    expect(detail.category?.isActive).toBe(false);
    expect(detail.allowedActions).toEqual(['REJECT', 'REMOVE']);
    const res = await mod.post(`${ADMIN}/${l.id}/approve`, { version: detail.updatedAt }).expect(409);
    expect(res.body.code).toBe('CATEGORY_INACTIVE');
    expect((await mine(l.id)).status).toBe('PENDING_REVIEW');

    await mod.post(`${ADMIN}/${l.id}/reject`, { version: detail.updatedAt, reason: 'Kategori kapandı, yeni kategori seçin.' }).expect(200);
    expect((await mine(l.id)).status).toBe('REJECTED');
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. ürün durumu, şehir ve marka süzgeçleri; marka seçenekleri öbür süzgeçlere göre sayılır', async () => {
    const w = word('suzgec');
    const a = await listing(`${w} A`, 'PUBLISHED', { condition: 'NEW', city: 'İstanbul', brand: 'Apple' });
    const b = await listing(`${w} B`, 'PUBLISHED', { condition: 'USED', city: 'İstanbul', brand: 'apple' });
    const c = await listing(`${w} C`, 'PUBLISHED', { condition: 'USED', city: 'Ankara', brand: 'Samsung' });
    const d = await listing(`${w} D`, 'PUBLISHED', { condition: 'USED', city: 'Ankara', brand: null });
    const sorted = (res: ListingSearchResponse) => titles(res).sort();

    expect(sorted(await search({ q: w, condition: 'NEW' }))).toEqual([a.title]);
    expect(sorted(await search({ q: w, city: 34 }))).toEqual([a.title, b.title]); // 34 = İstanbul
    expect(sorted(await search({ q: w, city: 6, condition: 'USED' }))).toEqual([c.title, d.title]); // 6 = Ankara
    // "Apple" ile "apple" aynı marka; büyük/küçük harf fark etmez, birden fazla marka seçilebilir
    expect(sorted(await search({ q: w, brands: 'APPLE' }))).toEqual([a.title, b.title]);
    expect(sorted(await search({ q: w, brands: 'apple,samsung' }))).toEqual([a.title, b.title, c.title]);

    // Marka seçenekleri: en sık yazılış (eşitlikte büyük harfle başlayan: "Apple" = "apple" berabere), sayılar marka DIŞINDAKİ süzgeçlere göre
    const all = await search({ q: w, brands: 'samsung' });
    expect(all.brands).toEqual([
      { key: 'apple', label: 'Apple', count: 2 },
      { key: 'samsung', label: 'Samsung', count: 1 },
    ]);
    // Seçili marka öbür süzgeçlerle hiç ilan getirmese de listede kalır (kullanıcı kaldırabilsin)
    expect((await search({ q: w, city: 34, brands: 'samsung' })).brands).toEqual([
      { key: 'apple', label: 'Apple', count: 2 },
      { key: 'samsung', label: 'Samsung', count: 0 },
    ]);
    // Marka araması: kelime markada da aranır
    expect(sorted(await search({ q: `${w} samsung` }))).toEqual([c.title]);
    // Kartta durum ve şehir var; marka anahtarı, sahip ve stok yanıta girmez
    const item = (await search({ q: w, brands: 'samsung' })).items[0];
    expect(item).toMatchObject({ condition: 'USED', city: 'Ankara' });
    expect(JSON.stringify(item)).not.toMatch(/brandKey|ownerId|stock/);
  });

  it('4. seçenek sayıları (karar #71): her süzgeç kendisi dışındakilere göre sayılır; yalnız listelenen ilanlar', async () => {
    const w = word('sayi');
    // Telefon (alt kategori) ve Bilgisayar; İstanbul / İzmir; 1. sayfada fiyat dilimleri: 450 → [250,500), 4500 → [3000,5000)
    await listing(`${w} A`, 'PUBLISHED', { condition: 'NEW', city: 'İstanbul', price: 450 });
    await listing(`${w} B`, 'PUBLISHED', { condition: 'USED', city: 'İstanbul', price: 4500 });
    await listing(`${w} C`, 'PUBLISHED', { condition: 'USED', city: 'İzmir', price: 4500, categoryId: category.laptop });
    // Sayılmamalı: onay bekleyen, taslak, stoğu biten
    await listing(`${w} bekleyen`, 'PENDING_REVIEW', { city: 'İstanbul' });
    await listing(`${w} taslak`, 'DRAFT', { city: 'İstanbul' });
    const out = await listing(`${w} tükendi`, 'PUBLISHED', { city: 'İstanbul' });
    await me.patch(`${MY}/${out.id}/stock`, { stock: 0 }).expect(200);

    const res = await search({ q: w, city: 34, condition: 'USED' }); // İstanbul + İkinci el → yalnız B
    expect(titles(res)).toEqual([`${w} B`]);
    const f = res.facets!;
    // Durum: şehir süzgeci duruyor, durum çıkarıldı → İstanbul'daki A (Sıfır) ve B (İkinci el)
    expect(f.conditions).toEqual({ all: 2, NEW: 1, USED: 1 });
    // Şehir: durum duruyor, şehir çıkarıldı → İkinci el olan B (İstanbul) ve C (İzmir); kodlarıyla
    expect(f.cities).toEqual([
      { code: 34, name: 'İstanbul', count: 1 },
      { code: 35, name: 'İzmir', count: 1 },
    ]);
    // Kategori: ana kategori, alt kategorilerinin toplamı
    expect(f.categories).toEqual({ [category.main]: 1, [category.phone]: 1 });
    // Tarih: hepsi bugün yayına girdi
    expect(f.days).toEqual({ all: 1, 1: 1, 7: 1, 30: 1 });
    // Fiyat: fiyat süzgeci olmasa da dilimler yalnız öbür süzgeçlere uyanlar (B: 4500)
    const bucket = (price: number) => PRICE_BUCKET_EDGES.findLastIndex((e) => price >= e);
    expect(f.prices).toHaveLength(PRICE_BUCKET_EDGES.length);
    expect(f.prices[bucket(4500)]).toBe(1);
    expect(f.prices.reduce((a, b) => a + b, 0)).toBe(1);
    // Fiyat süzgeci fiyat dilimlerini değiştirmez (kendi süzgeci çıkarılır); öbür sayıları daraltır
    const cheap = (await search({ q: w, maxPrice: 1000 })).facets!;
    expect(cheap.prices[bucket(450)]).toBe(1);
    expect(cheap.prices[bucket(4500)]).toBe(2);
    expect(cheap.conditions).toEqual({ all: 1, NEW: 1, USED: 0 });

    // Seçili il öbür süzgeçlerle hiç ilan getirmese de listede kalır (kullanıcı kaldırabilsin)
    const ankara = (await search({ q: w, city: 6 })).facets!; // 6 = Ankara
    expect(ankara.cities).toContainEqual({ code: 6, name: 'Ankara', count: 0 });
    // Sonraki sayfalar sayıları yeniden hesaplamaz (kendiliğinden yükleme aynı süzgeçle gelir)
    const page2 = await search({ q: w, page: 2 });
    expect(page2.facets).toBeNull();
    expect(page2.brands).toEqual([]);
    // Sayıları istemeyen kısa listeler (ana sayfa, üst menü önerileri) için hiç hesaplanmaz; sonuçlar aynıdır
    const plain = (await http().get(`${LISTINGS}?q=${encodeURIComponent(w)}&city=34&condition=USED`).expect(200)).body as ListingSearchResponse;
    expect(plain).toMatchObject({ facets: null, brands: [], total: res.total });
    expect(titles(plain)).toEqual(titles(res));
  });

  it('4. misafir de aynı süzgeçleri kullanır; sonuçlar giriş yapmış üyeyle aynıdır (karar #63)', async () => {
    const w = word('misafir');
    await listing(`${w} kamera`, 'PUBLISHED', { brand: 'Canon', city: 'Bursa' });
    const guest = await search({ q: w, city: 16, brands: 'canon' });
    const member = await search({ q: w, city: 16, brands: 'canon' }, 'baska');
    expect(titles(guest)).toEqual([`${w} kamera`]);
    expect(member.items.map((i) => i.id)).toEqual(guest.items.map((i) => i.id));
    expect(guest.brands).toEqual([{ key: 'canon', label: 'Canon', count: 1 }]);
    expect(member.brands).toEqual(guest.brands);
  });

  // ── Kontrol 5 ──────────────────────────────────────────────────────────────
  it('5. fiyat yardımcısı: başka satıcıların listelenen ilanları; en az 5 ilan; durum yetmezse kategorinin tamamı', async () => {
    const other = as('baska');
    const hint = async (query: string) => ((await me.get(`${MY}/price-hint?${query}`).expect(200)).body as PriceHintResponse).hint;
    /** Başka satıcının ilanı; yayına alma adımları bu testin konusu değil, doğrudan yayına alınır */
    const publishOther = async (price: number, condition: 'NEW' | 'USED', extra: Record<string, unknown> = {}) => {
      const l = (await other.post(MY, { createKey: randomUUID(), categoryId: category.laptop, title: `${word('fiyat')} dizüstü`, ...CONTENT, price, condition }).expect(201))
        .body as MyListing;
      await prisma.listing.update({ where: { id: l.id }, data: { status: 'PUBLISHED', publishedAt: new Date(), ...extra } });
      return l;
    };
    const q = `categoryId=${category.laptop}`;

    for (const price of [1000, 2000, 3000, 4000]) await publishOther(price, 'USED');
    expect(PRICE_HINT_MIN_LISTINGS).toBe(5);
    expect(await hint(q)).toBeNull(); // 4 ilan: az

    // Sayılmayanlar: satıcının kendi yayındaki ilanı, başkasının taslağı ve stoğu bitmiş ilanı
    const own = await listing(`${word('fiyat')} kendi`, 'PUBLISHED', { categoryId: category.laptop, price: 900_000 });
    expect(own.status).toBe('PUBLISHED');
    await other.post(MY, { createKey: randomUUID(), categoryId: category.laptop, title: `${word('fiyat')} taslak`, ...CONTENT, price: 5 }).expect(201);
    await publishOther(800_000, 'USED', { stock: 0 });
    expect(await hint(q)).toBeNull();

    await publishOther(5000, 'NEW');
    await publishOther(6000, 'NEW');
    // 6 ilan (1.000–6.000): alt ve üst çeyrek, okunur yuvarlanmış
    expect(await hint(q)).toEqual({ count: 6, low: 2250, high: 4750, condition: null });
    // İkinci el yalnız 4 ilan: kategorinin tamamına düşülür (condition: null)
    expect(await hint(`${q}&condition=USED`)).toEqual({ count: 6, low: 2250, high: 4750, condition: null });
    await publishOther(4500, 'USED');
    expect(await hint(`${q}&condition=USED`)).toEqual({ count: 5, low: 2000, high: 4000, condition: 'USED' });

    // Kategori kapanınca ilanları listelenmez, aralık da çıkmaz
    await prisma.category.update({ where: { id: category.laptop }, data: { isActive: false } });
    try {
      expect(await hint(q)).toBeNull();
    } finally {
      await prisma.category.update({ where: { id: category.laptop }, data: { isActive: true } });
    }

    // Oturum ister; kimlik ve durum doğrulanır
    await http().get(`${MY}/price-hint?${q}`).expect(401);
    expect((await me.get(`${MY}/price-hint?categoryId=bozuk`).expect(400)).body.fieldErrors.categoryId).toBeDefined();
    expect((await me.get(`${MY}/price-hint?${q}&condition=BROKEN`).expect(400)).body.fieldErrors.condition).toBeDefined();
  });
});
