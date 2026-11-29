/**
 * İlan Düzenle — temel akış + güvenlik kontrolleri (karar #6, #49).
 * Gerçek veritabanını ve disk klasörünü kullanır; kendi kullanıcılarını, kategorilerini, ilanlarını oluşturur,
 * sonunda hepsini (fotoğraf dosyaları ve işlem kayıtları dahil) siler. Seed verisine dokunmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { access, rm } from 'node:fs/promises';
import path from 'node:path';
import type {
  AdminCategoryDetail,
  AdminListingDetail,
  AdminListingListResponse,
  ListingPhotoView,
  MyListing,
  MyListingListResponse,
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
const PASSWORD = 'Dogru1234';
const MY = '/api/v1/my/listings';
const ADMIN = '/api/v1/admin/listings';
const DESCRIPTION = 'Kutusu ve faturası duruyor, ekranında çizik yok.';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const jpeg = (background = '#3366aa') =>
  sharp({ create: { width: 640, height: 480, channels: 3, background } }).jpeg().toBuffer();

describe('İlan Düzenle (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const c = { phone: '', car: '', temp: '' };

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
    ] as const;
    for (const [name, role, lastName] of accounts) {
      await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName, role, status: 'ACTIVE' },
      });
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }

    const admin = as('yonetici');
    const create = async (name: string, parentId?: string) =>
      ((await admin.post('/api/v1/admin/categories', { name: cat(name), ...(parentId && { parentId }) }).expect(201))
        .body as AdminCategoryDetail).id;
    const electronics = await create('Elektronik');
    c.phone = await create('Telefon', electronics);
    c.temp = await create('Kapanacak', electronics);
    c.car = await create('Otomobil', await create('Vasıta'));
    await admin.post(`/api/v1/admin/categories/${c.car}/fields`, { label: 'Kilometre', type: 'NUMBER', required: true }).expect(201);
  });

  afterAll(async () => {
    const owners = { owner: { email: { startsWith: `e2e-${runId}-` } } };
    const listings = await prisma.listing.findMany({ where: owners, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: listings.map((l) => l.id) } } });
    await prisma.listing.deleteMany({ where: owners }); // fotoğraflar, bekleyen fotoğraflar, geçmiş: cascade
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
    patch: (p: string, body: object) => http().patch(p).set('Cookie', `sid=${sid[who]}`).send(body),
    del: (p: string) => http().delete(p).set('Cookie', `sid=${sid[who]}`),
    upload: (p: string, file: Buffer) =>
      http().post(p).set('Cookie', `sid=${sid[who]}`).attach('photo', file, { filename: 'foto.jpg', contentType: 'image/jpeg' }),
  });
  const me = as('uye');
  const mod = as('moderator');

  /** Fotoğraflı ilan oluşturur ve istenen duruma getirir (onaya gönderir, moderatör karar verir, sahibi pasife alır). */
  async function listing(
    title: string,
    to: 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'INACTIVE' = 'PUBLISHED',
    { photos = 2, categoryId = c.phone } = {},
  ): Promise<MyListing> {
    const l = (
      await me
        .post(MY, { createKey: randomUUID(), categoryId, title: `${runId} ${title}`, description: DESCRIPTION, price: 4500, condition: 'USED', city: 'İstanbul' })
        .expect(201)
    ).body as MyListing;
    for (let i = 0; i < photos; i++) await me.upload(`${MY}/${l.id}/photos`, await jpeg(i % 2 ? '#aa3366' : '#3366aa')).expect(201);
    if (to === 'DRAFT') return mine(l.id);
    await me.post(`${MY}/${l.id}/submit`).expect(200);
    if (to === 'PENDING_REVIEW') return mine(l.id);
    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    if (to === 'REJECTED') await mod.post(`${ADMIN}/${l.id}/reject`, { version, reason: 'Fiyat bilgisi yanlış görünüyor.' }).expect(200);
    else await mod.post(`${ADMIN}/${l.id}/approve`, { version }).expect(200);
    if (to === 'INACTIVE') await me.post(`${MY}/${l.id}/deactivate`).expect(200);
    return mine(l.id);
  }

  const mine = async (id: string, who = 'uye') => (await as(who).get(`${MY}/${id}`).expect(200)).body as MyListing;
  const history = (id: string) =>
    prisma.listingStatusHistory.findMany({ where: { listingId: id }, orderBy: { createdAt: 'asc' } });
  /** Yayındaki ilanın düzenleme isteğinin gövdesi: formun açıldığı hâl + değişiklikler */
  const editBody = (l: MyListing, changes: object = {}) => ({
    categoryId: l.category?.id ?? null,
    title: l.title,
    description: l.description,
    price: l.price,
    currency: l.currency,
    condition: l.condition,
    brand: l.brand,
    city: l.city,
    attributes: l.attributes,
    version: l.updatedAt,
    photoOrder: l.photos.map((p) => p.id),
    ...changes,
  });
  const stage = async (l: MyListing, who = 'uye') =>
    (await as(who).upload(`${MY}/${l.id}/edit-photos`, await jpeg('#22aa55')).expect(201)).body as ListingPhotoView;

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. kendi ilanını aç: form için mevcut alanlar, özellikler ve fotoğraflar sırayla gelir', async () => {
    const draft = (await me
      .post(MY, {
        createKey: randomUUID(),
        categoryId: c.car,
        title: `${runId} Düzenlenecek araba`,
        description: DESCRIPTION,
        price: 350000,
        condition: 'USED',
        city: 'İstanbul',
        attributes: { kilometre: 120000 },
      })
      .expect(201)).body as MyListing;
    await me.upload(`${MY}/${draft.id}/photos`, await jpeg()).expect(201);
    await me.upload(`${MY}/${draft.id}/photos`, await jpeg('#aa3366')).expect(201);
    const l = await mine(draft.id);
    expect(l).toMatchObject({
      title: `${runId} Düzenlenecek araba`,
      description: DESCRIPTION,
      price: 350000,
      attributes: { kilometre: 120000 },
      category: { id: c.car },
    });
    expect(l.photos).toHaveLength(2);
    expect(l.photos[0].isCover).toBe(true);

    // Kategori değişince eski kategorinin özel alanları temizlenir (sunucu da atar)
    const saved = (await me
      .patch(`${MY}/${l.id}`, { categoryId: c.phone, title: l.title, description: l.description, price: 300000, attributes: { kilometre: 120000 } })
      .expect(200)).body as MyListing;
    expect(saved.attributes).toEqual({});
    expect(saved.category?.id).toBe(c.phone);
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. yayındaki ilanın fiyatını ve kapağını değiştir: aynı ilana yazılır, ilan no aynı, değişenler geçmişte', async () => {
    const l = await listing('Fiyatı değişecek telefon');
    const [first, second] = l.photos;
    const res = await me.post(`${MY}/${l.id}/edit`, editBody(l, { price: 3900, photoOrder: [second.id, first.id] })).expect(200);
    const after = res.body as MyListing;

    expect(after.id).toBe(l.id);
    expect(after.number).toBe(l.number);
    expect(after.price).toBe(3900);
    expect(after.status).toBe('PENDING_REVIEW');
    expect(after.photos.map((p) => [p.id, p.isCover])).toEqual([
      [second.id, true],
      [first.id, false],
    ]);
    expect(await prisma.listing.count({ where: { owner: { email: testEmail('uye') }, title: l.title } })).toBe(1);
    expect((await history(l.id)).at(-1)).toMatchObject({
      fromStatus: 'PUBLISHED',
      toStatus: 'PENDING_REVIEW',
      reason: 'Fiyat (4.500 TL → 3.900 TL), Kapak fotoğrafı',
    });
    // İlk yayın tarihi korunur
    const row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    expect(row.publishedAt).not.toBeNull();
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3a. yayındaki ilanı düzenle: onay kuyruğuna düşer, onaylanana kadar herkese kapanır', async () => {
    const l = await listing('Kuyruğa girecek telefon');
    // Düzenlemeden önce: fotoğrafı başka üye görebilir (yayında)
    await as('baska').get(l.photos[0].url).expect(200);

    await me.post(`${MY}/${l.id}/edit`, editBody(l, { title: `${runId} Kuyruğa girecek telefon (yeni)` })).expect(200);

    const queue = (await mod.get(`${ADMIN}?status=PENDING_REVIEW&q=${runId}`).expect(200)).body as AdminListingListResponse;
    expect(queue.items.map((i) => i.id)).toContain(l.id);
    const detail = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    expect(detail.title).toBe(`${runId} Kuyruğa girecek telefon (yeni)`);
    expect(detail.history[0]).toMatchObject({ fromStatus: 'PUBLISHED', toStatus: 'PENDING_REVIEW', reason: 'Başlık' });
    expect(detail.allowedActions).toContain('APPROVE');
    // Onaylanana kadar yayında değil: başka üye fotoğrafı göremez
    await as('baska').get(l.photos[0].url).expect(404);

    // Onay bekleyen ilan düzenlenemez
    const pending = await mine(l.id);
    await me.post(`${MY}/${l.id}/edit`, editBody(pending, { price: 1 })).expect(409);
    await me.patch(`${MY}/${l.id}`, { title: 'Değişmemeli' }).expect(409);

    await mod.post(`${ADMIN}/${l.id}/approve`, { version: detail.updatedAt }).expect(200);
    await as('baska').get(l.photos[0].url).expect(200);
  });

  it('3b. reddedilen ilan düzeltilip yeniden gönderilir', async () => {
    const l = await listing('Reddedilecek telefon', 'REJECTED');
    expect(l.status).toBe('REJECTED');
    expect(l.statusReason).toBe('Fiyat bilgisi yanlış görünüyor.');
    await me.patch(`${MY}/${l.id}`, { categoryId: c.phone, title: l.title, description: l.description, price: 4250, condition: 'USED', city: 'İstanbul' }).expect(200);
    const sent = (await me.post(`${MY}/${l.id}/submit`).expect(200)).body as MyListing;
    expect(sent).toMatchObject({ status: 'PENDING_REVIEW', price: 4250, number: l.number });
    expect((await history(l.id)).at(-1)).toMatchObject({ fromStatus: 'REJECTED', toStatus: 'PENDING_REVIEW' });
  });

  it('3c. pasif ilanın kategorisi kapandıysa: düzenlenir, yeni kategori seçilir, yeniden yayına gönderilir', async () => {
    const l = await listing('Pasif telefon', 'INACTIVE', { categoryId: c.temp });
    expect(l.status).toBe('INACTIVE');
    await as('yonetici').post(`/api/v1/admin/categories/${c.temp}/deactivate`).expect(200);
    // Eskiden çıkmazdı: olduğu gibi gönderilemez...
    expect((await me.post(`${MY}/${l.id}/submit`).expect(400)).body.code).toBe('LISTING_INCOMPLETE');
    // ...ama artık düzenlenebilir (pasif ilan herkese kapalı: fotoğraflar doğrudan değişir)
    await me.upload(`${MY}/${l.id}/photos`, await jpeg('#111111')).expect(201);
    const saved = (await me
      .patch(`${MY}/${l.id}`, { categoryId: c.phone, title: l.title, description: l.description, price: 4100, condition: 'USED', city: 'İstanbul' })
      .expect(200)).body as MyListing;
    expect(saved).toMatchObject({ status: 'INACTIVE', price: 4100 });
    expect(saved.photos).toHaveLength(3);
    // İlanlarım kartındaki "Pasife alındı ..." zamanı düzenlemeyle değişmez (durum geçmişinden gelir)
    const deactivatedAt = (await history(l.id)).find((h) => h.toStatus === 'INACTIVE')!.createdAt.toISOString();
    const item = ((await me.get(`${MY}?status=INACTIVE&q=${l.number}`).expect(200)).body as MyListingListResponse).items[0];
    expect(item).toMatchObject({ id: l.id, statusChangedAt: deactivatedAt });
    expect(item.updatedAt).not.toBe(deactivatedAt);
    expect((await me.post(`${MY}/${l.id}/submit`).expect(200)).body.status).toBe('PENDING_REVIEW');
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. başka kullanıcının ilanını düzenleme: her uçta 404, kayıt ve fotoğraflar değişmez', async () => {
    const l = await listing('Başkasının dokunamayacağı telefon');
    const other = as('baska');
    const before = await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, include: { photos: true } });

    expect((await other.get(`${MY}/${l.id}`).expect(404)).body.code).toBe('LISTING_NOT_FOUND');
    await other.post(`${MY}/${l.id}/edit`, editBody(l, { price: 1 })).expect(404);
    await other.patch(`${MY}/${l.id}`, { title: 'Ele geçirildi', price: 1 }).expect(404);
    await other.upload(`${MY}/${l.id}/edit-photos`, await jpeg()).expect(404);
    await other.del(`${MY}/${l.id}/edit-photos`).expect(404);
    await other.del(`${MY}/${l.id}/photos/${l.photos[0].id}`).expect(404);

    // Sahibin bekleyen fotoğrafını başkası (moderatör dahil) açamaz, düzenleme isteğine de ekleyemez
    const staged = await stage(l);
    await other.get(staged.url).expect(404);
    await mod.get(staged.url).expect(404);
    await me.get(staged.url).expect(200);

    const after = await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, include: { photos: true } });
    expect(after).toEqual(before);
  });

  // ── Güvenlik ve kenar durumları ────────────────────────────────────────────
  it('bekleyen fotoğraf: kaydedilene kadar ilanda görünmez; vazgeçilirse ilan olduğu gibi yayında kalır', async () => {
    const l = await listing('Vazgeçilecek telefon');
    const staged = await stage(l);
    // İlanın kendisi değişmedi: sahibinde de, yönetimde de fotoğraf sayısı aynı
    expect((await mine(l.id)).photos).toHaveLength(2);
    expect(((await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail).photos).toHaveLength(2);
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).toMatchObject({ status: 'PUBLISHED', updatedAt: new Date(l.updatedAt) });

    // Vazgeç: bekleyen fotoğraf ve dosyası silinir, ilan yayında
    await me.del(`${MY}/${l.id}/edit-photos`).expect(204);
    await me.get(staged.url).expect(404);
    expect(await prisma.stagedListingPhoto.count({ where: { listingId: l.id } })).toBe(0);
    await expect(access(storage.absolute(storage.key(l.id, staged.id, 'lg')))).rejects.toThrow();
    expect((await mine(l.id)).status).toBe('PUBLISHED');
  });

  it('fotoğraf ekle/çıkar: bekleyen fotoğraf kaydedilince aynı kimlikle ilana geçer, çıkarılanın dosyası silinir', async () => {
    const l = await listing('Fotoğrafları değişecek telefon');
    const [first, second] = l.photos;
    const added = await stage(l);
    const unused = await stage(l); // yüklendi ama kaydetmeden önce formdan çıkarılmadı (kaydedince atılır)
    const removedInForm = await stage(l); // formda kaldırıldı: hemen silinir
    await me.del(`${MY}/${l.id}/edit-photos/${removedInForm.id}`).expect(204);
    await me.get(removedInForm.url).expect(404);
    // Başkası tek tek de silemez
    await as('baska').del(`${MY}/${l.id}/edit-photos/${added.id}`).expect(404);

    const after = (await me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [first.id, added.id] })).expect(200))
      .body as MyListing;
    expect(after.photos.map((p) => p.id)).toEqual([first.id, added.id]);
    expect((await history(l.id)).at(-1)?.reason).toBe('Fotoğraflar');
    expect(await prisma.stagedListingPhoto.count({ where: { listingId: l.id } })).toBe(0);
    await me.get(added.url).expect(200);
    await me.get(second.url).expect(404);
    await me.get(unused.url).expect(404);
    for (const id of [second.id, unused.id]) {
      await expect(access(storage.absolute(storage.key(l.id, id, 'lg')))).rejects.toThrow();
    }
  });

  it('değişiklik yoksa ilan yayından çekilmez (400); eksik içerikle kaydedilemez ve ilan değişmez', async () => {
    const l = await listing('Değişmeyecek telefon');
    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l)).expect(400)).body.code).toBe('NO_CHANGES');
    // Başlıktaki boşluk farkı değişiklik sayılmaz (şema kırpar)
    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l, { title: `  ${l.title} ` })).expect(400)).body.code).toBe('NO_CHANGES');

    const res = await me.post(`${MY}/${l.id}/edit`, editBody(l, { title: 'Kı', price: null })).expect(400);
    expect(res.body.code).toBe('LISTING_INCOMPLETE');
    expect(Object.keys(res.body.fieldErrors)).toEqual(expect.arrayContaining(['title', 'price']));
    // Fotoğrafsız da kaydedilemez (şema en az bir fotoğraf ister)
    await me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [] })).expect(400);
    // Zorunlu özelliği olan kategoriye geçip özelliği boş bırakmak
    const toCar = await me.post(`${MY}/${l.id}/edit`, editBody(l, { categoryId: c.car })).expect(400);
    expect(Object.keys(toCar.body.fieldErrors)).toContain('attributes.kilometre');

    const row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    expect(row).toMatchObject({ status: 'PUBLISHED', title: l.title, categoryId: c.phone });
    expect(row.price?.toNumber()).toBe(4500);
    expect(await history(l.id)).toHaveLength(3); // taslak, gönderim, onay: düzenleme yazılmadı
  });

  it('eski sürüm, yabancı fotoğraf, tekrar eden fotoğraf: 409 ve ilan değişmez', async () => {
    const l = await listing('Sürüm denetimi telefon');
    const other = await listing('Başka ilanın fotoğrafı');

    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l, { price: 1, version: new Date(0).toISOString() })).expect(409))
      .body.code).toBe('LISTING_CHANGED');
    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [other.photos[0].id] })).expect(409)).body.code)
      .toBe('PHOTOS_CHANGED');
    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [l.photos[0].id, l.photos[0].id] })).expect(409))
      .body.code).toBe('PHOTOS_CHANGED');
    // Başka ilanın bekleyen fotoğrafı da bu ilana taşınamaz
    const foreign = await stage(other);
    await me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [foreign.id] })).expect(409);
    // Durum değiştiren alanlar (status, ownerId) şemada yok: atılır
    await me.post(`${MY}/${l.id}/edit`, editBody(l, { price: 4400, status: 'PUBLISHED', ownerId: randomUUID() })).expect(200);

    const row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, include: { photos: true } });
    expect(row.status).toBe('PENDING_REVIEW');
    expect(row.photos.map((p) => p.id).sort()).toEqual(l.photos.map((p) => p.id).sort());
    expect(row.ownerId).toBe((await prisma.user.findUniqueOrThrow({ where: { email: testEmail('uye') } })).id);
  });

  it('aynı anda iki kayıt (çift tıklama / iki sekme): biri geçer, diğeri 409; geçmişe tek kayıt', async () => {
    const l = await listing('Çift tıklanan telefon');
    const results = await Promise.all([
      me.post(`${MY}/${l.id}/edit`, editBody(l, { price: 4000 })),
      me.post(`${MY}/${l.id}/edit`, editBody(l, { price: 3000 })),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await history(l.id)).filter((h) => h.fromStatus === 'PUBLISHED' && h.toStatus === 'PENDING_REVIEW')).toHaveLength(1);
  });

  it('kayıt ile bekleyen fotoğrafları atma aynı anda: ilandaki her fotoğrafın dosyası diskte kalır', async () => {
    for (let round = 0; round < 4; round++) {
      const l = await listing(`Yarış ${round} telefon`, 'PUBLISHED', { photos: 1 });
      const added = await stage(l);
      const [save] = await Promise.all([
        me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [l.photos[0].id, added.id] })),
        me.del(`${MY}/${l.id}/edit-photos`),
      ]);
      // Ya kayıt önce biter (fotoğraf ilana geçer, atılacak bir şey kalmaz) ya atma önce biter (kayıt 409)
      expect([200, 409]).toContain(save.status);
      const photos = await prisma.listingPhoto.findMany({ where: { listingId: l.id } });
      expect(photos).toHaveLength(save.status === 200 ? 2 : 1);
      for (const p of photos) await expect(access(storage.absolute(p.storageKey))).resolves.toBeUndefined();
    }
  });

  it('bekleyen fotoğraf yalnız yayındaki ilana yüklenir ve sınırı aşamaz', async () => {
    const draft = await listing('Taslak telefon', 'DRAFT');
    await me.upload(`${MY}/${draft.id}/edit-photos`, await jpeg()).expect(409);
    const pending = await listing('Bekleyen telefon', 'PENDING_REVIEW');
    await me.upload(`${MY}/${pending.id}/edit-photos`, await jpeg()).expect(409);
    // Yayındaki ilanın fotoğrafları formun dışından da değiştirilemez (İlan Ver uçları)
    const l = await listing('Sınır denetimi telefon', 'PUBLISHED', { photos: 1 });
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(409);
    await me.del(`${MY}/${l.id}/photos/${l.photos[0].id}`).expect(409);

    const { maxPhotos } = (await me.get(`${MY}/limits`).expect(200)).body as { maxPhotos: number };
    for (let i = 0; i < maxPhotos; i++) await stage(l);
    expect((await me.upload(`${MY}/${l.id}/edit-photos`, await jpeg()).expect(400)).body.code).toBe('PHOTO_LIMIT');
    // Sahte dosya içerikten anlaşılır
    await me.del(`${MY}/${l.id}/edit-photos`).expect(204);
    const fake = await me.upload(`${MY}/${l.id}/edit-photos`, Buffer.from('%PDF-1.4 sahte'));
    expect(fake.status).toBe(400);
  });
});
