/**
 * Karar #107 · Yanlış şifre denemeleri:
 *   - Yabancı, hesabın sahibini tanınan tarayıcısından, açık oturumundan ya da doğrulama bağlantısından kilitleyemez.
 *   - Yeni yollar tahmin hakkı kazandırmaz: her sayaçta sınır aynıdır, uydurma ya da başkasının cihaz çerezi ayrı sayaç açmaz.
 *   - Şifre yenilenince bütün sayaçlar sıfırlanır.
 *   - Kayıtlı adresle art arda kayıt denemesi sahibinin posta kutusunu dolduramaz.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { loadEnv } from '../src/env.js';
import { LEGAL_VERSION } from '@sepotto/shared';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { DEVICE_COOKIE } from '../src/account/device.js';
import { LOGIN_LOCK } from '../src/auth/login-attempts.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE, hashToken, newToken } from '../src/auth/session.js';
import { workSettled } from '../src/common/background-jobs.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-kilit-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const WRONG = 'Yanlis1234';

describe('Hesap kilidi (e2e, karar #107)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mailbox = new TestMailbox();

  beforeAll(async () => {
    process.env.ALLOWED_EMAIL_DOMAINS = '';
    // Her istek ayrı bir istemciden gelmiş gibi (IP başına sınır testleri bağlamasın)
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
    await prisma.user.createMany({
      data: ['sahip', 'cihaz', 'uydurma', 'baskasi', 'yenileyen', 'oturum', 'donuk', 'bekleyen', 'eski', 'degisen'].map((name) => ({
        email: testEmail(name),
        passwordHash,
        firstName: 'Test',
        lastName: name,
        status: name === 'bekleyen' ? ('PENDING' as const) : ('ACTIVE' as const),
      })),
    });
  });

  afterAll(async () => {
    await workSettled(5_000);
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-kilit-${runId}-` } } });
    await app.close();
  });

  let ip = 0;
  const post = (path: string, body: object, cookies: Record<string, string> = {}) =>
    request(app.getHttpServer())
      .post(`/api/v1${path}`)
      .set('X-Forwarded-For', `10.7.${Math.floor(++ip / 250)}.${ip % 250}`)
      .set('Cookie', Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; '))
      .send(body);
  const login = (name: string, password: string, device?: string) =>
    post('/auth/login', { email: testEmail(name), password }, device ? { [DEVICE_COOKIE]: device } : {});
  const cookieOf = (res: request.Response, name: string) =>
    ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${name}=`))?.split(';')[0].split('=')[1];
  const failUntilLocked = async (name: string, device?: () => string) => {
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) await login(name, WRONG, device?.()).expect(401);
  };

  it('yabancı hesabı kilitlese de sahibi, daha önce girdiği tarayıcıdan girer; yabancı kilitli kalır', async () => {
    const device = cookieOf(await login('sahip', PASSWORD).expect(200), DEVICE_COOKIE)!;
    expect(device).toBeDefined();
    await failUntilLocked('sahip');
    await login('sahip', PASSWORD).expect(429);
    await login('sahip', PASSWORD, device).expect(200);
    // Sahibinin girişi yabancıya yeni deneme hakkı vermez
    await login('sahip', WRONG).expect(429);
  });

  it('tanınan tarayıcının da sınırı var', async () => {
    const device = cookieOf(await login('cihaz', PASSWORD).expect(200), DEVICE_COOKIE)!;
    await failUntilLocked('cihaz', () => device);
    expect((await login('cihaz', PASSWORD, device).expect(429)).body.code).toBe('LOGIN_LOCKED');
  });

  it('her denemede yeni cihaz çerezi uydurmak ya da başka hesabın cihazını kullanmak sınırı aşmaz', async () => {
    await failUntilLocked('uydurma', newToken);
    await login('uydurma', PASSWORD, newToken()).expect(429);
    const others = cookieOf(await login('baskasi', PASSWORD).expect(200), DEVICE_COOKIE)!;
    await login('uydurma', PASSWORD, others).expect(429);
  });

  it('dondurulmuş hesabı açma aynı sayaçları kullanır', async () => {
    const device = cookieOf(await login('donuk', PASSWORD).expect(200), DEVICE_COOKIE)!;
    await prisma.user.update({ where: { email: testEmail('donuk') }, data: { status: 'FROZEN', frozenAt: new Date() } });
    await failUntilLocked('donuk');
    const body = { email: testEmail('donuk'), password: PASSWORD };
    await post('/auth/reopen', body).expect(429);
    await post('/auth/reopen', body, { [DEVICE_COOKIE]: device }).expect(200);
  });

  it('açık oturumdaki şifre doğrulaması yabancının denemelerinden etkilenmez; kendi sınırı var', async () => {
    const sid = cookieOf(await login('oturum', PASSWORD).expect(200), SESSION_COOKIE)!;
    await failUntilLocked('oturum');
    const confirm = (password: string) => post('/my/account/confirm-password', { password }, { [SESSION_COOKIE]: sid });
    await confirm(PASSWORD).expect(200);
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) await confirm(WRONG).expect(400);
    expect((await confirm(PASSWORD).expect(429)).body.code).toBe('LOGIN_LOCKED');
  });

  it('giriş ekranında yanlış deneyen yabancı, yeni üyenin e-posta doğrulamasını engelleyemez', async () => {
    await failUntilLocked('bekleyen');
    const token = newToken();
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('bekleyen') }, select: { id: true } });
    await prisma.emailVerificationToken.create({
      data: { userId: id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600_000) },
    });
    await post('/auth/verification/confirm', { token, password: PASSWORD }).expect(200);
  });

  it('kayıtlı adresle art arda ve aynı anda kayıt denemesi: sahibine tek e-posta gider', async () => {
    const body = { firstName: 'Bir', lastName: 'Yabancı', email: testEmail('baskasi'), password: 'Tahmin1234', passwordConfirm: 'Tahmin1234', acceptTerms: true, termsVersion: LEGAL_VERSION };
    const results = await Promise.all(Array.from({ length: 5 }, () => post('/auth/register', body)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
    expect(await workSettled(5_000)).toBe(true);
    expect(mailbox.inbox(testEmail('baskasi')).filter((m) => m.subject.includes('zaten'))).toHaveLength(1);
  });

  it('şifre yenilenince eski cihazlar ayrı deneme hakkını kaybeder: eski şifreyi bilen birinin tarayıcısı ortak sayaçtadır', async () => {
    const old = cookieOf(await login('eski', PASSWORD).expect(200), DEVICE_COOKIE)!;
    await post('/auth/forgot-password', { email: testEmail('eski') }).expect(204);
    expect(await workSettled(5_000)).toBe(true);
    const token = mailbox.lastResetToken(testEmail('eski'));
    await post('/auth/reset-password', { token, password: 'Yepyeni1234', passwordConfirm: 'Yepyeni1234' }).expect(204);
    await failUntilLocked('eski');
    await login('eski', WRONG, old).expect(429);
  });

  it('şifre değişince yalnız değiştiren tarayıcı tanınmış kalır', async () => {
    const other = cookieOf(await login('degisen', PASSWORD).expect(200), DEVICE_COOKIE)!;
    const mine = await login('degisen', PASSWORD).expect(200);
    const [device, sid] = [cookieOf(mine, DEVICE_COOKIE)!, cookieOf(mine, SESSION_COOKIE)!];
    const body = { currentPassword: PASSWORD, newPassword: 'Yepyeni1234', newPasswordConfirm: 'Yepyeni1234' };
    await post('/my/account/password', body, { [SESSION_COOKIE]: sid, [DEVICE_COOKIE]: device }).expect(204);
    await failUntilLocked('degisen');
    await login('degisen', 'Yepyeni1234', other).expect(429);
    await login('degisen', 'Yepyeni1234', device).expect(200);
  });

  it('şifre yenilenince bütün kilitler kalkar', async () => {
    const device = cookieOf(await login('yenileyen', PASSWORD).expect(200), DEVICE_COOKIE)!;
    await failUntilLocked('yenileyen');
    await failUntilLocked('yenileyen', () => device);
    await post('/auth/forgot-password', { email: testEmail('yenileyen') }).expect(204);
    expect(await workSettled(5_000)).toBe(true);
    const token = mailbox.lastResetToken(testEmail('yenileyen'));
    await post('/auth/reset-password', { token, password: 'Yepyeni1234', passwordConfirm: 'Yepyeni1234' }).expect(204);
    await login('yenileyen', 'Yepyeni1234').expect(200);
    await login('yenileyen', 'Yepyeni1234', device).expect(200);
  });
});
