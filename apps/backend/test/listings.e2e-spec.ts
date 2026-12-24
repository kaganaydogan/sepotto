/**
 * Yeni İlan Oluştur — temel akış + kural ve güvenlik kontrolleri.
 * Gerçek veritabanını ve gerçek disk klasörünü kullanır; kendi kullanıcılarını, kategorilerini, ilanlarını ve
 * fotoğraf dosyalarını oluşturur, sonunda hepsini siler. Seed verisine dokunmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { AdminCategoryDetail, MyListing } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';
import { DEFAULT_THROTTLE } from '../src/app.module.js';
import { PHOTO_THROTTLE } from '../src/listings/listing-photos.controller.js';
import { NEW_LISTINGS_PER_DAY, OPEN_LISTINGS_MAX } from '../src/listings/listings.service.js';
import { PHOTO_UPLOAD_THROTTLE } from '../src/listings/my-listings.controller.js';
import { expectNoMetadata, gpsPhoto } from './gps-photo.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const cat = (name: string) => `E2E ${runId} ${name}`;
const PASSWORD = 'Dogru1234';
const API = '/api/v1/my/listings';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

/** Deneme fotoğrafı: düz renkli JPEG/PNG */
async function image(format: 'jpeg' | 'png', color: string): Promise<Buffer> {
  const img = sharp({ create: { width: 900, height: 600, channels: 3, background: color } });
  return format === 'jpeg' ? img.jpeg().toBuffer() : img.png().toBuffer();
}

describe('Yeni İlan Oluştur (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const ids: Record<string, string> = {};
  /** Testin kategorileri: Otomobil (Kilometre zorunlu sayı, Yakıt zorunlu seçenek), Daire (Eşyalı evet/hayır, Not metin) */
  const c = { root: '', car: '', flat: '', inactive: '' };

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
      ['uye', 'MEMBER'],
      ['baska', 'MEMBER'],
      ['cok', 'MEMBER'],
    ] as const;
    for (const [name, role] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
        select: { id: true },
      });
      ids[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }

    // Kategoriler yönetim API'si üzerinden (gerçek akış)
    const admin = as('yonetici');
    const create = async (name: string, parentId?: string) =>
      ((await admin.post('/api/v1/admin/categories', { name: cat(name), ...(parentId && { parentId }) }).expect(201)).body as AdminCategoryDetail).id;
    c.root = await create('Vasıta');
    c.car = await create('Otomobil', c.root);
    c.flat = await create('Daire', c.root);
    c.inactive = await create('Kapalı', c.root);
    const field = (id: string, body: object) => admin.post(`/api/v1/admin/categories/${id}/fields`, body).expect(201);
    await field(c.car, { label: 'Kilometre', type: 'NUMBER', required: true });
    await field(c.car, { label: 'Yakıt', type: 'SELECT', required: true, options: ['Benzin', 'Dizel'] });
    await field(c.flat, { label: 'Eşyalı', type: 'BOOLEAN', required: true });
    await field(c.flat, { label: 'Not', type: 'TEXT', required: false });
    await admin.post(`/api/v1/admin/categories/${c.inactive}/deactivate`).expect(200);
  });

  afterAll(async () => {
    const owners = { owner: { email: { startsWith: `e2e-${runId}-` } } };
    const listings = await prisma.listing.findMany({ where: owners, select: { id: true } });
    await prisma.listing.deleteMany({ where: owners }); // fotoğraf ve durum geçmişi kayıtları da silinir (cascade)
    for (const l of listings) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
    const mine = { name: { startsWith: `E2E ${runId}` } };
    const created = await prisma.category.findMany({ where: mine, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: created.map((x) => x.id) } } });
    await prisma.category.deleteMany({ where: { ...mine, parentId: { not: null } } });
    await prisma.category.deleteMany({ where: mine });
    // Askı denemesinin işlem kaydı (user.suspend) da silinir: yönetim panelindeki "Son işlemler"de kalmasın
    const users = await prisma.user.findMany({ where: { email: { startsWith: `e2e-${runId}-` } }, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: users.map((u) => u.id) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (p: string) => http().get(p).set('Cookie', `sid=${sid[who]}`),
    post: (p: string, body: object = {}) => http().post(p).set('Cookie', `sid=${sid[who]}`).send(body),
    patch: (p: string, body: object = {}) => http().patch(p).set('Cookie', `sid=${sid[who]}`).send(body),
    put: (p: string, body: object = {}) => http().put(p).set('Cookie', `sid=${sid[who]}`).send(body),
    del: (p: string) => http().delete(p).set('Cookie', `sid=${sid[who]}`),
    upload: (p: string, file: Buffer, name = 'foto.jpg', contentType = 'image/jpeg') =>
      http().post(p).set('Cookie', `sid=${sid[who]}`).attach('photo', file, { filename: name, contentType }),
  });
  const me = as('uye');

  async function newDraft(body: object = {}): Promise<MyListing> {
    return (await me.post(API, { createKey: randomUUID(), ...body }).expect(201)).body as MyListing;
  }
  /** Onaya gönderilebilir, eksiksiz bir Otomobil ilanı (1 fotoğraflı) */
  async function completeCarListing(): Promise<MyListing> {
    const l = await newDraft({
      categoryId: c.car,
      title: 'Temiz aile aracı',
      description: 'Bakımları yetkili serviste yapıldı, boyasız ve hasarsız.',
      price: 750000,
      condition: 'USED',
      city: 'İstanbul',
      attributes: { kilometre: 85000, yakit: 'Benzin' },
    });
    await me.upload(`${API}/${l.id}/photos`, await image('jpeg', '#336699')).expect(201);
    return l;
  }

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. iki kategori: her birinde yalnız kendi özel alanları kabul edilir, diğerinin değerleri atılır', async () => {
    // Formun kullandığı liste: her alt kategori kendi alanlarıyla gelir
    const options = (await me.get('/api/v1/categories').expect(200)).body as { id: string; children: { id: string; fields: { key: string }[] }[] }[];
    const root = options.find((o) => o.id === c.root)!;
    expect(root.children.find((x) => x.id === c.car)!.fields.map((f) => f.key)).toEqual(['kilometre', 'yakit']);
    expect(root.children.find((x) => x.id === c.flat)!.fields.map((f) => f.key)).toEqual(['esyali', 'not']);
    expect(root.children.find((x) => x.id === c.inactive)).toBeUndefined(); // pasif alt kategori listede yok

    // Otomobil seçiliyken Daire'nin alanı gönderilse bile saklanmaz
    const l = await newDraft({ categoryId: c.car, attributes: { kilometre: 1200, esyali: true, uydurma: 'x' } });
    expect(l.attributes).toEqual({ kilometre: 1200 });
    expect(l.category).toMatchObject({ id: c.car, name: cat('Otomobil'), parentId: c.root, parentName: cat('Vasıta') });

    // Kategori Daire'ye çevrilince Otomobil'in değerleri düşer, Daire'nin alanları geçerli olur
    const flat = (await me.patch(`${API}/${l.id}`, { categoryId: c.flat, attributes: { kilometre: 1200, esyali: false, not: ' Güney cephe ' }, contentVersion: l.contentVersion }).expect(200))
      .body as MyListing;
    expect(flat.attributes).toEqual({ esyali: false, not: 'Güney cephe' });
  });

  it('1. özel alan türü sunucuda denetlenir (sayı, listedeki seçenek, evet/hayır)', async () => {
    const res = await me
      .post(API, { createKey: randomUUID(), categoryId: c.car, attributes: { kilometre: 'çok', yakit: 'Elektrik' } })
      .expect(400);
    expect(res.body.fieldErrors).toMatchObject({
      'attributes.kilometre': ['Kilometre sayı olmalı'],
      'attributes.yakit': ['Yakıt için listeden bir seçenek seçin'],
    });
    const bool = await me.post(API, { createKey: randomUUID(), categoryId: c.flat, attributes: { esyali: 'evet' } }).expect(400);
    expect(bool.body.fieldErrors['attributes.esyali']).toEqual(['Eşyalı evet veya hayır olmalı']);
  });

  it('1. ana kategori, pasif alt kategori veya olmayan kategori seçilemez', async () => {
    for (const categoryId of [c.root, c.inactive, randomUUID()]) {
      const res = await me.post(API, { createKey: randomUUID(), categoryId }).expect(400);
      expect(res.body.fieldErrors.categoryId[0]).toContain('seçilemez');
    }
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. eksik form taslak kaydedilir; yeniden açınca veriler korunur', async () => {
    const draft = await newDraft({ title: '  Bisiklet  ' }); // yalnız başlık
    expect(draft).toMatchObject({ status: 'DRAFT', title: 'Bisiklet', description: '', price: null, currency: 'TRY', category: null, photos: [] });
    expect(draft.number).toBeGreaterThan(0);

    await me.patch(`${API}/${draft.id}`, { categoryId: c.flat, title: 'Bisiklet', description: 'Az kullanıldı', price: 1250.5, condition: 'USED', brand: ' Bisan ', city: 'Bursa', stock: 3, attributes: { not: 'Mavi' }, contentVersion: draft.contentVersion }).expect(200);

    // "Sayfayı yeniden aç": sunucudan tekrar oku
    const reopened = (await me.get(`${API}/${draft.id}`).expect(200)).body as MyListing;
    expect(reopened).toMatchObject({
      status: 'DRAFT',
      title: 'Bisiklet',
      description: 'Az kullanıldı',
      price: 1250.5,
      currency: 'TRY',
      condition: 'USED',
      brand: 'Bisan',
      city: 'Bursa',
      stock: 3,
      attributes: { not: 'Mavi' },
      category: { id: c.flat },
    });
    const row = await prisma.listing.findUniqueOrThrow({ where: { id: draft.id } });
    // Marka da aranır; arama metni katlanır: Türkçe küçük harf ve 'ı' = 'i' (karar #69)
    expect(row.searchText).toBe('bisiklet bisan az kullanildi');
    expect(row.brandKey).toBe('bisan');
    expect(await prisma.listingStatusHistory.count({ where: { listingId: draft.id } })).toBe(1); // DRAFT kaydı
  });

  it('2. gönderilmeyen alan kayıtlı hâliyle kalır: eski sekmenin kaydı sonradan eklenen bilgiyi silmez (karar #108)', async () => {
    const full = { title: 'Eski sekme', description: 'Az kullanıldı', price: 1250.5, condition: 'USED', brand: 'Bisan', city: 'Bursa', shippingPayer: 'BUYER', shippingFee: 120, hasInvoice: true, warranty: 'ACTIVE', attributes: { kilometre: 1200, yakit: 'Dizel' } };
    const l = await newDraft({ categoryId: c.car, ...full });
    const patch = async (version: number, body: object) =>
      (await me.patch(`${API}/${l.id}`, { ...body, contentVersion: version }).expect(200)).body as MyListing;

    const titled = await patch(l.contentVersion, { title: 'Yeni başlık', attributes: { kilometre: 1300 } });
    expect(titled).toMatchObject({ ...full, category: { id: c.car }, title: 'Yeni başlık', attributes: { kilometre: 1300, yakit: 'Dizel' } });
    // Arama metni de tamamlanmış hâlden kurulur
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).searchText).toBe('yeni başlik bisan az kullanildi');

    const cleared = await patch(titled.contentVersion, { brand: null, shippingPayer: 'SELLER' });
    expect(cleared).toMatchObject({ brand: null, shippingPayer: 'SELLER', shippingFee: null, city: 'Bursa', price: 1250.5 });
    // Kategori değişince eskisinin özellikleri taşınmaz
    expect((await patch(cleared.contentVersion, { categoryId: c.flat })).attributes).toEqual({});
  });

  it('2. ilan sınırları: açık ilan ve günlük yeni ilan; aynı anda gelen istekler de aşamaz; yayımlanan sayılmaz (karar #108)', async () => {
    const many = as('cok');
    const rows = (count: number, data: object) =>
      prisma.listing.createMany({ data: Array.from({ length: count }, () => ({ ownerId: ids.cok, title: 'Sınır', ...data })) });
    const open = () => many.post(API, { createKey: randomUUID(), title: 'Sınır' });
    await rows(60, { status: 'PUBLISHED', publishedAt: new Date() });
    await rows(OPEN_LISTINGS_MAX, { status: 'PENDING_REVIEW', publishedAt: new Date() }); // yayındayken düzenlenmiş, onay bekliyor
    await rows(OPEN_LISTINGS_MAX - 3, { status: 'DRAFT' });
    await rows(1, { status: 'REJECTED' });

    // Son iki yer için dört istek aynı anda
    const race = await Promise.all([open(), open(), open(), open()]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 201, 409, 409]);
    expect(race.find((r) => r.status === 409)?.body.code).toBe('OPEN_LISTINGS_LIMIT');
    expect(await prisma.listing.count({ where: { ownerId: ids.cok, status: { in: ['DRAFT', 'REJECTED'] } } })).toBe(OPEN_LISTINGS_MAX);
    // Yer kalmasa da aynı anahtarla yeniden deneme ilk ilanı verir
    const key = (await prisma.listing.findFirstOrThrow({ where: { ownerId: ids.cok, createKey: { not: null } } })).createKey;
    await many.post(API, { createKey: key, title: 'Sınır' }).expect(201);

    // Silip yeniden açarak günlük sınır aşılamaz; ertesi gün açılır
    await prisma.listing.updateMany({ where: { ownerId: ids.cok, status: 'DRAFT' }, data: { status: 'DELETED' } });
    await rows(NEW_LISTINGS_PER_DAY - OPEN_LISTINGS_MAX, { status: 'DELETED' });
    expect((await open().expect(409)).body.code).toBe('NEW_LISTINGS_LIMIT');
    await prisma.listing.updateMany({ where: { ownerId: ids.cok }, data: { createdAt: new Date(Date.now() - 25 * 3_600_000) } });
    await open().expect(201);
  });

  it('3. yüklemenin ayrı istek sınırı var (karar #108)', async () => {
    const l = await newDraft({ title: 'Yükleme sınırı' });
    const res = await me.upload(`${API}/${l.id}/photos`, await image('jpeg', '#112233')).expect(201);
    expect(res.headers['x-ratelimit-limit']).toBe(String(PHOTO_UPLOAD_THROTTLE.limit));
  });

  it('2. aynı createKey ile çift tıklama tek taslak açar (aynı anda gelen istekler dahil)', async () => {
    const createKey = randomUUID();
    const [a, b] = await Promise.all([me.post(API, { createKey, title: 'Masa' }), me.post(API, { createKey, title: 'Masa' })]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
    const again = await me.post(API, { createKey, title: 'Masa' }).expect(201);
    expect(again.body.id).toBe(a.body.id);
    expect(await prisma.listing.count({ where: { ownerId: ids.uye, createKey } })).toBe(1);
  });

  it('2. biçim hataları alan adıyla döner; sunucunun belirlediği alanlar istemciden değiştirilemez', async () => {
    const bad = await me.post(API, { createKey: randomUUID(), price: -5, currency: 'GBP', title: 'x'.repeat(101) }).expect(400);
    expect(Object.keys(bad.body.fieldErrors).sort()).toEqual(['currency', 'price', 'title']);

    const decimals = await me.post(API, { createKey: randomUUID(), price: 10.555 }).expect(400);
    expect(decimals.body.fieldErrors.price).toEqual(['Fiyatta en fazla iki ondalık hane olabilir']);

    // Açıklama sınırı sistem ayarından (3000)
    const long = await me.post(API, { createKey: randomUUID(), description: 'a'.repeat(3001) }).expect(400);
    expect(long.body.fieldErrors.description).toEqual(['Açıklama en fazla 3000 karakter olabilir']);

    const l = await newDraft({ title: 'Durum denemesi' });
    await me.patch(`${API}/${l.id}`, { title: 'Durum denemesi', status: 'PUBLISHED', ownerId: ids.baska, number: 1, contentVersion: l.contentVersion }).expect(200);
    const row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    expect([row.status, row.ownerId, row.number]).toEqual(['DRAFT', ids.uye, l.number]);
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. iki geçerli fotoğraf: ilki kapak; sıra değişince başa geçen kapak olur', async () => {
    const l = await newDraft({ title: 'Fotoğraflı ilan' });
    const first = (await me.upload(`${API}/${l.id}/photos`, await image('jpeg', '#aa0000')).expect(201)).body as MyListing;
    expect(first.photos).toHaveLength(1);
    expect(first.photos[0]).toMatchObject({ isCover: true, width: 900, height: 600 });

    const second = (await me.upload(`${API}/${l.id}/photos`, await image('png', '#00aa00'), 'ikinci.png', 'image/png').expect(201)).body as MyListing;
    const [a, b] = second.photos;
    expect([a.isCover, b.isCover]).toEqual([true, false]);

    // İkinciyi başa al: kapak o olur (kapak = ilk fotoğraf)
    const reordered = (await me.put(`${API}/${l.id}/photos/order`, { order: [b.id, a.id] }).expect(200)).body as MyListing;
    expect(reordered.photos.map((p) => [p.id, p.isCover])).toEqual([
      [b.id, true],
      [a.id, false],
    ]);
    // Yeniden açınca aynı
    const reopened = (await me.get(`${API}/${l.id}`).expect(200)).body as MyListing;
    expect(reopened.photos.map((p) => p.id)).toEqual([b.id, a.id]);

    // Eksik/yabancı liste reddedilir
    await me.put(`${API}/${l.id}/photos/order`, { order: [a.id] }).expect(409);
    await me.put(`${API}/${l.id}/photos/order`, { order: [a.id, randomUUID()] }).expect(409);

    // Kapak kaldırılınca sıradaki kapak olur, dosyalar diskten silinir
    const coverRow = await prisma.listingPhoto.findUniqueOrThrow({ where: { id: b.id } });
    expect(existsSync(storage.absolute(coverRow.storageKey))).toBe(true);
    const afterRemove = (await me.del(`${API}/${l.id}/photos/${b.id}`).expect(200)).body as MyListing;
    expect(afterRemove.photos.map((p) => [p.id, p.isCover])).toEqual([[a.id, true]]);
    expect(existsSync(storage.absolute(coverRow.storageKey))).toBe(false);
    expect(existsSync(storage.absolute(coverRow.thumbKey))).toBe(false);
  });

  it('3. türü veya içeriği geçersiz dosya reddedilir (adı .jpg olsa bile), boyutu büyük dosya reddedilir', async () => {
    const l = await newDraft({ title: 'Geçersiz dosya' });
    const fake = await me.upload(`${API}/${l.id}/photos`, Buffer.from('%PDF-1.7 bu bir fotoğraf değil'), 'foto.jpg', 'image/jpeg').expect(400);
    expect(fake.body.code).toBe('PHOTO_INVALID');

    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).gif().toBuffer();
    expect((await me.upload(`${API}/${l.id}/photos`, gif, 'a.jpg', 'image/jpeg').expect(400)).body.code).toBe('PHOTO_INVALID');

    // Yarısı kesik JPEG (bozuk dosya)
    const broken = (await image('jpeg', '#123456')).subarray(0, 300);
    expect((await me.upload(`${API}/${l.id}/photos`, broken).expect(400)).body.code).toBe('PHOTO_INVALID');

    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 1); // ayardaki sınır 5 MB
    const tooLarge = await me.upload(`${API}/${l.id}/photos`, big).expect(400);
    expect(tooLarge.body).toMatchObject({ code: 'PHOTO_TOO_LARGE', message: 'Fotoğraf en fazla 5 MB olabilir' });

    await me.post(`${API}/${l.id}/photos`).expect(400); // dosyasız
    expect(await prisma.listingPhoto.count({ where: { listingId: l.id } })).toBe(0);
  });

  it('3. fotoğraf adedi ayardaki sınırı (8) aşamaz; aynı anda yüklense bile', async () => {
    const l = await newDraft({ title: 'Çok fotoğraf' });
    const photo = await image('jpeg', '#777777');
    const results = await Promise.all(Array.from({ length: 10 }, () => me.upload(`${API}/${l.id}/photos`, photo)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(8);
    expect(results.filter((r) => r.status === 400).map((r) => r.body.code)).toEqual(['PHOTO_LIMIT', 'PHOTO_LIMIT']);
    const photos = await prisma.listingPhoto.findMany({ where: { listingId: l.id } });
    expect(photos).toHaveLength(8);
    expect(photos.filter((p) => p.isCover)).toHaveLength(1);
  });

  it('3. fotoğraf yeniden kodlanır, konum (EXIF) bilgisi silinir; erişim yalnız izinli kişilere', async () => {
    const l = await newDraft({ title: 'Konumlu fotoğraf' });
    const up = (await me.upload(`${API}/${l.id}/photos`, await gpsPhoto()).expect(201)).body as MyListing;
    const { url, thumbUrl } = up.photos[0];

    // Deneme fotoğrafında gerçekten konum var (yoksa test bir şey kanıtlamaz); büyük ve küçük boyda yok
    expect((await sharp(await gpsPhoto()).metadata()).exif?.toString('latin1')).toContain('GizliModel');
    await expectNoMetadata(me.get(url).expect('Content-Type', 'image/webp'));
    await expectNoMetadata(me.get(thumbUrl));

    const thumb = await me.get(thumbUrl).buffer(true).expect(200);
    expect((await sharp(thumb.body as Buffer).metadata()).width).toBeLessThanOrEqual(480);

    // Taslak sahibinin özel çalışmasıdır: başka üye, moderatör ve misafir göremez (hepsine "yok")
    await as('baska').get(url).expect(404);
    await as('moderator').get(url).expect(404);
    await as('yonetici').get(url).expect(404);
    await http().get(url).expect(404);
  });

  it('3. fotoğraf isteklerinin sınırı genel sınırdan geniştir (hızlı gezinmede resimler kırılmaz, karar #51)', async () => {
    expect(PHOTO_THROTTLE.limit).toBeGreaterThan(DEFAULT_THROTTLE.limit);
    const l = await newDraft({ title: 'Çok görüntülenen fotoğraf' });
    const up = (await me.upload(`${API}/${l.id}/photos`, await image('jpeg', '#336699')).expect(201)).body as MyListing;
    // Genel sınırın bir fazlası kadar istek: hepsi geçer (genel sınırda son istek 429 olurdu)
    for (let i = 0; i <= DEFAULT_THROTTLE.limit; i++) {
      await me.get(up.photos[0].thumbUrl).expect(200);
    }
    // Sınır yine vardır: yanıt başlığında fotoğrafa özel değer
    const res = await me.get(up.photos[0].thumbUrl).expect(200);
    expect(res.headers['x-ratelimit-limit']).toBe(String(PHOTO_THROTTLE.limit));
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. eksik ilan onaya gönderilemez; eksikler alan adlarıyla döner', async () => {
    const l = await newDraft({ categoryId: c.car, title: 'Kısa' });
    const res = await me.post(`${API}/${l.id}/submit`).expect(400);
    expect(res.body.code).toBe('LISTING_INCOMPLETE');
    expect(Object.keys(res.body.fieldErrors).sort()).toEqual(
      ['attributes.kilometre', 'attributes.yakit', 'city', 'condition', 'description', 'photos', 'price', 'title'].sort(),
    );
    const noCategory = await newDraft({ title: 'Kategorisiz ilan' });
    expect((await me.post(`${API}/${noCategory.id}/submit`).expect(400)).body.fieldErrors.categoryId).toEqual(['Kategori seçin']);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('DRAFT');
  });

  it('4. geçerli ilan onaya gider; çift tıklama ikinci başvuru oluşturmaz', async () => {
    const l = await completeCarListing();
    const [a, b] = await Promise.all([me.post(`${API}/${l.id}/submit`), me.post(`${API}/${l.id}/submit`)]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const ok = (a.status === 200 ? a : b).body as MyListing;
    expect(ok.status).toBe('PENDING_REVIEW');

    // Onay bekleyen ilanın fotoğrafını moderatör (inceleme için) görür; başka üye hâlâ göremez (yayında değil)
    await as('moderator').get(ok.photos[0].url).expect(200);
    await as('baska').get(ok.photos[0].url).expect(404);

    // Tek başvuru: durum geçmişinde tek "onaya gönderildi" kaydı
    const history = await prisma.listingStatusHistory.findMany({ where: { listingId: l.id }, orderBy: { createdAt: 'asc' } });
    expect(history.map((h) => [h.fromStatus, h.toStatus, h.actorId])).toEqual([
      [null, 'DRAFT', ids.uye],
      ['DRAFT', 'PENDING_REVIEW', ids.uye],
    ]);

    // Onay bekleyen ilan değiştirilemez, yeniden gönderilemez, fotoğrafı değiştirilemez
    expect((await me.patch(`${API}/${l.id}`, { title: 'Değişti', contentVersion: l.contentVersion }).expect(409)).body.code).toBe('LISTING_STATE_CONFLICT');
    await me.post(`${API}/${l.id}/submit`).expect(409);
    await me.upload(`${API}/${l.id}/photos`, await image('jpeg', '#000000')).expect(409);
    await me.del(`${API}/${l.id}/photos/${ok.photos[0].id}`).expect(409);
  });

  it('4. kategori sonradan pasife alınırsa ilan onaya gönderilemez', async () => {
    const admin = as('yonetici');
    const temp = ((await admin.post('/api/v1/admin/categories', { name: cat('Geçici'), parentId: c.root }).expect(201)).body as AdminCategoryDetail).id;
    const l = await newDraft({ categoryId: temp, title: 'Pasif kategori', description: 'Bu ilanın kategorisi kapatılacak.', price: 100, condition: 'NEW', city: 'Ankara' });
    await me.upload(`${API}/${l.id}/photos`, await image('jpeg', '#999999')).expect(201);
    await admin.post(`/api/v1/admin/categories/${temp}/deactivate`).expect(200);

    const res = await me.post(`${API}/${l.id}/submit`).expect(400);
    expect(res.body.fieldErrors.categoryId[0]).toContain('artık kullanılmıyor');
  });

  // ── Yetki ──────────────────────────────────────────────────────────────────
  it('başkasının ilanı: okuma, kaydetme, gönderme ve fotoğraf işlemleri 404 (varlığı ele verilmez)', async () => {
    const l = await completeCarListing();
    const other = as('baska');
    await other.get(`${API}/${l.id}`).expect(404);
    await other.patch(`${API}/${l.id}`, { title: 'Ele geçirildi', contentVersion: l.contentVersion }).expect(404);
    await other.post(`${API}/${l.id}/submit`).expect(404);
    await other.upload(`${API}/${l.id}/photos`, await image('jpeg', '#ffffff')).expect(404);
    await other.del(`${API}/${l.id}/photos/${randomUUID()}`).expect(404);
    await other.put(`${API}/${l.id}/photos/order`, { order: [randomUUID()] }).expect(404);
    // Moderatör de başkasının ilanını bu uçlardan düzenleyemez (inceleme ayrı uçlarda)
    await as('moderator').patch(`${API}/${l.id}`, { title: 'Moderatör', contentVersion: l.contentVersion }).expect(404);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).title).toBe('Temiz aile aracı');
  });

  it('oturumsuz istek 401; askıya alınan kullanıcı ilan veremez', async () => {
    await http().post(API).send({ createKey: randomUUID() }).expect(401);
    await http().get(`${API}/limits`).expect(401);

    const sus = await prisma.user.create({
      data: { email: testEmail('askida'), passwordHash: await hashPassword(PASSWORD), firstName: 'T', lastName: 'A', status: 'ACTIVE' },
    });
    const s = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail('askida'), password: PASSWORD }));
    await http().post(API).set('Cookie', `sid=${s}`).send({ createKey: randomUUID(), title: 'Önce' }).expect(201);
    await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200); // karar #93: hassas işlem
    await as('yonetici').post(`/api/v1/admin/users/${sus.id}/suspend`, { reason: 'Deneme amaçlı askı' }).expect(200);
    await http().post(API).set('Cookie', `sid=${s}`).send({ createKey: randomUUID(), title: 'Sonra' }).expect(401);
    expect(await prisma.listing.count({ where: { ownerId: sus.id } })).toBe(1);
  });

  it('form sınırları sistem ayarından gelir', async () => {
    const limits = (await me.get(`${API}/limits`).expect(200)).body;
    expect(limits).toEqual({
      maxPhotos: 8,
      maxPhotoSizeMb: 5,
      allowedPhotoTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxDescriptionLength: 3000,
    });
  });
});
