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
import { expectNoMetadata, gpsPhoto } from './gps-photo.js';
import { ListingsService } from '../src/listings/listings.service.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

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
    put: (p: string, body: object) => http().put(p).set('Cookie', `sid=${sid[who]}`).send(body),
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
    editSession: SESSION,
    ...changes,
  });
  /** Düzenleme ekranının (sekmenin) oturumu: bekleyen fotoğraflar buna bağlı */
  const SESSION = randomUUID();
  const stagedPath = (l: MyListing, session = SESSION) => `${MY}/${l.id}/edit-photos/${session}`;
  const stage = async (l: MyListing, who = 'uye', session = SESSION) =>
    (await as(who).upload(stagedPath(l, session), await jpeg('#22aa55')).expect(201)).body as ListingPhotoView;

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
      .patch(`${MY}/${l.id}`, { categoryId: c.phone, title: l.title, description: l.description, price: 300000, attributes: { kilometre: 120000 }, contentVersion: l.contentVersion })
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
    await me.patch(`${MY}/${l.id}`, { title: 'Değişmemeli', contentVersion: pending.contentVersion }).expect(409);

    await mod.post(`${ADMIN}/${l.id}/approve`, { version: detail.updatedAt }).expect(200);
    await as('baska').get(l.photos[0].url).expect(200);
  });

  it('3b. reddedilen ilan düzeltilip yeniden gönderilir', async () => {
    const l = await listing('Reddedilecek telefon', 'REJECTED');
    expect(l.status).toBe('REJECTED');
    expect(l.statusReason).toBe('Fiyat bilgisi yanlış görünüyor.');
    await me.patch(`${MY}/${l.id}`, { categoryId: c.phone, title: l.title, description: l.description, price: 4250, condition: 'USED', city: 'İstanbul', contentVersion: l.contentVersion }).expect(200);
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
    // Fotoğraf eklemek içerik sürümünü değiştirmez: formun bildiği sürümle kayıt geçer
    const saved = (await me
      .patch(`${MY}/${l.id}`, { categoryId: c.phone, title: l.title, description: l.description, price: 4100, condition: 'USED', city: 'İstanbul', contentVersion: l.contentVersion })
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
    await other.patch(`${MY}/${l.id}`, { title: 'Ele geçirildi', price: 1, contentVersion: l.contentVersion }).expect(404);
    await other.upload(stagedPath(l), await jpeg()).expect(404);
    await other.del(`${MY}/${l.id}/edit-photos`).expect(404);
    await other.del(stagedPath(l)).expect(404);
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
    await me.del(stagedPath(l)).expect(204);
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
    await me.del(`${stagedPath(l)}/${removedInForm.id}`).expect(204);
    await me.get(removedInForm.url).expect(404);
    // Başkası tek tek de silemez
    await as('baska').del(`${stagedPath(l)}/${added.id}`).expect(404);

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
        me.del(stagedPath(l)),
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
    await me.upload(stagedPath(draft), await jpeg()).expect(409);
    const pending = await listing('Bekleyen telefon', 'PENDING_REVIEW');
    await me.upload(stagedPath(pending), await jpeg()).expect(409);
    // Yayındaki ilanın fotoğrafları formun dışından da değiştirilemez (İlan Ver uçları)
    const l = await listing('Sınır denetimi telefon', 'PUBLISHED', { photos: 1 });
    await me.upload(`${MY}/${l.id}/photos`, await jpeg()).expect(409);
    await me.del(`${MY}/${l.id}/photos/${l.photos[0].id}`).expect(409);

    const { maxPhotos } = (await me.get(`${MY}/limits`).expect(200)).body as { maxPhotos: number };
    for (let i = 0; i < maxPhotos; i++) await stage(l);
    expect((await me.upload(stagedPath(l), await jpeg()).expect(400)).body.code).toBe('PHOTO_LIMIT');
    // Sınır oturum başınadır: başka sekme kendi fotoğrafını yükleyebilir
    const second = randomUUID();
    await stage(l, 'uye', second);
    // Sahte dosya içerikten anlaşılır
    await me.del(stagedPath(l)).expect(204);
    const fake = await me.upload(stagedPath(l), Buffer.from('%PDF-1.4 sahte'));
    expect(fake.status).toBe(400);
  });

  // ── Eş zamanlılık: iki sekme, bırakılmış düzenleme, taslak sürümü, gönderim yarışı ───
  it('iki sekme: açma, vazgeçme ve kaydetme başka sekmenin bekleyen fotoğrafını silmez', async () => {
    const l = await listing('İki sekmede düzenlenen telefon');
    const tabA = randomUUID();
    const tabB = randomUUID();
    const photoA = await stage(l, 'uye', tabA);

    // B açılır: bırakılmış eski düzenlemeler temizlenir, A'nın yeni fotoğrafı kalır
    await me.del(`${MY}/${l.id}/edit-photos`).expect(204);
    await me.get(photoA.url).expect(200);
    // B yükler ve "Kaydetmeden çık" der: yalnız kendi fotoğrafı gider
    const photoB = await stage(l, 'uye', tabB);
    await me.del(stagedPath(l, tabB)).expect(204);
    await me.get(photoB.url).expect(404);
    await me.get(photoA.url).expect(200);
    // B tek fotoğrafını da yalnız kendi oturumuyla silebilir
    const photoB2 = await stage(l, 'uye', tabB);
    await me.del(`${stagedPath(l, tabA)}/${photoB2.id}`).expect(204);
    await me.get(photoB2.url).expect(200);

    // A, B'nin fotoğrafını kendi kaydına koyamaz
    expect((await me.post(`${MY}/${l.id}/edit`, editBody(l, { editSession: tabA, photoOrder: [photoB2.id] })).expect(409))
      .body.code).toBe('PHOTOS_CHANGED');
    // A kaydeder: kendi fotoğrafı ilana geçer, B'ninki silinmez (B'nin kaydı artık durum yüzünden 409 alır)
    const saved = (await me.post(`${MY}/${l.id}/edit`, editBody(l, { editSession: tabA, photoOrder: [l.photos[0].id, photoA.id] })).expect(200))
      .body as MyListing;
    expect(saved.photos.map((p) => p.id)).toEqual([l.photos[0].id, photoA.id]);
    await me.get(photoB2.url).expect(200);
    expect(await prisma.stagedListingPhoto.count({ where: { listingId: l.id, editSession: tabB } })).toBe(1);
    await me.post(`${MY}/${l.id}/edit`, editBody(l, { editSession: tabB, photoOrder: [photoB2.id] })).expect(409);
    // B kapanınca kendi fotoğrafı silinir (ilan artık onay bekliyor olsa da sahibi temizleyebilir)
    await me.del(stagedPath(l, tabB)).expect(204);
    expect(await prisma.stagedListingPhoto.count({ where: { listingId: l.id } })).toBe(0);
    await expect(access(storage.absolute(storage.key(l.id, photoB2.id, 'lg')))).rejects.toThrow();
  });

  it('bırakılmış düzenleme: 24 saatten eski oturumun ve oturumu yazılmamış eski kaydın fotoğrafı açılışta silinir', async () => {
    const l = await listing('Bırakılmış düzenleme telefon');
    const old = randomUUID();
    const active = randomUUID();
    const abandoned = await stage(l, 'uye', old);
    const activeOld = await stage(l, 'uye', active); // süren oturumun eski fotoğrafı
    const activeNew = await stage(l, 'uye', active);
    const legacy = await stage(l, 'uye', randomUUID());
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
    // Bırakılmış: 25 saattir ses yok. Süren oturumun eski fotoğrafı da eski görünür ama oturumu yeni yükleme yaptı (görüldü)
    await prisma.stagedListingPhoto.update({ where: { id: abandoned.id }, data: { createdAt: dayAgo, lastSeenAt: dayAgo } });
    await prisma.stagedListingPhoto.update({ where: { id: activeOld.id }, data: { createdAt: dayAgo, lastSeenAt: dayAgo } });
    await prisma.stagedListingPhoto.update({ where: { id: legacy.id }, data: { editSession: null } });

    await me.del(`${MY}/${l.id}/edit-photos`).expect(204);
    await me.get(abandoned.url).expect(404);
    await me.get(legacy.url).expect(404);
    await expect(access(storage.absolute(storage.key(l.id, abandoned.id, 'lg')))).rejects.toThrow();
    // Son yüklemesi yeni olan oturumun hiçbir fotoğrafı silinmez
    await me.get(activeOld.url).expect(200);
    await me.get(activeNew.url).expect(200);
    await me.del(stagedPath(l, active)).expect(204);
  });

  it('açık ekran "buradayım" der: 24 saatten uzun süren ama çalışan oturumun fotoğrafı silinmez; susan oturumunki silinir ve bildirim bunu söyler', async () => {
    // Gerileme testi: temizlik yükleme zamanına bakıyordu. 24 saatten uzun açık kalan (yeni fotoğraf yüklemeyen) ekranın
    // fotoğrafları, başka sekmede düzenleme açılınca silinip kayıtta sessizce eksik kalıyordu.
    const l = await listing('Uzun süren düzenleme telefon');
    const alive = randomUUID();
    const silent = randomUUID();
    const kept = await stage(l, 'uye', alive);
    const lost = await stage(l, 'uye', silent);
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
    // İkisi de 25 saat önce yüklenmiş ve o zamandan beri ses vermemiş gibi
    await prisma.stagedListingPhoto.updateMany({ where: { id: { in: [kept.id, lost.id] } }, data: { createdAt: dayAgo, lastSeenAt: dayAgo } });

    // Açık ekran bildirir (ör. bilgisayar uykudan döndü, sekme yeniden görünür oldu): fotoğrafı yerinde, yanıt onu listeler
    expect((await me.post(`${stagedPath(l, alive)}/keepalive`).expect(200)).body).toEqual({ photoIds: [kept.id] });
    // Başka sekmede düzenleme açılır: bırakılmışlar temizlenir
    await me.del(`${MY}/${l.id}/edit-photos`).expect(204);
    await me.get(kept.url).expect(200);
    await me.get(lost.url).expect(404);
    await expect(access(storage.absolute(storage.key(l.id, lost.id, 'lg')))).rejects.toThrow();
    // Susan ekran sonra bildirince fotoğrafının gittiğini yanıttan öğrenir (ekran bunu kullanıcıya söyler)
    expect((await me.post(`${stagedPath(l, silent)}/keepalive`).expect(200)).body).toEqual({ photoIds: [] });

    // Başkası bildiremez (varlığı ele verilmez); bozuk oturum kimliği 400
    await as('baska').post(`${stagedPath(l, alive)}/keepalive`).expect(404);
    await me.post(`${MY}/${l.id}/edit-photos/oturum-degil/keepalive`).expect(400);
    await me.del(stagedPath(l, alive)).expect(204);
  });

  it('kayıt da bırakılmış oturumların artıklarını temizler; süren başka oturumunkine dokunmaz', async () => {
    const l = await listing('Kayıtta artık temizliği telefon');
    const abandoned = await stage(l, 'uye', randomUUID());
    const dayAgo = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await prisma.stagedListingPhoto.update({ where: { id: abandoned.id }, data: { createdAt: dayAgo, lastSeenAt: dayAgo } });
    const other = randomUUID();
    const live = await stage(l, 'uye', other);

    await me.post(`${MY}/${l.id}/edit`, editBody(l, { price: 4300 })).expect(200);
    await me.get(abandoned.url).expect(404);
    await expect(access(storage.absolute(storage.key(l.id, abandoned.id, 'lg')))).rejects.toThrow();
    await me.get(live.url).expect(200);
    await me.del(stagedPath(l, other)).expect(204);
  });

  it('taslak kaydı sürümle: başka sekmenin başlık değişikliği, eski sürümle gelen açıklama kaydıyla ezilmez (409)', async () => {
    const l = await listing('Sürümlü taslak telefon', 'DRAFT');
    const body = { categoryId: c.phone, title: l.title, description: l.description, price: 4500, condition: 'USED', city: 'İstanbul' };

    // Sekme A başlığı değiştirir (içerik sürümü bir artar)
    const a = (await me.patch(`${MY}/${l.id}`, { ...body, title: `${l.title} A`, contentVersion: l.contentVersion }).expect(200)).body as MyListing;
    expect(a.contentVersion).toBe(l.contentVersion + 1);
    // Sekme B eski sürümle açıklamayı değiştirmek ister: hiçbir alan yazılmaz
    const stale = await me.patch(`${MY}/${l.id}`, { ...body, description: `${DESCRIPTION} B sekmesi`, contentVersion: l.contentVersion }).expect(409);
    expect(stale.body.code).toBe('LISTING_CHANGED');
    let row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    expect(row).toMatchObject({ title: `${l.title} A`, description: DESCRIPTION });

    // Stok ayrı uçtan değişir, sürümü değiştirmez: güncel sürümle kayıt yine geçer ve stoğa dokunmaz (stok gönderilmedi)
    await me.patch(`${MY}/${l.id}/stock`, { stock: 7 }).expect(200);
    const b = (await me.patch(`${MY}/${l.id}`, { ...body, title: `${l.title} A`, description: `${DESCRIPTION} B`, contentVersion: a.contentVersion }).expect(200))
      .body as MyListing;
    row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    expect(row).toMatchObject({ title: `${l.title} A`, description: `${DESCRIPTION} B`, stock: 7 });
    expect(b.stock).toBe(7);

    // Sürüm farkı 404/409 durum hatalarını gizlemez: başkasının ilanı 404, onay bekleyen 409 durum çatışması
    await as('baska').patch(`${MY}/${l.id}`, { ...body, contentVersion: b.contentVersion }).expect(404);
    await me.post(`${MY}/${l.id}/submit`).expect(200);
    expect((await me.patch(`${MY}/${l.id}`, { ...body, contentVersion: b.contentVersion }).expect(409)).body.code).toBe('LISTING_STATE_CONFLICT');
  });

  it('fotoğraf işleminin yanıtı eski içeriğe yeni sürüm kazandırmaz: başka sekmede değişen içerik, fotoğraftan sonra gelen eski kayıtla ezilmez', async () => {
    // Gerileme testi: sürüm `updatedAt` idi ve fotoğraf işlemi onu ilerletiyordu. B sekmesi başlığı kaydettikten sonra A sekmesi
    // fotoğraf ekleyince A'nın eline B'nin içeriğini de kapsayan yeni sürüm geçiyor, A'nın eski başlıklı kaydı B'ninkini eziyordu.
    const l = await listing('Fotoğraf ve sürüm telefon', 'DRAFT', { photos: 1 });
    const body = { categoryId: c.phone, title: l.title, description: l.description, price: 4500, condition: 'USED', city: 'İstanbul' };
    const b = (await me.patch(`${MY}/${l.id}`, { ...body, title: `${l.title} B`, contentVersion: l.contentVersion }).expect(200)).body as MyListing;

    // A sekmesi (içerik sürümü l.contentVersion) fotoğraf ekler, sıralar, siler: hiçbiri içerik sürümünü değiştirmez
    const added = (await me.upload(`${MY}/${l.id}/photos`, await jpeg('#224466')).expect(201)).body as MyListing;
    expect(added.contentVersion).toBe(b.contentVersion);
    const order = [...added.photos].reverse().map((p) => p.id);
    const sorted = (await me.put(`${MY}/${l.id}/photos/order`, { order }).expect(200)).body as MyListing;
    expect(sorted.contentVersion).toBe(b.contentVersion);
    const removed = (await me.del(`${MY}/${l.id}/photos/${order[0]}`).expect(200)).body as MyListing;
    expect(removed.contentVersion).toBe(b.contentVersion);

    // A'nın eski içerikle kaydı reddedilir; B'nin başlığı yerinde
    const stale = await me.patch(`${MY}/${l.id}`, { ...body, description: `${DESCRIPTION} A`, contentVersion: l.contentVersion }).expect(409);
    expect(stale.body.code).toBe('LISTING_CHANGED');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).toMatchObject({ title: `${l.title} B`, description: DESCRIPTION });
  });

  it('taslak kaydının yanıtı kendi yazdığı içerik ve sürümdür: A yazdıktan sonra araya giren B kaydı A\'nın yanıtına karışmaz', async () => {
    // Gerileme testi: yanıt UPDATE'ten sonra AYRI bir okumayla geliyordu; araya giren B kaydının içeriği ve sürümü A'ya dönüyor,
    // A'nın formu B'nin sürümüyle devam edip B'nin içeriğini eziyordu. Belirlenimli: B, A'nın yazması ile okuması ARASINDA denenir.
    const l = await listing('Yanıt yarışı telefon', 'DRAFT');
    const body = { categoryId: c.phone, title: l.title, description: l.description, price: 4500, condition: 'USED', city: 'İstanbul' };
    // B ayrı bağlantıdan yazar; satır kilitliyse 1 sn bekleyip vazgeçer (A'nın işlemi bitmeden araya giremediğinin kanıtı)
    const other = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
    const writeB = () =>
      other.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '1s'`);
        await tx.$executeRaw`UPDATE "Listing" SET "title" = ${`${l.title} B`}, "contentVersion" = "contentVersion" + 1 WHERE "id" = ${l.id}::uuid`;
      });
    let bResult: 'yazdı' | 'bekletildi' | null = null;
    const injectB = async () => {
      if (bResult !== null) return;
      bResult = await writeB().then(
        () => 'yazdı' as const,
        () => 'bekletildi' as const,
      );
    };
    // Okumanın iki olası yeri: aynı işlem içindeki okuma ya da ayrı okuma (`mine`); B ikisinden önce de denenir
    const service = app.get(ListingsService);
    const mine = vi.spyOn(service, 'mine').mockImplementation(async function (this: ListingsService, ...args) {
      await injectB();
      return ListingsService.prototype.mine.apply(this, args);
    });
    const original = prisma.$transaction.bind(prisma) as (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
    const transaction = vi.spyOn(prisma, '$transaction').mockImplementation(((fn: (tx: unknown) => Promise<unknown>) =>
      original(async (tx) => {
        const listingDelegate = (tx as { listing: Record<string, (...a: unknown[]) => unknown> }).listing;
        const hooked = new Proxy(tx as object, {
          get: (target, key) =>
            key === 'listing'
              ? new Proxy(listingDelegate, {
                  get: (d, m) =>
                    m === 'findUniqueOrThrow'
                      ? async (...a: unknown[]) => {
                          await injectB();
                          return d.findUniqueOrThrow!(...a);
                        }
                      : d[m as string],
                })
              : (target as Record<string | symbol, unknown>)[key],
        });
        return fn(hooked);
      })) as never);
    try {
      const a = (await me.patch(`${MY}/${l.id}`, { ...body, title: `${l.title} A`, contentVersion: l.contentVersion }).expect(200))
        .body as MyListing;
      // A kendi yazdığını ve kendi sürümünü alır; B o sırada araya giremedi
      expect(bResult).toBe('bekletildi');
      expect(a).toMatchObject({ title: `${l.title} A`, contentVersion: l.contentVersion + 1 });
    } finally {
      mine.mockRestore();
      transaction.mockRestore();
    }
    // A bittikten sonra B yazar; A eski (kendi) sürümüyle yeniden yazarsa 409, B'nin başlığı kalır
    await writeB();
    await other.$disconnect();
    const stale = await me.patch(`${MY}/${l.id}`, { ...body, description: `${DESCRIPTION} A2`, contentVersion: l.contentVersion + 1 }).expect(409);
    expect(stale.body.code).toBe('LISTING_CHANGED');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).toMatchObject({ title: `${l.title} B`, contentVersion: l.contentVersion + 2 });
    // Fotoğraf ve stok sürümü değiştirmez: güncel sürümle kayıt yine geçer
    await me.upload(`${MY}/${l.id}/photos`, await jpeg('#335577')).expect(201);
    await me.patch(`${MY}/${l.id}/stock`, { stock: 4 }).expect(200);
    const fresh = (await me.patch(`${MY}/${l.id}`, { ...body, title: `${l.title} C`, contentVersion: l.contentVersion + 2 }).expect(200)).body as MyListing;
    expect(fresh).toMatchObject({ title: `${l.title} C`, contentVersion: l.contentVersion + 3, stock: 4 });
  });

  it('sürümsüz taslak kaydı kabul edilmez (400): bütün içeriği yazan istek her zaman sürümle gelir', async () => {
    const l = await listing('Sürümsüz kayıt telefon', 'DRAFT');
    const res = await me.patch(`${MY}/${l.id}`, { title: `${l.title} sürümsüz`, description: l.description }).expect(400);
    expect(Object.keys(res.body.fieldErrors ?? {})).toContain('contentVersion');
    for (const contentVersion of ['1', -1, 1.5, null]) {
      await me.patch(`${MY}/${l.id}`, { title: `${l.title} bozuk`, contentVersion }).expect(400);
    }
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).title).toBe(l.title);
  });

  it('onaya gönderme ile aynı anda içerik/fotoğraf değişikliği: eksik ilan kuyruğa girmez, geçmişe tek kayıt', async () => {
    for (let round = 0; round < 4; round++) {
      const l = await listing(`Gönderim yarışı ${round} telefon`, 'DRAFT', { photos: 1 });
      // Yarışın bir yanı: başlığı siler (kayıt) ya da tek fotoğrafı kaldırır
      const breaking =
        round % 2 === 0
          ? me.patch(`${MY}/${l.id}`, { categoryId: c.phone, title: '', description: l.description, price: 4500, condition: 'USED', city: 'İstanbul', contentVersion: l.contentVersion })
          : me.del(`${MY}/${l.id}/photos/${l.photos[0].id}`);
      const [submit] = await Promise.all([me.post(`${MY}/${l.id}/submit`), breaking]);
      const row = await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, include: { _count: { select: { photos: true } } } });
      if (submit.status === 200) {
        // Gönderim önce bitti: ilan tam hâliyle kuyrukta, değişiklik reddedildi
        expect(row).toMatchObject({ status: 'PENDING_REVIEW', title: l.title });
        expect(row._count.photos).toBe(1);
      } else {
        // Değişiklik önce bitti: eksik ilan gönderilmedi, taslak kaldı
        expect(submit.status).toBe(400);
        expect(row.status).toBe('DRAFT');
      }
      expect((await history(l.id)).filter((h) => h.toStatus === 'PENDING_REVIEW')).toHaveLength(submit.status === 200 ? 1 : 0);
    }
    // Çift gönderim: biri geçer, geçmişe tek kayıt
    const l = await listing('Çift gönderilen telefon', 'DRAFT');
    const both = await Promise.all([me.post(`${MY}/${l.id}/submit`), me.post(`${MY}/${l.id}/submit`)]);
    expect(both.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 409]);
    expect((await history(l.id)).filter((h) => h.toStatus === 'PENDING_REVIEW')).toHaveLength(1);
  });

  it('6. düzenlemede yüklenen fotoğrafta konum kalmaz: ne beklerken ne yayına girince (karar #108)', async () => {
    const l = await listing('Konumlu düzenleme');
    const staged = (await me.upload(stagedPath(l), await gpsPhoto()).expect(201)).body as ListingPhotoView;
    for (const u of [staged.url, staged.thumbUrl]) await expectNoMetadata(me.get(u));
    await me.post(`${MY}/${l.id}/edit`, editBody(l, { photoOrder: [staged.id, ...l.photos.map((p) => p.id)] })).expect(200);
    for (const u of [staged.url, staged.thumbUrl]) await expectNoMetadata(me.get(u));
  });

  it('6. yayındaki ilanın düzenlemesinde gönderilmeyen alan yayındaki hâliyle kalır (karar #108)', async () => {
    const l = await listing('Eski sekme düzenlemesi');
    await prisma.listing.update({ where: { id: l.id }, data: { brand: 'Bisan', brandKey: 'bisan', hasInvoice: true, warranty: 'ACTIVE', shippingPayer: 'BUYER', shippingFee: 120 } });
    const current = await mine(l.id);
    const base = { version: current.updatedAt, photoOrder: current.photos.map((p) => p.id), editSession: SESSION };
    // Yalnız eski alanları bilen sekme: başka bir şey değişmediyse ilan yayından çekilmez
    expect((await me.post(`${MY}/${l.id}/edit`, { ...base, title: current.title }).expect(400)).body.code).toBe('NO_CHANGES');
    const saved = (await me.post(`${MY}/${l.id}/edit`, { ...base, price: 4000 }).expect(200)).body as MyListing;
    expect(saved).toMatchObject({ status: 'PENDING_REVIEW', price: 4000, title: current.title, brand: 'Bisan', hasInvoice: true, warranty: 'ACTIVE', shippingPayer: 'BUYER', shippingFee: 120, city: 'İstanbul' });
    expect((await history(l.id)).at(-1)?.reason).toMatch(/^Fiyat[^,]*$/); // başka hiçbir şey değişmedi
  });
});
