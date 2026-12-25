/**
 * Yönetim › Kategoriler — temel akış + kural ve güvenlik kontrolleri.
 * Gerçek veritabanını kullanır; kendi kullanıcılarını ve kategorilerini oluşturur, sonunda hepsini siler.
 * Kategori adları bu çalıştırmaya özel önekle başlar; seed kategorilerine dokunulmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PERMISSIONS, type AdminCategoryDetail, type AdminCategoryTree, type CategoryOption } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import type { AuthUser } from '../src/auth/decorators.js';
import { CategoriesService } from '../src/categories/categories.service.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
/** Bu çalıştırmanın kategori adları: "E2E 1a2b3c4d Vasıta" */
const cat = (name: string) => `E2E ${runId} ${name}`;
const PASSWORD = 'Dogru1234';
const API = '/api/v1/admin/categories';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

describe('Yönetim › Kategoriler (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const ids: Record<string, string> = {};
  const sid: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);

    const passwordHash = await hashPassword(PASSWORD);
    const accounts = [
      ['yonetici', 'ADMIN'],
      ['moderator', 'MODERATOR'],
      ['uye', 'MEMBER'],
    ] as const;
    for (const [name, role] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
        select: { id: true },
      });
      ids[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }
  });

  afterAll(async () => {
    const mine = { name: { startsWith: `E2E ${runId}` } };
    await prisma.listing.deleteMany({ where: { owner: { email: { startsWith: `e2e-${runId}-` } } } });
    const created = await prisma.category.findMany({ where: mine, select: { id: true } });
    await prisma.auditLog.deleteMany({ where: { targetId: { in: created.map((c) => c.id) } } });
    await prisma.category.deleteMany({ where: { ...mine, parentId: { not: null } } }); // önce alt kategoriler
    await prisma.category.deleteMany({ where: mine });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (path: string) => http().get(path).set('Cookie', `sid=${sid[who]}`),
    post: (path: string, body: object = {}) => http().post(path).set('Cookie', `sid=${sid[who]}`).send(body),
    patch: (path: string, body: object = {}) => http().patch(path).set('Cookie', `sid=${sid[who]}`).send(body),
  });
  const admin = as('yonetici');

  async function createCategory(name: string, parentId?: string): Promise<AdminCategoryDetail> {
    const res = await admin.post(API, { name: cat(name), ...(parentId && { parentId }) }).expect(201);
    return res.body as AdminCategoryDetail;
  }
  const tree = async () => (await admin.get(API).expect(200)).body as AdminCategoryTree;
  const activeOptions = async () => (await as('uye').get('/api/v1/categories').expect(200)).body as CategoryOption[];

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. ana kategoriye alt kategori ekle; liste yenilenince doğru üst kategori altında görünür', async () => {
    const root = await createCategory('Vasıta');
    expect(root).toMatchObject({ name: cat('Vasıta'), parentId: null, isActive: true, children: [] });

    const child = await createCategory('Otomobil', root.id);
    expect(child.parent).toEqual({ id: root.id, name: cat('Vasıta'), isActive: true, maxInstallments: null });

    // Liste yeniden çekildiğinde alt kategori doğru ana kategorinin altında
    const items = (await tree()).items;
    const listedRoot = items.find((r) => r.id === root.id)!;
    expect(listedRoot.children.map((c) => c.name)).toEqual([cat('Otomobil')]);
    expect(items.find((r) => r.id === child.id)).toBeUndefined(); // ana kategoriler arasında değil

    // Veritabanında da bağlantı doğru
    const row = await prisma.category.findUniqueOrThrow({ where: { id: child.id } });
    expect(row.parentId).toBe(root.id);
  });

  it('1. alt kategorinin altına kategori eklenemez (en fazla iki seviye)', async () => {
    const root = await createCategory('Elektronik');
    const child = await createCategory('Telefon', root.id);
    const res = await admin.post(API, { name: cat('Akıllı'), parentId: child.id }).expect(400);
    expect(res.body.code).toBe('INVALID_PARENT');
    expect(await prisma.category.count({ where: { name: cat('Akıllı') } })).toBe(0);
  });

  it('1. aynı ana kategoride aynı ad iki kez kullanılamaz (büyük/küçük harf ve boşluk fark etmez)', async () => {
    const root = await createCategory('Ev');
    await createCategory('Beyaz Eşya', root.id);

    const dup = await admin.post(API, { name: `  e2e ${runId}   BEYAZ eşya `, parentId: root.id }).expect(409);
    expect(dup.body.code).toBe('CATEGORY_NAME_TAKEN');
    expect(dup.body.fieldErrors.name[0]).toContain('zaten var');

    // Başka ana kategoride aynı ad serbest
    const other = await createCategory('Ofis');
    await createCategory('Beyaz Eşya', other.id);
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. sayı alanı ve seçenekli alan ekle; tür, zorunluluk ve seçenekler saklanır', async () => {
    const root = await createCategory('Araç');
    const child = await createCategory('Kamyonet', root.id);

    await admin.post(`${API}/${child.id}/fields`, { label: 'Kilometre', type: 'NUMBER', required: true }).expect(201);
    const res = await admin
      .post(`${API}/${child.id}/fields`, {
        label: '  Yakıt   türü ',
        type: 'SELECT',
        required: false,
        options: [' Benzin', 'Dizel ', 'LPG'],
      })
      .expect(201);

    const fields = (res.body as AdminCategoryDetail).fields;
    expect(fields).toHaveLength(2);
    expect(fields).toMatchObject([
      { key: 'kilometre', label: 'Kilometre', type: 'NUMBER', required: true, options: [], sortOrder: 0, isActive: true },
      { key: 'yakitTuru', label: 'Yakıt türü', type: 'SELECT', required: false, options: ['Benzin', 'Dizel', 'LPG'], sortOrder: 1, isActive: true },
    ]);

    // Veritabanından yeniden okununca aynı
    const stored = await prisma.categoryField.findMany({ where: { categoryId: child.id }, orderBy: { sortOrder: 'asc' } });
    expect(stored.map((f) => [f.type, f.required, f.options])).toEqual([
      ['NUMBER', true, []],
      ['SELECT', false, ['Benzin', 'Dizel', 'LPG']],
    ]);

    // Yönetim listesinde alt kategorinin alan adları sırayla görünür
    const listed = (await tree()).items.find((r) => r.id === root.id)!.children[0];
    expect(listed.fieldLabels).toEqual(['Kilometre', 'Yakıt türü']);

    // Üyenin ilan verirken göreceği listede de aynı
    const option = (await activeOptions()).find((r) => r.id === root.id)!.children[0];
    expect(option.fields).toEqual([
      { key: 'kilometre', label: 'Kilometre', type: 'NUMBER', required: true, options: [] },
      { key: 'yakitTuru', label: 'Yakıt türü', type: 'SELECT', required: false, options: ['Benzin', 'Dizel', 'LPG'] },
    ]);
  });

  it('2. seçenek listesi kuralları: en az 2 seçenek, tekrar yok; diğer türlerde seçenek saklanmaz', async () => {
    const root = await createCategory('Kural');
    const child = await createCategory('Alanlar', root.id);
    const add = (body: object) => admin.post(`${API}/${child.id}/fields`, body);

    expect((await add({ label: 'Renk', type: 'SELECT', options: ['Mavi'] }).expect(400)).body.fieldErrors.options).toBeDefined();
    expect((await add({ label: 'Renk', type: 'SELECT', options: ['Mavi', 'mavi'] }).expect(400)).body.fieldErrors.options).toBeDefined();
    expect((await add({ label: 'Renk', type: 'RENK' }).expect(400)).body.fieldErrors.type).toBeDefined();
    expect((await add({ label: '' , type: 'TEXT' }).expect(400)).body.fieldErrors.label).toBeDefined();

    const text = await add({ label: 'Marka', type: 'TEXT', options: ['gizli', 'seçenek'] }).expect(201);
    expect((text.body as AdminCategoryDetail).fields[0].options).toEqual([]);

    // Aynı alan adı iki kez olamaz
    expect((await add({ label: 'MARKA', type: 'TEXT' }).expect(409)).body.code).toBe('FIELD_LABEL_TAKEN');
  });

  it('2. alanın türü sonradan değişmez; ad, zorunluluk ve seçenekler değişir', async () => {
    const root = await createCategory('Emlak');
    const child = await createCategory('Kiralık', root.id);
    const created = await admin
      .post(`${API}/${child.id}/fields`, { label: 'Oda sayısı', type: 'SELECT', options: ['1+1', '2+1'] })
      .expect(201);
    const field = (created.body as AdminCategoryDetail).fields[0];

    const res = await admin
      .patch(`${API}/${child.id}/fields/${field.id}`, {
        label: 'Oda',
        required: true,
        options: ['1+1', '2+1', '3+1'],
        type: 'NUMBER', // şemada yok: yok sayılır
        key: 'baska', // şemada yok: yok sayılır
      })
      .expect(200);
    const updated = (res.body as AdminCategoryDetail).fields[0];
    expect(updated).toMatchObject({ key: 'odaSayisi', label: 'Oda', type: 'SELECT', required: true, options: ['1+1', '2+1', '3+1'] });

    // Seçenek listesi tek seçeneğe düşürülemez
    const tooFew = await admin.patch(`${API}/${child.id}/fields/${field.id}`, { label: 'Oda', required: true, options: ['1+1'] });
    expect(tooFew.status).toBe(400);
    expect(tooFew.body.fieldErrors.options).toBeDefined();
  });

  it('2. ana kategoriye özel alan eklenmez (alanlar alt kategoride)', async () => {
    const root = await createCategory('Diğer');
    const res = await admin.post(`${API}/${root.id}/fields`, { label: 'Not', type: 'TEXT' }).expect(400);
    expect(res.body.code).toBe('FIELDS_ON_ROOT');
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. kategoriyi pasife al: kayıt korunur, aktif listeden çıkar, eski ilan kategorisini korur', async () => {
    const root = await createCategory('Hobi');
    const child = await createCategory('Kitap', root.id);
    const other = await createCategory('Oyun', root.id);
    const listing = await prisma.listing.create({
      data: { ownerId: ids.uye, categoryId: child.id, title: 'Eski ilan', status: 'PUBLISHED', publishedAt: new Date() },
    });

    const before = (await activeOptions()).find((r) => r.id === root.id)!;
    expect(before.children.map((c) => c.id)).toEqual([child.id, other.id]);

    const res = await admin.post(`${API}/${child.id}/deactivate`).expect(200);
    expect((res.body as AdminCategoryDetail).isActive).toBe(false);

    // Kayıt korunur (silinmez)
    const row = await prisma.category.findUnique({ where: { id: child.id } });
    expect(row).toMatchObject({ name: cat('Kitap'), isActive: false, parentId: root.id });
    // Yönetim listesinde pasif olarak durur
    const adminRoot = (await tree()).items.find((r) => r.id === root.id)!;
    // Pasife alma penceresi yayındaki ilan sayısını gösterir (karar #69: bu ilanlar herkese kapanır); ana kategoride toplam
    expect(adminRoot.children.find((c) => c.id === child.id)).toMatchObject({ isActive: false, listingCount: 1, publishedCount: 1 });
    expect(adminRoot).toMatchObject({ listingCount: 1, publishedCount: 1 });
    expect(((await admin.get(`${API}/${child.id}`).expect(200)).body as AdminCategoryDetail).publishedCount).toBe(1);
    // Aktif listeden (ilan verirken seçilebilenler) çıkar
    const after = (await activeOptions()).find((r) => r.id === root.id)!;
    expect(after.children.map((c) => c.id)).toEqual([other.id]);
    // Eski ilanın kategori bilgisi korunur
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).categoryId).toBe(child.id);

    // Geri aktifleştirilebilir
    await admin.post(`${API}/${child.id}/activate`).expect(200);
    expect((await activeOptions()).find((r) => r.id === root.id)!.children.map((c) => c.id)).toEqual([child.id, other.id]);
  });

  it('3. ana kategori pasifse altındakiler de seçilemez; aktifleşince geri gelir', async () => {
    const root = await createCategory('Bahçe');
    const child = await createCategory('Bitki', root.id);

    await admin.post(`${API}/${root.id}/deactivate`).expect(200);
    expect((await activeOptions()).find((r) => r.id === root.id)).toBeUndefined();
    // Alt kategorinin kendi durumu değişmez
    expect((await prisma.category.findUniqueOrThrow({ where: { id: child.id } })).isActive).toBe(true);

    await admin.post(`${API}/${root.id}/activate`).expect(200);
    expect((await activeOptions()).find((r) => r.id === root.id)!.children[0].id).toBe(child.id);
  });

  it('3. zaten pasif kategori yeniden pasife alınamaz (iki yönetici aynı anda) → 409', async () => {
    const root = await createCategory('Spor');
    await admin.post(`${API}/${root.id}/deactivate`).expect(200);
    const again = await admin.post(`${API}/${root.id}/deactivate`).expect(409);
    expect(again.body.code).toBe('STATE_CHANGED');
  });

  it('3. pasif alan ilan verirken sorulmaz ama yönetimde ve kayıtta korunur', async () => {
    const root = await createCategory('Moda');
    const child = await createCategory('Ayakkabı', root.id);
    const added = await admin.post(`${API}/${child.id}/fields`, { label: 'Numara', type: 'NUMBER' }).expect(201);
    const fieldId = (added.body as AdminCategoryDetail).fields[0].id;

    await admin.post(`${API}/${child.id}/fields/${fieldId}/deactivate`).expect(200);
    expect((await activeOptions()).find((r) => r.id === root.id)!.children[0].fields).toEqual([]);
    const detail = (await admin.get(`${API}/${child.id}`).expect(200)).body as AdminCategoryDetail;
    expect(detail.fields[0]).toMatchObject({ label: 'Numara', isActive: false });
    expect(detail.activeFieldCount).toBe(0);
    expect(detail.fieldLabels).toEqual([]); // pasif alan özette yok
    const listed = (await tree()).items.find((r) => r.id === root.id)!.children[0];
    expect(listed.fieldLabels).toEqual([]);
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. üye hesabıyla kategori ekleme isteği → 403, kayıt oluşmaz', async () => {
    const res = await as('uye').post(API, { name: cat('Yetkisiz') }).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(await prisma.category.count({ where: { name: cat('Yetkisiz') } })).toBe(0);
  });

  it('4. moderatör de kategori yönetemez (karar #30); oturumsuz istek 401', async () => {
    await as('moderator').post(API, { name: cat('Moderatör') }).expect(403);
    await http().post(API).send({ name: cat('Oturumsuz') }).expect(401);
    expect(await prisma.category.count({ where: { name: { in: [cat('Moderatör'), cat('Oturumsuz')] } } })).toBe(0);
  });

  it('4. üye hiçbir yönetim ucunu kullanamaz; hiçbir şey değişmez', async () => {
    const root = await createCategory('Korunan');
    const child = await createCategory('Alt', root.id);
    const field = (
      (await admin.post(`${API}/${child.id}/fields`, { label: 'Not', type: 'TEXT' }).expect(201)).body as AdminCategoryDetail
    ).fields[0];
    const snapshot = async () => ({
      categories: await prisma.category.findMany({ where: { id: { in: [root.id, child.id] } }, orderBy: { id: 'asc' } }),
      fields: await prisma.categoryField.findMany({ where: { categoryId: child.id } }),
    });
    const before = await snapshot();

    const plainMember = as('uye');
    const attempts = [
      plainMember.get(API),
      plainMember.get(`${API}/${child.id}`),
      plainMember.patch(`${API}/${child.id}`, { name: cat('Değişti') }),
      plainMember.post(`${API}/${child.id}/move`, { parentId: root.id }),
      plainMember.post(`${API}/${child.id}/reorder`, { direction: 'up' }),
      plainMember.post(`${API}/${child.id}/deactivate`),
      plainMember.post(`${API}/${child.id}/activate`),
      plainMember.post(`${API}/${child.id}/fields`, { label: 'Sızma', type: 'TEXT' }),
      plainMember.patch(`${API}/${child.id}/fields/${field.id}`, { label: 'Sızma', required: true }),
      plainMember.post(`${API}/${child.id}/fields/${field.id}/reorder`, { direction: 'up' }),
      plainMember.post(`${API}/${child.id}/fields/${field.id}/deactivate`),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(403);
    expect(await snapshot()).toEqual(before);
  });

  // ── Ek kurallar ve güvenlik ────────────────────────────────────────────────
  it('sıralama: yukarı/aşağı; uçlarda reddedilir', async () => {
    const root = await createCategory('Sıra');
    const [a, b, c] = [await createCategory('A', root.id), await createCategory('B', root.id), await createCategory('C', root.id)];
    const order = async () => (await tree()).items.find((r) => r.id === root.id)!.children.map((x) => x.name);

    expect(await order()).toEqual([cat('A'), cat('B'), cat('C')]);
    await admin.post(`${API}/${c.id}/reorder`, { direction: 'up' }).expect(200);
    expect(await order()).toEqual([cat('A'), cat('C'), cat('B')]);
    await admin.post(`${API}/${a.id}/reorder`, { direction: 'down' }).expect(200);
    expect(await order()).toEqual([cat('C'), cat('A'), cat('B')]);

    expect((await admin.post(`${API}/${c.id}/reorder`, { direction: 'up' }).expect(400)).body.code).toBe('CANNOT_MOVE');
    expect((await admin.post(`${API}/${b.id}/reorder`, { direction: 'down' }).expect(400)).body.code).toBe('CANNOT_MOVE');
    await admin.post(`${API}/${b.id}/reorder`, { direction: 'yan' }).expect(400);
  });

  it('alt kategoriyi başka ana kategoriye taşı; ana kategori taşınamaz; hedefte aynı ad varsa reddedilir', async () => {
    const from = await createCategory('Kaynak');
    const to = await createCategory('Hedef');
    const [x, y] = [await createCategory('X', from.id), await createCategory('Y', from.id)];
    await createCategory('Y', to.id);

    const moved = await admin.post(`${API}/${x.id}/move`, { parentId: to.id }).expect(200);
    expect((moved.body as AdminCategoryDetail).parent?.id).toBe(to.id);
    const items = (await tree()).items;
    expect(items.find((r) => r.id === from.id)!.children.map((c) => [c.name, c.sortOrder])).toEqual([[cat('Y'), 0]]);
    expect(items.find((r) => r.id === to.id)!.children.map((c) => c.name)).toEqual([cat('Y'), cat('X')]);

    expect((await admin.post(`${API}/${y.id}/move`, { parentId: to.id }).expect(409)).body.code).toBe('CATEGORY_NAME_TAKEN');
    expect((await admin.post(`${API}/${from.id}/move`, { parentId: to.id }).expect(400)).body.code).toBe('ROOT_CANNOT_MOVE');
    expect((await admin.post(`${API}/${y.id}/move`, { parentId: x.id }).expect(400)).body.code).toBe('INVALID_PARENT');
    expect((await admin.post(`${API}/${y.id}/move`, { parentId: from.id }).expect(400)).body.code).toBe('SAME_PARENT');
  });

  it('her işlem işlem geçmişine yazılır: kim, hangi kategori, ne değişti', async () => {
    const root = await createCategory('Kayıt');
    await admin.patch(`${API}/${root.id}`, { name: cat('Kayıt Yeni') }).expect(200);
    await admin.post(`${API}/${root.id}/deactivate`).expect(200);

    const logs = await prisma.auditLog.findMany({ where: { targetId: root.id }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['category.create', 'category.rename', 'category.deactivate']);
    expect(logs.every((l) => l.actorId === ids.yonetici && l.targetType === 'category')).toBe(true);
    expect(logs[1].metadata).toMatchObject({
      actor: { email: testEmail('yonetici') },
      changes: { name: { from: cat('Kayıt'), to: cat('Kayıt Yeni') } },
    });
  });

  it('güvenlik: başka siteden gönderilen istek (CSRF) reddedilir', async () => {
    const res = await admin.post(API, { name: cat('CSRF') }).set('Origin', 'https://saldirgan.example').expect(403);
    expect(res.body.code).toBe('BAD_ORIGIN');
    expect(await prisma.category.count({ where: { name: cat('CSRF') } })).toBe(0);
  });

  it('güvenlik: aynı adla aynı anda 10 ekleme → yalnız 1 kayıt (kategori kilidi)', async () => {
    const service = app.get(CategoriesService);
    const actor: AuthUser = {
      id: ids.yonetici, sessionId: 'test', email: testEmail('yonetici'), firstName: 'Test', lastName: 'yonetici', role: 'ADMIN',
      staffRole: null, permissions: PERMISSIONS, twoFactor: 'none', twoFactorAt: null, signedInAt: new Date(),
    };
    // Birkaç tur: ilk turda bağlantılar yeni açıldığından işler kendiliğinden sıraya girebilir
    for (let round = 0; round < 3; round++) {
      const name = cat(`Yarış ${round}`);
      const results = await Promise.allSettled(Array.from({ length: 10 }, () => service.create(actor, { name })));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await prisma.category.count({ where: { name } })).toBe(1);
    }
  });

  it('olmayan kategori 404, bozuk kimlik 400', async () => {
    await admin.get(`${API}/${randomUUID()}`).expect(404);
    await admin.get(`${API}/kimlik-degil`).expect(400);
  });
});
