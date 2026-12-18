/**
 * İlan Ara — temel akış + görünürlük ve güvenlik kontrolleri (karar #23, #52).
 * Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini ve ilanlarını oluşturur, sonunda hepsini siler.
 *
 * Veritabanında başka (seed/deneme) ilanlar da olduğu için her test kendi aramasını bu tura özel bir kelimeyle
 * (`word(...)`) daraltır; genel sayılara bakılmaz.
 * Durum akışları (taslak, onay, ret, kaldırma, askı) gerçek API'den kurulur. Sıralama/sayfalama için gereken çok
 * sayıda yayındaki ilan, yayın tarihleri elle verilebilsin diye doğrudan veritabanına yazılır (`published`).
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { listingSearchText } from '@sepotto/shared';
import type { AdminCategoryDetail, AdminListingDetail, ListingSearchResponse, MyListing } from '@sepotto/shared';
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
/** Bu tura ve teste özel arama kelimesi ("x3f9a01bcsirala"): başka ilanlar sonuca karışmaz */
const word = (name: string) => `x${runId}${name}`;
const PASSWORD = 'Dogru1234';
const SEARCH = '/api/v1/listings';
const MY = '/api/v1/my/listings';
const ADMIN = '/api/v1/admin/listings';
const DAY = 24 * 60 * 60 * 1000;

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const jpeg = () => sharp({ create: { width: 640, height: 480, channels: 3, background: '#3366aa' } }).jpeg().toBuffer();

describe('İlan Ara (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category: Record<'elektronik' | 'telefon' | 'tablet' | 'mobilya', string> = {
    elektronik: '',
    telefon: '',
    tablet: '',
    mobilya: '',
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(PhotoStorage);

    const passwordHash = await hashPassword(PASSWORD);
    const accounts = [
      ['yonetici', 'ADMIN', 'Yönetici'],
      ['moderator', 'MODERATOR', 'Moderatör'],
      ['uye', 'MEMBER', 'Üye'],
      ['baska', 'MEMBER', 'Başka'],
      ['askida', 'MEMBER', 'Askıya Alınacak'],
    ] as const;
    for (const [name, role, lastName] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName, role, status: 'ACTIVE' },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }

    const admin = as('yonetici');
    const create = async (name: string, parentId?: string) =>
      ((await admin.post('/api/v1/admin/categories', { name: cat(name), ...(parentId && { parentId }) }).expect(201))
        .body as AdminCategoryDetail).id;
    category.elektronik = await create('Elektronik');
    category.telefon = await create('Telefon', category.elektronik);
    category.tablet = await create('Tablet', category.elektronik);
    category.mobilya = await create('Mobilya', await create('Ev'));
  });

  afterAll(async () => {
    const owners = { owner: { email: { startsWith: `e2e-${runId}-` } } };
    const listings = await prisma.listing.findMany({ where: owners, select: { id: true } });
    const users = await prisma.user.findMany({ where: { email: { startsWith: `e2e-${runId}-` } }, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: [...listings, ...users].map((x) => x.id) } } });
    await prisma.listing.deleteMany({ where: owners }); // fotoğraf ve durum geçmişi kayıtları da silinir (cascade)
    for (const l of listings) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
    const mine = { name: { startsWith: `E2E ${runId}` } };
    const created = await prisma.category.findMany({ where: mine, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: created.map((x) => x.id) } } });
    await prisma.category.deleteMany({ where: { ...mine, parentId: { not: null } } });
    await prisma.category.deleteMany({ where: mine });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (p: string) => http().get(p).set('Cookie', `sid=${sid[who]}`),
    post: (p: string, body: object = {}) => http().post(p).set('Cookie', `sid=${sid[who]}`).send(body),
    del: (p: string) => http().delete(p).set('Cookie', `sid=${sid[who]}`),
    upload: (p: string, file: Buffer) =>
      http().post(p).set('Cookie', `sid=${sid[who]}`).attach('photo', file, { filename: 'foto.jpg', contentType: 'image/jpeg' }),
  });
  const mod = as('moderator');

  /** Arama: sorgu parametreleri nesne olarak; yanıt 200 değilse test durur. */
  async function search(params: Record<string, string | number> = {}, who = 'uye') {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    return (await as(who).get(`${SEARCH}?${qs}`).expect(200)).body as ListingSearchResponse;
  }
  const titles = (res: ListingSearchResponse) => res.items.map((i) => i.title);

  /** Yayındaki ilanı doğrudan veritabanına yazar (sıralama/sayfalama verisi). Başlık arama metnine de girer. */
  async function published(opts: {
    title: string;
    category?: keyof typeof category;
    price?: number;
    currency?: 'TRY' | 'USD' | 'EUR';
    daysAgo?: number;
    owner?: string;
  }) {
    const { title, price = 1000, currency = 'TRY', daysAgo = 0, owner = 'baska' } = opts;
    const description = 'Temiz kullanıldı, elden teslim edilir.';
    return prisma.listing.create({
      data: {
        ownerId: userId[owner],
        categoryId: category[opts.category ?? 'telefon'],
        title,
        description,
        price,
        currency,
        status: 'PUBLISHED',
        publishedAt: new Date(Date.now() - daysAgo * DAY),
        searchText: listingSearchText({ title, brand: null, description }),
      },
      select: { id: true, number: true, title: true },
    });
  }

  /** Gerçek akışla ilan: taslak → fotoğraf → onaya gönder → moderatör kararı → sahibin işlemi */
  async function listing(
    title: string,
    to: 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'REMOVED' | 'INACTIVE' | 'COMPLETED' | 'DELETED',
    owner = 'uye',
  ): Promise<MyListing> {
    const who = as(owner);
    const l = (
      await who
        .post(MY, {
          createKey: randomUUID(),
          categoryId: category.telefon,
          title,
          description: 'Kutusu ve faturası duruyor, ekranında çizik yok.',
          price: 4500,
          condition: 'USED',
          city: 'İstanbul',
        })
        .expect(201)
    ).body as MyListing;
    if (to === 'DRAFT') return l;
    await who.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(201);
    await who.post(`${MY}/${l.id}/submit`).expect(200);
    if (to === 'PENDING_REVIEW') return l;
    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    if (to === 'REJECTED') await mod.post(`${ADMIN}/${l.id}/reject`, { version, reason: 'Fotoğraf ürünü göstermiyor.' }).expect(200);
    else if (to === 'REMOVED') await mod.post(`${ADMIN}/${l.id}/remove`, { version, reason: 'Yasaklı ürün satılamaz.' }).expect(200);
    else await mod.post(`${ADMIN}/${l.id}/approve`, { version }).expect(200);
    if (to === 'INACTIVE') await who.post(`${MY}/${l.id}/deactivate`).expect(200);
    if (to === 'COMPLETED') await who.post(`${MY}/${l.id}/complete`).expect(200);
    if (to === 'DELETED') await who.del(`${MY}/${l.id}`).expect(204);
    return l;
  }

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. kelime + alt kategori + fiyat aralığı birlikte: sonuçlar üç koşulu da karşılar', async () => {
    const w = word('uckosul');
    const match = await published({ title: `${w} iPhone 13 kılıflı`, price: 4500 });
    const atMin = await published({ title: `${w} iPhone 12 alt sınır`, price: 4000 });
    const atMax = await published({ title: `${w} iPhone 11 üst sınır`, price: 5000 });
    await published({ title: `${w} iPhone başka alt kategoride`, category: 'tablet', price: 4500 });
    await published({ title: `${w} iPhone pahalı`, price: 9000 });
    await published({ title: `${w} Samsung kelime yok`, price: 4500 });
    // Karar #69 öncesinden kalmış dolar ilanı (artık kaydedilemez): TL fiyat aralığına karışmaz
    await published({ title: `${w} iPhone dolar`, price: 4500, currency: 'USD' });

    // Türkçe büyük harf: "İPHONE" → "iphone" (aranan kelime de tr küçük harfe çevrilir)
    const res = await search({ q: `${w} İPHONE`, categoryId: category.telefon, minPrice: 4000, maxPrice: 5000 });
    expect(titles(res).sort()).toEqual([match.title, atMin.title, atMax.title].sort()); // sınırlar dahil
    expect(res.total).toBe(3);
    for (const item of res.items) {
      expect(item.categoryPath).toBe(`${cat('Elektronik')} › ${cat('Telefon')}`);
      expect(item.currency).toBe('TRY');
      expect(item.price).toBeGreaterThanOrEqual(4000);
      expect(item.price).toBeLessThanOrEqual(5000);
    }

    // Ana kategori seçilince alt kategorilerinin hepsi gelir; başka ana kategori hiçbirini getirmez.
    // 6: eski dolar ilanı listelere hiç girmez (TL fiyatlarla karşılaştırılamaz, karar #69)
    expect((await search({ q: w, categoryId: category.elektronik })).total).toBe(6);
    expect((await search({ q: w, categoryId: category.mobilya })).total).toBe(0);

    // Eski "para birimi" parametresi artık yok sayılır: aralık her zaman TL
    expect(titles(await search({ q: `${w} iphone`, categoryId: category.telefon, minPrice: 4000, maxPrice: 5000, currency: 'USD' })).sort()).toEqual(
      [match.title, atMin.title, atMax.title].sort(),
    );

    // İngilizce klavye / Caps Lock: "IPHONE" (noktasız I) da bulur; "ı" ile "i" aynı sayılır (karar #69)
    expect(titles(await search({ q: `${w} IPHONE`, categoryId: category.telefon, minPrice: 4000, maxPrice: 5000 })).sort()).toEqual(
      [match.title, atMin.title, atMax.title].sort(),
    );
    expect((await search({ q: `${w} ıphone`, categoryId: category.telefon, minPrice: 4000, maxPrice: 5000 })).total).toBe(3);

    // Yalnız rakamdan oluşan kelime ilan numarasıyla da eşleşir
    expect(titles(await search({ q: String(match.number) }))).toContain(match.title);
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. en yeni ve fiyat sıralaması sunucuda (fiyat yalnız TL, karar #69)', async () => {
    const w = word('sirala');
    await published({ title: `${w} orta`, price: 200, daysAgo: 2 });
    await published({ title: `${w} ucuz eski`, price: 100, daysAgo: 3 });
    await published({ title: `${w} pahalı yeni`, price: 300, daysAgo: 1 });

    expect(titles(await search({ q: w }))).toEqual([`${w} pahalı yeni`, `${w} orta`, `${w} ucuz eski`]);
    expect(titles(await search({ q: w, sort: 'oldest' }))).toEqual([`${w} ucuz eski`, `${w} orta`, `${w} pahalı yeni`]);
    expect(titles(await search({ q: w, sort: 'price_asc' }))).toEqual([`${w} ucuz eski`, `${w} orta`, `${w} pahalı yeni`]);
    expect(titles(await search({ q: w, sort: 'price_desc' }))).toEqual([`${w} pahalı yeni`, `${w} orta`, `${w} ucuz eski`]);
  });

  it('2. sayfa değişince filtreler korunur: sayfalar art arda alınınca her ilan bir kez gelir', async () => {
    const w = word('sayfa');
    // 26 telefon ilanı (sayfa boyu 24 → iki sayfa) ve aynı kelimeyle filtre dışı tablet ilanları
    for (let i = 0; i < 26; i++) {
      await published({ title: `${w} ilan ${i}`, price: 100 + i, daysAgo: i / 10 });
    }
    await published({ title: `${w} tablet 1`, category: 'tablet' });
    await published({ title: `${w} tablet 2`, category: 'tablet' });

    for (const sort of ['newest', 'price_asc', 'price_desc'] as const) {
      const filter = { q: w, categoryId: category.telefon, sort };
      const p1 = await search({ ...filter, page: 1 });
      const p2 = await search({ ...filter, page: 2 });
      expect([p1.total, p2.total]).toEqual([26, 26]);
      expect([p1.items.length, p2.items.length, p1.pageSize, p2.page]).toEqual([24, 2, 24, 2]);
      const all = [...titles(p1), ...titles(p2)];
      expect(new Set(all).size).toBe(26);
      expect(all.some((t) => t.includes('tablet'))).toBe(false);
      // Fiyat sıralaması sayfalar arasında da süreklidir: 2. sayfa, 1. sayfanın bittiği yerden devam eder
      if (sort === 'price_asc') expect(p2.items.map((i) => i.price)).toEqual([124, 125]);
      if (sort === 'price_desc') expect(p2.items.map((i) => i.price)).toEqual([101, 100]);
      // Listenin dışındaki sayfa boş döner, toplam aynı kalır
      expect(await search({ ...filter, page: 3 })).toMatchObject({ items: [], total: 26 });
    }
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. sonuçsuz sorgu boş liste döner; filtreler kaldırılınca ilanlar geri gelir', async () => {
    const w = word('bos');
    await published({ title: `${w} masa lambası`, category: 'mobilya', price: 250 });

    expect(await search({ q: `${w} buzdolabı` })).toMatchObject({ items: [], total: 0, page: 1 });
    expect((await search({ q: w, categoryId: category.telefon })).total).toBe(0);
    expect((await search({ q: w, minPrice: 1000 })).total).toBe(0);
    expect(titles(await search({ q: w }))).toEqual([`${w} masa lambası`]);
    // "%" ve "_" joker karakter sayılmaz (her şeyle eşleşmez)
    expect((await search({ q: `${w}%` })).total).toBe(0);
    expect((await search({ q: `${w.slice(0, -1)}_` })).total).toBe(0);
  });

  it('3. yayın tarihi filtresi: son 7 günde yayımlananlar', async () => {
    const w = word('tarih');
    await published({ title: `${w} bugün` });
    await published({ title: `${w} 5 gün önce`, daysAgo: 5 });
    await published({ title: `${w} 10 gün önce`, daysAgo: 10 });
    expect(titles(await search({ q: w, days: 1 }))).toEqual([`${w} bugün`]);
    expect(titles(await search({ q: w, days: 7 }))).toEqual([`${w} bugün`, `${w} 5 gün önce`]);
    expect((await search({ q: w, days: 30 })).total).toBe(3);
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. taslak, bekleyen, reddedilen, kaldırılan, pasif, tamamlanan ve silinen ilan aramada çıkmaz', async () => {
    const w = word('durum');
    const statuses = ['DRAFT', 'PENDING_REVIEW', 'REJECTED', 'REMOVED', 'INACTIVE', 'COMPLETED', 'DELETED'] as const;
    for (const s of statuses) await listing(`${w} ${s} telefon`, s);
    const visible = await listing(`${w} PUBLISHED telefon`, 'PUBLISHED');

    // Sahibi dahil hiçbir rol yayında olmayan ilanı aramada görmez
    for (const who of ['uye', 'baska', 'moderator', 'yonetici']) {
      expect(titles(await search({ q: w }, who))).toEqual([visible.title]);
    }
    // İlan numarasıyla aramak da gizli ilanı getirmez
    const hidden = await prisma.listing.findFirstOrThrow({ where: { title: `${w} DRAFT telefon` } });
    expect((await search({ q: String(hidden.number) })).items.map((i) => i.id)).not.toContain(hidden.id);
  });

  it('4. askıdaki kullanıcının ilanı aramada çıkmaz; hesap etkinleşince geri gelir (karar #23)', async () => {
    const w = word('aski');
    const l = await listing(`${w} askıdaki satıcının telefonu`, 'PUBLISHED', 'askida');
    expect(titles(await search({ q: w }))).toEqual([l.title]);

    await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200); // karar #93: hassas işlem
    await as('yonetici').post(`/api/v1/admin/users/${userId.askida}/suspend`, { reason: 'Kurallara aykırı davranış' }).expect(200);
    expect((await search({ q: w })).total).toBe(0);
    expect((await search({ q: w, sort: 'price_asc' })).total).toBe(0);
    // İlanın kendisi yayında kalır (askı ilan durumunu değiştirmez)
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('PUBLISHED');

    await as('yonetici').post(`/api/v1/admin/users/${userId.askida}/activate`, {}).expect(200);
    expect(titles(await search({ q: w }))).toEqual([l.title]);
  });

  // ── Güvenlik ve yanıt biçimi ───────────────────────────────────────────────
  it('yanıtta ilan sahibinin bilgisi yok; kendi ilanı "isOwn" ile işaretlenir', async () => {
    const w = word('alan');
    const l = await listing(`${w} kendi ilanım`, 'PUBLISHED', 'uye');
    const [mine] = (await search({ q: w }, 'uye')).items;
    expect(Object.keys(mine).sort()).toEqual(
      ['categoryPath', 'city', 'condition', 'coverThumbUrl', 'currency', 'id', 'isOwn', 'number', 'photoCount', 'price', 'publishedAt', 'rating', 'secondThumbUrl', 'title'].sort(),
    );
    expect(mine).toMatchObject({ id: l.id, isOwn: true, photoCount: 1, price: 4500, condition: 'USED', city: 'İstanbul' });
    expect((await search({ q: w }, 'baska')).items[0].isOwn).toBe(false);
    // Kapak küçük resmi başka üyeye da açılır (yayındaki ilan)
    await as('baska').get(mine.coverThumbUrl!).expect(200);
  });

  it('misafir arar: yalnız yayındaki ilan, kişisel işaret yok, ara sunucuda saklanmaz (karar #63)', async () => {
    const w = word('misafir');
    const l = await listing(`${w} yayında`, 'PUBLISHED', 'uye');
    await listing(`${w} bekleyen`, 'PENDING_REVIEW', 'uye');
    const res = await http().get(`${SEARCH}?q=${w}`).expect(200);
    expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([l.id]);
    expect(res.body.items[0].isOwn).toBe(false);
    expect(res.headers['cache-control']).toBe('private, no-cache');
    // Geçersiz oturum çerezi de misafir sayılır (hata vermez, yetki kazandırmaz)
    const stale = await http().get(`${SEARCH}?q=${w}`).set('Cookie', 'sid=uydurma').expect(200);
    expect(stale.body.items[0].isOwn).toBe(false);
    await http().get(res.body.items[0].coverThumbUrl).expect(200);
  });

  it('hatalı filtre alan hatasıyla 400 döner', async () => {

    const bad = async (query: string, field: string) => {
      const res = await as('uye').get(`${SEARCH}?${query}`).expect(400);
      expect(Object.keys(res.body.fieldErrors ?? {})).toContain(field);
    };
    await bad('minPrice=500&maxPrice=100', 'maxPrice');
    await bad('minPrice=-1', 'minPrice');
    await bad('maxPrice=abc', 'maxPrice');
    // Yalnız rakam, tam TL: üslü, onaltılık, ondalıklı yazım sessizce başka sınıra dönmez (z.coerce bunları sayı sayardı)
    await bad('minPrice=1e3', 'minPrice');
    await bad('minPrice=0x10', 'minPrice');
    await bad('minPrice=12.5', 'minPrice');
    await bad('categoryId=abc', 'categoryId');
    await bad('days=3', 'days');
    await bad('sort=price', 'sort');
    await bad('condition=REFURBISHED', 'condition');
    await bad('city=0', 'city');
    await bad('city=82', 'city');
    await bad('city=abc', 'city');
    await bad(`brands=${Array.from({ length: 11 }, (_, i) => `m${i}`).join(',')}`, 'brands');
    await bad(`brands=${'a'.repeat(41)}`, 'brands');
    await bad('page=0', 'page');
    await bad('page=1001', 'page');
    await bad('facets=2', 'facets');
    await bad(`q=${'a'.repeat(101)}`, 'q');
    // Boş değerler yok sayılır ("?minPrice=" fiyat filtresi değildir)
    await as('uye').get(`${SEARCH}?minPrice=&maxPrice=&categoryId=&days=&condition=&city=&brands=`).expect(200);
    // Eski adreslerdeki para birimi yok sayılır (fiyat yalnız TL, karar #69)
    await as('uye').get(`${SEARCH}?currency=GBP`).expect(200);
  });
});
