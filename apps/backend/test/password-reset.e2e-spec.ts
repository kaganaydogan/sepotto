/**
 * Şifremi Unuttum ve Yeni Şifre — temel akış + güvenlik kontrolleri.
 * Gerçek veritabanını kullanır; e-postalar kurmaca posta kutusuna düşer. Kendi kullanıcılarını oluşturur, sonunda siler.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { RESET_LINK_TTL_MINUTES } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { Mailer } from '../src/mail/mailer.js';
import { hashPassword } from '../src/auth/password.js';
import { hashToken, SESSION_COOKIE } from '../src/auth/session.js';
import { PasswordResetService } from '../src/auth/password-reset.service.js';
import { AuthService } from '../src/auth/auth.service.js';
import { FORGOT_THROTTLE } from '../src/auth/auth.controller.js';
import { LOGIN_LOCK } from '../src/auth/login-attempts.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const OLD_PASSWORD = 'Eski1234';
const NEW_PASSWORD = 'Yeni5678';

type Status = 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

describe('Şifremi Unuttum ve Yeni Şifre (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let resets: PasswordResetService;
  const mailbox = new TestMailbox();

  const accounts: [name: string, status: Status][] = [
    ['aktif', 'ACTIVE'],
    ['kullanilmis', 'ACTIVE'],
    ['suresi-gecmis', 'ACTIVE'],
    ['yenisi-istendi', 'ACTIVE'],
    ['es-zamanli', 'ACTIVE'],
    ['kilitli', 'ACTIVE'],
    ['dogrulama', 'ACTIVE'],
    ['bekleyen', 'PENDING'],
    ['reddedilen', 'REJECTED'],
    ['askida', 'SUSPENDED'],
    ['askiya-alinacak', 'ACTIVE'],
    ['bildirim', 'ACTIVE'],
    ['es-istek', 'ACTIVE'],
    ['giris-yarisi', 'ACTIVE'],
    ['oturum-denetimi', 'ACTIVE'],
  ];

  /**
   * Test uygulaması: e-postalar kurmaca posta kutusuna düşer. Ters proxy ayarı açık (TRUST_PROXY=1):
   * böylece her istek ayrı bir istemci IP'sinden gelmiş gibi gönderilebilir ve IP başına istek sınırı
   * testleri birbirine bağlamaz. Sınırın kendisi en sondaki testte tek IP'den denenir.
   */
  async function createApp() {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Mailer)
        .useValue(mailbox)
        .compile();
      const created = configureApp(moduleRef.createNestApplication());
      await created.init();
      return created;
    } finally {
      process.env.TRUST_PROXY = previous;
    }
  }

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    resets = app.get(PasswordResetService);

    const passwordHash = await hashPassword(OLD_PASSWORD);
    await prisma.user.createMany({
      data: accounts.map(([name, status]) => ({
        email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role: 'MEMBER' as const, status,
      })),
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  /** Her istek ayrı bir istemci IP'sinden gelir (bkz. createApp). */
  let ipCounter = 0;
  const post = (path: string, body: object) => {
    ipCounter++;
    const ip = `10.5.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
    return http().post(`/api/v1${path}`).set('X-Forwarded-For', ip).send(body);
  };
  const login = (email: string, password: string) => post('/auth/login', { email, password });
  const check = (token: string) => post('/auth/reset-password/check', { token });
  const reset = (token: string, password = NEW_PASSWORD, passwordConfirm = password) =>
    post('/auth/reset-password', { token, password, passwordConfirm });
  const passwordHashOf = async (name: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { email: testEmail(name) } })).passwordHash;

  /**
   * Şifremi Unuttum isteği gönderir, yanıt kodunu kontrol eder (varsayılan 204) ve
   * arka plandaki e-posta hazırlığının bitmesini bekler.
   */
  async function forgot(email: string, expectedStatus = 204) {
    const res = await post('/auth/forgot-password', { email });
    expect(res.status).toBe(expectedStatus);
    await resets.whenIdle();
    return res;
  }

  /** Bağlantı ister ve posta kutusundaki token'ı döner. */
  async function requestLink(name: string): Promise<string> {
    await forgot(testEmail(name));
    return mailbox.lastResetToken(testEmail(name));
  }

  // ── Kontrol 1 ──────────────────────────────────────────────────────────────
  it('1. test posta kutusunda bağlantıyı aç ve yeni şifre belirle', async () => {
    await forgot(`  ${testEmail('aktif').toUpperCase()} `);

    const mails = mailbox.inbox(testEmail('aktif'));
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toBe('Şifre yenileme bağlantınız');
    expect(mails[0].text).toContain(`${RESET_LINK_TTL_MINUTES} dakika`);
    const token = mailbox.lastResetToken(testEmail('aktif'));

    // Veritabanında token'ın kendisi değil özeti durur; süresi 30 dakika
    const row = await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
    expect(row.tokenHash).not.toBe(token);
    const ttl = row.expiresAt.getTime() - row.createdAt.getTime();
    expect(Math.abs(ttl - RESET_LINK_TTL_MINUTES * 60_000)).toBeLessThan(5_000);

    // Bağlantıyı aç: geçerli, hangi hesaba ait olduğu görünür
    const opened = await check(token).expect(200);
    expect(opened.body).toEqual({ email: testEmail('aktif') });

    // Yeni şifreyi belirle → bağlantı tüketilir
    await reset(token).expect(204);
    const used = await prisma.passwordResetToken.findUniqueOrThrow({ where: { id: row.id } });
    expect(used.usedAt).not.toBeNull();
  });

  // ── Kontrol 2 ──────────────────────────────────────────────────────────────
  it('2. eski şifreyle giriş reddedilir, yeni şifreyle çalışır', async () => {
    const res = await login(testEmail('aktif'), OLD_PASSWORD).expect(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');

    const ok = await login(testEmail('aktif'), NEW_PASSWORD).expect(200);
    expect(ok.body.email).toBe(testEmail('aktif'));
  });

  it('2. şifre değişince kullanıcının açık oturumları kapanır', async () => {
    const before = sidFrom(await login(testEmail('aktif'), NEW_PASSWORD).expect(200));
    await http().get('/api/v1/auth/me').set('Cookie', `sid=${before}`).expect(200);

    const token = await requestLinkAfterCooldown('aktif');
    await reset(token, 'Ucuncu9012').expect(204);

    await http().get('/api/v1/auth/me').set('Cookie', `sid=${before}`).expect(401);
    expect(await prisma.session.count({ where: { user: { email: testEmail('aktif') } } })).toBe(0);
  });

  it('2. şifre yenileme isteği yapan tarayıcının oturum cookie\'si silinir', async () => {
    const token = await requestLink('dogrulama');
    const res = await reset(token).expect(204);
    const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('sid='));
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('2. hatalı denemelerle kilitlenen hesap, şifre yenilenince açılır', async () => {
    for (let i = 0; i < LOGIN_LOCK.maxFailures; i++) await login(testEmail('kilitli'), 'Yanlis1234').expect(401);
    await login(testEmail('kilitli'), OLD_PASSWORD).expect(429);

    await reset(await requestLink('kilitli')).expect(204);
    await login(testEmail('kilitli'), NEW_PASSWORD).expect(200);
  });

  // ── Kontrol 3 ──────────────────────────────────────────────────────────────
  it('3. kullanılmış bağlantı reddedilir, şifre değişmez', async () => {
    const token = await requestLink('kullanilmis');
    await reset(token).expect(204);
    const hashAfterFirstUse = await passwordHashOf('kullanilmis');

    const opened = await check(token).expect(400);
    expect(opened.body.code).toBe('RESET_LINK_USED');

    const again = await reset(token, 'Baska1234').expect(400);
    expect(again.body.code).toBe('RESET_LINK_USED');
    expect(await passwordHashOf('kullanilmis')).toBe(hashAfterFirstUse);
    await login(testEmail('kullanilmis'), 'Baska1234').expect(401);
    await login(testEmail('kullanilmis'), NEW_PASSWORD).expect(200);
  });

  it('3. süresi geçmiş bağlantı reddedilir, şifre değişmez', async () => {
    const token = await requestLink('suresi-gecmis');
    // Bağlantı 31 dakika önce gönderilmiş gibi
    await prisma.passwordResetToken.update({
      where: { tokenHash: hashToken(token) },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const before = await passwordHashOf('suresi-gecmis');

    const opened = await check(token).expect(400);
    expect(opened.body.code).toBe('RESET_LINK_EXPIRED');

    const res = await reset(token).expect(400);
    expect(res.body.code).toBe('RESET_LINK_EXPIRED');
    expect(await passwordHashOf('suresi-gecmis')).toBe(before);
    await login(testEmail('suresi-gecmis'), OLD_PASSWORD).expect(200);
  });

  it('3. yeni bağlantı istenince eskisi geçersiz olur', async () => {
    const first = await requestLink('yenisi-istendi');
    const second = await requestLinkAfterCooldown('yenisi-istendi');
    expect(second).not.toBe(first);

    expect((await check(first).expect(400)).body.code).toBe('RESET_LINK_INVALID');
    await check(second).expect(200);
  });

  it('3. uydurma veya bozuk bağlantı reddedilir', async () => {
    const madeUp = await check('A'.repeat(43)).expect(400);
    expect(madeUp.body.code).toBe('RESET_LINK_INVALID');

    // Biçimi bozuk token veritabanına hiç sorulmaz: doğrulama hatası
    const broken = await check('<script>').expect(400);
    expect(broken.body.code).toBe('VALIDATION_ERROR');
    await reset('').expect(400);
  });

  it('3. aynı bağlantıyla aynı anda iki istek → yalnız biri şifreyi değiştirir', async () => {
    const token = await requestLink('es-zamanli');
    const results = await Promise.all([reset(token, 'Birinci123'), reset(token, 'Ikinci4567')]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([204, 400]);

    const winner = results[0].status === 204 ? 'Birinci123' : 'Ikinci4567';
    const loser = winner === 'Birinci123' ? 'Ikinci4567' : 'Birinci123';
    await login(testEmail('es-zamanli'), winner).expect(200);
    await login(testEmail('es-zamanli'), loser).expect(401);
  });

  it('3. bağlantı alındıktan sonra hesap askıya alınırsa şifre değiştirilemez', async () => {
    const token = await requestLink('askiya-alinacak');
    await prisma.user.update({ where: { email: testEmail('askiya-alinacak') }, data: { status: 'SUSPENDED' } });
    const before = await passwordHashOf('askiya-alinacak');

    expect((await check(token).expect(400)).body.code).toBe('RESET_LINK_INVALID');
    expect((await reset(token).expect(400)).body.code).toBe('RESET_LINK_INVALID');
    expect(await passwordHashOf('askiya-alinacak')).toBe(before);
  });

  it('3. yeni şifre kuralı ve tekrarı sunucuda da kontrol edilir', async () => {
    const token = await requestLinkAfterCooldown('dogrulama');
    const before = await passwordHashOf('dogrulama');

    const weak = await reset(token, 'kisa').expect(400);
    expect(weak.body.fieldErrors.password).toBeDefined();

    const mismatch = await reset(token, NEW_PASSWORD, 'Farkli1234').expect(400);
    expect(mismatch.body.fieldErrors.passwordConfirm).toEqual(['Şifreler eşleşmiyor']);

    // Hatalı form bağlantıyı tüketmez
    expect(await passwordHashOf('dogrulama')).toBe(before);
    await check(token).expect(200);
  });

  // ── Kontrol 4 ──────────────────────────────────────────────────────────────
  it('4. kayıtlı ve kayıtlı olmayan e-posta → ekrandaki yanıt aynı', async () => {
    await resets.whenIdle(); // önceki testlerin arka plandaki "şifreniz değişti" e-postaları sayıma karışmasın
    const before = mailbox.sent.length;
    const known = await forgot(testEmail('bekleyen'));
    const unknown = await forgot(testEmail('boyle-biri-yok'));

    expect(unknown.status).toBe(known.status);
    expect(unknown.text).toBe(known.text);
    expect(unknown.headers['content-type']).toBe(known.headers['content-type']);

    // Fark yalnız posta kutusunda: kayıtlı olana bağlantı gider, olmayana hiçbir şey gitmez
    expect(mailbox.inbox(testEmail('bekleyen'))).toHaveLength(1);
    expect(mailbox.inbox(testEmail('boyle-biri-yok'))).toHaveLength(0);
    expect(mailbox.sent.length).toBe(before + 1);
  });

  it('4. reddedilmiş ve askıdaki hesaba bağlantı gitmez; yanıt yine aynı', async () => {
    for (const name of ['reddedilen', 'askida']) {
      const res = await forgot(testEmail(name));
      expect(res.text).toBe('');
      expect(mailbox.inbox(testEmail(name))).toHaveLength(0);
    }
  });

  it('4. aynı hesaba 60 saniye içinde ikinci bağlantı gönderilmez; yanıt yine aynı', async () => {
    const name = 'bekleyen';
    const count = mailbox.inbox(testEmail(name)).length;
    await forgot(testEmail(name));
    expect(mailbox.inbox(testEmail(name))).toHaveLength(count);
  });

  it('4. geçersiz e-posta biçimi doğrulama hatası verir (hesap bilgisi değil)', async () => {
    const res = await forgot('e-posta-degil', 400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.fieldErrors.email).toBeDefined();
  });

  it('güvenlik: şifre değişince hesap sahibine bildirim gider; bildirimde bağlantı/token yok', async () => {
    const token = await requestLink('bildirim');
    await reset(token).expect(204);
    await resets.whenIdle();

    const notice = mailbox.inbox(testEmail('bildirim')).at(-1)!;
    expect(notice.subject).toBe('Şifreniz değiştirildi');
    expect(notice.text).toContain('Siz yapmadıysanız');
    expect(notice.text).not.toContain(token);
    expect(notice.text).not.toContain('/yeni-sifre');
  });

  it('güvenlik: başka siteden gönderilen istek (CSRF) reddedilir, bağlantı tüketilmez', async () => {
    const token = await requestLinkAfterCooldown('bildirim');
    const before = await passwordHashOf('bildirim');
    const foreign = (path: string, body: object) =>
      http().post(`/api/v1${path}`).set('Origin', 'https://saldirgan.example').send(body);

    expect((await foreign('/auth/reset-password', { token, password: 'Kotu12345', passwordConfirm: 'Kotu12345' }).expect(403)).body.code).toBe('BAD_ORIGIN');
    await foreign('/auth/forgot-password', { email: testEmail('bildirim') }).expect(403);

    expect(await passwordHashOf('bildirim')).toBe(before);
    await check(token).expect(200); // bağlantı hâlâ kullanılabilir
  });

  it('güvenlik: bağlantı geçersizse (şifre değişmediyse) bildirim gitmez', async () => {
    await resets.whenIdle();
    const count = mailbox.inbox(testEmail('bildirim')).length;
    await reset('B'.repeat(43)).expect(400);
    await resets.whenIdle();
    expect(mailbox.inbox(testEmail('bildirim'))).toHaveLength(count);
  });

  it('güvenlik: aynı hesaba aynı anda gelen 10 istek → tek bağlantı, tek e-posta', async () => {
    const email = testEmail('es-istek');
    // Servis doğrudan çağrılır: 10 iş gerçekten AYNI ANDA başlar (HTTP istekleri sırayla vardığı için
    // çakışma oluşturmaz). 5 tur: ilk turda veritabanı bağlantıları yeni açıldığından işler kendiliğinden
    // sıraya girebilir; sonraki turlarda çakışma kesin oluşur. Satır kilidi kaldırılınca bu test kırılır.
    for (let round = 0; round < 5; round++) {
      await prisma.passwordResetToken.deleteMany({ where: { user: { email } } });
      const before = mailbox.inbox(email).length;

      for (let i = 0; i < 10; i++) resets.requestLink(email);
      await resets.whenIdle();

      expect(mailbox.inbox(email).length - before).toBe(1);
      expect(await prisma.passwordResetToken.count({ where: { user: { email } } })).toBe(1);
    }
  });

  it('güvenlik: aynı IP\'den 15 dakikada en fazla 10 Şifremi Unuttum isteği', async () => {
    // Ayrı uygulama: sayaç sıfırdan başlar. Adresler kayıtlı değil: e-posta gönderilmez.
    const fresh = await createApp();
    try {
      const statuses: number[] = [];
      for (let i = 0; i <= FORGOT_THROTTLE.limit; i++) {
        const res = await request(fresh.getHttpServer())
          .post('/api/v1/auth/forgot-password')
          .set('X-Forwarded-For', '10.9.9.9')
          .send({ email: testEmail(`sinir-${i}`) });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, FORGOT_THROTTLE.limit).every((s) => s === 204)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await fresh.get(PasswordResetService).whenIdle();
      await fresh.close();
    }
  });

  // ── Oturum açma ile şifre yenileme arasında yarış ──────────────────────────
  it('şifre yenileme ile aynı anda eski şifreyle giriş: yenilemeden sonra eski şifreyle açılmış oturum kalmaz', async () => {
    const name = 'giris-yarisi';
    const oldHash = await passwordHashOf(name);
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email: testEmail(name) } });
    for (let round = 0; round < 4; round++) {
      const token = round === 0 ? await requestLink(name) : await requestLinkAfterCooldown(name);
      const [signIn, renewed] = await Promise.all([login(testEmail(name), OLD_PASSWORD), reset(token)]);
      expect(renewed.status).toBe(204);
      // Giriş ya yenilemeden önce bitti (oturumu yenileme sildi) ya da sonra geldi (401): her iki hâlde açık oturum yok
      expect([200, 401]).toContain(signIn.status);
      expect(await prisma.session.count({ where: { userId: id } })).toBe(0);
      if (signIn.status === 200) await http().get('/api/v1/auth/me').set('Cookie', `sid=${sidFrom(signIn)}`).expect(401);
      // Sonraki tur için eski şifreye dön
      await prisma.user.update({ where: { id }, data: { passwordHash: oldHash } });
    }
  });

  it("oturum açılırken hesap ve şifre aynı transaction'da yeniden denetlenir (şifre değişti / askıya alındı → oturum yok)", async () => {
    const auth = app.get(AuthService);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: testEmail('oturum-denetimi') } });
    // Doğrulanan şifre artık hesabın şifresi değil (bu arada yenilendi): oturum açılmaz
    expect(await auth.openSession(user.id, {}, await hashPassword('Baska1234'))).toBeNull();
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    // Aynı şifre ve etkin hesap: açılır
    expect(await auth.openSession(user.id, {}, user.passwordHash)).not.toBeNull();
    // Askıya alınmış hesap: doğru şifreyle de açılmaz
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    expect(await auth.openSession(user.id, {}, user.passwordHash)).toBeNull();
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(1);
  });

  /** Hesap başına 60 saniye sınırını beklememek için önceki bağlantıyı 2 dakika öncesine çeker. */
  async function requestLinkAfterCooldown(name: string): Promise<string> {
    await prisma.passwordResetToken.updateMany({
      where: { user: { email: testEmail(name) } },
      data: { createdAt: new Date(Date.now() - 120_000) },
    });
    return requestLink(name);
  }
});
