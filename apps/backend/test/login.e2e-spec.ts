/**
 * Giriş Yap — temel akış + güvenlik kontrolleri.
 * Gerçek veritabanını kullanır; kendi kullanıcılarını oluşturur ve sonunda siler.
 */
import { Controller, Get, INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { Roles } from '../src/auth/decorators.js';
import { hashPassword } from '../src/auth/password.js';
import { hashToken, SESSION_COOKIE } from '../src/auth/session.js';
import { LOGIN_THROTTLE } from '../src/auth/auth.controller.js';
import { LOGIN_LOCK } from '../src/auth/login-attempts.js';

loadEnv();

/** Yönetim alanı henüz yok (yönetim eklenene kadar); rol kontrolünü gerçek bir yönetim ucu gibi deneyen test ucu. */
@Controller('probe')
class ProbeController {
  @Roles('MODERATOR', 'ADMIN')
  @Get('yonetim')
  admin() {
    return { ok: true };
  }
}

@Module({ imports: [AppModule], controllers: [ProbeController] })
class TestAppModule {}

async function createApp() {
  const moduleRef = await Test.createTestingModule({ imports: [TestAppModule] }).compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  return app;
}

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';

/** `Set-Cookie` başlığından sid değerini çıkarır: "sid=abc; Path=/; ..." → "abc" */
function sidFrom(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  return cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
}

describe('Giriş Yap (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);

    const passwordHash = await hashPassword(PASSWORD);
    const user = (name: string, role: 'MEMBER' | 'ADMIN', status: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED') => ({
      email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status,
    });
    await prisma.user.createMany({
      data: [
        user('uye', 'MEMBER', 'ACTIVE'),
        user('yonetici', 'ADMIN', 'ACTIVE'),
        user('bekleyen', 'MEMBER', 'PENDING'),
        user('reddedilen', 'MEMBER', 'REJECTED'),
        user('askida', 'MEMBER', 'SUSPENDED'),
        user('kilit', 'MEMBER', 'ACTIVE'),
        user('cikis', 'MEMBER', 'ACTIVE'),
      ],
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const login = (email: string, password = PASSWORD) => http().post('/api/v1/auth/login').send({ email, password });
  const sessionsOf = (email: string) => prisma.session.count({ where: { user: { email } } });

  it('1. aktif hesapla giriş → oturum açılır, cookie güvenli ayarlarla verilir', async () => {
    const res = await login(`  ${testEmail('uye').toUpperCase()} `).expect(200);

    // Yanıtta yalnız kullanıcı bilgisi; parola özeti veya token yok
    expect(res.body).toMatchObject({ email: testEmail('uye'), role: 'MEMBER', staffRole: null, permissions: [] });
    expect(Object.keys(res.body).sort()).toEqual(['email', 'firstName', 'id', 'lastName', 'permissions', 'role', 'staffRole', 'twoFactor']);

    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('sid='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Expires=/);

    // Veritabanında token'ın kendisi değil özeti durur
    const sid = sidFrom(res)!;
    const session = await prisma.session.findUniqueOrThrow({ where: { tokenHash: hashToken(sid) } });
    expect(session.tokenHash).not.toBe(sid);
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now());

    // Oturum gerçekten çalışıyor
    const me = await http().get('/api/v1/auth/me').set('Cookie', `sid=${sid}`).expect(200);
    expect(me.body.email).toBe(testEmail('uye'));
  });

  it('1. her girişte yeni token verilir', async () => {
    const a = sidFrom(await login(testEmail('uye')).expect(200));
    const b = sidFrom(await login(testEmail('uye')).expect(200));
    expect(a).not.toBe(b);
  });

  it('1. aynı tarayıcıda yeniden giriş yapılınca önceki oturum kapanır', async () => {
    const first = sidFrom(await login(testEmail('uye')).expect(200))!;
    const second = sidFrom(
      await http()
        .post('/api/v1/auth/login')
        .set('Cookie', `sid=${first}`)
        .send({ email: testEmail('uye'), password: PASSWORD })
        .expect(200),
    );
    expect(second).not.toBe(first);
    expect(await prisma.session.count({ where: { tokenHash: hashToken(first) } })).toBe(0);
    await http().get('/api/v1/auth/me').set('Cookie', `sid=${first}`).expect(401);
  });

  it('1. site HTTPS ile yayındaysa cookie yalnız HTTPS üzerinden gönderilir (Secure)', async () => {
    const plain = ([] as string[]).concat((await login(testEmail('uye')).expect(200)).headers['set-cookie'] ?? []);
    expect(plain.join()).not.toMatch(/Secure/i); // geliştirmede http://localhost

    const original = process.env.WEB_URL;
    process.env.WEB_URL = 'https://ilan.sepotto.test';
    try {
      const res = await login(testEmail('uye')).expect(200);
      expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).join()).toMatch(/; Secure/i);
    } finally {
      process.env.WEB_URL = original;
    }
  });

  it('2. yanlış parola reddedilir; kayıtlı olmayan e-postayla aynı genel uyarı döner', async () => {
    const wrong = await login(testEmail('uye'), 'Yanlis1234').expect(401);
    const unknown = await login(testEmail('olmayan'), 'Yanlis1234').expect(401);

    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    expect(wrong.body.message).toBe('E-posta veya şifre hatalı');
    // Hangisinin yanlış olduğu belli edilmez
    expect({ ...unknown.body, requestId: '' }).toEqual({ ...wrong.body, requestId: '' });
    expect(sidFrom(wrong)).toBeUndefined();
  });

  it('2. e-postası doğrulanmamış hesap doğru parolayla da reddedilir, oturum açılmaz', async () => {
    const res = await login(testEmail('bekleyen')).expect(403);
    expect(res.body.code).toBe('ACCOUNT_PENDING');
    expect(res.body.message).toContain('doğrulanmadı');
    expect(sidFrom(res)).toBeUndefined();
    expect(await sessionsOf(testEmail('bekleyen'))).toBe(0);
  });

  it('2. onay bekleyen hesabın durumu yanlış parolayla öğrenilemez', async () => {
    const res = await login(testEmail('bekleyen'), 'Yanlis1234').expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('2. reddedilen ve askıdaki hesaplar giriş yapamaz', async () => {
    expect((await login(testEmail('reddedilen')).expect(403)).body.code).toBe('ACCOUNT_REJECTED');
    expect((await login(testEmail('askida')).expect(403)).body.code).toBe('ACCOUNT_SUSPENDED');
    expect(await sessionsOf(testEmail('reddedilen'))).toBe(0);
    expect(await sessionsOf(testEmail('askida'))).toBe(0);
  });

  it('3. üye yönetim ucuna giremez, yönetici girebilir', async () => {
    const plainMember = sidFrom(await login(testEmail('uye')).expect(200));
    const res = await http().get('/api/v1/probe/yonetim').set('Cookie', `sid=${plainMember}`).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');

    const admin = await login(testEmail('yonetici')).expect(200);
    expect(admin.body.role).toBe('ADMIN');
    await http().get('/api/v1/probe/yonetim').set('Cookie', `sid=${sidFrom(admin)}`).expect(200);
  });

  it('3. oturumsuz yönetim isteği 401 döner', async () => {
    await http().get('/api/v1/probe/yonetim').expect(401);
  });

  it('4. çıkış yapınca oturum silinir, eski cookie ile korumalı uç 401 döner', async () => {
    const sid = sidFrom(await login(testEmail('cikis')).expect(200));
    const cookie = `sid=${sid}`;
    await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(200);

    const res = await http().post('/api/v1/auth/logout').set('Cookie', cookie).expect(204);
    // Tarayıcıdaki cookie silinir (geçmiş tarihli Expires)
    expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).join()).toMatch(/sid=;.*Expires=Thu, 01 Jan 1970/);
    expect(await prisma.session.count({ where: { tokenHash: hashToken(sid!) } })).toBe(0);

    // Cookie bir yerde kopyalanmış olsa bile artık işe yaramaz
    await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
  });

  it('4. oturum yokken çıkış da hata vermez', async () => {
    await http().post('/api/v1/auth/logout').expect(204);
  });

  it('art arda hatalı denemeden sonra hesap kilitlenir, doğru parola da kabul edilmez', async () => {
    const email = testEmail('kilit');
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) await login(email, 'Yanlis1234').expect(401);

    const res = await login(email).expect(429);
    expect(res.body.code).toBe('LOGIN_LOCKED');
    expect(res.body.message).toMatch(/\d+ dakika/);
    expect(await sessionsOf(email)).toBe(0);
  });

  it('boş form alan hatalarıyla döner', async () => {
    const res = await http().post('/api/v1/auth/login').send({}).expect(400);
    expect(res.body.fieldErrors).toEqual({ email: ['E-posta zorunlu'], password: ['Şifre zorunlu'] });
  });

  it('IP başına istek sınırı aşılınca 429 döner', async () => {
    // Ayrı uygulama: sayaç sıfırdan başlar
    const fresh = await createApp();
    try {
      const statuses: number[] = [];
      for (let i = 0; i <= LOGIN_THROTTLE.limit; i++) {
        // Boş gövde: doğrulamada düşer, parola özetine ulaşmaz (test hızlı kalır)
        statuses.push((await request(fresh.getHttpServer()).post('/api/v1/auth/login').send({})).status);
      }
      expect(statuses.slice(0, LOGIN_THROTTLE.limit).every((s) => s === 400)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await fresh.close();
    }
  });

  it('ters proxy arkasında (TRUST_PROXY) her istemcinin IP sınırı ayrı sayılır', async () => {
    process.env.TRUST_PROXY = '1';
    const fresh = await createApp();
    delete process.env.TRUST_PROXY;
    try {
      const from = (ip: string) =>
        request(fresh.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', ip).send({});
      for (let i = 0; i < LOGIN_THROTTLE.limit; i++) await from('10.0.0.1').expect(400);
      await from('10.0.0.1').expect(429);
      // Aynı proxy'den gelen başka üye etkilenmez
      await from('10.0.0.2').expect(400);
    } finally {
      await fresh.close();
    }
  });
});
