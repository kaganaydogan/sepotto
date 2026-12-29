/**
 * Karar #91 · Hesabım. Gerçek (test) veritabanını kullanır; kendi hesaplarını kurar, sonunda yalnız kendi kimliklerini siler.
 *
 * Kontrol listesi (karar #91):
 *   1. Yanlış mevcut şifreyle dene; doğrusuyla değiştir: öteki cihaz çıkar, bu cihaz kalır, yeni şifreyle giriş yapılır, e-posta gider.
 *   2. Tercihi değiştir, yeniden oku; değer korunsun. Sitede kapatılan konu listede görünmez ama e-postası gider; biriken mesaj ikinci e-posta göndermez.
 *   3. Dondurma / silme talebi: süren siparişte olmaz; dondurulan hesap girişte "dondurulmuş" der, şifreyle açılır; silme talebi yönetimde görünür,
 *      reddedilince hesap açılır, uygulanınca kişisel veriler silinir.
 *   4. E-posta değişikliği: başkasının adresi ekranda fark yaratmaz; bağlantı açılınca e-posta değişir, eski adrese haber gider.
 *   6. Karar #96: gönderilemeyen bildirim e-postası yeniden denenir; yarışlar (eski bilgiyle bağlantı çıkmaz, kilit sırası, saatte bir indirme).
 *   5. Oturumlar, hareketler, yeni cihaz e-postası; sıkı şemalar; verilerim saatte bir; özet.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import type { AccountOverview, AccountSession, NotificationSettings } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { DEVICE_COOKIE } from '../src/account/device.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { AccountService } from '../src/account/account.service.js';
import { AuthService } from '../src/auth/auth.service.js';
import { PasswordResetService } from '../src/auth/password-reset.service.js';
import { AdminUsersService } from '../src/admin-users/admin-users.service.js';
import { NotificationMailer } from '../src/notifications/notification-mailer.service.js';
import { notify } from '../src/notifications/notify.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const NEW_PASSWORD = 'Yepyeni5678';
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

class CapturingMailer extends Mailer {
  readonly sent: Mail[] = [];
  /** Doğruysa her gönderim hata verir (posta sunucusu kapalı) */
  failing = false;
  send(mail: Mail): Promise<void> {
    if (this.failing) return Promise.reject(new Error('posta sunucusu kapalı'));
    this.sent.push(mail);
    return Promise.resolve();
  }
  to(address: string) {
    return this.sent.filter((m) => m.to === address);
  }
}

function cookieFrom(res: request.Response, name: string): string | null {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  return cookies.find((c) => c.startsWith(`${name}=`))?.split(';')[0].split('=')[1] || null;
}

describe('Karar #91 · Hesabım (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mailer = new CapturingMailer();
  const userId: Record<string, string> = {};
  let ipSeq = 0;
  const ip = () => `10.91.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

  beforeAll(async () => {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailer).compile();
      app = configureApp(moduleRef.createNestApplication());
      await app.init();
    } finally {
      if (previous === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = previous;
    }
    prisma = app.get(PrismaService);
    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, role] of [
      ['uye', 'MEMBER'],
      ['dondur', 'MEMBER'],
      ['sil', 'MEMBER'],
      ['satici', 'MEMBER'],
      ['guvenlik', 'MEMBER'],
      ['unutan', 'MEMBER'],
      ['askili', 'MEMBER'],
      ['izsiz', 'MEMBER'],
      ['haber', 'MEMBER'],
      ['posta', 'MEMBER'],
      ['yaris', 'MEMBER'],
      ['tasinan', 'MEMBER'],
      ['kilit', 'MEMBER'],
      ['indiren', 'MEMBER'],
      ['moderator', 'MODERATOR'],
      ['yonetici', 'ADMIN'],
    ] as const) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: `Kişi ${name}`, role, status: 'ACTIVE', emailVerifiedAt: new Date() },
        select: { id: true },
      });
      userId[name] = u.id;
    }
  });

  afterAll(async () => {
    const ids = Object.values(userId);
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { targetId: { in: ids } }] } }),
      prisma.order.deleteMany({ where: { buyerId: { in: ids } } }),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
    await app.close();
  });

  /** Bir tarayıcı: kendi çerezleriyle (oturum + cihaz) */
  function browser(ua = CHROME) {
    const jar: Record<string, string> = {};
    const server = request(app.getHttpServer());
    const wrap = (t: request.Test) =>
      t
        .set('X-Forwarded-For', ip())
        .set('User-Agent', ua)
        .set('Cookie', Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '));
    const remember = (res: request.Response) => {
      for (const name of [SESSION_COOKIE, DEVICE_COOKIE]) {
        const v = cookieFrom(res, name);
        const cleared = ([] as string[]).concat(res.headers['set-cookie'] ?? []).some((c) => c.startsWith(`${name}=;`));
        if (v) jar[name] = v;
        else if (cleared) delete jar[name];
      }
      return res;
    };
    return {
      jar,
      get: async (p: string) => remember(await wrap(server.get(`/api/v1${p}`))),
      post: async (p: string, body?: object) => remember(await wrap(server.post(`/api/v1${p}`)).send(body ?? {})),
      patch: async (p: string, body?: object) => remember(await wrap(server.patch(`/api/v1${p}`)).send(body ?? {})),
      delete: async (p: string) => remember(await wrap(server.delete(`/api/v1${p}`))),
      login: async (who: string, password = PASSWORD) => remember(await wrap(server.post('/api/v1/auth/login')).send({ email: testEmail(who), password })),
    };
  }

  /** Süren bir paket (alıcı → satıcı): dondurmayı / silmeyi engeller */
  async function openOrder(buyer: string, seller: string) {
    const address = { title: 'Ev', fullName: 'Deniz Aydın', phone: '05000002747', city: 'İstanbul', district: 'Kadıköy', neighborhood: 'Caferağa', line: 'Moda Cad. No: 1' };
    return prisma.order.create({
      data: {
        number: `SP-${runId.slice(0, 4)}${Math.floor(Math.random() * 9000 + 1000)}`,
        buyerId: userId[buyer],
        itemsTotal: 100,
        shippingTotal: 0,
        total: 100,
        installments: 1,
        installmentTotal: 100,
        cardLast4: '4242',
        shippingAddress: address,
        billingAddress: address,
        legalVersion: 'e2e',
        preInfoAcceptedAt: new Date(),
        contractAcceptedAt: new Date(),
        idempotencyKey: randomUUID(),
        packages: { create: { sellerId: userId[seller], itemsTotal: 100, shippingFee: 0, shipBy: new Date() } },
      },
      select: { id: true },
    });
  }

  it('1 · şifre: yanlış mevcut şifre, sıkı şema, değişince öteki cihaz çıkar, yeni şifre geçerli, e-posta gider', async () => {
    const pc = browser();
    const phone = browser(IPHONE);
    expect((await pc.login('uye')).status).toBe(200);
    expect(pc.jar[DEVICE_COOKIE]).toBeTruthy();
    expect((await phone.login('uye')).status).toBe(200);

    let res = await pc.post('/my/account/password', { currentPassword: 'Yanlis999', newPassword: NEW_PASSWORD, newPasswordConfirm: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors.currentPassword).toBeDefined();
    res = await pc.post('/my/account/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, newPasswordConfirm: NEW_PASSWORD, role: 'ADMIN' });
    expect(res.status).toBe(400);
    res = await pc.post('/my/account/password', { currentPassword: PASSWORD, newPassword: PASSWORD, newPasswordConfirm: PASSWORD });
    expect(res.status).toBe(400);

    res = await pc.post('/my/account/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, newPasswordConfirm: NEW_PASSWORD });
    expect(res.status).toBe(204);
    expect((await phone.get('/auth/me')).status).toBe(401);
    expect((await pc.get('/auth/me')).status).toBe(200);
    expect((await browser().login('uye', PASSWORD)).status).toBe(401);
    expect((await browser().login('uye', NEW_PASSWORD)).status).toBe(200);
    await app.get(AccountService).whenIdle();
    expect(mailer.to(testEmail('uye')).some((m) => m.subject === 'Şifreniz değiştirildi')).toBe(true);
    const security = (await pc.get('/my/account/security')).body;
    expect(security.passwordChangedAt).toBeTruthy();
  });

  it('2 · oturumlar ve hareketler: yeni cihaz e-postası, bu oturum buradan kapanmaz, diğerleri kapanır', async () => {
    const pc = browser();
    await pc.login('uye', NEW_PASSWORD);
    mailer.sent.length = 0;
    const phone = browser(IPHONE);
    await phone.login('uye', NEW_PASSWORD);
    await app.get(AuthService).whenIdle();
    expect(mailer.to(testEmail('uye')).some((m) => m.subject.includes('yeni bir cihazdan'))).toBe(true);

    const events = (await pc.get('/my/account/events')).body;
    expect(events.items[0]).toMatchObject({ type: 'NEW_DEVICE_LOGIN', device: 'Safari · iPhone' });

    const sessions = (await pc.get('/my/account/sessions')).body as AccountSession[];
    expect(sessions[0]).toMatchObject({ current: true, device: 'Chrome · Windows' });
    expect((await pc.delete(`/my/account/sessions/${sessions[0].id}`)).status).toBe(400);
    const other = sessions.find((s) => s.device === 'Safari · iPhone')!;
    expect((await pc.delete(`/my/account/sessions/${other.id}`)).status).toBe(204);
    expect((await phone.get('/auth/me')).status).toBe(401);
    // Başkasının oturumu yokmuş gibi
    const stranger = browser();
    await stranger.login('satici');
    expect((await stranger.delete(`/my/account/sessions/${sessions[0].id}`)).status).toBe(404);
    expect((await pc.get('/auth/me')).status).toBe(200);

    expect((await pc.post('/my/account/sessions/close-others')).body.closed).toBeGreaterThan(0);
    expect((await pc.get('/my/account/sessions')).body).toHaveLength(1);
  });

  it('3 · ad soyad ve e-posta: başkasının adresi fark yaratmaz; bağlantı açılınca e-posta değişir, eski adrese haber gider', async () => {
    const pc = browser();
    await pc.login('uye', NEW_PASSWORD);
    expect((await pc.patch('/my/account/name', { firstName: 'Ayşe', lastName: 'Deneme', email: 'x@y.z' })).status).toBe(400);
    expect((await pc.patch('/my/account/name', { firstName: 'Ayşe', lastName: 'Deneme' })).status).toBe(204);

    mailer.sent.length = 0;
    expect((await pc.post('/my/account/email', { newEmail: testEmail('satici'), password: NEW_PASSWORD })).status).toBe(204);
    await app.get(AccountService).whenIdle();
    expect((await pc.get('/my/account/security')).body.pendingEmail.email).toBe(testEmail('satici'));
    expect(mailer.to(testEmail('satici'))[0].text).not.toContain('/eposta-degistir#');

    const newEmail = testEmail('yeni');
    expect((await pc.post('/my/account/email', { newEmail, password: 'yanlis' })).status).toBe(400);
    expect((await pc.post('/my/account/email', { newEmail, password: NEW_PASSWORD })).status).toBe(204);
    await app.get(AccountService).whenIdle();
    const token = /eposta-degistir#([A-Za-z0-9_-]+)/.exec(mailer.to(newEmail)[0].text)![1];

    const phone = browser(IPHONE);
    await phone.login('uye', NEW_PASSWORD);
    expect((await browser().post('/auth/email-change/confirm', { token: 'x'.repeat(43) })).body.code).toBe('EMAIL_LINK_INVALID');
    expect((await browser().post('/auth/email-change/confirm', { token })).body).toEqual({ email: newEmail });
    expect((await browser().post('/auth/email-change/confirm', { token })).body.code).toBe('EMAIL_LINK_USED');
    // İsteği yapan oturum açık kalır, öteki kapanır
    expect((await pc.get('/auth/me')).body.email).toBe(newEmail);
    expect((await phone.get('/auth/me')).status).toBe(401);
    await app.get(AccountService).whenIdle();
    expect(mailer.to(testEmail('uye')).some((m) => m.subject === 'E-posta adresiniz değişti' && !m.text.includes(newEmail))).toBe(true);
    // Geri al (sonraki testler eski adresle giriş yapar)
    await prisma.user.update({ where: { id: userId.uye }, data: { email: testEmail('uye') } });
  });

  it('4 · bildirim tercihleri: yazılır ve okunur; sitede kapalı konu listede yok ama e-postası gider; biriken mesaj ikinci e-posta göndermez', async () => {
    const pc = browser();
    await pc.login('uye', NEW_PASSWORD);
    expect((await pc.patch('/my/notification-settings', { ORDERS: { inApp: false } })).status).toBe(400);
    expect((await pc.patch('/my/notification-settings', { MESSAGES: { inApp: false, email: true }, PRICE_DROPS: { email: true }, foo: {} })).status).toBe(400);
    let settings = (await pc.patch('/my/notification-settings', { MESSAGES: { inApp: false, email: true }, QUESTIONS: { inApp: false, email: false } })).body as NotificationSettings;
    expect(settings.MESSAGES).toEqual({ inApp: false, email: true });
    settings = (await pc.get('/my/notification-settings')).body;
    expect(settings.QUESTIONS).toEqual({ inApp: false, email: false });

    const conversationId = randomUUID();
    await prisma.$transaction((tx) => notify(tx, { userId: userId.uye, type: 'NEW_MESSAGE', subject: 'Lamba', targetId: conversationId }, null));
    await prisma.$transaction((tx) => notify(tx, { userId: userId.uye, type: 'NEW_MESSAGE', subject: 'Lamba', targetId: conversationId }, null));
    await prisma.$transaction((tx) => notify(tx, { userId: userId.uye, type: 'QUESTION_RECEIVED', subject: 'Lamba', targetId: randomUUID() }, null));
    const rows = await prisma.notification.findMany({ where: { userId: userId.uye } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ silent: true, emailPending: true, count: 2 });
    expect((await pc.get('/my/notifications')).body.items).toHaveLength(0);
    expect((await pc.get('/my/notifications/unread')).body.count).toBe(0);

    mailer.sent.length = 0;
    expect(await app.get(NotificationMailer).sendDue()).toBe(1);
    expect(await app.get(NotificationMailer).sendDue()).toBe(0);
    await prisma.$transaction((tx) => notify(tx, { userId: userId.uye, type: 'NEW_MESSAGE', subject: 'Lamba', targetId: conversationId }, null));
    expect(await app.get(NotificationMailer).sendDue()).toBe(0);
    expect(mailer.to(testEmail('uye'))).toHaveLength(1);
    expect(mailer.to(testEmail('uye'))[0].text).toContain('Lamba');
  });

  it('5 · dondur: süren siparişte olmaz, yetkili yapamaz; dondurulan hesap girişte söyler, şifreyle açılır', async () => {
    const mod = browser();
    await mod.login('moderator');
    expect((await mod.post('/my/account/freeze', { password: PASSWORD })).body.code).toBe('STAFF_ACCOUNT');

    const order = await openOrder('dondur', 'satici');
    const pc = browser();
    await pc.login('dondur');
    expect((await pc.get('/my/account/blockers')).body).toHaveLength(1);
    expect((await pc.post('/my/account/freeze', { password: PASSWORD })).body.code).toBe('OPEN_ORDERS');
    await prisma.order.delete({ where: { id: order.id } });

    // Satıcı: teslim edilmiş satışın iade süresi (burada 3 gün) dolmadan da olmaz; dolunca engel kalkar
    const sold = await openOrder('satici', 'dondur');
    const deliver = (daysAgo: number) =>
      prisma.orderPackage.updateMany({
        where: { orderId: sold.id },
        data: {
          status: 'DELIVERED',
          carrier: 'ARAS',
          trackingNo: '1',
          shippedAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
          deliveredAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000),
        },
      });
    await deliver(1);
    expect((await pc.get('/my/account/blockers')).body).toHaveLength(1);
    expect((await pc.post('/my/account/freeze', { password: PASSWORD })).body.code).toBe('OPEN_ORDERS');
    await deliver(4);
    expect((await pc.get('/my/account/blockers')).body).toHaveLength(0);
    await prisma.order.delete({ where: { id: sold.id } });

    expect((await pc.post('/my/account/freeze', { password: 'yanlis' })).body.code).toBe('WRONG_PASSWORD');
    expect((await pc.post('/my/account/freeze', { password: PASSWORD })).status).toBe(204);
    expect((await pc.get('/auth/me')).status).toBe(401);
    expect((await browser().login('dondur', 'yanlis1')).body.code).toBe('INVALID_CREDENTIALS');
    expect((await browser().login('dondur')).body.code).toBe('ACCOUNT_FROZEN');
    expect((await browser().post('/auth/reopen', { email: testEmail('dondur'), password: 'yanlis' })).status).toBe(401);
    const back = browser();
    expect((await back.post('/auth/reopen', { email: testEmail('dondur'), password: PASSWORD })).status).toBe(200);
    expect((await back.get('/auth/me')).status).toBe(200);
  });

  it('6 · silme talebi: yönetimde görünür, ret hesabı açar, uygulama kişisel veriyi siler; işlem geçmişinde ad kalmaz', async () => {
    const pc = browser();
    await pc.login('sil');
    expect((await pc.post('/my/account/delete-request', { password: PASSWORD, confirm: false })).status).toBe(400);
    expect((await pc.post('/my/account/delete-request', { password: PASSWORD, confirm: true })).status).toBe(204);
    expect((await browser().login('sil')).body.code).toBe('ACCOUNT_DELETION_PENDING');

    const admin = browser();
    await admin.login('yonetici');
    expect((await admin.post(`/admin/users/${userId.sil}/deletion/apply`)).body.code).toBe('REAUTH_REQUIRED'); // karar #93
    expect((await admin.post('/my/account/confirm-password', { password: 'yanlis-sifre' })).status).toBe(400);
    expect((await admin.post('/my/account/confirm-password', { password: PASSWORD })).status).toBe(200);
    const member = browser();
    await member.login('satici');
    expect((await member.post(`/admin/users/${userId.sil}/deletion/apply`)).status).toBe(403);
    const detail = (await admin.get(`/admin/users/${userId.sil}`)).body;
    expect(detail.status).toBe('FROZEN');
    expect(detail.deletion.openOrders).toBe(0);
    expect((await admin.post(`/admin/users/${userId.sil}/deletion/reject`, {})).status).toBe(400);
    expect((await admin.post(`/admin/users/${userId.sil}/deletion/reject`, { reason: 'Deneme' })).body.status).toBe('ACTIVE');

    await pc.login('sil');
    expect((await pc.post('/my/account/delete-request', { password: PASSWORD, confirm: true })).status).toBe(204);
    const applied = (await admin.post(`/admin/users/${userId.sil}/deletion/apply`)).body;
    expect(applied.status).toBe('DELETED');
    expect(applied.email).not.toContain(runId);
    expect((await browser().login('sil')).status).toBe(401);
    expect(await prisma.accountEvent.count({ where: { userId: userId.sil } })).toBe(0);
    expect(await prisma.knownDevice.count({ where: { userId: userId.sil } })).toBe(0);
    const log = await prisma.auditLog.findFirst({ where: { targetId: userId.sil, action: 'user.delete' } });
    expect(JSON.stringify(log?.metadata)).not.toContain('Kişi sil');
    await app.get(AdminUsersService).whenIdle();
    expect(mailer.to(testEmail('sil')).some((m) => m.subject === 'Hesabınız silindi')).toBe(true);
  });

  it('7 · verilerim saatte bir; özet; misafir 401', async () => {
    const pc = browser();
    await pc.login('uye', NEW_PASSWORD);
    const data = await pc.get('/my/account/export');
    expect(data.status).toBe(200);
    expect(data.headers['content-disposition']).toContain('attachment');
    expect(data.body.profile.email).toBe(testEmail('uye'));
    expect(JSON.stringify(data.body)).not.toContain('passwordHash');
    expect((await pc.get('/my/account/export')).body.code).toBe('EXPORT_TOO_SOON');

    const overview = (await pc.get('/my/account/overview')).body as AccountOverview;
    expect(overview).toMatchObject({ firstName: 'Ayşe', email: testEmail('uye') });
    expect(overview.counts.sessions).toBe(((await pc.get('/my/account/sessions')).body as AccountSession[]).length);
    for (const path of ['/my/account/overview', '/my/account/security', '/my/questions', '/my/reviews', '/my/blocks']) {
      expect((await browser().get(path)).status).toBe(401);
    }
  });

  it('8 · şifre değişince ya da yenilenince bekleyen e-posta değişikliği düşer; aynı adrese dakikada bir', async () => {
    const pc = browser();
    await pc.login('guvenlik');
    const target = testEmail('saldirgan');
    const linkTo = (address: string) => /eposta-degistir#([A-Za-z0-9_-]+)/.exec(mailer.to(address).at(-1)!.text)![1];

    expect((await pc.post('/my/account/email', { newEmail: target, password: PASSWORD })).status).toBe(204);
    await app.get(AccountService).whenIdle();
    const stolen = linkTo(target);
    // Aynı adres: yeniden istemek, yeniden göndermek ve vazgeçip istemek süreyi atlatmaz; başka adres serbest
    expect((await pc.post('/my/account/email', { newEmail: target, password: PASSWORD })).status).toBe(429);
    expect((await pc.post('/my/account/email/resend')).status).toBe(429);
    await pc.delete('/my/account/email');
    expect((await pc.get('/my/account/security')).body.pendingEmail).toBeNull();
    expect((await browser().post('/auth/email-change/confirm', { token: stolen })).status).toBe(400);
    expect((await pc.post('/my/account/email', { newEmail: target, password: PASSWORD })).status).toBe(429);
    expect(mailer.to(target)).toHaveLength(1);
    const second = testEmail('saldirgan2');
    expect((await pc.post('/my/account/email', { newEmail: second, password: PASSWORD })).status).toBe(204);
    await app.get(AccountService).whenIdle();

    // Şifre değişikliği bağlantıyı düşürür
    expect((await pc.post('/my/account/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, newPasswordConfirm: NEW_PASSWORD })).status).toBe(204);
    expect((await browser().post('/auth/email-change/confirm', { token: linkTo(second) })).body.code).toBe('EMAIL_LINK_INVALID');

    // Şifre yenileme de
    const third = testEmail('saldirgan3');
    expect((await pc.post('/my/account/email', { newEmail: third, password: NEW_PASSWORD })).status).toBe(204);
    await app.get(AccountService).whenIdle();
    await resetPassword('guvenlik', PASSWORD);
    expect((await browser().post('/auth/email-change/confirm', { token: linkTo(third) })).body.code).toBe('EMAIL_LINK_INVALID');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId.guvenlik } })).email).toBe(testEmail('guvenlik'));
  });

  it('9 · dondurulmuş hesap şifresini yenileyebilir, donuk kalır; yeni şifreyle açılır', async () => {
    const pc = browser();
    await pc.login('unutan');
    expect((await pc.post('/my/account/delete-request', { password: PASSWORD, confirm: true })).status).toBe(204);
    await resetPassword('unutan', NEW_PASSWORD);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId.unutan } })).status).toBe('FROZEN');
    const refused = await browser().login('unutan', NEW_PASSWORD);
    expect(refused.body.code).toBe('ACCOUNT_DELETION_PENDING');
    expect(refused.body.message).toContain('Silinene kadar vazgeçebilirsiniz');
    expect((await browser().post('/auth/reopen', { email: testEmail('unutan'), password: NEW_PASSWORD })).status).toBe(200);
    expect(await prisma.accountRequest.count({ where: { userId: userId.unutan, status: 'OPEN' } })).toBe(0);
  });

  it('10 · dondurmak askıdan kaçırmaz: askıda açılamaz, askı kalkınca donuk döner; silme talebi askıda da karara bağlanır', async () => {
    const admin = browser();
    await admin.login('yonetici');
    await admin.post('/my/account/confirm-password', { password: PASSWORD });
    const user = `/admin/users/${userId.askili}`;
    const pc = browser();
    await pc.login('askili');
    expect((await pc.post('/my/account/freeze', { password: PASSWORD })).status).toBe(204);
    expect((await admin.post(`${user}/suspend`, { reason: 'Dolandırıcılık şikâyeti.' })).body.status).toBe('SUSPENDED');
    expect((await browser().post('/auth/reopen', { email: testEmail('askili'), password: PASSWORD })).status).toBe(403);
    expect((await admin.post(`${user}/activate`, {})).body.status).toBe('FROZEN');
    expect((await browser().post('/auth/reopen', { email: testEmail('askili'), password: PASSWORD })).status).toBe(200);

    // Silme talebi varken askı: talep sürer; ret hesabı açmaz, askı kalkınca etkin olur
    await pc.login('askili');
    expect((await pc.post('/my/account/delete-request', { password: PASSWORD, confirm: true })).status).toBe(204);
    expect((await admin.post(`${user}/suspend`, { reason: 'Dolandırıcılık şikâyeti.' })).body.deletion).not.toBeNull();
    const rejected = (await admin.post(`${user}/deletion/reject`, { reason: 'İnceleme sürüyor.' })).body;
    expect(rejected).toMatchObject({ status: 'SUSPENDED', deletion: null });
    await app.get(AdminUsersService).whenIdle();
    expect(mailer.to(testEmail('askili')).at(-1)!.text).not.toContain('yeniden açıldı');
    expect((await admin.post(`${user}/activate`, {})).body.status).toBe('ACTIVE');
  });

  it('11 · silinen üyenin adı ve e-postası işlem geçmişinin eski kayıtlarında kalmaz; kayıtlar durur ve yine değiştirilemez', async () => {
    const admin = browser();
    await admin.login('yonetici');
    await admin.post('/my/account/confirm-password', { password: PASSWORD });
    const user = `/admin/users/${userId.izsiz}`;
    expect((await admin.post(`${user}/suspend`, { reason: 'Kurallara aykırı ilan.' })).status).toBe(200);
    expect((await admin.post(`${user}/activate`, {})).status).toBe(200);
    const person = { id: userId.izsiz, name: 'Test Kişi izsiz', email: testEmail('izsiz') };
    const actor = { name: 'Test Kişi yonetici', email: testEmail('yonetici') };
    for (const [action, targetType, metadata] of [
      ['listing.remove', 'listing', { actor, owner: person, listing: { number: 1, title: 'Lamba' } }],
      ['report.close', 'report', { actor, person, reports: 1 }],
    ] as const) {
      await prisma.auditLog.create({ data: { actorId: userId.yonetici, action, targetType, targetId: randomUUID(), reason: 'Deneme', metadata } });
    }
    // Eskiden moderatördü: kendi yaptığı işlemde de adı kalmaz, işlemi yapanın kimliği durur (karar #96)
    const own = await prisma.auditLog.create({
      data: {
        actorId: userId.izsiz,
        action: 'listing.approve',
        targetType: 'listing',
        targetId: randomUUID(),
        metadata: { actor: { name: person.name, email: person.email }, listing: { number: 2, title: 'Masa' } },
      },
    });
    const pc = browser();
    await pc.login('izsiz');
    expect((await pc.post('/my/account/delete-request', { password: PASSWORD, confirm: true })).status).toBe(204);
    expect((await admin.post(`${user}/suspend`, { reason: 'Kurallara aykırı ilan.' })).status).toBe(200);
    expect((await admin.post(`${user}/deletion/apply`)).body.status).toBe('DELETED'); // askıdaki hesabın talebi de uygulanır

    const mine = await prisma.auditLog.findMany({ where: { actorId: userId.yonetici } });
    const text = JSON.stringify(mine.map((l) => l.metadata));
    expect(text).not.toContain('Kişi izsiz');
    expect(text).not.toContain(testEmail('izsiz'));
    expect(text).toContain('Kişi yonetici');
    expect(mine.filter((l) => l.targetId === userId.izsiz).map((l) => l.action)).toEqual(
      expect.arrayContaining(['user.suspend', 'user.activate', 'user.delete']),
    );
    expect(mine.find((l) => l.action === 'listing.remove')?.metadata).toMatchObject({ owner: { id: userId.izsiz, name: 'Silinmiş üye' }, listing: { title: 'Lamba' } });
    expect((await admin.get(`/admin/audit?q=${encodeURIComponent(testEmail('izsiz'))}`)).body.total).toBe(0);
    const { metadata: ownMeta, ...ownRest } = await prisma.auditLog.findUniqueOrThrow({ where: { id: own.id } });
    expect(ownMeta).toMatchObject({ actor: { name: 'Silinmiş üye' }, listing: { title: 'Masa' } });
    expect(JSON.stringify(ownMeta)).not.toContain(testEmail('izsiz'));
    const { metadata: _before, ...before } = own;
    expect(ownRest).toEqual(before);
  });

  it('12 · bildirim e-postası: yalnız e-postayla istenen her fiyat düşüşü gider; sitede okunan mesaja gitmez; tercih değişince satır görünür', async () => {
    const send = (type: 'PRICE_DROPPED' | 'NEW_MESSAGE', targetId: string) =>
      prisma.$transaction((tx) => notify(tx, { userId: userId.haber, type, subject: 'Lamba', targetId }, null));
    const mails = () => mailer.to(testEmail('haber')).filter((m) => m.text.includes('Lamba')).length;
    const pc = browser();
    await pc.login('haber');
    await pc.patch('/my/notification-settings', { PRICE_DROPS: { inApp: false, email: true }, MESSAGES: { inApp: true, email: true } });
    const listingId = randomUUID();
    for (const expected of [1, 2]) {
      await send('PRICE_DROPPED', listingId);
      await app.get(NotificationMailer).sendDue();
      expect(mails()).toBe(expected);
    }
    // Gönderilmeden sitede açıldı: aynı satır görünür olur
    await send('PRICE_DROPPED', listingId);
    await pc.patch('/my/notification-settings', { PRICE_DROPS: { inApp: true, email: true } });
    await send('PRICE_DROPPED', listingId);
    expect((await pc.get('/my/notifications/unread')).body.count).toBe(1);
    await app.get(NotificationMailer).sendDue();
    expect(mails()).toBe(3);

    const conversationId = randomUUID();
    await send('NEW_MESSAGE', conversationId);
    await prisma.notification.updateMany({ where: { userId: userId.haber, type: 'NEW_MESSAGE' }, data: { readAt: new Date() } });
    await app.get(NotificationMailer).sendDue();
    expect(mails()).toBe(3);
  });

  it('13 · gönderilemeyen bildirim e-postası artan aralıkla yeniden denenir, beşincide bırakılır; e-posta kapatılınca bekleyen gitmez', async () => {
    const service = app.get(NotificationMailer);
    const start = new Date();
    const after = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
    const add = async (type: 'QUESTION_RECEIVED' | 'PRICE_DROPPED' | 'NEW_MESSAGE', subject: string) => {
      const targetId = randomUUID();
      await prisma.$transaction((tx) => notify(tx, { userId: userId.posta, type, subject, targetId, at: start }, null));
      return () => prisma.notification.findFirstOrThrow({ where: { userId: userId.posta, targetId } });
    };
    const mails = (subject: string) => mailer.to(testEmail('posta')).filter((m) => m.text.includes(subject)).length;
    const pc = browser();
    await pc.login('posta');
    await pc.patch('/my/notification-settings', {
      QUESTIONS: { inApp: true, email: true },
      PRICE_DROPS: { inApp: false, email: true },
      MESSAGES: { inApp: true, email: true },
    });
    try {
      const row = await add('QUESTION_RECEIVED', 'Sehpa');
      const silent = await add('PRICE_DROPPED', 'Halı');
      mailer.failing = true;
      await service.sendDue(after(0));
      expect(await row()).toMatchObject({ emailedAt: null, emailPending: true, emailAttempts: 1 });
      expect(await silent()).toMatchObject({ emailedAt: null, emailPending: true, readAt: null });
      mailer.failing = false;
      await service.sendDue(after(4)); // henüz erken
      expect(mails('Sehpa')).toBe(0);
      await service.sendDue(after(6));
      await service.sendDue(after(7));
      expect([mails('Sehpa'), mails('Halı')]).toEqual([1, 1]);
      expect(await row()).toMatchObject({ emailAttempts: 2 });
      expect((await row()).emailedAt).not.toBeNull();
      expect((await silent()).readAt).not.toBeNull();

      const lost = await add('QUESTION_RECEIVED', 'Dolap');
      mailer.failing = true;
      for (const minutes of [0, 6, 31, 121, 721]) await service.sendDue(after(minutes));
      expect(await lost()).toMatchObject({ emailedAt: null, emailPending: false, emailAttempts: 5 });
      mailer.failing = false;
      await service.sendDue(after(1000));
      expect(mails('Dolap')).toBe(0);
    } finally {
      mailer.failing = false;
    }

    // Tercih kapatılınca sırada bekleyen gitmez; öteki konuya dokunmaz
    await add('QUESTION_RECEIVED', 'Kitaplık');
    await add('NEW_MESSAGE', 'Abajur');
    await pc.patch('/my/notification-settings', { QUESTIONS: { inApp: true, email: false } });
    await pc.patch('/my/notification-settings', { QUESTIONS: { inApp: true, email: true } });
    await service.sendDue(after(1));
    expect([mails('Kitaplık'), mails('Abajur')]).toEqual([0, 1]);
  });

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
  /** `meanwhile` her seferinde 1,5 sn bekler: onu birkaç kez kullanan test varsayılan 5 saniyeye yavaş makinede sığmaz */
  const SLOW_TEST_MS = 20_000;
  /** İstek hesap satırında bekletilir (denetimlerini geçmiş, yazamamış); bu arada `change` olur, sonra istek sürer */
  async function meanwhile<T>(who: string, send: () => Promise<T>, change: (tx: Tx) => Promise<unknown>): Promise<T> {
    let pending!: Promise<T>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM "User" WHERE id = ${userId[who]}::uuid FOR UPDATE`;
        pending = send();
        await wait(1500);
        await change(tx);
      },
      { timeout: 15_000 },
    );
    return pending;
  }

  it('14 · istek sürerken şifre ya da e-posta değişirse, bekleyen değişiklikten vazgeçilirse yeni bağlantı çıkmaz', async () => {
    const pc = browser();
    await pc.login('yaris');
    const first = testEmail('yaris-yeni');
    const tokens = () => prisma.emailChangeToken.count({ where: { userId: userId.yaris, usedAt: null, expiresAt: { gt: new Date() } } });

    const passwordHash = await hashPassword(NEW_PASSWORD);
    const res = await meanwhile(
      'yaris',
      () => pc.post('/my/account/email', { newEmail: first, password: PASSWORD }),
      (tx) => tx.user.update({ where: { id: userId.yaris }, data: { passwordHash } }),
    );
    expect([res.status, res.body.code]).toEqual([409, 'ACCOUNT_STATE_CHANGED']);
    expect(await tokens()).toBe(0);

    expect((await pc.post('/my/account/email', { newEmail: first, password: NEW_PASSWORD })).status).toBe(204);
    await prisma.emailChangeToken.updateMany({ where: { userId: userId.yaris }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    const resend = await meanwhile(
      'yaris',
      () => pc.post('/my/account/email/resend'),
      (tx) => tx.emailChangeToken.updateMany({ where: { userId: userId.yaris }, data: { expiresAt: new Date(Date.now() - 1000) } }),
    );
    expect([resend.status, resend.body.code]).toEqual([404, 'NO_PENDING_EMAIL']);
    expect(await tokens()).toBe(0);
    await app.get(AccountService).whenIdle();
    expect(mailer.to(first)).toHaveLength(1);

    // Şifremi Unuttum: e-posta bu arada değiştiyse bağlantı eski adrese gitmez
    await meanwhile(
      'tasinan',
      () => browser().post('/auth/forgot-password', { email: testEmail('tasinan') }),
      (tx) => tx.user.update({ where: { id: userId.tasinan }, data: { email: testEmail('tasindi') } }),
    );
    await app.get(PasswordResetService).whenIdle();
    expect(mailer.to(testEmail('tasinan'))).toHaveLength(0);
    expect(await prisma.passwordResetToken.count({ where: { userId: userId.tasinan } })).toBe(0);
  }, SLOW_TEST_MS);

  it('15 · kilit sırası: bağlantılar hesap satırından sonra kilitlenir (şifre değişikliğiyle karşılıklı kilitlenme olmaz)', async () => {
    const pc = browser();
    await pc.login('kilit');
    const newEmail = testEmail('kilit-yeni');
    await pc.post('/my/account/email', { newEmail, password: PASSWORD });
    await browser().post('/auth/forgot-password', { email: testEmail('kilit') });
    await app.get(AccountService).whenIdle();
    await app.get(PasswordResetService).whenIdle();
    const link = /eposta-degistir#([A-Za-z0-9_-]+)/.exec(mailer.to(newEmail)[0].text)![1];
    const reset = /yeni-sifre#([A-Za-z0-9_-]+)/.exec(mailer.to(testEmail('kilit')).at(-1)!.text)![1];

    let free: unknown[] = [];
    const confirmed = await meanwhile(
      'kilit',
      () => browser().post('/auth/email-change/confirm', { token: link }),
      async (tx) => (free = await tx.$queryRaw`SELECT 1 AS ok FROM "EmailChangeToken" WHERE "userId" = ${userId.kilit}::uuid FOR UPDATE SKIP LOCKED`),
    );
    expect(free).toHaveLength(1); // istek hesabı beklerken bağlantıyı tutmuyor
    expect(confirmed.status).toBe(200);

    // E-posta değişince şifre bağlantısı düşer: yeniden istenir
    await prisma.passwordResetToken.deleteMany({ where: { userId: userId.kilit } });
    await prisma.user.update({ where: { id: userId.kilit }, data: { email: testEmail('kilit') } });
    await browser().post('/auth/forgot-password', { email: testEmail('kilit') });
    await app.get(PasswordResetService).whenIdle();
    const fresh = /yeni-sifre#([A-Za-z0-9_-]+)/.exec(mailer.to(testEmail('kilit')).filter((m) => m.text.includes('/yeni-sifre#')).at(-1)!.text)![1];
    expect(fresh).not.toBe(reset);
    const done = await meanwhile(
      'kilit',
      () => browser().post('/auth/reset-password', { token: fresh, password: NEW_PASSWORD, passwordConfirm: NEW_PASSWORD }),
      async (tx) => (free = await tx.$queryRaw`SELECT 1 AS ok FROM "PasswordResetToken" WHERE "userId" = ${userId.kilit}::uuid FOR UPDATE SKIP LOCKED`),
    );
    expect(free).toHaveLength(1);
    expect(done.status).toBeLessThan(300);
    await app.get(PasswordResetService).whenIdle();
  }, SLOW_TEST_MS);

  it('16 · verilerim: aynı anda iki istekten yalnız biri indirir; hazırlanamazsa hak geri verilir', async () => {
    const pc = browser();
    await pc.login('indiren');
    const service = app.get(AccountService) as unknown as { collectData: (id: string) => Promise<Record<string, unknown>> };
    const spy = vi.spyOn(service, 'collectData').mockRejectedValueOnce(new Error('okunamadı'));
    expect((await pc.get('/my/account/export')).status).toBe(500);
    spy.mockRestore();
    const both = await meanwhile(
      'indiren',
      () => Promise.all([pc.get('/my/account/export'), pc.get('/my/account/export')]),
      () => Promise.resolve(),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(await prisma.accountEvent.count({ where: { userId: userId.indiren, type: 'DATA_EXPORTED' } })).toBe(1);
  });

  /** Şifremi Unuttum: e-postadaki bağlantıyla yeni şifre */
  async function resetPassword(who: string, password: string) {
    await browser().post('/auth/forgot-password', { email: testEmail(who) });
    await app.get(PasswordResetService).whenIdle();
    const mail = mailer.to(testEmail(who)).filter((m) => m.text.includes('/yeni-sifre#')).at(-1)!;
    const token = /yeni-sifre#([A-Za-z0-9_-]+)/.exec(mail.text)![1];
    expect((await browser().post('/auth/reset-password', { token, password, passwordConfirm: password })).status).toBeLessThan(300);
    await app.get(PasswordResetService).whenIdle();
  }
});
