/**
 * E-posta doğrulama (karar #62) — kayıt → bağlantı + şifre → etkin hesap. Güvenlik: bağlantı tek başına yetmez, tek
 * kullanımlık, süreli; hesabın varlığı belli edilmez; başkasının e-postasıyla açılan kayıt gerçek sahibine geçer.
 * Gerçek veritabanını kullanır; oluşturduğu kullanıcıları sonunda siler.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { Mailer } from '../src/mail/mailer.js';
import { RESEND_THROTTLE } from '../src/auth/auth.controller.js';
import { LEGAL_VERSION } from '@sepotto/shared';
import { EmailVerificationService } from '../src/auth/email-verification.service.js';
import { LOGIN_LOCK, LoginAttempts } from '../src/auth/login-attempts.js';
import { PasswordResetService } from '../src/auth/password-reset.service.js';
import { hashToken } from '../src/auth/session.js';
import { hashPassword } from '../src/auth/password.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();
process.env.ALLOWED_EMAIL_DOMAINS = '';

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-dogrula-${runId}-${name}@ornek.test`;
const PASSWORD = 'Guclu1234';

describe('E-posta doğrulama (e2e, karar #62)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let verification: EmailVerificationService;
  let reset: PasswordResetService;
  const mailbox = new TestMailbox();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useValue(mailbox)
      .compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    verification = app.get(EmailVerificationService);
    reset = app.get(PasswordResetService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-dogrula-${runId}-` } } });
    await app.close();
  });

  const post = (path: string, body: object, cookie?: string) => {
    const req = request(app.getHttpServer()).post(`/api/v1/auth/${path}`);
    return (cookie ? req.set('Cookie', cookie) : req).send(body);
  };
  const userOf = (name: string) => prisma.user.findUniqueOrThrow({ where: { email: testEmail(name) } });
  /** Doğrudan veritabanına bekleyen hesap (kayıt ucunun istek sınırı tükenmesin) + doğrulama bağlantısı */
  async function pending(name: string, password = PASSWORD) {
    await prisma.user.create({
      data: { email: testEmail(name), passwordHash: await hashPassword(password), firstName: 'Ayşe', lastName: 'Deneme' },
    });
    verification.requestLink(testEmail(name));
    await verification.whenIdle();
    return mailbox.lastVerifyToken(testEmail(name));
  }

  it('kayıt: her alan adıyla olur, bağlantı gider; bağlantı + şifre hesabı etkinleştirir ve oturum açar', async () => {
    const email = testEmail('kayit');
    const form = { firstName: 'Ayşe', lastName: 'Kayıt', email, password: PASSWORD, passwordConfirm: PASSWORD, acceptTerms: true, termsVersion: LEGAL_VERSION };
    await post('register', { ...form, role: 'ADMIN', status: 'ACTIVE', emailVerifiedAt: new Date() }).expect(201, { status: 'PENDING' });
    await verification.whenIdle();
    expect(await userOf('kayit')).toMatchObject({ status: 'PENDING', role: 'MEMBER', emailVerifiedAt: null });

    // Doğrulamadan giriş yok; oturum da açılmaz
    const login = await post('login', { email, password: PASSWORD }).expect(403);
    expect(login.body.code).toBe('ACCOUNT_PENDING');
    expect(login.headers['set-cookie']).toBeUndefined();

    const token = mailbox.lastVerifyToken(email);
    // Veritabanında token'ın kendisi durmaz
    expect(await prisma.emailVerificationToken.count({ where: { tokenHash: token } })).toBe(0);
    expect(await prisma.emailVerificationToken.count({ where: { tokenHash: hashToken(token) } })).toBe(1);
    await post('verification/check', { token }).expect(200, { email });

    const res = await post('verification/confirm', { token, password: PASSWORD }).expect(200);
    expect(res.body).toEqual({
      id: expect.any(String),
      email,
      firstName: 'Ayşe',
      lastName: 'Kayıt',
      role: 'MEMBER',
      staffRole: null,
      twoFactor: 'none',
      permissions: [],
    });
    const cookie = res.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toMatch(/^sid=.+HttpOnly/);
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    const user = await userOf('kayit');
    expect(user.status).toBe('ACTIVE');
    expect(user.emailVerifiedAt).not.toBeNull();
    await post('login', { email, password: PASSWORD }).expect(200);
  });

  it('bağlantı tek başına yetmez: yanlış şifre hesabı açmaz, bağlantıyı tüketmez, art arda deneme kilitlenir', async () => {
    const token = await pending('yanlis');
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) {
      const res = await post('verification/confirm', { token, password: 'Tahmin123' }).expect(400);
      expect(res.body.code).toBe('WRONG_PASSWORD');
      expect(res.body.fieldErrors.password).toHaveLength(1);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    // Kilitliyken doğru şifre de geçmez
    expect((await post('verification/confirm', { token, password: PASSWORD }).expect(429)).body.code).toBe('LOGIN_LOCKED');
    expect((await userOf('yanlis')).status).toBe('PENDING');

    app.get(LoginAttempts).resetAll(testEmail('yanlis'));
    await post('verification/confirm', { token, password: PASSWORD }).expect(200);
  });

  it('tek kullanımlık: ikinci kullanım ve aynı anda iki istek tek oturum açar', async () => {
    const token = await pending('tek');
    const results = await Promise.all([
      post('verification/confirm', { token, password: PASSWORD }),
      post('verification/confirm', { token, password: PASSWORD }),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 400]);
    const again = await post('verification/confirm', { token, password: PASSWORD }).expect(400);
    expect(again.body.code).toBe('VERIFY_LINK_USED');
    expect(again.headers['set-cookie']).toBeUndefined();
    expect(await prisma.session.count({ where: { userId: (await userOf('tek')).id } })).toBe(1);
  });

  it('süresi dolan, uydurma ve eski bağlantı geçmez; yalnız son bağlantı geçerlidir', async () => {
    const first = await pending('sure');
    const { id } = await userOf('sure');
    await prisma.emailVerificationToken.updateMany({ where: { userId: id }, data: { createdAt: new Date(Date.now() - 120_000) } });
    await post('verification/resend', { email: testEmail('sure') }).expect(204);
    await verification.whenIdle();
    const second = mailbox.lastVerifyToken(testEmail('sure'));
    expect(second).not.toBe(first);
    expect((await post('verification/confirm', { token: first, password: PASSWORD }).expect(400)).body.code).toBe('VERIFY_LINK_INVALID');

    await prisma.emailVerificationToken.updateMany({ where: { userId: id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await post('verification/check', { token: second }).expect(400)).body.code).toBe('VERIFY_LINK_EXPIRED');
    expect((await post('verification/confirm', { token: second, password: PASSWORD }).expect(400)).body.code).toBe('VERIFY_LINK_EXPIRED');
    expect((await post('verification/check', { token: 'A'.repeat(43) }).expect(400)).body.code).toBe('VERIFY_LINK_INVALID');
    expect((await post('verification/check', { token: '../x' }).expect(400)).body.code).toBe('VALIDATION_ERROR');
    expect((await userOf('sure')).status).toBe('PENDING');
  });

  it('şifre yenileme bağlantısı doğrulamada, doğrulama bağlantısı şifre yenilemede kullanılamaz', async () => {
    const verifyToken = await pending('capraz');
    reset.requestLink(testEmail('capraz'));
    await reset.whenIdle();
    const resetToken = mailbox.lastResetToken(testEmail('capraz'));
    expect((await post('verification/confirm', { token: resetToken, password: PASSWORD }).expect(400)).body.code).toBe('VERIFY_LINK_INVALID');
    const body = { token: verifyToken, password: 'Yeni12345', passwordConfirm: 'Yeni12345' };
    expect((await post('reset-password', body).expect(400)).body.code).toBe('RESET_LINK_INVALID');
    expect((await userOf('capraz')).status).toBe('PENDING');
  });

  it('başkasının e-postasıyla açılan kayıt: gerçek sahip şifre yenileyince hesap onun olur, öncekinin şifresi ve bağlantısı ölür', async () => {
    const attackersLink = await pending('calinan', 'Saldirgan1');
    // Aynı e-postayla yeniden kayıt bekleyen hesabın şifresini değiştiremez
    const form = { firstName: 'Gerçek', lastName: 'Sahip', password: 'Sahip12345', passwordConfirm: 'Sahip12345', acceptTerms: true, termsVersion: LEGAL_VERSION };
    await post('register', { ...form, email: testEmail('calinan') }).expect(201); // yanıt kayıtlı olduğunu söylemez (karar #107)
    await post('login', { email: testEmail('calinan'), password: 'Sahip12345' }).expect(401);

    reset.requestLink(testEmail('calinan'));
    await reset.whenIdle();
    const token = mailbox.lastResetToken(testEmail('calinan'));
    await post('reset-password', { token, password: 'Sahip12345', passwordConfirm: 'Sahip12345' }).expect(204);

    const user = await userOf('calinan');
    expect(user.status).toBe('ACTIVE');
    expect(user.emailVerifiedAt).not.toBeNull();
    await post('login', { email: user.email, password: 'Saldirgan1' }).expect(401);
    expect((await post('verification/confirm', { token: attackersLink, password: 'Saldirgan1' }).expect(400)).body.code).toMatch(/^VERIFY_LINK_/);
    await post('login', { email: user.email, password: 'Sahip12345' }).expect(200);
  });

  it('reddedilen, askıdaki ve etkin hesap doğrulama bağlantısıyla durum değiştiremez', async () => {
    const rejected = await pending('red');
    await prisma.user.update({ where: { email: testEmail('red') }, data: { status: 'REJECTED' } });
    expect((await post('verification/confirm', { token: rejected, password: PASSWORD }).expect(400)).body.code).toBe('VERIFY_LINK_INVALID');
    expect((await userOf('red')).status).toBe('REJECTED');

    const suspended = await pending('aski');
    await prisma.user.update({ where: { email: testEmail('aski') }, data: { status: 'SUSPENDED' } });
    await post('verification/confirm', { token: suspended, password: PASSWORD }).expect(400);
    expect((await userOf('aski')).status).toBe('SUSPENDED');

    // Şifre yenileme de askıyı kaldırmaz
    reset.requestLink(testEmail('aski'));
    await reset.whenIdle();
    expect(() => mailbox.lastResetToken(testEmail('aski'))).toThrow();
  });

  it('kontrol ile kayıt arasında hesap reddedilirse etkinleşmez', async () => {
    const token = await pending('yaris');
    const realTransaction = prisma.$transaction.bind(prisma);
    const spy = vi.spyOn(prisma, '$transaction').mockImplementationOnce((async (fn: Parameters<typeof prisma.$transaction>[0]) => {
      await prisma.user.update({ where: { email: testEmail('yaris') }, data: { status: 'REJECTED' } });
      return realTransaction(fn as never);
    }) as never);
    await post('verification/confirm', { token, password: PASSWORD }).expect(400);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect((await userOf('yaris')).status).toBe('REJECTED');
    expect(await prisma.session.count({ where: { userId: (await userOf('yaris')).id } })).toBe(0);
  });

  it('yeniden gönder: kayıtlı olsun olmasın aynı yanıt; etkin hesaba e-posta gitmez; 60 saniyede bir', async () => {
    await pending('yeniden');
    const sentTo = (name: string) => mailbox.inbox(testEmail(name)).length;
    expect(sentTo('yeniden')).toBe(1);
    await prisma.user.create({
      data: { email: testEmail('etkin'), passwordHash: 'x', firstName: 'E', lastName: 'K', status: 'ACTIVE' },
    });

    for (const name of ['yeniden', 'etkin', 'hicyok']) {
      const res = await post('verification/resend', { email: testEmail(name) }).expect(204);
      expect(res.text).toBe('');
    }
    await verification.whenIdle();
    expect(sentTo('yeniden')).toBe(1); // az önce gönderilmişti
    expect(sentTo('etkin')).toBe(0);
    expect(sentTo('hicyok')).toBe(0);

    // Aynı anda gelen iki istek de tek bağlantı üretir
    const { id } = await userOf('yeniden');
    await prisma.emailVerificationToken.updateMany({ where: { userId: id }, data: { createdAt: new Date(Date.now() - 120_000) } });
    verification.requestLink(testEmail('yeniden'));
    verification.requestLink(testEmail('yeniden'));
    await verification.whenIdle();
    expect(sentTo('yeniden')).toBe(2);
    expect(await prisma.emailVerificationToken.count({ where: { userId: id } })).toBe(1);
  });

  it('doğrulayan tarayıcıda başka hesabın oturumu varsa kapanır; e-postada şifre ve oturum bilgisi yoktur', async () => {
    const firstToken = await pending('once');
    const first = await post('verification/confirm', { token: firstToken, password: PASSWORD }).expect(200);
    const cookie = first.headers['set-cookie']?.[0]?.split(';')[0] ?? '';
    const token = await pending('sonra');
    await post('verification/confirm', { token, password: PASSWORD }, cookie).expect(200);
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie).expect(401);

    for (const mail of mailbox.sent) expect(mail.text).not.toContain(PASSWORD);
  });

  it('yeniden gönderme istek sınırı', async () => {
    const statuses: number[] = [];
    for (let i = 0; i <= RESEND_THROTTLE.limit; i++) statuses.push((await post('verification/resend', {})).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
