/**
 * Profilim — temel akış + güvenlik kontrolleri (karar #56).
 * Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini, ilanlarını oluşturur ve sonunda siler.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { AdminCategoryDetail, AdminListingDetail, ListingDetail, MyListing, MyProfile } from '@sepotto/shared';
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
const PROFILE = '/api/v1/my/profile';
const MY = '/api/v1/my/listings';
const ADMIN = '/api/v1/admin/listings';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const jpeg = () => sharp({ create: { width: 640, height: 480, channels: 3, background: '#3366aa' } }).jpeg().toBuffer();

describe('Profilim (e2e)', () => {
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
      ['uye', 'MEMBER', 'Kaya'],
      ['baska', 'MEMBER', 'Başka'],
    ] as const;
    for (const [name, role, lastName] of accounts) {
      await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Ayşe', lastName, role, status: 'ACTIVE' },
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
    await prisma.listing.deleteMany({ where: owners });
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
  const mod = as('moderator');

  async function listing(title: string, to: 'DRAFT' | 'PUBLISHED', owner = 'uye'): Promise<MyListing> {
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
    const { updatedAt: version } = (await mod.get(`${ADMIN}/${l.id}`).expect(200)).body as AdminListingDetail;
    await mod.post(`${ADMIN}/${l.id}/approve`, { version }).expect(200);
    return l;
  }

  const profile = async (who = 'uye') => (await as(who).get(PROFILE).expect(200)).body as MyProfile;
  const dbUser = (who: string) => prisma.user.findUniqueOrThrow({ where: { email: testEmail(who) } });

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. profilde ad, üyelik tarihi ve doğru ilan sayıları; parola/durum bilgisi yok', async () => {
    const a = await listing('Yayında 1', 'PUBLISHED');
    await listing('Yayında 2', 'PUBLISHED');
    await listing('Taslak', 'DRAFT'); // sayılmaz
    const inactive = await listing('Pasif', 'PUBLISHED');
    await as('uye').post(`${MY}/${inactive.id}/deactivate`).expect(200); // sayılmaz
    const done = await listing('Tamamlanan', 'PUBLISHED');
    await as('uye').post(`${MY}/${done.id}/complete`).expect(200);
    await listing('Başkasının', 'PUBLISHED', 'baska'); // başkasının ilanı sayılmaz

    const p = await profile();
    const user = await dbUser('uye');
    expect(p).toEqual({
      firstName: 'Ayşe',
      lastName: 'Kaya',
      email: testEmail('uye'),
      role: 'MEMBER',
      staffRole: null,
      memberSince: user.createdAt.toISOString(),
      phone: null,
      showPhone: false,
      listingCounts: { published: 2, completed: 1 },
    });
    expect(JSON.stringify(p)).not.toMatch(/passwordHash|statusReason|"id"/);

    // Silinen yayındaki ilan sayıdan düşer
    await as('uye').del(`${MY}/${a.id}`).expect(204);
    expect((await profile()).listingCounts).toEqual({ published: 1, completed: 1 });
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. izinli alan (telefon + görünürlük) kaydedilir ve yeniden okununca korunur; boşaltınca izin de kapanır', async () => {
    const saved = (await as('uye').patch(PROFILE, { phone: '  0500 000 22 33 ', showPhone: true }).expect(200))
      .body as MyProfile;
    expect(saved).toMatchObject({ phone: '0500 000 22 33', showPhone: true });
    expect(await profile()).toMatchObject({ phone: '0500 000 22 33', showPhone: true });

    // Dahili numara da geçerli
    await as('uye').patch(PROFILE, { phone: '4521', showPhone: true }).expect(200);

    // Telefonu boşalt: izin sunucuda kapanır
    const cleared = (await as('uye').patch(PROFILE, { phone: '', showPhone: true }).expect(200)).body as MyProfile;
    expect(cleared).toMatchObject({ phone: null, showPhone: false });
    const user = await dbUser('uye');
    expect([user.phone, user.showPhone]).toEqual([null, false]);
  });

  it('2b. hatalı telefon alan hatasıyla reddedilir ve kayıt değişmez', async () => {
    await as('uye').patch(PROFILE, { phone: '0500 000 00 00', showPhone: false }).expect(200);
    for (const [phone, message] of [
      ['0532-abc', 'Telefon yalnız rakam, boşluk, +, ( ) ve - içerebilir'],
      ['12', 'Telefon 4 ile 15 rakam arasında olmalı'],
      ['1234567890123456', 'Telefon 4 ile 15 rakam arasında olmalı'],
    ]) {
      const res = await as('uye').patch(PROFILE, { phone, showPhone: true }).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.fieldErrors.phone).toEqual([message]);
    }
    // Eksik alan da reddedilir
    expect((await as('uye').patch(PROFILE, { phone: '1234' }).expect(400)).body.fieldErrors.showPhone).toBeDefined();
    expect(await profile()).toMatchObject({ phone: '0500 000 00 00', showPhone: false });
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. kendi ilanını tamamlayınca tamamlanan sayısı artar, yayındaki azalır', async () => {
    const before = (await profile()).listingCounts;
    const l = await listing('Satıldı', 'PUBLISHED');
    expect((await profile()).listingCounts).toEqual({ published: before.published + 1, completed: before.completed });
    await as('uye').post(`${MY}/${l.id}/complete`).expect(200);
    expect((await profile()).listingCounts).toEqual({ published: before.published, completed: before.completed + 1 });
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4a. profil isteğiyle rol, durum veya ad değiştirilemez: istek reddedilir, hiçbir alan yazılmaz', async () => {
    await as('uye').patch(PROFILE, { phone: '0500 000 88 77', showPhone: false }).expect(200);
    const before = await dbUser('uye');

    for (const extra of [
      { role: 'ADMIN' },
      { status: 'ACTIVE', role: 'MODERATOR' },
      { isAdmin: true },
      { permissions: ['*'] },
      { firstName: 'Mehmet' },
      { email: 'baska@sepotto.test' },
      { id: (await dbUser('yonetici')).id },
    ]) {
      const res = await as('uye').patch(PROFILE, { phone: '0500 000 55 55', showPhone: true, ...extra }).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.fieldErrors._).toEqual(['Bu alanlar profilden değiştirilemez']);
    }
    const after = await dbUser('uye');
    expect(after).toEqual(before); // telefon dahil hiçbir şey değişmedi (updatedAt de aynı)
    expect((await as('uye').get('/api/v1/auth/me').expect(200)).body.role).toBe('MEMBER');
  });

  it('4b. gizli telefon satıcı özetine çıkmaz; izin verilince yalnız telefon çıkar (e-posta, rol hiç)', async () => {
    const l = await listing('Satıcı özeti', 'PUBLISHED');
    const detail = async () => (await as('baska').get(`/api/v1/listings/${l.number}`).expect(200)).body as ListingDetail;

    await as('uye').patch(PROFILE, { phone: '0500 000 55 66', showPhone: false }).expect(200);
    const hidden = await detail();
    expect(hidden.seller.phone).toBeNull();
    expect(JSON.stringify(hidden)).not.toContain('000 55 66');

    await as('uye').patch(PROFILE, { phone: '0500 000 55 66', showPhone: true }).expect(200);
    const shown = await detail();
    expect(shown.seller).toMatchObject({ displayName: 'Ayşe K.', phone: '0500 000 55 66' });
    const body = JSON.stringify(shown);
    expect(body).not.toContain(testEmail('uye'));
    expect(body).not.toMatch(/MEMBER|"role"/);
  });

  // ── Erişim ─────────────────────────────────────────────────────────────────
  it('herkes yalnız kendi profilini görür ve yazar; adres/gövdeyle başkası seçilemez', async () => {
    await as('baska').patch(PROFILE, { phone: '0212 000 11 22', showPhone: true }).expect(200);
    const mine = await profile('uye');
    const other = await profile('baska');
    expect(other.email).toBe(testEmail('baska'));
    expect(mine.phone).not.toBe('0212 000 11 22');
    // Profil uçlarında kimlik parametresi yok: /my/profile/<id> diye bir uç bulunmaz
    const otherId = (await dbUser('baska')).id;
    expect((await as('uye').get(`${PROFILE}/${otherId}`)).status).toBe(404);
    // Yönetici ve moderatör de kendi profilini kullanır (rolleri değişmez)
    expect((await profile('yonetici')).role).toBe('ADMIN');
    expect((await profile('moderator')).role).toBe('MODERATOR');
  });

  it('oturumsuz istek 401, başka siteden gelen yazma isteği 403 BAD_ORIGIN, askıdaki hesap 401', async () => {
    expect((await http().get(PROFILE).expect(401)).body.code).toBe('UNAUTHENTICATED');
    expect((await http().patch(PROFILE).send({ phone: '1234', showPhone: false }).expect(401)).body.code).toBe(
      'UNAUTHENTICATED',
    );
    const csrf = await http()
      .patch(PROFILE)
      .set('Cookie', `sid=${sid.uye}`)
      .set('Origin', 'https://kotu-site.example')
      .send({ phone: '0000 0000', showPhone: true })
      .expect(403);
    expect(csrf.body.code).toBe('BAD_ORIGIN');
    expect((await dbUser('uye')).phone).not.toBe('0000 0000');

    await prisma.user.update({ where: { email: testEmail('baska') }, data: { status: 'SUSPENDED' } });
    expect((await as('baska').patch(PROFILE, { phone: '1111', showPhone: true }).expect(401)).body.code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await dbUser('baska')).phone).toBe('0212 000 11 22');
  });
});
