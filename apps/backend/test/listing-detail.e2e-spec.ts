/**
 * İlan Detay — temel akış + görünürlük, satıcı özeti ve fotoğraf erişimi (karar #12,
 * #23, #40, #53). Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini ve ilanlarını oluşturur, sonunda
 * hepsini siler. İlanlar gerçek API akışıyla kurulur (taslak → fotoğraf → onay → moderatör kararı → sahibin işlemi).
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import {
  SIMILAR_LISTINGS_LIMIT,
  type AdminCategoryDetail,
  type AdminListingDetail,
  type ListingDetail,
  type ListingSearchResponse,
  type MyListing,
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

const jpeg = (background: string) =>
  sharp({ create: { width: 640, height: 480, channels: 3, background } }).jpeg().toBuffer();

type Target = 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'REMOVED' | 'INACTIVE' | 'COMPLETED' | 'DELETED';

describe('İlan Detay (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', phone: '', tablet: '', headphones: '' };
  const field = { brand: '', storage: '', boxed: '', old: '' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    storage = app.get(PhotoStorage);

    const passwordHash = await hashPassword(PASSWORD);
    const accounts = [
      ['yonetici', 'ADMIN', 'Ayşe', 'Yönetici'],
      ['moderator', 'MODERATOR', 'Mehmet', 'Moderatör'],
      ['satici', 'MEMBER', 'İrem', 'çakır'], // küçük harfli soyadı: baş harf Türkçe büyütülür ("Ç.")
      ['alici', 'MEMBER', 'Burak', 'Alıcı'],
      ['askida', 'MEMBER', 'Selin', 'Askı'],
    ] as const;
    for (const [name, role, firstName, lastName] of accounts) {
      const u = await prisma.user.create({
        data: {
          email: testEmail(name),
          passwordHash,
          firstName,
          lastName,
          role,
          status: 'ACTIVE',
          phone: '0500 000 00 00',
          showPhone: false,
        },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }

    const admin = as('yonetici');
    const create = async (name: string, parentId?: string) =>
      ((await admin.post(CATEGORIES, { name: cat(name), ...(parentId && { parentId }) }).expect(201)).body as AdminCategoryDetail)
        .id;
    category.main = await create('Elektronik');
    category.phone = await create('Telefon', category.main);
    category.tablet = await create('Tablet', category.main);
    const addField = async (body: object) => {
      const fields = ((await admin.post(`${CATEGORIES}/${category.phone}/fields`, body).expect(201)).body as AdminCategoryDetail)
        .fields;
      return fields[fields.length - 1].key;
    };
    field.brand = await addField({ label: 'Marka', type: 'SELECT', options: ['Apple', 'Samsung'], required: true });
    field.storage = await addField({ label: 'Hafıza (GB)', type: 'NUMBER' });
    field.boxed = await addField({ label: 'Kutusu var', type: 'BOOLEAN' });
    field.old = await addField({ label: 'Eski alan', type: 'TEXT' });
  });

  afterAll(async () => {
    // Yalnız bu testin oluşturduğu kimlikler silinir (önekle arama başka verilere dokunabilir)
    const userIds = Object.values(userId);
    const subIds = [category.phone, category.tablet, category.headphones].filter(Boolean);
    const categoryIds = [...subIds, category.main].filter(Boolean);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    const listingIds = listings.map((l) => l.id);
    await prisma.auditLog.deleteMany({ where: { targetId: { in: [...listingIds, ...userIds, ...categoryIds] } } });
    await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
    for (const id of listingIds) await rm(path.join(storage.root, 'listings', id), { recursive: true, force: true });
    await prisma.category.deleteMany({ where: { id: { in: subIds } } });
    await prisma.category.deleteMany({ where: { id: category.main } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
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
  const detail = async (no: number, who = 'alici') => (await as(who).get(`${LISTINGS}/${no}`).expect(200)).body as ListingDetail;

  /** Gerçek akışla ilan; `photos` adet fotoğraf (farklı renklerde) */
  async function listing(
    title: string,
    to: Target,
    opts: { owner?: string; categoryId?: string; photos?: number; attributes?: Record<string, unknown> } = {},
  ): Promise<MyListing> {
    const { owner = 'satici', categoryId = category.phone, photos = 1 } = opts;
    const who = as(owner);
    const attributes = opts.attributes ?? (categoryId === category.phone ? { [field.brand]: 'Apple' } : {});
    const l = (
      await who
        .post(MY, {
          createKey: randomUUID(),
          categoryId,
          title,
          description: 'Kutusu ve faturası duruyor.\nEkranında çizik yok, pil sağlığı %90.',
          price: 12500.5,
          condition: 'USED',
          city: 'İstanbul',
          attributes,
        })
        .expect(201)
    ).body as MyListing;
    if (to === 'DRAFT') return l;
    const colors = ['#3366aa', '#aa3366', '#33aa66'];
    for (let i = 0; i < photos; i++) await who.upload(`${MY}/${l.id}/photos`, await jpeg(colors[i % colors.length])).expect(201);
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

  /** Erişim kapalı: hiç olmayan ilanla birebir aynı yanıt (varlık ele verilmez) */
  async function expectHidden(no: number, who: string) {
    const res = await as(who).get(`${LISTINGS}/${no}`).expect(404);
    expect(res.body).toMatchObject({ code: 'LISTING_NOT_FOUND', message: 'İlan bulunamadı' });
    expect(Object.keys(res.body).sort()).toEqual(['code', 'message', 'requestId']);
  }

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. aramadan açılan kart: başlık, fiyat, özellikler ve kategori aynı ilana ait', async () => {
    const w = word('detay');
    const l = await listing(`${w} iPhone 13 Pro`, 'PUBLISHED', {
      photos: 3,
      attributes: { [field.brand]: 'Apple', [field.storage]: 256, [field.boxed]: false },
    });
    await listing(`${w} başka ilan`, 'PUBLISHED', { owner: 'alici' });

    const [card] = (await as('alici').get(`${LISTINGS}?q=${encodeURIComponent(`${w} iphone`)}`).expect(200)).body
      .items as ListingSearchResponse['items'];
    expect(card.id).toBe(l.id);

    const d = await detail(card.number);
    expect(d).toMatchObject({
      id: l.id,
      number: l.number,
      title: `${w} iPhone 13 Pro`,
      description: 'Kutusu ve faturası duruyor.\nEkranında çizik yok, pil sağlığı %90.',
      price: 12500.5,
      currency: 'TRY',
      category: {
        id: category.phone,
        name: cat('Telefon'),
        parent: { id: category.main, name: cat('Elektronik') },
      },
      condition: 'USED',
      brand: null,
      city: 'İstanbul',
      stock: 1,
      isOwn: false,
    });
    // Özellikler kategorideki sırayla ve etiketleriyle; "false" da bir değerdir (Kutusu var: Hayır)
    expect(d.attributes).toEqual([
      { key: field.brand, label: 'Marka', value: 'Apple' },
      { key: field.storage, label: 'Hafıza (GB)', value: 256 },
      { key: field.boxed, label: 'Kutusu var', value: false },
    ]);
    expect(d.publishedAt).toBe(card.publishedAt);
    expect(Date.parse(d.publishedAt)).toBeGreaterThan(Date.now() - 60_000);

    // Yanıtta yalnız tanımlı alanlar; sahip kimliği, durum, gerekçe, arama metni yok. Kargo, fatura, garanti ve taksit işareti karar #81.
    expect(Object.keys(d).sort()).toEqual(
      [
        'attributes', 'brand', 'category', 'city', 'condition', 'currency', 'description', 'id', 'isOwn', 'number', 'photos', 'price',
        'publishedAt', 'seller', 'similar', 'stock', 'title', 'sellerListings',
        'shippingPayer', 'shippingFee', 'hasInvoice', 'warranty', 'maxInstallments', 'questionCount', 'rating',
      ].sort(),
    );
    // Karar #87: değerlendirmesi olmayan ilanın ve satıcının puanı yok
    expect(d).toMatchObject({ shippingPayer: 'SELLER', shippingFee: null, hasInvoice: null, warranty: null, maxInstallments: 12, questionCount: 0, rating: null });
    const raw = JSON.stringify(d);
    for (const secret of [userId.satici, testEmail('satici'), '0500 000 00 00', 'PUBLISHED', 'searchText']) expect(raw).not.toContain(secret);

    // Kendi ilanı: aynı içerik, isOwn işaretli
    expect(await detail(l.number, 'satici')).toMatchObject({ id: l.id, isOwn: true });
  });

  it('1. satıcı özeti: ad + soyadın baş harfi, üyelik tarihi; telefon yalnız izin verilirse (karar #12)', async () => {
    const l = await listing(`${word('satici')} satıcı özeti`, 'PUBLISHED');
    const { createdAt, sellerHandle } = await prisma.user.findUniqueOrThrow({ where: { id: userId.satici } });

    // Karar #81: satıcı sayfasının adresi, listelenen ilan sayısı ve e-posta doğrulaması (bu hesap doğrulanmadı)
    const d = await detail(l.number);
    expect(d.seller.listingCount).toBeGreaterThanOrEqual(1);
    expect(d.seller).toEqual({
      handle: sellerHandle,
      listingCount: d.seller.listingCount,
      emailVerified: false,
      displayName: 'İrem Ç.',
      initials: 'İÇ',
      memberSince: createdAt.toISOString(),
      rating: null,
      phone: null,
      phoneForMembers: false,
    });

    await prisma.user.update({ where: { id: userId.satici }, data: { showPhone: true } });
    expect((await detail(l.number)).seller.phone).toBe('0500 000 00 00');
    await prisma.user.update({ where: { id: userId.satici }, data: { showPhone: false } });
  });

  it('1. pasife alınan alan ve kategoride tanımı olmayan anahtar gösterilmez; boş değer gösterilmez', async () => {
    const l = await listing(`${word('alan')} alan kuralları`, 'PUBLISHED', {
      attributes: { [field.brand]: 'Samsung', [field.old]: 'Gösterilmemeli', [field.storage]: null },
    });
    expect((await detail(l.number)).attributes.map((a) => a.label)).toEqual(['Marka', 'Eski alan']);

    const phone = (await as('yonetici').get(`${CATEGORIES}/${category.phone}`).expect(200)).body as AdminCategoryDetail;
    const old = phone.fields.find((f) => f.key === field.old)!;
    await as('yonetici').post(`${CATEGORIES}/${category.phone}/fields/${old.id}/deactivate`).expect(200);
    // Eski veri (tanımı silinmiş anahtar) doğrudan veritabanına yazılır
    await prisma.listing.update({
      where: { id: l.id },
      data: { attributes: { [field.brand]: 'Samsung', [field.old]: 'Gösterilmemeli', tanimsiz: 'gizli' } },
    });

    const d = await detail(l.number);
    expect(d.attributes).toEqual([{ key: field.brand, label: 'Marka', value: 'Samsung' }]);
    expect(JSON.stringify(d)).not.toContain('gizli');
    await as('yonetici').post(`${CATEGORIES}/${category.phone}/fields/${old.id}/activate`).expect(200);
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. kapak ve küçük fotoğraflar: sıra korunur, ilk fotoğraf kapak; büyük ve küçük boy başka üyeye açılır', async () => {
    const l = await listing(`${word('foto')} üç fotoğraflı`, 'PUBLISHED', { photos: 3 });
    const mine = (await as('satici').get(`${MY}/${l.id}`).expect(200)).body as MyListing;
    const d = await detail(l.number);

    expect(d.photos.map((p) => p.id)).toEqual(mine.photos.map((p) => p.id));
    expect(d.photos.map((p) => p.isCover)).toEqual([true, false, false]);
    for (const p of d.photos) {
      expect(p).toMatchObject({ url: `/api/v1/listing-photos/${p.id}/lg`, thumbUrl: `/api/v1/listing-photos/${p.id}/sm` });
      expect(p.width).toBeGreaterThan(0);
      const lg = await as('alici').get(p.url).expect(200);
      expect(lg.headers['content-type']).toBe('image/webp');
      await as('alici').get(p.thumbUrl).expect(200);
    }
  });

  it('2. fotoğraf önbelleği: tarayıcı her gösterimde sorar (no-cache); değişmeyen fotoğraf 304 ile gövdesiz döner', async () => {
    const l = await listing(`${word('etag')} önbellek`, 'PUBLISHED');
    const [photo] = (await detail(l.number)).photos;

    const first = await as('alici').get(photo.url).expect(200);
    expect(first.headers['cache-control']).toBe('private, no-cache');
    const etag = first.headers.etag as string;
    expect(etag).toBe(`"${photo.id}-lg"`);

    const again = await as('alici').get(photo.url).set('If-None-Match', etag).expect(304);
    expect(again.body).toEqual({});
    expect(again.headers['content-type']).toBeUndefined();
    await as('alici').get(photo.url).set('If-None-Match', `W/${etag}, "baska"`).expect(304);
    // Küçük boyun kendi ETag'i var: büyük boyun ETag'iyle 304 alınmaz
    await as('alici').get(photo.thumbUrl).set('If-None-Match', etag).expect(200);

    // Dosyası diskte olmayan fotoğraf: 404, saklanmaz ve ETag taşımaz (ETag ile sorulsa da 304 değil)
    const { thumbKey } = await prisma.listingPhoto.findUniqueOrThrow({ where: { id: photo.id } });
    await rm(storage.absolute(thumbKey), { force: true });
    const missing = await as('alici').get(photo.thumbUrl).set('If-None-Match', `"${photo.id}-sm"`).expect(404);
    expect(missing.body.code).toBe('PHOTO_NOT_FOUND');
    expect(missing.headers['cache-control']).toBe('private, no-store'); // varsayılan başlık (karar #106)
    expect(missing.headers.etag ?? '').not.toContain(photo.id);
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. bağlantı ikinci aktif hesapta ve misafirde de aynı ilanı açar (karar #63)', async () => {
    const l = await listing(`${word('paylas')} paylaşılan ilan`, 'PUBLISHED');
    // Benzer ilanların "Sizin ilanınız" işareti görüntüleyene göre değişir; ilanın kendisi herkese aynı
    const same = (d: ListingDetail) => ({
      ...d,
      isOwn: null,
      similar: d.similar.map((s) => s.id),
      sellerListings: d.sellerListings.map((s) => s.id),
    });
    const forOwner = await detail(l.number, 'satici');
    expect(forOwner.isOwn).toBe(true);
    for (const who of ['alici', 'moderator', 'yonetici']) {
      const d = await detail(l.number, who);
      expect(d.isOwn).toBe(false);
      expect(same(d)).toEqual(same(forOwner));
    }

    const guest = await http().get(`${LISTINGS}/${l.number}`).expect(200);
    expect(guest.body.isOwn).toBe(false);
    expect(same(guest.body as ListingDetail)).toEqual(same(forOwner));
    expect(guest.headers['cache-control']).toBe('private, no-cache');
    await http().get(forOwner.photos[0].url).expect(200);
  });

  it('misafir: satıcının telefonu yanıtta hiç yok, yalnız "var" bilgisi; giriş yapan görür (karar #63)', async () => {
    const phone = '0500 000 11 22';
    await prisma.user.update({ where: { id: userId.satici }, data: { phone, showPhone: true } });
    const l = await listing(`${word('telefon')} telefonlu`, 'PUBLISHED');
    const guest = await http().get(`${LISTINGS}/${l.number}`).expect(200);
    expect(guest.text).not.toContain(phone);
    expect(guest.text).not.toContain('@'); // e-posta da yok
    expect(guest.body.seller).toMatchObject({ phone: null, phoneForMembers: true });
    expect((await detail(l.number, 'alici')).seller).toMatchObject({ phone, phoneForMembers: false });

    // Paylaşmıyorsa misafire "var" bilgisi de gitmez
    await prisma.user.update({ where: { id: userId.satici }, data: { showPhone: false } });
    const hidden = await http().get(`${LISTINGS}/${l.number}`).expect(200);
    expect(hidden.body.seller).toMatchObject({ phone: null, phoneForMembers: false });
    await prisma.user.update({ where: { id: userId.satici }, data: { phone: null } });
  });

  it('misafir: yayında olmayan ilan ve fotoğrafı yok; hiç olmayan ilanla aynı yanıt (karar #63)', async () => {
    const missing = (await http().get(`${LISTINGS}/2147483647`).expect(404)).body;
    for (const status of ['DRAFT', 'PENDING_REVIEW', 'REJECTED', 'INACTIVE', 'COMPLETED', 'REMOVED', 'DELETED'] as const) {
      const l = await listing(`${word('gizli')} ${status}`, 'PUBLISHED');
      const { photos } = await detail(l.number);
      await prisma.listing.update({ where: { id: l.id }, data: { status } });
      const res = await http().get(`${LISTINGS}/${l.number}`).expect(404);
      expect({ ...res.body, requestId: '' }).toEqual({ ...missing, requestId: '' });
      for (const size of [photos[0].url, photos[0].thumbUrl]) {
        await http().get(size).expect(404);
        await http().get(size).set('If-None-Match', `"${photos[0].id}-lg"`).expect(404);
      }
    }
    // Askıdaki satıcının yayındaki ilanı ve fotoğrafı da kapanır
    const l = await listing(`${word('aski')} askıdaki`, 'PUBLISHED', { owner: 'askida' });
    const { photos } = await detail(l.number);
    await http().get(photos[0].url).expect(200);
    await prisma.user.update({ where: { id: userId.askida }, data: { status: 'SUSPENDED' } });
    await http().get(`${LISTINGS}/${l.number}`).expect(404);
    await http().get(photos[0].url).expect(404);
    await prisma.user.update({ where: { id: userId.askida }, data: { status: 'ACTIVE' } });
  });

  it('3. hatalı ilan numarası 400; olmayan numara 404', async () => {
    for (const bad of ['abc', '0', '012', '-5', '1e3', '1.5', '99999999999']) {
      await as('alici').get(`${LISTINGS}/${bad}`).expect(400);
    }
    await expectHidden(2_147_483_647, 'alici');
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. ilan kaldırılınca ikinci hesap için ilan ve fotoğraf bağlantıları kapanır (önbellekteki kopya dahil)', async () => {
    const l = await listing(`${word('kaldir')} kaldırılacak`, 'PUBLISHED', { photos: 2 });
    const d = await detail(l.number);
    const etags: Record<string, string> = {};
    for (const p of d.photos) {
      for (const url of [p.url, p.thumbUrl]) etags[url] = (await as('alici').get(url).expect(200)).headers.etag as string;
    }

    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    await mod.post(`${ADMIN}/${l.id}/remove`, { version, reason: 'Yasaklı ürün satılamaz.' }).expect(200);

    await expectHidden(l.number, 'alici');
    for (const [url, etag] of Object.entries(etags)) {
      await as('alici').get(url).expect(404);
      // Tarayıcı önbellekteki kopyayı sorduğunda da 304 değil 404: saklı kopya gösterilmez
      await as('alici').get(url).set('If-None-Match', etag).expect(404);
    }
    // Sahibi kendi fotoğrafını görmeye devam eder (İlanlarım), ama herkese açık sayfa sahibine de kapalı
    await as('satici').get(d.photos[0].url).expect(200);
    await expectHidden(l.number, 'satici');
  });

  it('4. yayında olmayan hiçbir ilan açılmaz: sahibi ve yetkililer dahil, olmayan ilanla aynı yanıt', async () => {
    const w = word('durum');
    const statuses: Target[] = ['DRAFT', 'PENDING_REVIEW', 'REJECTED', 'INACTIVE', 'COMPLETED', 'DELETED'];
    for (const s of statuses) {
      const l = await listing(`${w} ${s}`, s);
      for (const who of ['alici', 'satici', 'moderator', 'yonetici']) await expectHidden(l.number, who);
    }
  });

  it('4. askıdaki kullanıcının ilanı açılmaz, fotoğrafı da; hesap etkinleşince geri gelir (karar #23)', async () => {
    const l = await listing(`${word('aski')} askıdaki satıcı`, 'PUBLISHED', { owner: 'askida' });
    const [photo] = (await detail(l.number)).photos;
    const etag = (await as('alici').get(photo.url).expect(200)).headers.etag as string;

    await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200); // karar #93: hassas işlem
    await as('yonetici').post(`/api/v1/admin/users/${userId.askida}/suspend`, { reason: 'Kurallara aykırı davranış' }).expect(200);
    await expectHidden(l.number, 'alici');
    await as('alici').get(photo.url).set('If-None-Match', etag).expect(404);

    await as('yonetici').post(`/api/v1/admin/users/${userId.askida}/activate`, {}).expect(200);
    sid.askida = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail('askida'), password: PASSWORD }));
    expect((await detail(l.number)).id).toBe(l.id);
  });

  // ── Benzer ilanlar ─────────────────────────────────────────────────────────
  it('benzer ilanlar: aynı alt kategoriden, en yeni önce, bu ilan ve gizli ilanlar hariç, en fazla 4', async () => {
    // Bu test kendi alt kategorisini kullanır: başka testlerin telefon ilanları karışmaz
    const sub = (category.headphones = ((await as('yonetici').post(CATEGORIES, { name: cat('Kulaklık'), parentId: category.main }).expect(201))
      .body as AdminCategoryDetail).id);
    const w = word('benzer');
    const opts = { categoryId: sub };
    const main = await listing(`${w} ana ilan`, 'PUBLISHED', opts);
    const older = [];
    for (let i = 1; i <= 5; i++) older.push(await listing(`${w} benzer ${i}`, 'PUBLISHED', opts));
    await listing(`${w} pasif`, 'INACTIVE', opts);
    await listing(`${w} bekleyen`, 'PENDING_REVIEW', opts);
    await listing(`${w} tablet`, 'PUBLISHED', { categoryId: category.tablet });

    const d = await detail(main.number);
    expect(d.attributes).toEqual([]);
    expect(d.similar).toHaveLength(SIMILAR_LISTINGS_LIMIT);
    // Onay sırası = yayın sırası: en son onaylanan (benzer 5) en üstte
    expect(d.similar.map((s) => s.title)).toEqual([5, 4, 3, 2].map((i) => `${w} benzer ${i}`));
    // "Sizin ilanınız" işareti görüntüleyene göre: başka üyeye hiçbiri, satıcıya hepsi kendi ilanı
    expect(d.similar.every((s) => !s.isOwn)).toBe(true);
    expect((await detail(main.number, 'satici')).similar.every((s) => s.isOwn)).toBe(true);
    // Benzer kartında da sahip bilgisi yok (arama kartıyla aynı biçim)
    expect(Object.keys(d.similar[0]).sort()).toEqual(
      ['categoryPath', 'city', 'condition', 'coverThumbUrl', 'currency', 'id', 'isOwn', 'number', 'photoCount', 'price', 'publishedAt', 'rating', 'secondThumbUrl', 'title'].sort(),
    );

    // Benzer ilanın sahibi askıya alınınca listeden düşer
    const otherOwner = await listing(`${w} askıdaki`, 'PUBLISHED', { ...opts, owner: 'askida' });
    expect((await detail(main.number)).similar[0].id).toBe(otherOwner.id);
    await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200); // karar #93: hassas işlem
    await as('yonetici').post(`/api/v1/admin/users/${userId.askida}/suspend`, { reason: 'Kurallara aykırı davranış' }).expect(200);
    expect((await detail(main.number)).similar.map((s) => s.id)).not.toContain(otherOwner.id);
    await as('yonetici').post(`/api/v1/admin/users/${userId.askida}/activate`, {}).expect(200);

    // Kategori (ya da ana kategorisi) kapatılınca ilan herkese kapanır (karar #69); açılınca kendiliğinden geri gelir.
    // İlanın durumu değişmez. Ayrıntılı denetim: test/urun-bilgisi.e2e-spec.ts
    await as('yonetici').post(`${CATEGORIES}/${sub}/deactivate`).expect(200);
    await http().get(`${LISTINGS}/${main.number}`).expect(404);
    await as('yonetici').post(`${CATEGORIES}/${sub}/activate`).expect(200);
    await as('yonetici').post(`${CATEGORIES}/${category.main}/deactivate`).expect(200);
    await http().get(`${LISTINGS}/${main.number}`).expect(404);
    await as('yonetici').post(`${CATEGORIES}/${category.main}/activate`).expect(200);
    expect((await detail(main.number)).category).toMatchObject({ id: sub });
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: main.id } })).status).toBe('PUBLISHED');
  });

  it('çıkış yapınca yayında olmayan ilanının fotoğrafı kapanır: ortak bilgisayarda sonraki kişi önbellekten göremez', async () => {
    const l = await listing(`${word('cikis')} ortak bilgisayar`, 'PUBLISHED');
    const [photo] = (await detail(l.number)).photos;
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
    const login = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail('satici'), password: PASSWORD }));
    const etag = (await http().get(photo.url).set('Cookie', `sid=${login}`).expect(200)).headers.etag as string;

    await http().post('/api/v1/auth/logout').set('Cookie', `sid=${login}`).expect(204);
    await http().get(photo.url).set('Cookie', `sid=${login}`).set('If-None-Match', etag).expect(404);
  });
});
