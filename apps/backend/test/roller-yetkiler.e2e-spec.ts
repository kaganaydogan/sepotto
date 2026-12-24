/**
 * Karar #104 · Roller ve kişiye özel yetkiler. Gerçek (test) veritabanını kullanır; kendi hesaplarını ve rollerini oluşturur, sonunda
 * yalnız onları siler.
 *
 * Kontrol listesi:
 *   1. Kapı: rol / ek yetki uçları yalnız Sistem Yöneticisi (ekip üyesi ve üye 403, oturumsuz 401), yazma uçları şifre doğrulaması ister.
 *   2. Rol: oluştur (ön koşul kendiliğinden eklenir), aynı ad 409, yetkisiz rol 400, bilinmeyen yetki 400, eski sürümle kayıt 409,
 *      yerleşik rol silinemez, kişisi olan rol taşınmadan silinemez.
 *   3. Rol atama: kişi yalnız rolünün izin verdiği uçları açar; rolün yetkisi değişince bir sonraki istekte geçerli.
 *   4. Ek yetki: rolün üstüne eklenir, ön koşulu da gelir, süresi dolunca kendiliğinden düşer, kaldırılınca hemen düşer; rolde olan yetki
 *      ayrıca verilmez; üyeye, yöneticiye ve kişinin kendisine verilmez; toplu vermede biri uygun değilse kimseye verilmez.
 *   5. Yükseltme denemeleri: `user.suspend` yetkilisi ekip üyesine ve yöneticiye dokunamaz, satış iptali ayrıca `order.cancel` ister;
 *      `report.decide` yetkilisi kaldırma yetkisi yoksa içeriği kaldıramaz.
 *   6. İstek: ekip üyesi ister, tek açık istek, geri çekme, onay yetkiyi verir, ret e-posta gönderir; başkasının isteğiyle yetki verilmez.
 *   7. Görünürlük: arama, zil, son işlemler ve kullanıcı geçmişi yalnız kişinin görebildiği alanları içerir.
 *   8. Ekipten çıkanın ek yetkileri biter; yeniden ekibe alınınca geri gelmez.
 *   9. İki yönetici aynı rolü aynı anda düzenlerse yalnız biri olur.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  addDays,
  isoDayOf,
  type ActivityItem,
  type AdminSearchResult,
  type AdminUserDetail,
  type AuditPage,
  type ExtraPermissionRow,
  type MyStaffAccess,
  type PermissionRequestView,
  type SessionUser,
  type StaffInbox,
  type StaffMember,
  type StaffRoleHistoryEntry,
  type StaffRoleView,
  type StaffRolesResponse,
  type UserPermissionsView,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer } from '../src/mail/mailer.js';
import { StaffPermissionsService } from '../src/staff/staff-permissions.service.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const REASON = 'Sipariş ekibine destek veriyor.';
const API = '/api/v1/admin';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.split(';')[0]
    .split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

const ACCOUNTS = {
  yonetici: 'ADMIN',
  yonetici2: 'ADMIN',
  moderator: 'MODERATOR',
  destek: 'MODERATOR',
  uye: 'MEMBER',
  hedef: 'MEMBER',
} as const;
type Who = keyof typeof ACCOUNTS;

describe('Karar #104 · Roller ve kişiye özel yetkiler (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mailbox = new TestMailbox();
  const sid = {} as Record<Who, string>;
  const userId = {} as Record<Who, string>;
  const roleName = (name: string) => `${runId} ${name}`;
  let ipSeq = 0;
  const ip = () => `10.104.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;
  const today = isoDayOf(new Date());

  const confirm = (who: Who) =>
    request(app.getHttpServer())
      .post('/api/v1/my/account/confirm-password')
      .set('Cookie', `${SESSION_COOKIE}=${sid[who]}`)
      .set('X-Forwarded-For', ip())
      .send({ password: PASSWORD })
      .expect(200);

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
    for (const [name, role] of Object.entries(ACCOUNTS) as [Who, (typeof ACCOUNTS)[Who]][]) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: `${runId}${name}`, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', ip()).send({ email: testEmail(name), password: PASSWORD }),
      );
    }
    await confirm('yonetici');
  });

  afterAll(async () => {
    const ids = Object.values(userId);
    const roles = await prisma.staffRole.findMany({ where: { name: { startsWith: runId } }, select: { id: true } });
    const roleIds = roles.map((r) => r.id);
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { targetId: { in: [...ids, ...roleIds] } }] } }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
      prisma.staffRole.deleteMany({ where: { id: { in: roleIds } } }),
    ]);
    await app.close();
  });

  const as = (who: Who) => {
    const a = request(app.getHttpServer());
    const send = (r: request.Test) => r.set('Cookie', `${SESSION_COOKIE}=${sid[who]}`).set('X-Forwarded-For', ip());
    return {
      get: (p: string) => send(a.get(API + p)),
      post: (p: string, body?: object) => send(a.post(API + p)).send(body),
      put: (p: string, body?: object) => send(a.put(API + p)).send(body),
      patch: (p: string, body?: object) => send(a.patch(API + p)).send(body),
    };
  };
  const admin = () => as('yonetici');
  const me = async (who: Who) =>
    (await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', `${SESSION_COOKIE}=${sid[who]}`).set('X-Forwarded-For', ip()).expect(200))
      .body as SessionUser;
  const createRole = async (name: string, permissions: string[]) =>
    (await admin().post('/roles', { name: roleName(name), permissions }).expect(201)).body as StaffRoleView;
  const assign = (who: Who, body: object) => admin().post(`/users/${userId[who]}/role`, { reason: REASON, ...body });
  const grant = (body: object) => admin().post('/staff/permissions', { until: null, reason: REASON, ...body });
  const code = (res: request.Response) => res.body.code as string;
  /** Kişinin açık ek yetkilerini doğrudan temizler (testler birbirinden bağımsız kalsın) */
  const clearExtras = (who: Who) => prisma.userPermission.deleteMany({ where: { userId: userId[who] } });

  it('1. kapı: yetki dağıtan uçlar yalnız Sistem Yöneticisine, şifresi doğrulanmış oturuma', async () => {
    const calls: [string, 'get' | 'post' | 'put' | 'patch', string, object?][] = [
      ['roller', 'get', '/roles'],
      ['geçmiş', 'get', `/roles/${randomUUID()}/history`],
      ['oluştur', 'post', '/roles', { name: roleName('Sızan'), permissions: ['listing.view'] }],
      ['yetkiler', 'put', `/roles/${randomUUID()}/permissions`, { permissions: ['listing.view'], version: 1, reason: REASON }],
      ['sil', 'post', `/roles/${randomUUID()}/delete`, { reason: REASON }],
      ['ekip', 'get', '/staff'],
      ['ekler', 'get', '/staff/permissions'],
      ['ver', 'post', '/staff/permissions', { userIds: [userId.moderator], permissions: ['order.view'], until: null, reason: REASON }],
      ['kişi', 'get', `/staff/${userId.moderator}/permissions`],
      ['kişi düzenle', 'post', `/staff/${userId.moderator}/permissions`, { revoke: ['order.view'], reason: REASON }],
      ['istekler', 'get', '/permission-requests'],
      ['reddet', 'post', `/permission-requests/${randomUUID()}/reject`, { reason: REASON }],
    ];
    for (const [name, method, path, body] of calls) {
      for (const who of ['moderator', 'uye'] as const) {
        const res = await as(who)[method](path, body as object);
        expect([name, who, res.status, code(res)]).toEqual([name, who, 403, 'FORBIDDEN']);
      }
      const anonymous = await request(app.getHttpServer())[method](API + path).set('X-Forwarded-For', ip()).send(body);
      expect([name, anonymous.status]).toEqual([name, 401]);
    }
    // yonetici2 girdi ama şifresini doğrulamadı: okur, değiştiremez
    await as('yonetici2').get('/roles').expect(200);
    const res = await as('yonetici2').post('/roles', { name: roleName('Doğrulanmamış'), permissions: ['listing.view'] }).expect(403);
    expect(code(res)).toBe('REAUTH_REQUIRED');
    expect(await prisma.staffRole.count({ where: { name: { startsWith: runId } } })).toBe(0);
  });

  it('2. rol: ön koşul eklenir, ad benzersiz, sürüm korunur, yerleşik rol silinmez', async () => {
    const role = await createRole('Sipariş', ['order.cancel']);
    expect(role).toMatchObject({ permissions: ['order.view', 'order.cancel'], builtIn: false, members: 0, version: 1 });

    const same = await admin().post('/roles', { name: roleName('SİPARİŞ'), permissions: ['listing.view'] }).expect(409);
    expect(code(same)).toBe('ROLE_NAME_TAKEN');
    await admin().post('/roles', { name: roleName('Boş'), permissions: [] }).expect(400);
    await admin().post('/roles', { name: roleName('Uydurma'), permissions: ['role.manage'] }).expect(400);
    await admin().post('/roles', { name: roleName('Fazla'), permissions: ['listing.view'], builtIn: true }).expect(400);

    const saved = (await admin().put(`/roles/${role.id}/permissions`, { permissions: ['order.view', 'order.note'], version: 1, reason: REASON }).expect(200))
      .body as StaffRoleView;
    expect(saved).toMatchObject({ permissions: ['order.view', 'order.note'], version: 2 });
    const stale = await admin().put(`/roles/${role.id}/permissions`, { permissions: ['order.view'], version: 1, reason: REASON }).expect(409);
    expect(code(stale)).toBe('ROLE_CHANGED');
    const nothing = await admin().put(`/roles/${role.id}/permissions`, { permissions: ['order.note'], version: 2, reason: REASON }).expect(409);
    expect(code(nothing)).toBe('NO_CHANGES');

    await admin().patch(`/roles/${role.id}`, { name: roleName('Sipariş Takibi'), description: 'Kargo ve iade', version: 2 }).expect(200);
    const history = (await admin().get(`/roles/${role.id}/history`).expect(200)).body as StaffRoleHistoryEntry[];
    expect(history.map((h) => h.action)).toEqual(['role.update', 'role.permissions', 'role.create']);
    expect(history[1]).toMatchObject({ added: ['order.note'], removed: ['order.cancel'], reason: REASON });

    const list = (await admin().get('/roles').expect(200)).body as StaffRolesResponse;
    const builtIn = list.roles.find((r) => r.builtIn)!;
    expect(list.roles[0]).toEqual(builtIn);
    expect(code(await admin().post(`/roles/${builtIn.id}/delete`, { reason: REASON }).expect(409))).toBe('BUILT_IN_ROLE');
    await expect(prisma.staffRole.delete({ where: { id: builtIn.id } })).rejects.toThrow();

    await admin().post(`/roles/${role.id}/delete`, { reason: REASON }).expect(204);
    expect(await prisma.staffRole.count({ where: { id: role.id } })).toBe(0);
    const audit = (await admin().get(`/audit?alan=rol&hedef=${role.id}`).expect(200)).body as AuditPage;
    expect(audit.items[0]).toMatchObject({ action: 'role.delete', area: 'rol', reason: REASON });
    expect(audit.total).toBe(4);
  });

  it('3. rol atama: kişi yalnız rolünün uçlarını açar; değişiklik bir sonraki istekte geçerli', async () => {
    const role = await createRole('Kargo', ['order.view']);
    const detail = (await assign('destek', { role: 'MODERATOR', staffRoleId: role.id }).expect(200)).body as AdminUserDetail;
    expect(detail).toMatchObject({ role: 'MODERATOR', staffRole: role.name });
    expect(detail.history[0]).toMatchObject({ action: 'user.role', detail: `Moderatör → ${role.name}` });
    expect(await me('destek')).toMatchObject({ staffRole: { id: role.id, name: role.name }, permissions: ['order.view'] });

    // Aynı oturum: siparişler açıldı, ilanlar kapandı
    await as('destek').get('/orders').expect(200);
    await as('destek').get('/listings').expect(403);
    await as('destek').get('/users').expect(403);
    await as('destek').post(`/orders/packages/${randomUUID()}/cancel`, { reason: 'OTHER', note: REASON }).expect(403);

    await admin().put(`/roles/${role.id}/permissions`, { permissions: ['statistics.view'], version: 1, reason: REASON }).expect(200);
    await as('destek').get('/orders').expect(403);
    await as('destek').get('/statistics/recent').expect(200);
    await as('destek').get('/statistics/export').expect(403);

    // Aynı rol 409; olmayan rol 404; kişisi olan rol taşınmadan silinemez
    expect(code(await assign('destek', { role: 'MODERATOR', staffRoleId: role.id }).expect(409))).toBe('ROLE_UNCHANGED');
    expect(code(await assign('destek', { role: 'MODERATOR', staffRoleId: randomUUID() }).expect(404))).toBe('STAFF_ROLE_NOT_FOUND');
    expect(code(await admin().post(`/roles/${role.id}/delete`, { reason: REASON }).expect(409))).toBe('ROLE_HAS_MEMBERS');
    expect(code(await admin().post(`/roles/${role.id}/delete`, { moveToId: role.id, reason: REASON }).expect(400))).toBe('SAME_ROLE');
    const { roles } = (await admin().get('/roles').expect(200)).body as StaffRolesResponse;
    await admin().post(`/roles/${role.id}/delete`, { moveToId: roles.find((r) => r.builtIn)!.id, reason: REASON }).expect(204);
    expect((await me('destek')).staffRole!.name).toBe('Moderatör');
    await as('destek').get('/listings').expect(200);
  });

  it('4. ek yetki: eklenir, ön koşulu gelir, süresi dolunca ve kaldırılınca düşer', async () => {
    await clearExtras('moderator');
    await as('moderator').get('/orders').expect(403);
    await grant({ userIds: [userId.moderator], permissions: ['order.note', 'listing.review'], until: addDays(today, 3) }).expect(204);

    // listing.review rolünde zaten var: ayrıca yazılmaz; order.note'un ön koşulu order.view geldi
    const view = (await admin().get(`/staff/${userId.moderator}/permissions`).expect(200)).body as UserPermissionsView;
    expect(view.extras.map((e) => [e.permission, e.until])).toEqual(
      expect.arrayContaining([
        ['order.view', addDays(today, 3)],
        ['order.note', addDays(today, 3)],
      ]),
    );
    expect(view.extras).toHaveLength(2);
    await as('moderator').get('/orders').expect(200);
    expect((await me('moderator')).permissions).toContain('order.note');

    const members = (await admin().get('/staff').expect(200)).body as StaffMember[];
    expect(members.find((m) => m.id === userId.moderator)).toMatchObject({ extras: ['order.view', 'order.note'] });

    // Süre dolar: hiçbir iş çalışmadan bir sonraki istekte düşer, "sona erenler"de görünür
    await prisma.userPermission.updateMany({
      where: { userId: userId.moderator },
      data: { grantedAt: new Date(Date.now() - 86_400_000), expiresAt: new Date(Date.now() - 1000) },
    });
    await as('moderator').get('/orders').expect(403);
    const ended = (await admin().get('/staff/permissions?durum=biten').expect(200)).body as ExtraPermissionRow[];
    expect(ended.filter((e) => e.user.id === userId.moderator).map((e) => e.ended!.how)).toEqual(['EXPIRED', 'EXPIRED']);

    // Süresi dolmuş yetki yeniden verilir (eski satır kapanır), sonra ön koşulu kaldırılınca ikisi de düşer
    await grant({ userIds: [userId.moderator], permissions: ['order.note'] }).expect(204);
    await as('moderator').get('/orders').expect(200);
    const after = (await admin().post(`/staff/${userId.moderator}/permissions`, { revoke: ['order.view'], reason: REASON }).expect(200))
      .body as UserPermissionsView;
    expect(after.extras).toEqual([]);
    await as('moderator').get('/orders').expect(403);

    await app.get(StaffPermissionsService).whenIdle();
    const mail = mailbox.inbox(testEmail('moderator')).at(-1)!;
    expect(mail.subject).toBe('Yönetim yetkileriniz değişti');
    expect(mail.text).toContain('Kaldırılan:');
    expect(mail.text).not.toContain(REASON);
    const audit = (await admin().get(`/audit?alan=rol&hedef=${userId.moderator}`).expect(200)).body as AuditPage;
    expect(audit.items[0]).toMatchObject({ action: 'permission.revoke', detail: 'Siparişleri gör, İç not yaz' });
  });

  it('4a. kısa süreli yetki, elde süresiz duran ön koşulu kısaltmaz; tek başına istenince kısaltır', async () => {
    await clearExtras('moderator');
    const terms = async () => {
      const view = (await admin().get(`/staff/${userId.moderator}/permissions`).expect(200)).body as UserPermissionsView;
      return Object.fromEntries(view.extras.map((e) => [e.permission, e.until]));
    };
    const [day3, day7] = [addDays(today, 3), addDays(today, 7)];
    await grant({ userIds: [userId.moderator], permissions: ['order.view', 'order.note'] }).expect(204);
    // Pencere ön koşulu da işaretler: ikisi birlikte gelir
    await grant({ userIds: [userId.moderator], permissions: ['order.view', 'order.cancel'], until: day7 }).expect(204);
    expect(await terms()).toEqual({ 'order.view': null, 'order.note': null, 'order.cancel': day7 });
    await grant({ userIds: [userId.moderator], permissions: ['order.view'], until: day3 }).expect(204);
    expect((await terms())['order.view']).toBe(day3);
    // Daha uzunu istenince uzar
    await grant({ userIds: [userId.moderator], permissions: ['order.view', 'order.cancel'], until: day7 }).expect(204);
    expect((await terms())['order.view']).toBe(day7);
    await clearExtras('moderator');
  });

  it('4b. ek yetki kuralları: rolde olan, üye, yönetici, kendisi, geçmiş gün; toplu vermede hep ya da hiç', async () => {
    await clearExtras('moderator');
    expect(code(await grant({ userIds: [userId.moderator], permissions: ['listing.view'] }).expect(409))).toBe('ALREADY_IN_ROLE');
    expect(code(await grant({ userIds: [userId.uye], permissions: ['order.view'] }).expect(409))).toBe('NOT_STAFF');
    expect(code(await grant({ userIds: [userId.yonetici2], permissions: ['order.view'] }).expect(409))).toBe('NOT_STAFF');
    expect(code(await grant({ userIds: [userId.yonetici], permissions: ['order.view'] }).expect(403))).toBe('SELF_ACTION');
    await grant({ userIds: [userId.moderator], permissions: ['order.view'], until: addDays(today, -1) }).expect(400);
    await grant({ userIds: [userId.moderator], permissions: ['order.view'], until: '2026-02-30' }).expect(400);
    await grant({ userIds: [randomUUID()], permissions: ['order.view'] }).expect(404);
    await grant({ userIds: [userId.moderator, userId.uye], permissions: ['order.view'] }).expect(409);
    expect(await prisma.userPermission.count({ where: { userId: { in: Object.values(userId) }, endedAt: null } })).toBe(0);

    // Aynı istekte yetki hem verilip hem kaldırılamaz; boş değişiklik 400
    const both = { grant: [{ permission: 'order.view', until: null }], revoke: ['order.view'], reason: REASON };
    await admin().post(`/staff/${userId.moderator}/permissions`, both).expect(400);
    await admin().post(`/staff/${userId.moderator}/permissions`, { reason: REASON }).expect(400);
  });

  it('5. yükseltme denemeleri: ek yetki ekip hesabına, siparişe ve içeriğe sıçramaz', async () => {
    await clearExtras('moderator');
    await grant({ userIds: [userId.moderator], permissions: ['user.suspend'] }).expect(204);
    // Yetki değişince şifre doğrulaması sıfırlanır: ilk hassas işlem şifre ister
    expect(code(await as('moderator').post(`/users/${userId.hedef}/suspend`, { reason: REASON }).expect(403))).toBe('REAUTH_REQUIRED');
    await confirm('moderator');

    for (const target of ['destek', 'yonetici2'] as const) {
      expect(code(await as('moderator').post(`/users/${userId[target]}/suspend`, { reason: REASON }).expect(403))).toBe('STAFF_ACCOUNT');
    }
    expect(code(await as('moderator').post(`/users/${userId.moderator}/suspend`, { reason: REASON }).expect(403))).toBe('SELF_ACTION');
    // Rol ve yetki uçları kapalı kalır
    await as('moderator').post(`/users/${userId.moderator}/role`, { role: 'ADMIN', reason: REASON }).expect(403);
    await as('moderator').post(`/staff/${userId.moderator}/permissions`, { revoke: ['user.suspend'], reason: REASON }).expect(403);
    // Satış iptali siparişe dokunur: order.cancel yoksa askı da uygulanmaz
    await as('moderator').post(`/users/${userId.hedef}/suspend`, { reason: REASON, cancelOpenSales: true }).expect(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId.hedef } })).status).toBe('ACTIVE');
    // Silme ve kayıt kararı ayrı yetki
    await as('moderator').post(`/users/${userId.hedef}/deletion/apply`).expect(403);
    await as('moderator').post(`/users/${userId.hedef}/approve`).expect(403);

    await as('moderator').post(`/users/${userId.hedef}/suspend`, { reason: REASON }).expect(200);
    await as('moderator').post(`/users/${userId.hedef}/activate`, {}).expect(200);
    await clearExtras('moderator');
    await as('moderator').get(`/users/${userId.hedef}`).expect(403);
  });

  it('5b. şikâyeti karara bağlayan, kaldırma yetkisi yoksa içeriği kaldıramaz', async () => {
    const role = await createRole('Şikâyet', ['report.decide']);
    await assign('destek', { role: 'MODERATOR', staffRoleId: role.id }).expect(200);
    const category = await prisma.category.findFirstOrThrow({ where: { parentId: { not: null } }, select: { id: true } });
    const listing = await prisma.listing.create({
      data: { ownerId: userId.hedef, title: `${runId} Kulaklık`, description: 'Deneme ilanı', status: 'PUBLISHED', categoryId: category.id, publishedAt: new Date() },
      select: { id: true, updatedAt: true },
    });
    const report = await prisma.report.create({
      data: { targetType: 'LISTING', listingId: listing.id, reporterId: userId.uye, reportedUserId: userId.hedef, reason: 'OTHER', description: 'Deneme' },
      select: { createdAt: true },
    });
    const path = `/reports/ilan/${listing.id}`;
    const seen = (await as('destek').get(path).expect(200)).body as { actionBlock: string; canDecide: boolean; upTo: string; version: string };
    expect(seen).toMatchObject({ actionBlock: 'ROLE', canDecide: true });
    const body = { reason: 'Kurallara aykırı içerik.', upTo: report.createdAt.toISOString(), version: seen.version };
    expect(code(await as('destek').post(`${path}/decision`, { decision: 'ACTION', ...body }).expect(403))).toBe('FORBIDDEN_ACTION');
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe('PUBLISHED');
    await as('destek').post(`${path}/decision`, { decision: 'CLOSE', ...body }).expect(200);
    await prisma.report.deleteMany({ where: { listingId: listing.id } });
    await prisma.listing.delete({ where: { id: listing.id } });
  });

  it('6. yetki isteği: iste, geri çek, onayla, reddet', async () => {
    await clearExtras('moderator');
    await as('uye').post('/permission-requests', { permissions: ['order.view'], reason: REASON }).expect(403);
    expect(code(await as('moderator').post('/permission-requests', { permissions: ['listing.view'], reason: REASON }).expect(409))).toBe('ALREADY_HAS_PERMISSION');
    const first = (await as('moderator').post('/permission-requests', { permissions: ['order.cancel'], reason: REASON }).expect(201)).body as PermissionRequestView;
    expect(first).toMatchObject({ permissions: ['order.view', 'order.cancel'], status: 'OPEN' });
    expect(code(await as('moderator').post('/permission-requests', { permissions: ['audit.view'], reason: REASON }).expect(409))).toBe('REQUEST_OPEN');
    await as('moderator').post('/permission-requests/mine/withdraw').expect(204);
    await as('moderator').post('/permission-requests/mine/withdraw').expect(409);

    const req = (await as('moderator').post('/permission-requests', { permissions: ['order.cancel'], reason: REASON }).expect(201)).body as PermissionRequestView;
    const inbox = (await admin().get('/inbox').expect(200)).body as StaffInbox;
    expect(inbox.permissionRequests!.open).toBeGreaterThanOrEqual(1);
    // Başkasının isteğiyle başka birine yetki verilmez
    expect(code(await grant({ userIds: [userId.destek], permissions: ['order.cancel'], requestId: req.id }).expect(400))).toBe('REQUEST_MISMATCH');
    await grant({ userIds: [userId.moderator], permissions: ['order.cancel'], requestId: req.id, until: addDays(today, 7) }).expect(204);
    await as('moderator').get('/orders').expect(200);
    const mine = (await as('moderator').get('/permission-requests/mine').expect(200)).body as MyStaffAccess;
    expect(mine.requests[0]).toMatchObject({ id: req.id, status: 'APPROVED', decision: { reason: null } });
    expect(mine.extras.map((e) => e.permission).sort()).toEqual(['order.cancel', 'order.view']);
    // Kimin verdiği ve iç gerekçe kişiye gösterilmez
    expect(mine.extras[0]).not.toHaveProperty('reason');
    expect(mine.extras[0]).not.toHaveProperty('grantedBy');
    // Sonuçlanan istek yeniden kullanılamaz
    expect(code(await admin().post(`/permission-requests/${req.id}/reject`, { reason: REASON }).expect(409))).toBe('REQUEST_CLOSED');

    const second = (await as('moderator').post('/permission-requests', { permissions: ['audit.view'], reason: REASON }).expect(201)).body as PermissionRequestView;
    await admin().post(`/permission-requests/${second.id}/reject`, { reason: 'Şimdilik gerek yok, konuşalım.' }).expect(204);
    await as('moderator').get('/audit').expect(403);
    await app.get(StaffPermissionsService).whenIdle();
    const mail = mailbox.inbox(testEmail('moderator')).at(-1)!;
    expect(mail.subject).toBe('Yetki isteğiniz reddedildi');
    expect(mail.text).toContain('Şimdilik gerek yok');
  });

  it('7. görünürlük: arama, zil, son işlemler ve kullanıcı geçmişi yetkiye göre', async () => {
    await clearExtras('moderator');
    const search = async (who: Who, q: string) => (await as(who).get(`/search?q=${encodeURIComponent(q)}`).expect(200)).body as AdminSearchResult;
    const q = `${runId}hedef`;
    expect((await search('moderator', q)).users).toEqual([]);
    expect((await search('yonetici', q)).users).toHaveLength(1);
    const before = (await as('moderator').get('/inbox').expect(200)).body as StaffInbox;
    expect(before).toMatchObject({ requests: null, orders: null, permissionRequests: null });
    expect(before.listings).not.toBeNull();

    await grant({ userIds: [userId.moderator], permissions: ['user.view'] }).expect(204);
    expect((await search('moderator', q)).users).toHaveLength(1);
    // Kullanıcı kaydını görür ama ekip üyelerinin rol ve yetki geçmişini görmez
    const detail = (await as('moderator').get(`/users/${userId.destek}`).expect(200)).body as AdminUserDetail;
    expect(detail.history.filter((h) => /^(user\.role|permission\.)/.test(h.action))).toEqual([]);
    const full = (await admin().get(`/users/${userId.destek}`).expect(200)).body as AdminUserDetail;
    expect(full.history.some((h) => h.action === 'user.role')).toBe(true);
    const feed = (await as('moderator').get('/activity?limit=20').expect(200)).body as ActivityItem[];
    expect(feed.filter((a) => /^(role\.|permission\.|user\.role|order\.|category\.|setting\.)/.test(a.action))).toEqual([]);
  });

  it('8. ekipten çıkanın ek yetkileri biter; yeniden alınınca geri gelmez', async () => {
    await clearExtras('moderator');
    await grant({ userIds: [userId.moderator], permissions: ['audit.view'] }).expect(204);
    await as('moderator').post('/permission-requests', { permissions: ['order.view'], reason: REASON }).expect(201);
    await as('moderator').get('/audit').expect(200);
    await assign('moderator', { role: 'MEMBER' }).expect(200);
    await as('moderator').get('/audit').expect(403);
    await as('moderator').get('/inbox').expect(403);
    expect(await me('moderator')).toMatchObject({ role: 'MEMBER', staffRole: null, permissions: [] });
    expect(await prisma.permissionRequest.count({ where: { userId: userId.moderator, status: 'OPEN' } })).toBe(0);

    await assign('moderator', { role: 'MODERATOR' }).expect(200);
    expect((await me('moderator')).permissions).not.toContain('audit.view');
    await as('moderator').get('/audit').expect(403);
    await as('moderator').get('/listings').expect(200);
  });

  it('9. yarış: iki yönetici aynı rolü aynı anda düzenlerse yalnız biri olur', async () => {
    await confirm('yonetici2');
    const role = await createRole('Yarış', ['listing.view']);
    const put = (who: Who, key: string) => as(who).put(`/roles/${role.id}/permissions`, { permissions: [key], version: 1, reason: REASON });
    const results = await Promise.all([put('yonetici', 'order.view'), put('yonetici2', 'audit.view')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await prisma.staffRole.findUniqueOrThrow({ where: { id: role.id } })).version).toBe(2);

    // Rolü aynı anda düşürülen yönetici, yoldaki isteğiyle yetki dağıtamaz
    const [demote, give] = await Promise.all([
      assign('yonetici2', { role: 'MEMBER' }),
      as('yonetici2').post('/staff/permissions', { userIds: [userId.moderator], permissions: ['setting.update'], until: null, reason: REASON }),
    ]);
    expect(demote.status).toBe(200);
    expect([204, 403]).toContain(give.status);
    const late = await as('yonetici2').post('/staff/permissions', { userIds: [userId.moderator], permissions: ['order.view'], until: null, reason: REASON });
    expect(late.status).toBe(403);
  });
});
