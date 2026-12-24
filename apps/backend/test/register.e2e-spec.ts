/**
 * Kayıt Ol — temel akış + güvenlik kontrolleri.
 * Gerçek veritabanını kullanır; oluşturduğu kullanıcıları sonunda siler.
 *
 * Not: kayıt ucu IP başına 15 dakikada 10 istekle sınırlı (REGISTER_THROTTLE).
 * Ana testler bu sınırın altında kalır; sınırın kendisi en sonda ayrı bir uygulamayla denenir.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { REGISTER_THROTTLE } from '../src/auth/auth.controller.js';
import { LEGAL_VERSION } from '@sepotto/shared';
import { workSettled } from '../src/common/background-jobs.js';
import { Mailer } from '../src/mail/mailer.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();
// Test .env içeriğine bağlı kalmasın: isteğe bağlı alan adı kısıtlaması burada açılır (karar #62; kısıtlamasız kayıt
// email-verification.e2e-spec.ts'te).
process.env.ALLOWED_EMAIL_DOMAINS = 'sepotto.test';

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;

const form = (name: string) => ({
  firstName: 'Ayşe',
  lastName: 'Kayıt',
  email: testEmail(name),
  password: 'Guclu1234',
  passwordConfirm: 'Guclu1234',
  acceptTerms: true,
  termsVersion: LEGAL_VERSION, // formun gösterdiği yasal metin sürümü (karar #77)
});

const mailbox = new TestMailbox();

async function createApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailbox).compile();
  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  return app;
}

describe('Kayıt Ol (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const register = (body: object) => request(app.getHttpServer()).post('/api/v1/auth/register').send(body);
  const countByEmail = (email: string) => prisma.user.count({ where: { email } });

  it('1. geçerli form → hesap Doğrulama bekliyor durumunda, üye rolüyle kaydedilir; kabul edilen yasal metin sürümü yazılır', async () => {
    const before = Date.now();
    const res = await register({ ...form('gecerli'), email: `  ${testEmail('gecerli').toUpperCase()} ` }).expect(201);

    // Yanıtta kimlik, parola özeti veya oturum yok
    expect(res.body).toEqual({ status: 'PENDING' });
    expect(res.headers['set-cookie']).toBeUndefined();

    const user = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('gecerli') } });
    expect(user.status).toBe('PENDING');
    expect(user.role).toBe('MEMBER');
    expect(user.firstName).toBe('Ayşe');
    // Parola düz metin saklanmaz; argon2id özeti saklanır
    expect(user.passwordHash).not.toContain('Guclu1234');
    expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    // Kabul kaydı (karar #77): hangi sürüm, ne zaman
    expect(user.termsVersion).toBe(LEGAL_VERSION);
    expect(user.termsAcceptedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(user.termsAcceptedAt!.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it('2. kayıtlı e-postayla kayıt: yanıt yeni kayıttakiyle aynı, hesaba dokunulmaz, gerçeği yalnız sahibi e-postayla öğrenir (karar #107)', async () => {
    const first = await register(form('tekrar')).expect(201);
    await workSettled(5_000);
    const before = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('tekrar') } });
    const res = await register({
      ...form('tekrar'),
      email: testEmail('tekrar').toUpperCase(),
      firstName: 'Başkası',
      password: 'Baska12345',
      passwordConfirm: 'Baska12345',
    }).expect(201);
    await workSettled(5_000);

    expect(res.body).toEqual(first.body);
    expect(Object.keys(res.headers).sort()).toEqual(Object.keys(first.headers).sort());
    expect(await prisma.user.findUniqueOrThrow({ where: { email: testEmail('tekrar') } })).toEqual(before);
    // İçinde bağlantı kodu ya da denenen ad yok (art arda denemede tek e-posta: hesap-kilidi.e2e-spec.ts)
    const notices = mailbox.inbox(testEmail('tekrar')).filter((m) => m.subject.includes('zaten'));
    expect(notices).toHaveLength(1);
    expect(notices[0].text).toContain('/sifremi-unuttum');
    expect(notices[0].text).not.toMatch(/Başkası|#/);
  });

  it('2. aynı e-postayla aynı anda iki istek → yalnız biri kaydedilir', async () => {
    const results = await Promise.all([register(form('ayni-anda')), register(form('ayni-anda'))]);

    expect(results.map((r) => [r.status, r.body])).toEqual([
      [201, { status: 'PENDING' }],
      [201, { status: 'PENDING' }],
    ]);
    expect(await countByEmail(testEmail('ayni-anda'))).toBe(1);
  });

  it('2. ön kontrolü geçen yarış durumunda veritabanı kuralı ikinci hesabı engeller', async () => {
    await prisma.user.create({
      data: { email: testEmail('yaris'), passwordHash: 'x', firstName: 'Var', lastName: 'Olan' },
    });
    // Ön kontrol "kayıt yok" desin: iki isteğin aynı anda geçtiği durumu birebir taklit eder
    const spy = vi.spyOn(prisma.user, 'findUnique').mockResolvedValueOnce(null);

    const res = await register(form('yaris')).expect(201);
    // Ön kontrol gerçekten atlandı mı? Atlanmadıysa yanıt ön kontrolden gelmiştir, test bir şey kanıtlamaz.
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();

    expect(res.body).toEqual({ status: 'PENDING' });
    expect(await countByEmail(testEmail('yaris'))).toBe(1);
  });

  it('satıcı adresi (karar #81) başka hesabınkiyle çakışırsa "e-posta kayıtlı" denmez; yeni adresle kaydedilir', async () => {
    const existing = await prisma.user.create({
      data: { email: testEmail('adres-var'), passwordHash: 'x', firstName: 'Var', lastName: 'Olan' },
      select: { sellerHandle: true },
    });
    // İlk deneme, var olan hesabın adresini yazmaya zorlanır: veritabanının gerçek benzersizlik hatası (P2002, e-posta değil)
    const create = prisma.user.create.bind(prisma.user);
    const spy = vi
      .spyOn(prisma.user, 'create')
      .mockImplementationOnce(((args: { data: object; select?: object }) =>
        create({ ...args, data: { ...args.data, sellerHandle: existing.sellerHandle } } as never)) as unknown as typeof prisma.user.create);

    const res = await register(form('adres-cakisma')).expect(201);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
    expect(res.body).toEqual({ status: 'PENDING' });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('adres-cakisma') } });
    expect(user.sellerHandle).not.toBe(existing.sellerHandle);
  });

  it('3. şifre tekrarı uyuşmazsa hata şifre tekrarı alanında döner, kayıt oluşmaz', async () => {
    const res = await register({ ...form('uyusmayan'), passwordConfirm: 'Baska1234' }).expect(400);

    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.fieldErrors).toEqual({ passwordConfirm: ['Şifreler eşleşmiyor'] });
    expect(await countByEmail(testEmail('uyusmayan'))).toBe(0);
  });

  it('4. istekte rol/durum/kabul zamanı gönderilse de hesap üye ve doğrulama bekliyor olarak kalır, kabul zamanını sunucu yazar', async () => {
    await register({
      ...form('rol'),
      role: 'ADMIN',
      status: 'ACTIVE',
      statusReason: 'x',
      termsAcceptedAt: '1999-01-01T00:00:00Z',
    }).expect(201);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('rol') } });
    expect(user.role).toBe('MEMBER');
    expect(user.status).toBe('PENDING');
    expect(user.statusReason).toBeNull();
    expect(user.termsVersion).toBe(LEGAL_VERSION);
    expect(user.termsAcceptedAt!.getFullYear()).toBeGreaterThan(2000);
  });

  it('alan adı kısıtlaması açıksa başka alan adı reddedilir, kayıt oluşmaz', async () => {
    const email = `e2e-${runId}-dis@gmail.com`;
    const res = await register({ ...form('dis'), email }).expect(400);

    expect(res.body.fieldErrors.email[0]).toContain('@sepotto.test');
    expect(await countByEmail(email)).toBe(0);
  });

  it('eski sekmeden gelen onay (metin sürümü güncel değil) hesap açmaz; sürüm hiç yoksa istek geçersizdir', async () => {
    // Ayrı uygulama: kayıt ucunun istek sınırı (15 dakikada 10) yukarıdaki testlerle paylaşılmasın
    const fresh = await createApp();
    try {
      const send = (body: object) => request(fresh.getHttpServer()).post('/api/v1/auth/register').send(body);
      const outdated = await send({ ...form('eski-surum'), termsVersion: '2026-01-01' }).expect(409);
      expect(outdated.body.code).toBe('TERMS_OUTDATED');
      expect(outdated.body.fieldErrors.acceptTerms[0]).toContain('güncellendi');
      expect(await countByEmail(testEmail('eski-surum'))).toBe(0);

      const { termsVersion: _, ...withoutVersion } = form('surumsuz');
      const missing = await send(withoutVersion).expect(400);
      expect(missing.body.fieldErrors).toHaveProperty('termsVersion');
      expect(await countByEmail(testEmail('surumsuz'))).toBe(0);
    } finally {
      await fresh.close();
    }
  });

  it('istek sınırı aşılınca 429 döner', async () => {
    // Ayrı uygulama: sayaç sıfırdan başlar, sonuç önceki testlere bağlı olmaz
    const fresh = await createApp();
    try {
      const statuses: number[] = [];
      for (let i = 0; i <= REGISTER_THROTTLE.limit; i++) {
        // Boş gövde: doğrulamada düşer, veritabanına ve parola özetine hiç ulaşmaz
        const res = await request(fresh.getHttpServer()).post('/api/v1/auth/register').send({});
        statuses.push(res.status);
        if (res.status === 429) expect(res.body.code).toBe('TOO_MANY_REQUESTS');
      }
      expect(statuses.slice(0, REGISTER_THROTTLE.limit).every((s) => s === 400)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await fresh.close();
    }
  });
});
