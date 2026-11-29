/**
 * İlanlarım — temel akış + güvenlik kontrolleri (karar #45–#48).
 * Gerçek veritabanını ve disk klasörünü kullanır; kendi kullanıcılarını, kategorilerini, ilanlarını oluşturur,
 * sonunda hepsini (fotoğraf dosyaları ve işlem kayıtları dahil) siler. Seed verisine dokunmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { AdminCategoryDetail, AdminListingDetail, MyListing, MyListingListResponse } from '@sepotto/shared';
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

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const jpeg = () => sharp({ create: { width: 640, height: 480, channels: 3, background: '#3366aa' } }).jpeg().toBuffer();

describe('İlanlarım (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  let category = '';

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
    category = await create('Telefon', await create('Elektronik'));
  });

  afterAll(async () => {
    const owners = { owner: { email: { startsWith: `e2e-${runId}-` } } };
    const listings = await prisma.listing.findMany({ where: owners, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: listings.map((l) => l.id) } } });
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
  const me = as('uye');
  const mod = as('moderator');

  /** Taslak oluşturur; `to` verilirse ilanı o duruma getirir (onaya gönderir, moderatör karar verir). */
  async function listing(
    title: string,
    to: 'DRAFT' | 'PENDING_REVIEW' | 'PUBLISHED' | 'REJECTED' | 'REMOVED' = 'DRAFT',
    owner = 'uye',
  ): Promise<MyListing> {
    const who = as(owner);
    const l = (
      await who
        .post(MY, {
          createKey: randomUUID(),
          categoryId: category,
          title: `${runId} ${title}`,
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
    if (to === 'PUBLISHED') await mod.post(`${ADMIN}/${l.id}/approve`, { version }).expect(200);
    if (to === 'REJECTED') await mod.post(`${ADMIN}/${l.id}/reject`, { version, reason: 'Fotoğraf ürünü göstermiyor.' }).expect(200);
    if (to === 'REMOVED') await mod.post(`${ADMIN}/${l.id}/remove`, { version, reason: 'Yasaklı ürün satılamaz.' }).expect(200);
    return l;
  }

  const list = async (query = '', who = 'uye') =>
    (await as(who).get(`${MY}${query}`).expect(200)).body as MyListingListResponse;
  const statusOf = async (id: string) => (await prisma.listing.findUniqueOrThrow({ where: { id } })).status;
  const history = (id: string) =>
    prisma.listingStatusHistory.findMany({ where: { listingId: id }, orderBy: { createdAt: 'asc' } });

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. taslak ve reddedilen ilan kendi sekmesinde; ret gerekçesi yalnız reddedilen ilanda gelir', async () => {
    const draft = await listing('Taslak telefon');
    const rejected = await listing('Reddedilecek telefon', 'REJECTED');

    const drafts = await list('?status=DRAFT');
    expect(drafts.items.map((i) => i.id)).toEqual([draft.id]);
    expect(drafts.items[0]).toMatchObject({ status: 'DRAFT', statusReason: null, photoCount: 0, coverThumbUrl: null });

    const rejecteds = await list('?status=REJECTED');
    expect(rejecteds.items.map((i) => i.id)).toEqual([rejected.id]);
    expect(rejecteds.items[0]).toMatchObject({
      statusReason: 'Fotoğraf ürünü göstermiyor.',
      categoryPath: `${cat('Elektronik')} › ${cat('Telefon')}`,
      price: 4500,
      currency: 'TRY',
      photoCount: 1,
    });
    expect(rejecteds.items[0].coverThumbUrl).toMatch(/^\/api\/v1\/listing-photos\/.+\/sm$/);

    // Tümü: ikisi de var, en son değişen en üstte; sekme sayıları doğru
    const all = await list();
    expect(all.items.map((i) => i.id)).toEqual([rejected.id, draft.id]);
    expect(all.counts).toMatchObject({ DRAFT: 1, REJECTED: 1, PUBLISHED: 0 });
    expect(all.total).toBe(2);

    // Düzeltip yeniden gönderince eski ret gerekçesi listede gösterilmez (yeni inceleme başladı)
    await me.post(`${MY}/${rejected.id}/submit`).expect(200);
    const pending = await list('?status=PENDING_REVIEW');
    expect(pending.items[0]).toMatchObject({ id: rejected.id, statusReason: null });
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. yayındaki ilanı pasife al: durum kalıcı, geçmişe yazılır, ilan herkese kapanır; yeniden yayın onaydan geçer', async () => {
    const l = await listing('Pasife alınacak telefon', 'PUBLISHED');
    const photoId = (await prisma.listingPhoto.findFirstOrThrow({ where: { listingId: l.id } })).id;
    await as('baska').get(`/api/v1/listing-photos/${photoId}/sm`).expect(200); // yayındayken herkes görür

    const res = await me.post(`${MY}/${l.id}/deactivate`).expect(200);
    expect((res.body as MyListing).status).toBe('INACTIVE');

    // "Yenileme": yeni istekte ve veritabanında durum korunur
    expect(((await me.get(`${MY}/${l.id}`).expect(200)).body as MyListing).status).toBe('INACTIVE');
    expect((await list('?status=INACTIVE')).items.map((i) => i.id)).toContain(l.id);
    expect((await history(l.id)).at(-1)).toMatchObject({ fromStatus: 'PUBLISHED', toStatus: 'INACTIVE', reason: null });

    // Pasif ilan başkasına kapanır (fotoğrafı da)
    await as('baska').get(`/api/v1/listing-photos/${photoId}/sm`).expect(404);

    // Pasif ilan tekrar pasife alınamaz
    await me.post(`${MY}/${l.id}/deactivate`).expect(409);

    // Yeniden yayına al = yeniden onaya gönder (karar #46): durum Onay bekliyor, yayın tarihi değişmez
    const before = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    await me.post(`${MY}/${l.id}/submit`).expect(200);
    const after = await prisma.listing.findUniqueOrThrow({ where: { id: l.id } });
    expect(after.status).toBe('PENDING_REVIEW');
    expect(after.publishedAt).toEqual(before.publishedAt);
  });

  it('2b. moderatör eski sürüme karar veremez: sahibi bu arada pasife aldıysa 409', async () => {
    const l = await listing('Yarış telefonu', 'PUBLISHED');
    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    await me.post(`${MY}/${l.id}/deactivate`).expect(200);
    const res = await mod.post(`${ADMIN}/${l.id}/remove`, { version, reason: 'Kurallara aykırı ilan.' }).expect(409);
    expect(res.body.code).toBe('LISTING_CHANGED');
    expect(await statusOf(l.id)).toBe('INACTIVE');
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. ilanı tamamlandı yap; silinen ilan görünümden kalkar ama kayıt ve geçmişi saklanır', async () => {
    const done = await listing('Satılan telefon', 'PUBLISHED');
    expect(((await me.post(`${MY}/${done.id}/complete`).expect(200)).body as MyListing).status).toBe('COMPLETED');
    expect((await history(done.id)).at(-1)).toMatchObject({ fromStatus: 'PUBLISHED', toStatus: 'COMPLETED' });
    // Tamamlanan ilan kapanmıştır: tekrar pasife alınamaz, yeniden gönderilemez
    await me.post(`${MY}/${done.id}/deactivate`).expect(409);
    await me.post(`${MY}/${done.id}/submit`).expect(409);
    // Pasif ilan da tamamlandı yapılabilir
    const paused = await listing('Pasifken satılan telefon', 'PUBLISHED');
    await me.post(`${MY}/${paused.id}/deactivate`).expect(200);
    await me.post(`${MY}/${paused.id}/complete`).expect(200);

    // Sil (pencerede "Vazgeç" istek göndermez; "Onayla" DELETE gönderir)
    const countsBefore = (await list()).counts.COMPLETED;
    await me.del(`${MY}/${done.id}`).expect(204);
    expect(await statusOf(done.id)).toBe('DELETED'); // soft delete: satır duruyor
    expect((await history(done.id)).at(-1)).toMatchObject({ fromStatus: 'COMPLETED', toStatus: 'DELETED' });

    const after = await list();
    expect(after.items.map((i) => i.id)).not.toContain(done.id);
    expect(after.counts.COMPLETED).toBe(countsBefore - 1);
    expect(after.counts).not.toHaveProperty('DELETED');
    await me.get(`${MY}/${done.id}`).expect(404);
    await me.del(`${MY}/${done.id}`).expect(404); // ikinci silme: artık yok
    // Silinen ilan yönetimde de görünmez, fotoğrafı sahibine bile açılmaz
    await mod.get(`${ADMIN}/${done.id}`).expect(404);
    const photoId = (await prisma.listingPhoto.findFirstOrThrow({ where: { listingId: done.id } })).id;
    await me.get(`/api/v1/listing-photos/${photoId}/sm`).expect(404);
  });

  it('3b. silme ve diğer işlemler yalnız uygun durumlarda (durum makinesi)', async () => {
    // Taslak ve onay bekleyen ilan silinebilir; onay bekleyen silinince kuyruktan düşer
    const draft = await listing('Silinecek taslak');
    await me.del(`${MY}/${draft.id}`).expect(204);
    const pending = await listing('Silinecek bekleyen', 'PENDING_REVIEW');
    await me.del(`${MY}/${pending.id}`).expect(204);
    await mod.get(`${ADMIN}/${pending.id}`).expect(404);

    // Taslak pasife alınamaz / tamamlanamaz
    const draft2 = await listing('Taslak 2');
    for (const action of ['deactivate', 'complete']) {
      const res = await me.post(`${MY}/${draft2.id}/${action}`).expect(409);
      expect(res.body.code).toBe('LISTING_STATE_CONFLICT');
    }

    // Yönetimin kaldırdığı ilan silinemez, yeniden gönderilemez; gerekçesiyle İlanlarım'da kalır (karar #47)
    const removed = await listing('Kaldırılacak telefon', 'REMOVED');
    await me.del(`${MY}/${removed.id}`).expect(409);
    await me.post(`${MY}/${removed.id}/submit`).expect(409);
    const tab = await list('?status=REMOVED');
    expect(tab.items[0]).toMatchObject({ id: removed.id, statusReason: 'Yasaklı ürün satılamaz.' });
    expect(await statusOf(removed.id)).toBe('REMOVED');
  });

  it('3c. çift tıklama: aynı anda iki istekten yalnız biri geçer, geçmişe tek kayıt yazılır', async () => {
    const l = await listing('Çift tık telefon', 'PUBLISHED');
    const results = await Promise.all([me.post(`${MY}/${l.id}/deactivate`), me.post(`${MY}/${l.id}/deactivate`)]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await history(l.id)).filter((h) => h.toStatus === 'INACTIVE')).toHaveLength(1);

    const pair = await Promise.all([me.del(`${MY}/${l.id}`), me.del(`${MY}/${l.id}`)]);
    expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([204, 409]);
    expect((await history(l.id)).filter((h) => h.toStatus === 'DELETED')).toHaveLength(1);
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. başka üyenin ilanı listede yok; doğrudan istekte 404 ve kayıt değişmez', async () => {
    const theirs = await listing('Başkasının telefonu', 'PUBLISHED', 'baska');
    const theirDraft = await listing('Başkasının taslağı', 'DRAFT', 'baska');

    const mine = await list();
    expect(mine.items.map((i) => i.id)).not.toContain(theirs.id);
    expect(mine.items.map((i) => i.id)).not.toContain(theirDraft.id);
    expect((await list('', 'baska')).items.map((i) => i.id)).toEqual([theirDraft.id, theirs.id]);

    for (const req of [
      me.get(`${MY}/${theirs.id}`),
      me.post(`${MY}/${theirs.id}/deactivate`),
      me.post(`${MY}/${theirs.id}/complete`),
      me.post(`${MY}/${theirDraft.id}/submit`),
      me.del(`${MY}/${theirs.id}`),
      me.del(`${MY}/${theirDraft.id}`),
      // Yetkili de başkasının ilanını sahibi gibi değiştiremez (yönetim kararları ayrı uçta, gerekçeyle)
      mod.post(`${MY}/${theirs.id}/deactivate`),
      mod.del(`${MY}/${theirs.id}`),
    ]) {
      const res = await req.expect(404);
      expect(res.body.code).toBe('LISTING_NOT_FOUND'); // "yetkin yok" demez: ilanın varlığı ele verilmez
    }
    expect(await statusOf(theirs.id)).toBe('PUBLISHED');
    expect(await statusOf(theirDraft.id)).toBe('DRAFT');
    expect(await history(theirs.id)).toHaveLength(3); // taslak → bekliyor → yayında; yeni kayıt yok
  });

  it('4b. oturumsuz istek 401; bozuk kimlik ve durum 400', async () => {
    const l = await listing('Oturumsuz deneme', 'PUBLISHED');
    await http().get(MY).expect(401);
    await http().post(`${MY}/${l.id}/deactivate`).expect(401);
    await http().delete(`${MY}/${l.id}`).expect(401);
    expect(await statusOf(l.id)).toBe('PUBLISHED');

    await me.get(`${MY}?status=DELETED`).expect(400); // silinenler sekmesi yok
    await me.get(`${MY}?status=BILINMEYEN`).expect(400);
    await me.get(`${MY}?page=0`).expect(400);
    await me.post(`${MY}/bozuk-kimlik/deactivate`).expect(400);
    await me.del(`${MY}/bozuk-kimlik`).expect(400);
  });

  it('sayfalama: sayfa başına 12, en son değişen en üstte', async () => {
    const owner = 'baska';
    for (let i = 0; i < 12; i++) await listing(`Sayfa ${i}`, 'DRAFT', owner);
    const p1 = await list('?status=DRAFT', owner);
    const p2 = await list('?status=DRAFT&page=2', owner);
    expect(p1).toMatchObject({ page: 1, pageSize: 12, total: 13 });
    expect(p1.items).toHaveLength(12);
    expect(p2.items).toHaveLength(1);
    expect(p1.items[0].title).toBe(`${runId} Sayfa 11`);
    const dates = p1.items.map((i) => i.updatedAt);
    expect([...dates].sort().reverse()).toEqual(dates);
  });
  it('arama: başlıktaki kelime veya ilan numarası; sekme sayıları aramaya uyanlardan; % harfiyen aranır', async () => {
    const owner = 'yonetici'; // temiz bir hesap: yalnız bu testin ilanları
    const bike = await listing('Kırmızı Bisiklet', 'DRAFT', owner);
    const lamp = await listing('Masa lambası %50 indirim', 'PUBLISHED', owner);
    await listing('Kitaplık', 'DRAFT', owner);

    const byWord = await list(`?q=${encodeURIComponent('bisiklet')}`, owner); // büyük/küçük harf ve Türkçe harf duyarsız
    expect(byWord.items.map((i) => i.id)).toEqual([bike.id]);
    expect(byWord.counts).toMatchObject({ DRAFT: 1, PUBLISHED: 0 });
    expect(byWord.total).toBe(1);

    const byNumber = await list(`?q=${lamp.number}`, owner);
    expect(byNumber.items.map((i) => i.id)).toEqual([lamp.id]);

    // "%" joker karakter gibi davranmaz: yalnız içinde gerçekten "%50" geçen ilan gelir
    const percent = await list(`?q=${encodeURIComponent('%50')}`, owner);
    expect(percent.items.map((i) => i.id)).toEqual([lamp.id]);
    expect((await list(`?q=${encodeURIComponent('%')}&status=DRAFT`, owner)).total).toBe(0);

    // Arama yalnız kendi ilanlarında: başkasının ilanındaki kelime sonuç getirmez
    expect((await list(`?q=${encodeURIComponent('Bisiklet')}`, 'baska')).total).toBe(0);
    await me.get(`${MY}?q=${'x'.repeat(101)}`).expect(400);
  });
});
