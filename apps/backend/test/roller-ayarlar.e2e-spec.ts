/**
 * Karar #94 · rol değiştirme. Gerçek (test) veritabanını kullanır; kendi hesaplarını oluşturur, sonunda yalnız kendi kurduğu
 * kimlikleri siler.
 *
 * Kontrol listesi (karar #94):
 *   1. Yetki: yalnız Sistem Yöneticisi; moderatör ve üye 403, oturumsuz 401; şifresi doğrulanmamış oturum 403 REAUTH_REQUIRED.
 *   2. Doğrulama: bilinmeyen rol, boş ya da eksik gerekçe 400; olmayan hesap 404.
 *   3. Kurallar: kendi rolü 403; aynı rol, aktif olmayan hesap, açık hesap talebi 409; e-postası doğrulanmamış hesaba yetki 409, üyeliğe
 *      düşürmek serbest. Reddedilen istekte hiçbir şey değişmez, işlem geçmişine yazılmaz.
 *   4. Yükseltme ve düşürme: rol bir sonraki istekte geçerli (oturum kapanmadan), hesap hareketi ve e-posta, işlem geçmişinde eski → yeni
 *      rol ve gerekçe; son işlemler akışında görünür. Düşürülen yetkilinin şifre doğrulaması sıfırlanır.
 *   5. Ayarlar: yalnız Sistem Yöneticisi; aralık dışı değer, boş tür listesi, bilinmeyen alan 400; kaydetmek şifre doğrulaması ister.
 *      Kaydedilen sınır satıcının ilan formuna hemen yansır; değişiklik eski → yeni değerle tek işlem geçmişi kaydı; eski sürümle kayıt
 *      409 (başkasının kaydı ezilmez); değişiklik yoksa kayıt yazılmaz. (Sınır düşürülünce eski fotoğraflı ilanın yeniden gönderilmesi:
 *      `src/listings/listing-rules.spec.ts`.)
 *   6. Kategori taksit sınırı: 0–12 ya da sınırsız; aralık dışı 400; değişiklik işlem geçmişine; aynı değer yeniden yazılmaz.
 *   7. İşlem geçmişi: yalnız Sistem Yöneticisi; alan, yapan, hedef, tarih ve metin süzgeçleri; "ne değişti" özeti; CSV aynı süzgeçlerle,
 *      formül sayılabilecek hücre etkisiz; kayıt veritabanında düzenlenemez ve silinemez (bakım izni yokken).
 *   8. İki yönetici aynı anda birbirinin rolünü düşürürse yalnız biri olur; sistem aktif yöneticisiz kalmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_PAGE_SIZE,
  type AdminCategoryDetail,
  type AdminSettings,
  type AuditPage,
  type ListingLimits,
  type UserAuditEntry,
  type AdminUserDetail,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer } from '../src/mail/mailer.js';
import { AdminUsersService } from '../src/admin-users/admin-users.service.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
/** 7. testte sayfalama için yazılan kayıtların hedefi (öyle bir ayar yok) */
const pagedTarget = randomUUID();
const PASSWORD = 'Dogru1234';
const REASON = 'İlan inceleme ekibine katıldı.';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.split(';')[0]
    .split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

/** Hesaplar: ad → rol, durum, e-postası doğrulanmış mı, giriş yapsın mı */
const ACCOUNTS = {
  yonetici: { role: 'ADMIN', status: 'ACTIVE', verified: true, login: true },
  yonetici2: { role: 'ADMIN', status: 'ACTIVE', verified: true, login: true },
  moderator: { role: 'MODERATOR', status: 'ACTIVE', verified: true, login: true },
  uye: { role: 'MEMBER', status: 'ACTIVE', verified: true, login: true },
  dogrulanmamis: { role: 'MEMBER', status: 'ACTIVE', verified: false, login: false },
  talepli: { role: 'MEMBER', status: 'ACTIVE', verified: true, login: false },
  askida: { role: 'MEMBER', status: 'SUSPENDED', verified: true, login: false },
} as const;
type Who = keyof typeof ACCOUNTS;

describe('Karar #94 · Rol değiştirme (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mailbox = new TestMailbox();
  const sid: Partial<Record<Who, string>> = {};
  const userId = {} as Record<Who, string>;
  let ipSeq = 0;
  const ip = () => `10.94.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

  const login = async (who: Who) =>
    sidFrom(await request(app.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', ip()).send({ email: testEmail(who), password: PASSWORD }));
  const confirm = (who: Who) =>
    request(app.getHttpServer())
      .post('/api/v1/my/account/confirm-password')
      .set('Cookie', `${SESSION_COOKIE}=${sid[who]}`)
      .set('X-Forwarded-For', ip())
      .send({ password: PASSWORD })
      .expect(200);

  // Ayarlar ortak test veritabanında: testten önceki hâli saklanır, sonunda geri yazılır
  let savedSettings: { key: string; value: unknown; updatedById: string | null }[] = [];
  let categoryId = '';

  beforeAll(async () => {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailbox).compile();
      app = configureApp(moduleRef.createNestApplication());
      await app.init();
    } finally {
      if (previous === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = previous;
    }
    prisma = app.get(PrismaService);
    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, a] of Object.entries(ACCOUNTS) as [Who, (typeof ACCOUNTS)[Who]][]) {
      const u = await prisma.user.create({
        data: {
          email: testEmail(name),
          passwordHash,
          firstName: 'Test',
          lastName: `${runId}${name}`,
          role: a.role,
          status: a.status,
          emailVerifiedAt: a.verified ? new Date() : null,
        },
        select: { id: true },
      });
      userId[name] = u.id;
      if (a.login) sid[name] = await login(name);
    }
    await prisma.accountRequest.create({ data: { userId: userId.talepli, type: 'FREEZE', note: null } });
    await confirm('yonetici');
    savedSettings = await prisma.systemSetting.findMany({ select: { key: true, value: true, updatedById: true } });
    categoryId = (await prisma.category.create({ data: { name: `E2E ${runId} Taksit` } })).id;
  });

  afterAll(async () => {
    const ids = Object.values(userId);
    await prisma.$transaction([
      prisma.systemSetting.deleteMany({}),
      ...savedSettings.map((s) =>
        prisma.systemSetting.create({ data: { key: s.key, value: s.value as never, updatedById: s.updatedById } }),
      ),
      prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { targetId: { in: [...ids, categoryId, pagedTarget] } }] } }),
      prisma.category.deleteMany({ where: { id: categoryId } }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
    await app.close();
  });

  const as = (who: Who) => {
    const a = request(app.getHttpServer());
    const c = `${SESSION_COOKIE}=${sid[who]}`;
    return {
      get: (p: string) => a.get(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      post: (p: string, body?: object) => a.post(p).set('Cookie', c).set('X-Forwarded-For', ip()).send(body),
      put: (p: string, body?: object) => a.put(p).set('Cookie', c).set('X-Forwarded-For', ip()).send(body),
      patch: (p: string, body?: object) => a.patch(p).set('Cookie', c).set('X-Forwarded-For', ip()).send(body),
    };
  };
  const roleOf = async (who: Who) => (await prisma.user.findUniqueOrThrow({ where: { id: userId[who] }, select: { role: true } })).role;
  const roleAudits = (who: Who) => prisma.auditLog.count({ where: { action: 'user.role', targetId: userId[who] } });
  const change = (actor: Who, target: Who, body: object) => as(actor).post(`/api/v1/admin/users/${userId[target]}/role`, body);

  it('1. yetki: yalnız Sistem Yöneticisi; şifresi doğrulanmamış oturum reddedilir', async () => {
    for (const who of ['moderator', 'uye'] as const) {
      await change(who, 'talepli', { role: 'MODERATOR', reason: REASON }).expect(403);
    }
    await request(app.getHttpServer())
      .post(`/api/v1/admin/users/${userId.uye}/role`)
      .set('X-Forwarded-For', ip())
      .send({ role: 'MODERATOR', reason: REASON })
      .expect(401);
    // yonetici2 girdi ama şifresini doğrulamadı
    const res = await change('yonetici2', 'uye', { role: 'MODERATOR', reason: REASON }).expect(403);
    expect(res.body.code).toBe('REAUTH_REQUIRED');
    expect(await roleOf('uye')).toBe('MEMBER');
    expect(await roleAudits('uye')).toBe(0);
  });

  it('2. doğrulama: bilinmeyen rol, boş gerekçe 400; olmayan hesap 404', async () => {
    await change('yonetici', 'uye', { role: 'ROOT', reason: REASON }).expect(400);
    await change('yonetici', 'uye', { role: 'MODERATOR' }).expect(400);
    await change('yonetici', 'uye', { role: 'MODERATOR', reason: '   ' }).expect(400);
    await change('yonetici', 'uye', { role: 'MODERATOR', reason: 'kısa' }).expect(400);
    await as('yonetici').post(`/api/v1/admin/users/${randomUUID()}/role`, { role: 'MODERATOR', reason: REASON }).expect(404);
    await as('yonetici').post('/api/v1/admin/users/abc/role', { role: 'MODERATOR', reason: REASON }).expect(400);
    expect(await roleOf('uye')).toBe('MEMBER');
  });

  it('3. kurallar: kendi rolü, aynı rol, aktif olmayan, açık talep, doğrulanmamış e-posta', async () => {
    const code = async (target: Who, role: string, status: number) =>
      (await change('yonetici', target, { role, reason: REASON }).expect(status)).body.code as string;
    expect(await code('yonetici', 'MEMBER', 403)).toBe('SELF_ACTION');
    expect(await code('moderator', 'MODERATOR', 409)).toBe('ROLE_UNCHANGED');
    expect(await code('askida', 'MODERATOR', 409)).toBe('ROLE_TARGET_NOT_ACTIVE');
    expect(await code('talepli', 'MODERATOR', 409)).toBe('ROLE_OPEN_REQUEST');
    expect(await code('dogrulanmamis', 'MODERATOR', 409)).toBe('ROLE_NEEDS_VERIFIED');
    expect(await code('dogrulanmamis', 'ADMIN', 409)).toBe('ROLE_NEEDS_VERIFIED');
    for (const who of ['yonetici', 'moderator', 'askida', 'talepli', 'dogrulanmamis'] as const) expect(await roleAudits(who)).toBe(0);
    expect(await roleOf('yonetici')).toBe('ADMIN');
    expect(await roleOf('dogrulanmamis')).toBe('MEMBER');
  });

  it('4. yükseltme ve düşürme: bir sonraki istekte geçerli, hareket, e-posta, işlem geçmişi', async () => {
    // Üye henüz yönetime giremez
    await as('uye').get('/api/v1/admin/listings').expect(403);

    const up = (await change('yonetici', 'uye', { role: 'MODERATOR', reason: REASON }).expect(200)).body as AdminUserDetail;
    expect(up.role).toBe('MODERATOR');
    expect(up.history[0]).toMatchObject({ action: 'user.role', fromRole: 'MEMBER', toRole: 'MODERATOR', reason: REASON });
    // Aynı oturumla, yeniden girmeden: moderatör ekranı açılır, yönetici ekranı açılmaz
    await as('uye').get('/api/v1/admin/listings').expect(200);
    await as('uye').get('/api/v1/admin/users').expect(403);
    // Hesap hareketi ve e-posta (gerekçe e-postada yok)
    const events = (await as('uye').get('/api/v1/my/account/events').expect(200)).body as { items: { type: string }[] };
    expect(events.items.map((e) => e.type)).toContain('ROLE_CHANGED');
    await app.get(AdminUsersService).whenIdle();
    const mail = mailbox.inbox(testEmail('uye')).at(-1)!;
    expect(mail.subject).toBe('Hesabınızın rolü değişti');
    expect(mail.text).toContain('"Üye" iken "Moderatör"');
    expect(mail.text).not.toContain(REASON);
    // İşlem geçmişi ve son işlemler akışı
    const history = (await as('yonetici').get(`/api/v1/admin/users/history?userId=${userId.uye}`).expect(200)).body as {
      items: UserAuditEntry[];
    };
    expect(history.items[0]).toMatchObject({ action: 'user.role', fromRole: 'MEMBER', toRole: 'MODERATOR' });
    const feed = (await as('yonetici').get('/api/v1/admin/activity?limit=20').expect(200)).body as { action: string; targetId?: string }[];
    expect(JSON.stringify(feed)).toContain('user.role');

    // Moderatörün şifre doğrulaması varsa düşürülünce sıfırlanır
    await confirm('uye');
    const down = (await change('yonetici', 'uye', { role: 'MEMBER', reason: 'Ekipten ayrıldı.' }).expect(200)).body as AdminUserDetail;
    expect(down.role).toBe('MEMBER');
    await as('uye').get('/api/v1/admin/listings').expect(403);
    const sessions = await prisma.session.findMany({ where: { userId: userId.uye }, select: { reauthUntil: true } });
    expect(sessions.every((s) => s.reauthUntil === null)).toBe(true);
    expect(await roleAudits('uye')).toBe(2);

    // E-postası doğrulanmamış hesabı üyeliğe düşürmek serbest (yetki almak değil)
    await prisma.user.update({ where: { id: userId.dogrulanmamis }, data: { role: 'MODERATOR' } });
    await change('yonetici', 'dogrulanmamis', { role: 'MEMBER', reason: 'Yetkisi kaldırıldı.' }).expect(200);
    expect(await roleOf('dogrulanmamis')).toBe('MEMBER');
  });

  it('5. ayarlar: yetki, doğrulama, kayıt, satıcıya yansıma, eşzamanlılık', async () => {
    for (const who of ['moderator', 'uye'] as const) {
      await as(who).get('/api/v1/admin/settings').expect(403);
      await as(who).put('/api/v1/admin/settings', {}).expect(403);
    }
    const before = (await as('yonetici').get('/api/v1/admin/settings').expect(200)).body as AdminSettings;
    const body = (over: Partial<ListingLimits> & { version?: string; extra?: unknown } = {}) => ({
      maxPhotos: before.limits.maxPhotos,
      maxPhotoSizeMb: before.limits.maxPhotoSizeMb,
      maxDescriptionLength: before.limits.maxDescriptionLength,
      allowedPhotoTypes: before.limits.allowedPhotoTypes,
      version: before.version,
      ...over,
    });
    // Şifresi doğrulanmamış yönetici kaydedemez
    expect((await as('yonetici2').put('/api/v1/admin/settings', body({ maxPhotos: 9 })).expect(403)).body.code).toBe('REAUTH_REQUIRED');
    // Aralık ve şema
    for (const bad of [
      { maxPhotos: 0 },
      { maxPhotos: 31 },
      { maxPhotoSizeMb: 21 },
      { maxDescriptionLength: 99 },
      { maxPhotos: 2.5 },
      { allowedPhotoTypes: [] },
      { allowedPhotoTypes: ['image/gif'] },
      { allowedPhotoTypes: ['image/png', 'image/png'] },
      { extra: 1 },
    ] as const) {
      await as('yonetici').put('/api/v1/admin/settings', body(bad as never)).expect(400);
    }
    const audits = () => prisma.auditLog.count({ where: { action: 'setting.update', actorId: userId.yonetici } });
    expect(await audits()).toBe(0);

    // Değişiklik yoksa yazılmaz
    await as('yonetici').put('/api/v1/admin/settings', body()).expect(200);
    expect(await audits()).toBe(0);

    // Kayıt: satıcının ilan formu yeni sınırı hemen görür; tek kayıt, eski → yeni
    const next = before.limits.maxPhotos === 9 ? 10 : 9;
    const saved = (await as('yonetici').put('/api/v1/admin/settings', body({ maxPhotos: next, allowedPhotoTypes: ['image/webp', 'image/jpeg'] })).expect(200))
      .body as AdminSettings;
    expect(saved.limits.maxPhotos).toBe(next);
    expect(saved.limits.allowedPhotoTypes).toEqual(['image/jpeg', 'image/webp']);
    expect(saved.version).not.toBe(before.version);
    expect(saved.updated?.by).toBe(`Test ${runId}yonetici`);
    expect(((await as('uye').get('/api/v1/my/listings/limits').expect(200)).body as ListingLimits).maxPhotos).toBe(next);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'setting.update', actorId: userId.yonetici } });
    const changes = (log.metadata as { changes: { key: string; from: unknown; to: unknown }[] }).changes;
    expect(changes.map((c) => c.key).sort()).toEqual(['allowedPhotoTypes', 'maxPhotos']);
    expect(changes.find((c) => c.key === 'maxPhotos')).toMatchObject({ from: before.limits.maxPhotos, to: next });

    // Eski sürümle kayıt reddedilir, ilk kayıt ezilmez
    const stale = await as('yonetici').put('/api/v1/admin/settings', body({ maxPhotos: 3 })).expect(409);
    expect(stale.body.code).toBe('SETTINGS_CHANGED');
    expect(((await as('yonetici').get('/api/v1/admin/settings').expect(200)).body as AdminSettings).limits.maxPhotos).toBe(next);
    expect(await audits()).toBe(1);
  });

  it('6. kategori taksit sınırı: aralık, kayıt, işlem geçmişi', async () => {
    const put = (v: unknown) => as('yonetici').patch(`/api/v1/admin/categories/${categoryId}/installments`, { maxInstallments: v });
    for (const bad of [-1, 13, 2.5, '4', undefined]) await put(bad).expect(400);
    await as('moderator').patch(`/api/v1/admin/categories/${categoryId}/installments`, { maxInstallments: 4 }).expect(403);
    expect(((await put(4).expect(200)).body as AdminCategoryDetail).maxInstallments).toBe(4);
    await put(4).expect(200); // aynı değer: yeniden yazılmaz
    expect(((await put(null).expect(200)).body as AdminCategoryDetail).maxInstallments).toBeNull();
    const logs = await prisma.auditLog.findMany({
      where: { action: 'category.installments', targetId: categoryId },
      orderBy: { createdAt: 'asc' },
      select: { metadata: true },
    });
    expect(logs.map((l) => (l.metadata as { changes: { maxInstallments: unknown } }).changes.maxInstallments)).toEqual([
      { from: null, to: 4 },
      { from: 4, to: null },
    ]);
  });

  it('7. işlem geçmişi: süzgeçler, ayrıntı, CSV ve değişmezlik', async () => {
    await as('moderator').get('/api/v1/admin/audit').expect(403);
    await request(app.getHttpServer()).get('/api/v1/admin/audit').set('X-Forwarded-For', ip()).expect(401);
    const audit = async (q: string) => (await as('yonetici').get(`/api/v1/admin/audit?${q}`).expect(200)).body as AuditPage;

    // Yapan: yalnız bu yöneticinin işlemleri; "ne değişti" özetleri
    const mine = await audit(`yapan=${userId.yonetici}`);
    expect(mine.items.length).toBeGreaterThan(0);
    expect(mine.items.every((i) => i.actor.id === userId.yonetici)).toBe(true);
    expect(mine.actors.map((a) => a.id)).toContain(userId.yonetici);
    const role = mine.items.find((i) => i.action === 'user.role' && i.detail === 'Üye → Moderatör');
    expect(role).toMatchObject({ area: 'rol', reason: REASON, subject: { href: `/yonetim/kullanicilar/${userId.uye}` } });
    expect(mine.items.find((i) => i.action === 'setting.update')?.detail).toMatch(/^(Fotoğraf sayısı|Fotoğraf türleri)/);
    expect(mine.items.find((i) => i.action === 'category.installments')?.detail).toMatch(/Taksit: (sınır yok → en çok 4|en çok 4 → sınır yok)/);

    // Alan ve hedef
    expect((await audit(`alan=rol&yapan=${userId.yonetici}`)).items.every((i) => i.action === 'user.role')).toBe(true);
    expect((await audit(`alan=ayar&yapan=${userId.yonetici}`)).items.every((i) => i.action === 'setting.update')).toBe(true);
    const target = await audit(`hedef=${userId.uye}`);
    expect(target.total).toBeGreaterThanOrEqual(2);
    expect(target.items.every((i) => i.subject.href === `/yonetim/kullanicilar/${userId.uye}`)).toBe(true);
    // Metin: kayıttaki e-posta; tarih aralığı İstanbul günüyle
    expect((await audit(`q=${encodeURIComponent(testEmail('uye'))}`)).total).toBeGreaterThanOrEqual(2);
    expect((await audit(`q=${encodeURIComponent('100%_yok')}`)).total).toBe(0);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
    expect((await audit(`from=${today}&to=${today}&hedef=${userId.uye}`)).total).toBe(target.total);
    expect((await audit(`from=2999-01-01&hedef=${userId.uye}`)).total).toBe(0);
    for (const bad of ['from=2026-13-01', 'from=2026-12-10&to=2026-12-01', 'alan=yok', 'yapan=abc', `q=${'a'.repeat(101)}`]) {
      await as('yonetici').get(`/api/v1/admin/audit?${bad}`).expect(400);
    }

    // Karar #117: gerekçede arama; "yapan" seçenekleri işlemi olan HERKES, birer kez; sayfalar en yeniden eskiye, atlamadan
    expect((await audit(`q=${encodeURIComponent(REASON.slice(5))}&hedef=${userId.uye}`)).total).toBeGreaterThan(0);
    const everyone = await prisma.auditLog.groupBy({ by: ['actorId'] });
    const accounts = await prisma.user.count({ where: { id: { in: everyone.map((e) => e.actorId) } } });
    expect(mine.actors.length).toBe(accounts);
    expect(new Set(mine.actors.map((a) => a.id)).size).toBe(accounts);
    const extra = Array.from({ length: AUDIT_PAGE_SIZE + 3 }, (_, i) => ({
      actorId: userId.yonetici!,
      action: 'setting.update',
      targetType: 'Setting',
      targetId: pagedTarget,
      metadata: {},
      createdAt: new Date(Date.UTC(2020, 0, 1, 0, Math.floor(i / 2))), // ikişer ikişer aynı an: sıra kimlikle belirlenir
    }));
    await prisma.auditLog.createMany({ data: extra });
    const ordered = await prisma.auditLog.findMany({
      where: { targetId: pagedTarget },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    const [p1, p2] = [await audit(`hedef=${pagedTarget}`), await audit(`hedef=${pagedTarget}&page=2`)];
    expect(p1.total).toBe(extra.length);
    expect([...p1.items, ...p2.items].map((i) => i.id)).toEqual(ordered.map((o) => o.id));

    // CSV: aynı süzgeçler; formül sayılabilecek gerekçe etkisiz
    await prisma.user.update({ where: { id: userId.uye }, data: { role: 'MEMBER' } });
    await change('yonetici', 'uye', { role: 'MODERATOR', reason: '=HYPERLINK("http://kotu.example","tikla")' }).expect(200);
    const csv = await as('yonetici').get(`/api/v1/admin/audit/export?hedef=${userId.uye}`).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename="islem-gecmisi-\d{4}-\d{2}-\d{2}\.csv"/);
    const text = csv.text;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('"Zaman";"Alan";"İşlem";"Yapan";"Konu";"Ayrıntı";"Gerekçe"');
    expect(text).toContain(`"'=HYPERLINK(""http://kotu.example"",""tikla"")"`);
    expect(text.split('\r\n').filter(Boolean).length).toBe(1 + (await audit(`hedef=${userId.uye}`)).total);
    await as('moderator').get('/api/v1/admin/audit/export').expect(403);

    // Değişmezlik: bakım izni kapalıyken veritabanı düzenlemeyi ve silmeyi reddeder (test veritabanında izin açık, burada kapatılır)
    const any = await prisma.auditLog.findFirstOrThrow({ where: { actorId: userId.yonetici }, select: { id: true } });
    for (const sql of ['UPDATE "AuditLog" SET reason = \'değişti\' WHERE id = $1::uuid', 'DELETE FROM "AuditLog" WHERE id = $1::uuid']) {
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'off', true)`;
          await tx.$executeRawUnsafe(sql, any.id);
        }),
      ).rejects.toThrow(/İşlem geçmişi değiştirilemez/);
    }
    // Hesap silmenin izni yalnız kişi bilgisini (metadata) açar: gerekçe değişmez, kayıt silinmez (karar #96)
    const anonymize = (sql: string) =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'anonymize', true)`;
        await tx.$executeRawUnsafe(sql, any.id);
      });
    await anonymize('UPDATE "AuditLog" SET metadata = metadata WHERE id = $1::uuid');
    for (const sql of [
      'UPDATE "AuditLog" SET metadata = metadata, reason = \'değişti\' WHERE id = $1::uuid',
      'UPDATE "AuditLog" SET "actorId" = NULL WHERE id = $1::uuid',
      'DELETE FROM "AuditLog" WHERE id = $1::uuid',
    ]) {
      await expect(anonymize(sql)).rejects.toThrow(/İşlem geçmişi değiştirilemez/);
    }
    expect(await prisma.auditLog.count({ where: { id: any.id } })).toBe(1);
  });

  it('8. iki yönetici aynı anda birbirinin rolünü düşürürse yalnız biri olur; aktif yönetici kalır', async () => {
    await confirm('yonetici2');
    const [a, b] = await Promise.all([
      change('yonetici', 'yonetici2', { role: 'MEMBER', reason: 'Aynı anda düşürme denemesi.' }),
      change('yonetici2', 'yonetici', { role: 'MEMBER', reason: 'Aynı anda düşürme denemesi.' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 403]);
    const roles = [await roleOf('yonetici'), await roleOf('yonetici2')].sort();
    expect(roles).toEqual(['ADMIN', 'MEMBER']);
    expect(await prisma.auditLog.count({ where: { action: 'user.role', targetId: { in: [userId.yonetici, userId.yonetici2] } } })).toBe(1);
    expect(await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } })).toBeGreaterThan(0);
  });
});
