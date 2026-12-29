/**
 * Yönetim › İlanlar ve İlan İnceleme — temel akış + güvenlik kontrolleri.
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
import type {
  AdminCategoryDetail,
  AdminListingDetail,
  AdminListingListResponse,
  AdminListingSummary,
  MyListing,
  BulkResult,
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

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const jpeg = (color: string) =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: color } }).jpeg().toBuffer();

describe('Yönetim › İlanlar ve İlan İnceleme (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  const sid: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let category = '';
  let rootCategory = '';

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
      ['moderator2', 'MODERATOR', 'İkinciModeratör'],
      ['uye', 'MEMBER', 'Üye'],
      ['baska', 'MEMBER', 'Başka'],
    ] as const;
    for (const [name, role, lastName] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName, role, status: 'ACTIVE' },
        select: { id: true },
      });
      ids[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }

    // Özel alanı olan bir alt kategori (inceleme ekranında etiketle görünmeli)
    const admin = as('yonetici');
    const create = async (name: string, parentId?: string) =>
      ((await admin.post('/api/v1/admin/categories', { name: cat(name), ...(parentId && { parentId }) }).expect(201))
        .body as AdminCategoryDetail).id;
    const root = await create('Elektronik');
    rootCategory = root;
    category = await create('Telefon', root);
    await admin
      .post(`/api/v1/admin/categories/${category}/fields`, { label: 'Marka', type: 'TEXT', required: false })
      .expect(201);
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
    upload: (p: string, file: Buffer) =>
      http().post(p).set('Cookie', `sid=${sid[who]}`).attach('photo', file, { filename: 'foto.jpg', contentType: 'image/jpeg' }),
  });
  const mod = as('moderator');

  /** `owner` hesabıyla eksiksiz bir ilan oluşturur (fotoğraf sayısı kadar), istenirse onaya gönderir. */
  async function listing(owner: string, title: string, { photos = 1, submit = true } = {}): Promise<MyListing> {
    const me = as(owner);
    const l = (
      await me
        .post(MY, {
          createKey: randomUUID(),
          categoryId: category,
          title,
          description: 'Kutusu ve faturası duruyor, ekranında çizik yok.',
          price: 12500,
          condition: 'USED',
          city: 'İstanbul',
          attributes: { marka: 'Örnek Marka' },
        })
        .expect(201)
    ).body as MyListing;
    const colors = ['#aa3344', '#33aa44', '#3344aa'];
    for (let i = 0; i < photos; i++) await me.upload(`${MY}/${l.id}/photos`, await jpeg(colors[i % 3])).expect(201);
    if (submit) await me.post(`${MY}/${l.id}/submit`).expect(200);
    return l;
  }

  const detail = async (id: string, who = 'moderator') =>
    (await as(who).get(`${ADMIN}/${id}`).expect(200)).body as AdminListingDetail;

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. bekleyen ilanı açınca o ilanın fotoğrafları, metni, kategorisi, sahibi ve geçmişi gelir', async () => {
    const a = await listing('uye', `${runId} Akıllı telefon`, { photos: 2 });
    const b = await listing('baska', `${runId} Tablet`, { photos: 1 });

    // Kuyruk: onay bekleyenler, ilk gönderilen en üstte
    const queue = (await mod.get(`${ADMIN}?status=PENDING_REVIEW&q=${runId}`).expect(200)).body as AdminListingListResponse;
    expect(queue.items.map((i) => i.id)).toEqual([a.id, b.id]);
    expect(queue.items[0]).toMatchObject({ number: a.number, photoCount: 2, owner: { id: ids.uye } });

    const d = await detail(a.id);
    expect(d).toMatchObject({
      number: a.number,
      status: 'PENDING_REVIEW',
      title: `${runId} Akıllı telefon`,
      category: { id: category, parentName: cat('Elektronik'), isActive: true },
      attributes: [{ key: 'marka', label: 'Marka', value: 'Örnek Marka' }],
      owner: { id: ids.uye, email: testEmail('uye') },
      allowedActions: ['APPROVE', 'REJECT', 'REMOVE'],
      isOwnListing: false,
    });
    // Fotoğraflar DOĞRU ilanın fotoğrafları: veritabanındaki kayıtlarla aynı, aynı sırada
    const dbPhotos = await prisma.listingPhoto.findMany({ where: { listingId: a.id }, orderBy: { sortOrder: 'asc' } });
    expect(d.photos.map((p) => p.id)).toEqual(dbPhotos.map((p) => p.id));
    expect(d.photos.map((p) => p.id)).not.toContain((await detail(b.id)).photos[0].id);
    // Moderatör fotoğraf dosyasını açabilir (karar #40), içerik gerçek bir resim
    const img = await mod.get(d.photos[0].url).expect(200);
    expect(img.headers['content-type']).toBe('image/webp');
    // Geçmiş: taslak oluşturuldu → onaya gönderildi (en yeni üstte), ikisi de sahibin işlemi
    expect(d.history.map((h) => [h.fromStatus, h.toStatus, h.actor.role])).toEqual([
      ['DRAFT', 'PENDING_REVIEW', 'OWNER'],
      [null, 'DRAFT', 'OWNER'],
    ]);
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. onaylanan ilan Yayında olur; geçmişe ve işlem kaydına onay yazılır', async () => {
    const l = await listing('uye', `${runId} Kulaklık`);
    const before = await detail(l.id);

    const after = (await mod.post(`${ADMIN}/${l.id}/approve`, { version: before.updatedAt }).expect(200))
      .body as AdminListingDetail;
    expect(after.status).toBe('PUBLISHED');
    expect(after.publishedAt).not.toBeNull();
    expect(after.allowedActions).toEqual(['REMOVE']);
    expect(after.history[0]).toMatchObject({
      fromStatus: 'PENDING_REVIEW',
      toStatus: 'PUBLISHED',
      actor: { id: ids.moderator, name: 'Test Moderatör', role: 'STAFF' },
      reason: null,
    });

    const audit = await prisma.auditLog.findMany({ where: { targetType: 'listing', targetId: l.id } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: ids.moderator, action: 'listing.approve', reason: null });
    expect(audit[0].metadata).toMatchObject({ fromStatus: 'PENDING_REVIEW', toStatus: 'PUBLISHED', listing: { number: l.number } });

    // Sahibi kendi ekranında Yayında görür
    expect(((await as('uye').get(`${MY}/${l.id}`).expect(200)).body as MyListing).status).toBe('PUBLISHED');
    // Yayındaki ilan ikinci kez onaylanamaz
    await mod.post(`${ADMIN}/${l.id}/approve`, { version: after.updatedAt }).expect(409);
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. gerekçesiz ret reddedilir; gerekçeli ret kaydedilir ve gerekçeyi yalnız sahibi ile yönetim görür', async () => {
    const l = await listing('uye', `${runId} Şarj aleti`);
    const { updatedAt: version } = await detail(l.id);

    // Gerekçesiz, boşluklardan oluşan ve çok kısa gerekçe: 400, ilan değişmez
    for (const body of [{ version }, { version, reason: '' }, { version, reason: '    ' }, { version, reason: 'kısa' }]) {
      const res = await mod.post(`${ADMIN}/${l.id}/reject`, body).expect(400);
      expect(res.body.fieldErrors?.reason).toBeDefined();
    }
    expect((await detail(l.id)).status).toBe('PENDING_REVIEW');
    expect(await prisma.auditLog.count({ where: { targetId: l.id } })).toBe(0);

    const reason = 'Fotoğraf ilandaki ürünle uyuşmuyor, lütfen gerçek fotoğraf ekleyin.';
    const after = (await mod.post(`${ADMIN}/${l.id}/reject`, { version, reason: `  ${reason}  ` }).expect(200))
      .body as AdminListingDetail;
    expect(after).toMatchObject({ status: 'REJECTED', statusReason: reason });
    expect(after.history[0]).toMatchObject({ fromStatus: 'PENDING_REVIEW', toStatus: 'REJECTED', reason, actor: { id: ids.moderator } });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: l.id } });
    expect(audit).toMatchObject({ action: 'listing.reject', reason, actorId: ids.moderator });

    // Sahibi gerekçeyi görür ve düzeltip yeniden gönderebilir
    const mine = (await as('uye').get(`${MY}/${l.id}`).expect(200)).body as MyListing;
    expect(mine).toMatchObject({ status: 'REJECTED', statusReason: reason });
    // Başka üye ilana (ve gerekçesine) ulaşamaz
    await as('baska').get(`${MY}/${l.id}`).expect(404);
    await as('baska').get(`${ADMIN}/${l.id}`).expect(403);
    await as('uye').post(`${MY}/${l.id}/submit`).expect(200);
    expect((await detail(l.id)).status).toBe('PENDING_REVIEW');
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. yayındaki ilan gerekçeyle kaldırılır, karar veren saklanır; üye aynı işlemi yapamaz', async () => {
    const l = await listing('uye', `${runId} Kamera`);
    const published = (
      await mod.post(`${ADMIN}/${l.id}/approve`, { version: (await detail(l.id)).updatedAt }).expect(200)
    ).body as AdminListingDetail;
    const reason = 'Yasaklı ürün olduğu anlaşıldı (karar tablosu #4).';

    // Üye: hem gerçek sürümle hem de kendi ilanında aynı işlem reddedilir, ilan değişmez
    await as('baska').post(`${ADMIN}/${l.id}/remove`, { version: published.updatedAt, reason }).expect(403);
    await as('uye').post(`${ADMIN}/${l.id}/remove`, { version: published.updatedAt, reason }).expect(403);
    await http().post(`${ADMIN}/${l.id}/remove`).send({ version: published.updatedAt, reason }).expect(401);
    expect((await detail(l.id)).status).toBe('PUBLISHED');

    // Gerekçesiz kaldırma da reddedilir
    await mod.post(`${ADMIN}/${l.id}/remove`, { version: published.updatedAt }).expect(400);

    // Yönetici kaldırır: gerekçe ve karar veren saklanır
    const removed = (await as('yonetici').post(`${ADMIN}/${l.id}/remove`, { version: published.updatedAt, reason }).expect(200))
      .body as AdminListingDetail;
    expect(removed).toMatchObject({ status: 'REMOVED', statusReason: reason, allowedActions: [] });
    const h = await prisma.listingStatusHistory.findFirstOrThrow({ where: { listingId: l.id, toStatus: 'REMOVED' } });
    expect(h).toMatchObject({ fromStatus: 'PUBLISHED', actorId: ids.yonetici, reason });
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: l.id, action: 'listing.remove' } });
    expect(audit).toMatchObject({ actorId: ids.yonetici, reason });

    // Kaldırılan ilan kesindir: sahibi yeniden gönderemez
    await as('uye').post(`${MY}/${l.id}/submit`).expect(409);
  });

  // ── Güvenlik ve kurallar ───────────────────────────────────────────────────
  it('üye ve oturumsuz istek yönetim listesine/detayına/sayaçlara erişemez', async () => {
    const l = await listing('uye', `${runId} Saat`);
    for (const p of [ADMIN, `${ADMIN}/summary`, `${ADMIN}/next`, `${ADMIN}/${l.id}`]) {
      await as('uye').get(p).expect(403);
      await http().get(p).expect(401);
    }
  });

  it('taslak ve silinmiş ilan yönetimde görünmez; taslağın fotoğrafı açılamaz', async () => {
    const draft = await listing('uye', `${runId} Taslak ilan`, { submit: false });
    await mod.get(`${ADMIN}/${draft.id}`).expect(404);
    const list = (await mod.get(`${ADMIN}?q=${runId}`).expect(200)).body as AdminListingListResponse;
    expect(list.items.map((i) => i.id)).not.toContain(draft.id);
    expect(Object.keys(list.counts)).not.toContain('DRAFT');
    const photo = (await as('uye').get(`${MY}/${draft.id}`).expect(200)).body as MyListing;
    await mod.get(photo.photos[0].url).expect(404);
    // Taslağa karar da verilemez (varlığı ele verilmez: 404)
    await mod.post(`${ADMIN}/${draft.id}/approve`, { version: new Date().toISOString() }).expect(404);

    const gone = await listing('uye', `${runId} Silinen ilan`);
    await prisma.listing.update({ where: { id: gone.id }, data: { status: 'DELETED' } });
    await mod.get(`${ADMIN}/${gone.id}`).expect(404);
  });

  it('sıradaki ilan: bütün kuyrukta, kuyruk sırasıyla; moderatörün kendi ilanı ve az önce karar verilen ilan atlanır', async () => {
    // Kuyruğun EN BAŞINA moderatörün kendi ilanı, hemen arkasına başkasınınki konur (test veritabanındaki öbür ilanlardan da eski)
    const own = await listing('moderator', `${runId} Sıradaki: moderatörün ilanı`);
    const other = await listing('uye', `${runId} Sıradaki: başkasının ilanı`);
    const third = await listing('baska', `${runId} Sıradaki: üçüncü ilan`);
    await prisma.listing.update({ where: { id: own.id }, data: { updatedAt: new Date('2000-01-01T00:00:00Z') } });
    await prisma.listing.update({ where: { id: other.id }, data: { updatedAt: new Date('2000-01-01T00:00:01Z') } });
    await prisma.listing.update({ where: { id: third.id }, data: { updatedAt: new Date('2000-01-01T00:00:02Z') } });

    // Kendi ilanı (karar veremez) atlanır: liste sayfası ne olursa olsun sıradaki başkasının ilk ilanıdır
    expect((await mod.get(`${ADMIN}/next`).expect(200)).body).toEqual({ id: other.id });
    // Az önce karar verilen ilan atlanır
    expect((await mod.get(`${ADMIN}/next?exclude=${other.id}`).expect(200)).body).toEqual({ id: third.id });
    // Başka moderatör için de kendi ilanı olmayan ilk ilan (moderatörün ilanı ona göre uygundur)
    expect((await as('moderator2').get(`${ADMIN}/next`).expect(200)).body).toEqual({ id: own.id });
    // Geçersiz parametre
    await mod.get(`${ADMIN}/next?exclude=abc`).expect(400);
    // İnceleme ekranının önceki/sonraki bağlantıları da kendi ilanını atlar (telefondaki "Atla" onda durmasın); yer bütün kuyruğu sayar
    const q = (await detail(other.id)).queue!;
    expect(q.prevId).toBeNull();
    expect(q.position).toBe(2);
    expect((await detail(other.id, 'moderator2')).queue!.prevId).toBe(own.id);
  });

  it('satış koşulu: fiyatı TL olmayan ya da şehri listede olmayan bekleyen ilan onaylanamaz; reddedilebilir', async () => {
    const l = await listing('uye', `${runId} Dövizli bekleyen`);
    await prisma.listing.update({ where: { id: l.id }, data: { currency: 'USD' } });
    const d = await detail(l.id);
    expect(d.allowedActions).not.toContain('APPROVE');
    const res = await mod.post(`${ADMIN}/${l.id}/approve`, { version: d.updatedAt }).expect(409);
    expect(res.body.code).toBe('LISTING_INCOMPLETE');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('PENDING_REVIEW');

    await prisma.listing.update({ where: { id: l.id }, data: { currency: 'TRY', city: 'Atlantis' } });
    const d2 = await detail(l.id);
    expect(d2.allowedActions).not.toContain('APPROVE');
    await mod.post(`${ADMIN}/${l.id}/approve`, { version: d2.updatedAt }).expect(409);
    await mod.post(`${ADMIN}/${l.id}/reject`, { version: d2.updatedAt, reason: 'Şehir listede yok, düzeltin.' }).expect(200);
  });

  it('yetkili kendi ilanı hakkında karar veremez', async () => {
    const own = await listing('moderator', `${runId} Moderatörün ilanı`);
    const d = await detail(own.id);
    expect(d).toMatchObject({ isOwnListing: true, allowedActions: [] });
    const res = await mod.post(`${ADMIN}/${own.id}/approve`, { version: d.updatedAt }).expect(403);
    expect(res.body.code).toBe('OWN_LISTING');
    // Başka moderatör onaylayabilir
    await as('moderator2').post(`${ADMIN}/${own.id}/approve`, { version: d.updatedAt }).expect(200);
  });

  it('eski sürümle verilen karar reddedilir (moderatör görmediği içeriği onaylayamaz)', async () => {
    const l = await listing('uye', `${runId} Eski sürüm`);
    const stale = await detail(l.id);
    // Moderatör sayfayı açtıktan sonra ilan değişti (ör. reddedildi, sahibi düzeltip yeniden gönderdi)
    await as('moderator2').post(`${ADMIN}/${l.id}/reject`, { version: stale.updatedAt, reason: 'Açıklama eksik, tamamlayın.' }).expect(200);
    await as('uye').post(`${MY}/${l.id}/submit`).expect(200);

    const res = await mod.post(`${ADMIN}/${l.id}/approve`, { version: stale.updatedAt }).expect(409);
    expect(res.body.code).toBe('LISTING_CHANGED');
    expect((await detail(l.id)).status).toBe('PENDING_REVIEW');
    // Bozuk sürüm bilgisi 400
    await mod.post(`${ADMIN}/${l.id}/approve`, { version: 'dün' }).expect(400);
    await mod.post(`${ADMIN}/${l.id}/approve`, {}).expect(400);
  });

  it('iki moderatör aynı anda karar verirse yalnız biri geçer, geçmişe tek kayıt yazılır', async () => {
    const l = await listing('uye', `${runId} Aynı anda`);
    const { updatedAt: version } = await detail(l.id);
    const results = await Promise.all([
      mod.post(`${ADMIN}/${l.id}/approve`, { version }),
      as('moderator2').post(`${ADMIN}/${l.id}/reject`, { version, reason: 'Aynı anda verilen ikinci karar.' }),
      as('yonetici').post(`${ADMIN}/${l.id}/approve`, { version }),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409, 409]);
    const decisions = await prisma.listingStatusHistory.count({ where: { listingId: l.id, fromStatus: 'PENDING_REVIEW' } });
    expect(decisions).toBe(1);
    expect(await prisma.auditLog.count({ where: { targetId: l.id } })).toBe(1);
  });

  it('onay bekleyen ilan doğrudan kaldırılabilir; uygun olmayan geçişler 409 döner', async () => {
    const l = await listing('uye', `${runId} Yasaklı ürün`);
    const d = await detail(l.id);
    // Onay bekleyen ilan reddedilmeden "yayından kaldırılamaz" değil: yasaklı içerik doğrudan kaldırılır (kesin)
    await mod.post(`${ADMIN}/${l.id}/remove`, { version: d.updatedAt, reason: 'İlaç satışı yasaktır (#4).' }).expect(200);
    const removed = await detail(l.id);
    await mod.post(`${ADMIN}/${l.id}/approve`, { version: removed.updatedAt }).expect(409);
    await mod.post(`${ADMIN}/${l.id}/reject`, { version: removed.updatedAt, reason: 'Tekrar karar denemesi.' }).expect(409);
  });

  it('liste: sekme sayıları, arama (başlık, ilan no, sahip adı) ve geçersiz parametreler', async () => {
    const l = await listing('baska', `${runId} Bilgisayar kasası`);
    const search = async (q: string) =>
      ((await mod.get(`${ADMIN}?q=${encodeURIComponent(q)}`).expect(200)).body as AdminListingListResponse).items.map((i) => i.id);
    expect(await search(`${runId} kasası`)).toEqual([l.id]);
    expect(await search(String(l.number))).toContain(l.id);
    expect(await search(`${runId} Başka`)).toContain(l.id); // sahibinin soyadı
    // "%" ve "_" harfiyen aranır: joker karakter gibi her şeyle eşleşmez, ama "%" geçen başlığı bulur
    const discount = await listing('baska', `${runId} Kasa %50 indirimli`);
    expect(await search(`${runId} %`)).toEqual([discount.id]);
    expect(await search(`${runId} _`)).toEqual([]);

    const all = (await mod.get(`${ADMIN}?q=${runId}`).expect(200)).body as AdminListingListResponse;
    const sum = Object.values(all.counts).reduce((a, b) => a + b, 0);
    expect(all.total).toBe(sum);
    const pending = (await mod.get(`${ADMIN}?q=${runId}&status=PENDING_REVIEW`).expect(200)).body as AdminListingListResponse;
    expect(pending.total).toBe(all.counts.PENDING_REVIEW);
    expect(pending.items.every((i) => i.status === 'PENDING_REVIEW')).toBe(true);

    // Fiyat sıralaması: fiyatı yazılmamış ilan iki yönde de sonda
    const prices = async (sirala: string) =>
      ((await mod.get(`${ADMIN}?q=${runId}&sirala=${sirala}`).expect(200)).body as AdminListingListResponse).items.map((i) => i.price);
    const written = (list: (number | null)[]) => list.filter((p) => p !== null);
    for (const [sirala, sign] of [['ucuz', 1], ['pahali', -1]] as const) {
      const list = await prices(sirala);
      expect(list.slice(0, written(list).length)).toEqual(written(list).toSorted((a, b) => sign * (a - b)));
    }
    await mod.get(`${ADMIN}?sirala=rastgele`).expect(400);

    // Sayaç ucu liste ile aynı veriden
    const summary = (await mod.get(`${ADMIN}/summary`).expect(200)).body as AdminListingSummary;
    expect(summary.pending).toBe(await prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }));

    await mod.get(`${ADMIN}?status=DRAFT`).expect(400);
    await mod.get(`${ADMIN}?page=0`).expect(400);
    await mod.get(`${ADMIN}/bozuk-kimlik`).expect(400);
    await mod.get(`${ADMIN}/${randomUUID()}`).expect(404);
  });

  it('inceleme ekranı: kuyruktaki yer, önceki/sonraki ilan ve sahibin ilan sayıları', async () => {
    const a = await listing('baska', `${runId} Kuyruk 1`);
    const b = await listing('baska', `${runId} Kuyruk 2`);
    const c = await listing('baska', `${runId} Kuyruk 3`);
    const [da, db, dc] = [await detail(a.id), await detail(b.id), await detail(c.id)];
    // Sıra listeyle aynı: önce gönderilen önce
    expect(db.queue).toMatchObject({ prevId: a.id, nextId: c.id, position: da.queue!.position + 1 });
    expect(dc.queue!.position).toBe(db.queue!.position + 1);
    expect(db.queue!.total).toBe(await prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }));
    // Karar verilen ilan kuyruktan çıkar: komşuları birbirine bağlanır, kendisinin kuyruk bilgisi kalmaz
    await mod.post(`${ADMIN}/${b.id}/approve`, { version: db.updatedAt }).expect(200);
    expect((await detail(a.id)).queue!.nextId).toBe(c.id);
    expect((await detail(b.id)).queue).toBeNull();
    // Sahibin ilan sayıları (yönetimde görünenler, taslak hariç)
    await listing('baska', `${runId} Taslak sayılmaz`, { submit: false });
    const counts = (await detail(a.id)).owner.listingCounts;
    const real = await prisma.listing.groupBy({
      by: ['status'],
      where: { ownerId: ids.baska, status: { notIn: ['DRAFT', 'DELETED'] } },
      _count: { _all: true },
    });
    for (const g of real) expect(counts[g.status as keyof typeof counts]).toBe(g._count._all);
    expect(Object.keys(counts)).not.toContain('DRAFT');
  });

  it('liste: ürün bilgisi ve satıcının geçmişi (reddedilen / kaldırılan ilan sayısı) satırda gelir', async () => {
    // Satıcının bir ilanı reddedilir, bir ilanı kaldırılır; yeni ilanı listede bu geçmişle görünür (karar #75)
    const rejected = await listing('baska', `${runId} Geçmiş ret`);
    const removed = await listing('baska', `${runId} Geçmiş kaldırma`);
    const fresh = await listing('baska', `${runId} Geçmişli yeni ilan`);
    const reason = 'Fotoğraflar ürünü net göstermiyor.';
    await mod.post(`${ADMIN}/${rejected.id}/reject`, { version: (await detail(rejected.id)).updatedAt, reason }).expect(200);
    await mod.post(`${ADMIN}/${removed.id}/remove`, { version: (await detail(removed.id)).updatedAt, reason }).expect(200);

    const res = await mod.get(`${ADMIN}?status=PENDING_REVIEW&q=${encodeURIComponent(`${runId} Geçmişli`)}`).expect(200);
    const item = (res.body as AdminListingListResponse).items.find((i) => i.id === fresh.id)!;
    expect(item).toMatchObject({ condition: 'USED', city: 'İstanbul', brand: null });
    // Durum geçmişinden: hiç reddedilmiş / kaldırılmış FARKLI ilan sayısı (bugünkü durumu ne olursa olsun)
    const real = async (toStatus: 'REJECTED' | 'REMOVED') =>
      (
        await prisma.listingStatusHistory.findMany({
          where: { toStatus, listing: { ownerId: ids.baska } },
          distinct: ['listingId'],
          select: { listingId: true },
        })
      ).length;
    const before = { rejected: await real('REJECTED'), removed: await real('REMOVED') };
    expect(item.owner.past).toEqual(before);
    expect(before.rejected).toBeGreaterThanOrEqual(1);
    expect(before.removed).toBeGreaterThanOrEqual(1);
    // Satıcının e-postası yönetim listesinde zaten var; parola, telefon gibi alanlar eklenmedi. `handle`: herkese açık satıcı sayfası
    // adresi (karar #93, satıcı bağlantısı; satıcı sayfası yoksa null)
    expect(Object.keys(item.owner).sort()).toEqual(['email', 'handle', 'id', 'name', 'past', 'status']);
    // İnceleme ekranı (Otomatik denetim) aynı sayıyı görür
    expect((await detail(fresh.id)).owner.past).toEqual(before);

    // Reddedilen ilan düzeltilip yeniden gönderildi (artık "reddedilmiş" durumunda değil): geçmişten silinmez,
    // tekrarlayan ihlal gizlenmez
    await prisma.listing.update({ where: { id: rejected.id }, data: { status: 'PENDING_REVIEW' } });
    const again = await mod.get(`${ADMIN}?status=PENDING_REVIEW&q=${encodeURIComponent(`${runId} Geçmişli`)}`).expect(200);
    expect((again.body as AdminListingListResponse).items.find((i) => i.id === fresh.id)!.owner.past).toEqual(before);
  });

  it('liste: kategori filtresi (ana kategori altındakileri de getirir)', async () => {
    const l = await listing('uye', `${runId} Kategori filtresi`);
    const ids_ = async (categoryId: string) =>
      ((await mod.get(`${ADMIN}?q=${runId}&categoryId=${categoryId}`).expect(200)).body as AdminListingListResponse).items.map((i) => i.id);
    expect(await ids_(category)).toContain(l.id);
    expect(await ids_(rootCategory)).toContain(l.id);
    expect(await ids_(randomUUID())).toEqual([]);
    await mod.get(`${ADMIN}?categoryId=bozuk`).expect(400);
  });

  it('toplu karar (karar #129): uygun ilanlar kaydedilir, kendi ilanı ve değişen ilan nedeniyle döner; gerekçesiz ret ve yetkisiz karar yok', async () => {
    const a = await listing('uye', `${runId} Toplu bir`);
    const b = await listing('baska', `${runId} Toplu iki`);
    const own = await listing('moderator', `${runId} Toplu kendi`);
    const changed = await listing('uye', `${runId} Toplu değişen`);
    const versions = (ls: { id: string }[]) => Promise.all(ls.map(async (l) => ({ id: l.id, version: (await detail(l.id)).updatedAt })));
    const items = await versions([a, b, own, changed]);
    items[3]!.version = new Date(0).toISOString();

    await as('uye').post(`${ADMIN}/bulk`, { action: 'APPROVE', items }).expect(403);
    await mod.post(`${ADMIN}/bulk`, { action: 'REJECT', items }).expect(400);
    await mod.post(`${ADMIN}/bulk`, { action: 'APPROVE', items: [] }).expect(400);

    // Aynı ilan iki kez seçilmiş: bir kez işlenir
    const res = (await mod.post(`${ADMIN}/bulk`, { action: 'APPROVE', items: [...items, items[0]] }).expect(200)).body as BulkResult;
    expect(res.done).toBe(2);
    expect(res.failed.map((f) => f.key)).toEqual([own.id, changed.id]);
    expect((await detail(a.id)).status).toBe('PUBLISHED');
    for (const l of [own, changed]) expect((await detail(l.id)).status).toBe('PENDING_REVIEW');
    expect(await prisma.auditLog.count({ where: { targetId: { in: [a.id, b.id] }, action: 'listing.approve' } })).toBe(2);

    const removed = await mod
      .post(`${ADMIN}/bulk`, { action: 'REMOVE', items: await versions([a, b]), reason: 'Yasaklı ürün satılamaz.' })
      .expect(200);
    expect(removed.body).toEqual({ done: 2, failed: [] });
    expect((await detail(b.id)).status).toBe('REMOVED');
  });

  it('yanıtta sahibin parolası, telefonu veya oturum bilgisi yer almaz', async () => {
    const l = await listing('uye', `${runId} Gizlilik`);
    const raw = JSON.stringify((await mod.get(`${ADMIN}/${l.id}`).expect(200)).body);
    const list = JSON.stringify((await mod.get(`${ADMIN}?q=${runId}`).expect(200)).body);
    for (const body of [raw, list]) {
      expect(body).not.toMatch(/passwordHash|tokenHash|"phone"|createKey|searchText/);
    }
  });
});
