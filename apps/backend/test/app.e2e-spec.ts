/**
 * Altyapı testleri: oturum, rol, doğrulama, CSRF ve hata biçimi gerçekten çalışıyor mu?
 * Gerçek veritabanını kullanır; oluşturduğu test kullanıcılarını sonunda siler.
 * Çalıştır: pnpm --filter @sepotto/backend test:e2e
 */
import { Body, Controller, Get, INestApplication, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { registerSchema, type RegisterInput } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { Public, Roles } from '../src/auth/decorators.js';
import { hashToken, newToken, SESSION_COOKIE } from '../src/auth/session.js';

loadEnv();

/** Yalnız bu testte var olan uç noktalar: altyapıyı gerçek bir istekle denemek için. */
@Controller('probe')
class ProbeController {
  @Public()
  @Post('register')
  register(@Body({ schema: registerSchema }) body: RegisterInput) {
    return body;
  }

  @Roles('ADMIN')
  @Get('admin-only')
  adminOnly() {
    return { ok: true };
  }
}

@Module({ imports: [AppModule], controllers: [ProbeController] })
class TestAppModule {}

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@test.local`;

describe('Altyapı (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  /** Doğrudan veritabanına kullanıcı + oturum yazar, cookie değerini döner. */
  async function userWithSession(name: string, role: 'MEMBER' | 'ADMIN', expiresInMs = 60_000) {
    const user = await prisma.user.create({
      data: { email: testEmail(name), passwordHash: 'x', firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
    });
    const token = newToken();
    await prisma.session.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + expiresInMs) },
    });
    return { user, cookie: `${SESSION_COOKIE}=${token}` };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [TestAppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  it('health: API ve veritabanı çalışıyor', async () => {
    const res = await http().get('/api/v1/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'ok' });
  });

  it('oturum yoksa korumalı uç 401 ve ortak hata biçimi döner', async () => {
    const res = await http().get('/api/v1/auth/me').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
    expect(res.body.message).toBeTypeOf('string');
    expect(res.body.requestId).toBeTypeOf('string');
  });

  it('geçerli oturumla kullanıcı bilgisi döner, gizli alan sızmaz', async () => {
    const { user, cookie } = await userWithSession('aktif', 'MEMBER');
    const res = await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    expect(res.body.id).toBe(user.id);
    expect(res.body.role).toBe('MEMBER');
    expect(res.body).not.toHaveProperty('passwordHash');
    expect(res.body).not.toHaveProperty('sessionId');
  });

  it('askıya alınan hesabın açık oturumu anında geçersiz olur', async () => {
    const { user, cookie } = await userWithSession('aski', 'MEMBER');
    await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
  });

  it('süresi dolmuş oturum kabul edilmez', async () => {
    const { cookie } = await userWithSession('suresi-dolmus', 'MEMBER', -1000);
    await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
  });

  it('uydurma token kabul edilmez', async () => {
    await http().get('/api/v1/auth/me').set('Cookie', `${SESSION_COOKIE}=uydurma`).expect(401);
  });

  it('rol kontrolü: üye yönetim ucuna giremez, yönetici girebilir', async () => {
    const plainMember = await userWithSession('rol-uye', 'MEMBER');
    const admin = await userWithSession('rol-yonetici', 'ADMIN');
    const res = await http().get('/api/v1/probe/admin-only').set('Cookie', plainMember.cookie).expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    await http().get('/api/v1/probe/admin-only').set('Cookie', admin.cookie).expect(200);
  });

  const validForm = {
    firstName: 'Ayşe',
    lastName: 'Yılmaz',
    email: '  AYSE@Sepotto.Test ',
    password: 'Guclu1234',
    passwordConfirm: 'Guclu1234',
    acceptTerms: true,
  };

  it('istekte gönderilen "role" alanı atılır, e-posta düzeltilir', async () => {
    const res = await http()
      .post('/api/v1/probe/register')
      .send({ ...validForm, role: 'ADMIN', status: 'ACTIVE' })
      .expect(201);
    expect(res.body).not.toHaveProperty('role');
    expect(res.body).not.toHaveProperty('status');
    expect(res.body.email).toBe('ayse@sepotto.test');
  });

  it('doğrulama hatası ilgili alanla birlikte döner', async () => {
    const res = await http()
      .post('/api/v1/probe/register')
      .send({ ...validForm, passwordConfirm: 'farkli' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.fieldErrors.passwordConfirm).toEqual(['Şifreler eşleşmiyor']);
  });

  it('CSRF: başka siteden gelen durum değiştiren istek reddedilir', async () => {
    const res = await http()
      .post('/api/v1/probe/register')
      .set('Origin', 'http://kotu-site.example')
      .send(validForm)
      .expect(403);
    expect(res.body.code).toBe('BAD_ORIGIN');
  });

  it('CSRF: web uygulamasından (WEB_URL) gelen istek, proxy Host başlığını değiştirse de kabul edilir', async () => {
    // Vite proxy'si Host'u backend adresine çevirir; Origin ise web adresi olarak kalır
    const webOrigin = new URL(process.env.WEB_URL ?? '').origin;
    await http().post('/api/v1/probe/register').set('Origin', webOrigin).send(validForm).expect(201);
  });

  it('CSRF: WEB_URL bu bilgisayarı gösteriyorsa localhost / 127.0.0.1 / [::1] yazımları kabul edilir, başka port edilmez', async () => {
    // Geliştirme sunucusu hem localhost hem 127.0.0.1 ile açılır; Vite proxy'si Host'u backend adresine çevirir
    const web = new URL(process.env.WEB_URL ?? '');
    for (const host of ['127.0.0.1', '[::1]', 'localhost']) {
      await http().post('/api/v1/probe/register').set('Origin', `${web.protocol}//${host}:${web.port}`).send(validForm).expect(201);
    }
    await http().post('/api/v1/probe/register').set('Origin', `${web.protocol}//127.0.0.1:${Number(web.port) + 1}`).send(validForm).expect(403);
  });

  it('CSRF: şema da eşleşmeli: aynı host\'un http ve https kaynakları eşdeğer sayılmaz', async () => {
    // Gerileme testi: aynı adres denetimi yalnız host'a bakıyordu; https://site kaynağı http://site isteğinde de geçiyordu
    const bad = async (origin: string, host?: string) => {
      const req = http().post('/api/v1/probe/register').set('Origin', origin);
      const res = await (host ? req.set('Host', host) : req).send(validForm).expect(403);
      expect(res.body.code).toBe('BAD_ORIGIN');
    };
    await bad('https://ilan.sepotto.test', 'ilan.sepotto.test'); // istek http
    const web = new URL(process.env.WEB_URL ?? '');
    const otherScheme = web.protocol === 'http:' ? 'https:' : 'http:';
    for (const host of ['localhost', '127.0.0.1', '[::1]']) await bad(`${otherScheme}//${host}:${web.port}`);
  });

  it('CSRF: güvenilen ters proxy arkasında şema ve host proxy\'den okunur (X-Forwarded-Proto / -Host)', async () => {
    process.env.TRUST_PROXY = '1';
    const moduleRef = await Test.createTestingModule({ imports: [TestAppModule] }).compile();
    const proxied = configureApp(moduleRef.createNestApplication());
    await proxied.init();
    delete process.env.TRUST_PROXY;
    try {
      const post = (proto: string, origin: string) =>
        request(proxied.getHttpServer())
          .post('/api/v1/probe/register')
          .set('X-Forwarded-Proto', proto)
          .set('X-Forwarded-Host', 'site.sepotto.test')
          .set('Origin', origin)
          .send(validForm);
      await post('https', 'https://site.sepotto.test').expect(201);
      expect((await post('http', 'https://site.sepotto.test').expect(403)).body.code).toBe('BAD_ORIGIN');
      expect((await post('https', 'https://baska.sepotto.test').expect(403)).body.code).toBe('BAD_ORIGIN');
    } finally {
      await proxied.close();
    }
  });

  it('CSRF: API ile aynı adresten gelen istek kabul edilir', async () => {
    await http()
      .post('/api/v1/probe/register')
      .set('Host', 'ilan.sepotto.test')
      .set('Origin', 'http://ilan.sepotto.test')
      .send(validForm)
      .expect(201);
  });

  it('CSRF: proxy ayarı yokken istemcinin yazdığı X-Forwarded-Host kaynağı doğrulamaz', async () => {
    // Gerileme testi: X-Forwarded-Host, TRUST_PROXY olmadan da okunuyordu; Origin'le aynı değeri yazan istek geçiyordu
    const res = await http()
      .post('/api/v1/probe/register')
      .set('Origin', 'http://kotu-site.example')
      .set('X-Forwarded-Host', 'kotu-site.example')
      .send(validForm)
      .expect(403);
    expect(res.body.code).toBe('BAD_ORIGIN');
  });

  it('CSRF: Origin göndermeyen ama başka siteden geldiğini söyleyen (Sec-Fetch-Site) istek reddedilir', async () => {
    for (const site of ['cross-site', 'same-site']) {
      const res = await http().post('/api/v1/probe/register').set('Sec-Fetch-Site', site).send(validForm).expect(403);
      expect(res.body.code).toBe('BAD_ORIGIN');
    }
    // Aynı siteden (ya da tarayıcı dışı istemciden) gelen kabul edilir
    await http().post('/api/v1/probe/register').set('Sec-Fetch-Site', 'same-origin').send(validForm).expect(201);
  });

  it('CSRF: bozuk Origin ("null") 500 değil 403 döner', async () => {
    const res = await http().post('/api/v1/probe/register').set('Origin', 'null').send(validForm).expect(403);
    expect(res.body.code).toBe('BAD_ORIGIN');
  });

  it('bilinmeyen adres 404 ve ortak hata biçimi döner', async () => {
    const res = await http().get('/api/v1/olmayan-adres').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });
});
