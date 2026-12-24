/**
 * Favorilerim — temel akış + kurallar (karar #79): yalnız herkese açık ilan, kendi ilanı yok,
 * üst sınır, tekrarlanan ekleme/çıkarma, yayından kalkan ilanın gösterimi, başkasının listesine erişim yok. Ayrıca İlan Ara
 * kartının ikinci fotoğraf adresi. Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini ve ilanlarını oluşturur,
 * sonunda hepsini siler. İlanlar gerçek API akışıyla kurulur (taslak → fotoğraf → onay → moderatör kararı → sahibin işlemi).
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  FAVORITES_LIMIT,
  type AdminCategoryDetail,
  type AdminListingDetail,
  type AvailableFavorite,
  type FavoriteListResponse,
  type FavoriteNumbersResponse,
  type ListingSearchResponse,
  type MyListing,
  type UnavailableFavorite,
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
const FAV = '/api/v1/my/favorites';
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

const jpeg = (background: string) =>
  sharp({ create: { width: 640, height: 480, channels: 3, background } }).jpeg().toBuffer();

type Target = 'DRAFT' | 'PUBLISHED' | 'REMOVED' | 'INACTIVE' | 'COMPLETED' | 'DELETED';

describe('Favorilerim (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };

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
      ['alici', 'MEMBER'],
      ['ikinci', 'MEMBER'],
      ['dolu', 'MEMBER'],
    ] as const;
    for (const [name, role] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Deneme', lastName: name, role, status: 'ACTIVE' },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }
    const admin = as('yonetici');
    const create = async (name: string, parentId?: string) =>
      ((await admin.post(CATEGORIES, { name: cat(name), ...(parentId && { parentId }) }).expect(201)).body as AdminCategoryDetail)
        .id;
    category.main = await create('Spor');
    category.sub = await create('Bisiklet', category.main);
  });

  afterAll(async () => {
    // Yalnız bu testin KENDİ kurduğu kimlikler (önekle arama yok): hesaplar, onların ilanları, iki kategori. Önce dosyalar, ilan
    // kayıtları yerinde dururken (dosya silme hata verirse kayıtlar kalır, yeniden denemede klasörler yine bulunur).
    const userIds = Object.values(userId);
    const categoryIds = [category.sub, category.main].filter(Boolean);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    for (const l of listings) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { targetId: { in: [...listings.map((l) => l.id), ...userIds, ...categoryIds] } } }),
      // Favoriler ilanla ve kullanıcıyla birlikte silinir (onDelete: Cascade)
      prisma.listing.deleteMany({ where: { id: { in: listings.map((l) => l.id) } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      // Alt kategori önce (üst kategori ona bağlı)
      prisma.category.deleteMany({ where: { id: category.sub } }),
      prisma.category.deleteMany({ where: { id: category.main } }),
    ]);
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (p: string) => http().get(p).set('Cookie', `sid=${sid[who]}`),
    post: (p: string, body: object = {}) => http().post(p).set('Cookie', `sid=${sid[who]}`).send(body),
    put: (p: string) => http().put(p).set('Cookie', `sid=${sid[who]}`),
    patch: (p: string, body: object) => http().patch(p).set('Cookie', `sid=${sid[who]}`).send(body),
    del: (p: string) => http().delete(p).set('Cookie', `sid=${sid[who]}`),
    upload: (p: string, file: Buffer) =>
      http().post(p).set('Cookie', `sid=${sid[who]}`).attach('photo', file, { filename: 'foto.jpg', contentType: 'image/jpeg' }),
  });
  const mod = as('moderator');
  const favorites = async (who = 'alici') => ((await as(who).get(FAV).expect(200)).body as FavoriteListResponse).items;
  const favOf = async (no: number, who = 'alici') => (await favorites(who)).find((f) => f.number === no);

  async function listing(title: string, to: Target, opts: { owner?: string; photos?: number; price?: number } = {}): Promise<MyListing> {
    const { owner = 'satici', photos = 1, price = 4500 } = opts;
    const who = as(owner);
    const l = (
      await who
        .post(MY, {
          createKey: randomUUID(),
          categoryId: category.sub,
          title,
          description: 'Az kullanıldı, bakımları yeni yapıldı.',
          price,
          condition: 'USED',
          city: 'İzmir',
          attributes: {},
        })
        .expect(201)
    ).body as MyListing;
    if (to === 'DRAFT') return l;
    const colors = ['#3366aa', '#aa3366', '#33aa66'];
    for (let i = 0; i < photos; i++) await who.upload(`${MY}/${l.id}/photos`, await jpeg(colors[i % colors.length])).expect(201);
    await who.post(`${MY}/${l.id}/submit`).expect(200);
    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    if (to === 'REMOVED') await mod.post(`${ADMIN}/${l.id}/remove`, { version, reason: 'Kurallara aykırı ürün.' }).expect(200);
    else await mod.post(`${ADMIN}/${l.id}/approve`, { version }).expect(200);
    if (to === 'INACTIVE') await who.post(`${MY}/${l.id}/deactivate`).expect(200);
    if (to === 'COMPLETED') await who.post(`${MY}/${l.id}/complete`).expect(200);
    if (to === 'DELETED') await who.del(`${MY}/${l.id}`).expect(204);
    return l;
  }

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. favoriye eklenen ilan listede görünür; art arda eklemede tek kayıt kalır', async () => {
    const l = await listing(`${word('kayit')} dağ bisikleti`, 'PUBLISHED', { photos: 2, price: 6500 });

    // Aynı anda beş istek (art arda tıklama): hepsi 204, tek kayıt
    const results = await Promise.all(Array.from({ length: 5 }, () => as('alici').put(`${FAV}/${l.number}`)));
    expect(results.map((r) => r.status)).toEqual([204, 204, 204, 204, 204]);
    expect(await prisma.favorite.count({ where: { userId: userId.alici, listingId: l.id } })).toBe(1);

    const f = (await favOf(l.number)) as AvailableFavorite;
    expect(f).toEqual({
      available: true,
      number: l.number,
      title: `${word('kayit')} dağ bisikleti`,
      price: 6500,
      currency: 'TRY',
      priceAtAdd: 6500,
      condition: 'USED',
      city: 'İzmir',
      brand: null,
      stock: 1,
      coverThumbUrl: expect.stringMatching(/^\/api\/v1\/listing-photos\/[0-9a-f-]+\/sm$/),
      categoryId: category.sub,
      categoryName: cat('Bisiklet'),
      addedAt: expect.any(String),
    });
    // Yanıtta satıcı kimliği, durum, arama metni gibi iç bilgi yok
    const raw = JSON.stringify(f);
    for (const secret of [userId.satici, 'PUBLISHED', 'searchText', 'ownerId']) expect(raw).not.toContain(secret);

    // Kalplerin durumu: numara listesi
    const { numbers } = (await as('alici').get(`${FAV}/numbers`).expect(200)).body as FavoriteNumbersResponse;
    expect(numbers).toContain(l.number);

    // Tekrar eklemek eklenme anını ve fiyatını değiştirmez
    const before = await prisma.favorite.findFirstOrThrow({ where: { userId: userId.alici, listingId: l.id } });
    await as('alici').put(`${FAV}/${l.number}`).expect(204);
    const after = await prisma.favorite.findFirstOrThrow({ where: { userId: userId.alici, listingId: l.id } });
    expect(after.createdAt).toEqual(before.createdAt);
  });

  it('1. çıkarma tekrarlansa da 204; liste son eklenen önce sıralı', async () => {
    const a = await listing(`${word('sira')} birinci`, 'PUBLISHED');
    const b = await listing(`${word('sira')} ikinci`, 'PUBLISHED');
    await as('ikinci').put(`${FAV}/${a.number}`).expect(204);
    await as('ikinci').put(`${FAV}/${b.number}`).expect(204);
    expect((await favorites('ikinci')).map((f) => f.number).slice(0, 2)).toEqual([b.number, a.number]);

    await as('ikinci').del(`${FAV}/${a.number}`).expect(204);
    await as('ikinci').del(`${FAV}/${a.number}`).expect(204); // ikinci kez: hata değil
    expect((await favorites('ikinci')).map((f) => f.number)).not.toContain(a.number);
    await as('ikinci').del(`${FAV}/${b.number}`).expect(204);
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. fiyat değişince liste güncel fiyatı ve eklendiği andaki fiyatı birlikte verir', async () => {
    const l = await listing(`${word('fiyat')} yol bisikleti`, 'PUBLISHED', { price: 15900 });
    await as('alici').put(`${FAV}/${l.number}`).expect(204);
    // Yayındaki ilanın fiyatı düzenleme + yeniden onayla değişir (o akış `listing-edit` testlerinde); burada favorinin her
    // okumada ilanın BUGÜNKÜ fiyatını verdiği sınanır
    await prisma.listing.update({ where: { id: l.id }, data: { price: 14900 } });
    expect(await favOf(l.number)).toMatchObject({ available: true, price: 14900, priceAtAdd: 15900 });
  });

  it('2. eklenme fiyatı yalnız TL ise yazılır: karar #69 öncesinin dolar ilanı sonradan TL olsa da değişim gösterilmez', async () => {
    const l = await listing(`${word('doviz')} eski dolar ilanı`, 'PUBLISHED', { price: 500 });
    // Karar #69 öncesinden kalan dolar ilanı (bugün form TL dışını kabul etmez; ilan herkese açık kalır, favoriye eklenebilir)
    await prisma.listing.update({ where: { id: l.id }, data: { currency: 'USD' } });
    await as('alici').put(`${FAV}/${l.number}`).expect(204);
    expect(await favOf(l.number)).toMatchObject({ available: true, currency: 'USD', priceAtAdd: null });
    // Sahibi düzenleyip TL'ye geçirince "500 TL'den 20.000 TL'ye arttı" gibi yanlış bir karşılaştırma çıkmamalı
    await prisma.listing.update({ where: { id: l.id }, data: { currency: 'TRY', price: 20000 } });
    expect(await favOf(l.number)).toMatchObject({ available: true, price: 20000, priceAtAdd: null });

    // Ters yön: TL iken eklenen favorinin ilanı bugün TL dışındaysa da karşılaştırma yapılmaz (okuma anındaki koruma)
    const t = await listing(`${word('doviz2')} TL ilan`, 'PUBLISHED', { price: 800 });
    await as('alici').put(`${FAV}/${t.number}`).expect(204);
    await prisma.listing.update({ where: { id: t.id }, data: { currency: 'EUR' } });
    expect(await favOf(t.number)).toMatchObject({ available: true, currency: 'EUR', priceAtAdd: null });
  });

  it('2. stoğu biten ilan favoride kalır ve favoriye eklenebilir (yayında, "Tükendi")', async () => {
    const l = await listing(`${word('stok')} tükenen`, 'PUBLISHED');
    await as('satici').patch(`${MY}/${l.id}/stock`, { stock: 0 }).expect(200);
    await as('alici').put(`${FAV}/${l.number}`).expect(204);
    expect(await favOf(l.number)).toMatchObject({ available: true, stock: 0 });
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. yayından kalkan ilan: erişilemez gösterilir, bugünkü içeriği gönderilmez, çıkarılabilir', async () => {
    const l = await listing(`${word('kalkan')} eski başlık`, 'PUBLISHED');
    await as('alici').put(`${FAV}/${l.number}`).expect(204);

    // Moderatör kaldırır; sonra ilanın başlığı yayında olmayan bir metinle değişse de favoride görünmez
    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    await mod.post(`${ADMIN}/${l.id}/remove`, { version, reason: 'Kurallara aykırı ürün.' }).expect(200);
    await prisma.listing.update({ where: { id: l.id }, data: { title: `${word('kalkan')} yayında olmayan yeni başlık` } });

    const f = (await favOf(l.number)) as UnavailableFavorite;
    expect(f).toEqual({
      available: false,
      number: l.number,
      title: `${word('kalkan')} eski başlık`,
      categoryId: category.sub,
      addedAt: expect.any(String),
    });

    // Yayında olmayan ilan YENİDEN eklenemez (hiç olmayan ilanla aynı 404), ama çıkarılabilir
    const res = await as('alici').put(`${FAV}/${l.number}`).expect(404);
    expect(res.body).toMatchObject({ code: 'LISTING_NOT_FOUND' });
    await as('alici').del(`${FAV}/${l.number}`).expect(204);
    expect(await favOf(l.number)).toBeUndefined();
  });

  it('3. satıcının kaldırdığı / sattığı / sildiği ilan ve kapanan kategori: hepsi erişilemez', async () => {
    const pasif = await listing(`${word('durum')} pasif`, 'PUBLISHED');
    const satildi = await listing(`${word('durum')} satıldı`, 'PUBLISHED');
    const silindi = await listing(`${word('durum')} silindi`, 'PUBLISHED');
    for (const l of [pasif, satildi, silindi]) await as('alici').put(`${FAV}/${l.number}`).expect(204);
    await as('satici').post(`${MY}/${pasif.id}/deactivate`).expect(200);
    await as('satici').post(`${MY}/${satildi.id}/complete`).expect(200);
    await as('satici').del(`${MY}/${silindi.id}`).expect(204);
    for (const l of [pasif, satildi, silindi]) expect(await favOf(l.number)).toMatchObject({ available: false, categoryId: category.sub });

    // Kategori kapanınca: erişilemez ve "Benzerlerini gör" için kategori verilmez (boş aramaya gönderilmesin)
    const kategori = await listing(`${word('durum')} kategori`, 'PUBLISHED');
    await as('alici').put(`${FAV}/${kategori.number}`).expect(204);
    await prisma.category.update({ where: { id: category.sub }, data: { isActive: false } });
    try {
      expect(await favOf(kategori.number)).toMatchObject({ available: false, categoryId: null });
    } finally {
      await prisma.category.update({ where: { id: category.sub }, data: { isActive: true } });
    }
    expect(await favOf(kategori.number)).toMatchObject({ available: true });
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. bekletilmiş çıkarma başlatan hesaba bağlı: başka hesabın oturumuyla gelirse hiçbir şey silinmez (409)', async () => {
    const a = await listing(`${word('oturum')} iki hesabın favorisi`, 'PUBLISHED');
    const b = await listing(`${word('oturum2')} ikinci ilan`, 'PUBLISHED');
    for (const who of ['alici', 'ikinci']) {
      await as(who).put(`${FAV}/${a.number}`).expect(204);
      await as(who).put(`${FAV}/${b.number}`).expect(204);
    }
    // "alici"nin sayfasında başlatılan çıkarma, tarayıcıda "ikinci"ye geçildikten sonra onun çereziyle gelir
    const res = await as('ikinci').post(`${FAV}/remove`, { numbers: [a.number], userId: userId.alici }).expect(409);
    expect(res.body.code).toBe('SESSION_CHANGED');
    expect((await favorites('ikinci')).map((f) => f.number)).toEqual(expect.arrayContaining([a.number, b.number]));
    expect((await favorites('alici')).map((f) => f.number)).toEqual(expect.arrayContaining([a.number, b.number]));

    // Doğru hesap: birden çok ilan tek istekte çıkar; favoride olmayan numara sorun değil
    await as('alici').post(`${FAV}/remove`, { numbers: [a.number, b.number, 2_147_000_000], userId: userId.alici }).expect(204);
    expect((await favorites('alici')).map((f) => f.number)).not.toEqual(expect.arrayContaining([a.number]));
    expect((await favorites('alici')).map((f) => f.number)).not.toContain(b.number);
    expect((await favorites('ikinci')).map((f) => f.number)).toEqual(expect.arrayContaining([a.number, b.number]));

    // Gövde katı: fazla alan, boş ya da 500'den uzun liste 400
    await as('alici').post(`${FAV}/remove`, { numbers: [a.number], userId: userId.alici, extra: 1 }).expect(400);
    await as('alici').post(`${FAV}/remove`, { numbers: [], userId: userId.alici }).expect(400);
    await as('alici')
      .post(`${FAV}/remove`, { numbers: Array.from({ length: 501 }, (_, i) => i + 1), userId: userId.alici })
      .expect(400);
  });

  it('4. başka hesap ilk hesabın favorilerine ulaşamaz ve değiştiremez; misafir 401', async () => {
    const l = await listing(`${word('gizli')} başkasının favorisi`, 'PUBLISHED');
    await as('alici').put(`${FAV}/${l.number}`).expect(204);

    // Adreste kullanıcı kimliği yok: ikinci hesap yalnız KENDİ listesini görür
    expect((await favorites('ikinci')).map((f) => f.number)).not.toContain(l.number);
    // İkinci hesabın aynı ilanı çıkarması ilk hesabın favorisine dokunmaz
    await as('ikinci').del(`${FAV}/${l.number}`).expect(204);
    expect(await favOf(l.number)).toBeDefined();
    // Kullanıcı kimliğini adrese eklemek yeni bir yol açmaz
    await as('ikinci').get(`${FAV}/${userId.alici}`).expect(404);

    for (const [method, p] of [['get', FAV], ['get', `${FAV}/numbers`], ['put', `${FAV}/${l.number}`], ['delete', `${FAV}/${l.number}`]] as const) {
      await http()[method](p).expect(401);
    }
    expect(await favOf(l.number)).toBeDefined();
  });

  // ── Kurallar ───────────────────────────────────────────────────────────────
  it('kendi ilanı eklenemez (403); yayında olmayan ve olmayan ilan aynı 404; geçersiz numara 400', async () => {
    const own = await listing(`${word('kural')} kendi`, 'PUBLISHED');
    const res = await as('satici').put(`${FAV}/${own.number}`).expect(403);
    expect(res.body).toMatchObject({ code: 'OWN_LISTING' });

    const draft = await listing(`${word('kural')} taslak`, 'DRAFT');
    const hidden = await as('alici').put(`${FAV}/${draft.number}`).expect(404);
    const missing = await as('alici').put(`${FAV}/2147483000`).expect(404);
    expect({ ...hidden.body, requestId: '' }).toEqual({ ...missing.body, requestId: '' });

    for (const bad of ['012', 'abc', '-5', '1e3']) await as('alici').put(`${FAV}/${bad}`).expect(400);
  });

  it(`üst sınır: ${FAVORITES_LIMIT} favoriden sonra yenisi 409; var olanı tekrar eklemek ve çıkarmak serbest`, async () => {
    // Sınıra kadar doldurmak için doğrudan kayıt (her biri ayrı ilan olmalı; içerikleri önemsiz taslaklar. Satıcının değil: açık ilan sınırına takılırdı)
    const fillers = await prisma.listing.createManyAndReturn({
      data: Array.from({ length: FAVORITES_LIMIT }, () => ({ ownerId: userId.dolu })),
      select: { id: true },
    });
    await prisma.favorite.createMany({ data: fillers.map((f) => ({ userId: userId.dolu, listingId: f.id })) });

    const l = await listing(`${word('sinir')} fazladan`, 'PUBLISHED');
    const res = await as('dolu').put(`${FAV}/${l.number}`).expect(409);
    expect(res.body).toMatchObject({ code: 'FAVORITES_LIMIT' });
    expect(await prisma.favorite.count({ where: { userId: userId.dolu } })).toBe(FAVORITES_LIMIT);

    // Liste sınırı kadar döner; taslak dolgular yayında değil
    const items = await favorites('dolu');
    expect(items).toHaveLength(FAVORITES_LIMIT);
    expect(items.every((i) => !i.available)).toBe(true);

    // Yer açılınca eklenebilir
    await prisma.favorite.delete({ where: { userId_listingId: { userId: userId.dolu, listingId: fillers[0].id } } });
    await as('dolu').put(`${FAV}/${l.number}`).expect(204);
    await as('dolu').put(`${FAV}/${l.number}`).expect(204); // zaten favoride: sınırda da 204
  });

  // ── İlan kartı: ikinci fotoğraf (karar #79) ────────────────────────────────
  it('arama kartı ikinci fotoğrafın küçük boyunu verir; tek fotoğraflı ilanda null', async () => {
    const w = word('foto');
    const iki = await listing(`${w} iki fotoğraf`, 'PUBLISHED', { photos: 2 });
    const tek = await listing(`${w} tek fotoğraf`, 'PUBLISHED', { photos: 1 });
    const { items } = (await http().get(`${LISTINGS}?q=${w}`).expect(200)).body as ListingSearchResponse;
    const card = (id: string) => items.find((i) => i.id === id)!;
    expect(card(iki.id).secondThumbUrl).toMatch(/^\/api\/v1\/listing-photos\/[0-9a-f-]+\/sm$/);
    expect(card(iki.id).secondThumbUrl).not.toBe(card(iki.id).coverThumbUrl);
    expect(card(tek.id).secondThumbUrl).toBeNull();
    // Adres gerçekten açılır (herkese açık ilanın fotoğrafı)
    await http().get(card(iki.id).secondThumbUrl!).expect(200);
  });
});
