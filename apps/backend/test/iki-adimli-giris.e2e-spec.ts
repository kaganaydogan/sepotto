/**
 * Karar #110 · Ekip hesaplarında iki adımlı giriş:
 *   - Kod girilmemiş (yarım) oturum hiçbir uçta iş yapamaz: bütün uçlar taranır. Herkese açık uçta misafirdir.
 *   - Kurulum e-posta kodu ister; kurulum uçları kod bekleyen oturuma kapalıdır.
 *   - Kodlar bir kez geçer, yanlışlar kilitler; yarışta da sınır aşılmaz.
 *   - Sıfırlama yalnız Sistem Yöneticisinindir; şifre yenileme ikinci adımı kaldırmaz.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Application } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { stepAt, totp, unseal } from '../src/auth/two-factor/crypto.js';
import { workSettled } from '../src/common/background-jobs.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';
import { Mailer } from '../src/mail/mailer.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-iki-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const REASON = 'Telefonunu kaybetti';
const T2 = '/auth/two-factor';
const HOUR = 3_600_000;

/** Yarım oturuma açık uçlar (`@HalfSession`). Yeni uç bilerek açılıyorsa buraya da yazılır. */
const OPEN_FOR = {
  code: ['GET /auth/me', 'POST /auth/two-factor/verify'],
  setup: [
    'GET /auth/me',
    'POST /auth/two-factor/setup/check-email',
    'POST /auth/two-factor/setup/email',
    'POST /auth/two-factor/setup/finish',
    'POST /my/account/confirm-password',
  ],
};

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
}
type Person = { id: string; email: string; cookie: string };

describe('İki adımlı giriş (e2e, karar #110)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let passwordHash: string;
  const mailbox = new TestMailbox();
  const previous = { TRUST_PROXY: process.env.TRUST_PROXY, REQUIRE_TWO_FACTOR: process.env.REQUIRE_TWO_FACTOR };

  beforeAll(async () => {
    process.env.ALLOWED_EMAIL_DOMAINS = '';
    process.env.REQUIRE_TWO_FACTOR = '1';
    // Her istek ayrı bir istemciden gelmiş gibi: kişi başına kilit, IP başına sınırdan ayrı görülsün
    process.env.TRUST_PROXY = '1';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailbox).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    passwordHash = await hashPassword(PASSWORD);
  });

  afterAll(async () => {
    await workSettled(5_000);
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-iki-${runId}-` } } });
    await app.close();
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  let ip = 0;
  const send = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, cookie = '', body?: object) => {
    const r = request(app.getHttpServer())[method](path.startsWith('/api') ? path : `/api/v1${path}`)
      .set('X-Forwarded-For', `10.8.${Math.floor(++ip / 250)}.${ip % 250}`)
      .set('Cookie', cookie ? `${SESSION_COOKIE}=${cookie}` : '');
    return body ? r.send(body) : r;
  };
  const post = (path: string, who: { cookie: string }, body: object = {}) => send('post', path, who.cookie, body);
  const cookieOf = (res: request.Response) =>
    ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0]!.split('=')[1];
  const code = (res: request.Response) => (res.body as { code?: string }).code;

  let n = 0;
  const create = async (role: 'ADMIN' | 'MODERATOR' | 'MEMBER'): Promise<Person> => {
    const email = testEmail(`${role.toLowerCase()}${++n}`);
    const staffRole = role === 'MODERATOR' ? await prisma.staffRole.findFirstOrThrow({ where: { builtIn: true }, select: { id: true } }) : null;
    const { id } = await prisma.user.create({
      data: { email, passwordHash, firstName: 'Test', lastName: `İki${n}`, status: 'ACTIVE', role, emailVerifiedAt: new Date(), staffRoleId: staffRole?.id },
      select: { id: true },
    });
    return { id, email, cookie: '' };
  };
  const login = async (p: Person) => {
    const res = await send('post', '/auth/login', '', { email: p.email, password: PASSWORD }).expect(200);
    p.cookie = cookieOf(res)!;
    return res;
  };
  const emailCode = async (p: Person) => {
    await workSettled(5_000);
    const mail = mailbox.inbox(p.email).filter((m) => m.subject === 'İki adımlı giriş kurulum kodunuz').at(-1);
    return mail!.text.match(/^\d{6}$/m)![0];
  };
  const secretOf = async (p: Person) => unseal((await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } })).secret!, p.id);
  /** Uygulamanın gösterdiği kod; testte beklememek için son kullanılan adım unutturulur */
  const appCode = async (p: Person) => {
    await prisma.twoFactor.update({ where: { userId: p.id }, data: { lastStep: 0 } });
    return totp(await secretOf(p), stepAt(new Date()));
  };
  /** Hiçbir geçerli adımın kodu olmayan bir kod */
  const wrongCode = async (p: Person) => {
    const secret = await secretOf(p);
    const now = stepAt(new Date());
    const near = [-2, -1, 0, 1, 2].map((d) => totp(secret, now + d));
    return ['000000', '111111', '222222', '333333', '444444', '555555'].find((c) => !near.includes(c))!;
  };
  /** Kurulumu sonuna kadar yapar */
  const setup = async (p: Person): Promise<string[]> => {
    await post(`${T2}/setup/email`, p).expect(200);
    const { secret } = (await post(`${T2}/setup/check-email`, p, { code: await emailCode(p) }).expect(200)).body as { secret: string };
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    const row = await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } });
    const res = await post(`${T2}/setup/finish`, p, { code: totp(unseal(row.pendingSecret!, p.id), stepAt(new Date())) }).expect(200);
    p.cookie = cookieOf(res)!;
    return (res.body as { codes: string[] }).codes;
  };
  const guarded = async (role: 'ADMIN' | 'MODERATOR' = 'ADMIN') => {
    const p = await create(role);
    await login(p);
    const codes = await setup(p);
    return { p, codes };
  };

  describe('yarım oturum', () => {
    const sweep = async (p: Person, stage: 'code' | 'setup') => {
      const { stack } = (app.getHttpAdapter().getInstance() as Application).router as unknown as { stack: Layer[] };
      const routes = stack.flatMap(({ route }) =>
        route ? Object.keys(route.methods).map((m) => ({ method: m as 'get' | 'post' | 'put' | 'patch' | 'delete', path: route.path })) : [],
      );
      expect(routes.length).toBeGreaterThan(100);
      const open: string[] = [];
      for (const r of routes) {
        const name = `${r.method.toUpperCase()} ${r.path.replace('/api/v1', '')}`;
        const path = r.path.replace(/:\w+/g, '019b0000-0000-7000-8000-000000000000');
        // Herkese açık uç oturumsuz da 401 vermez; onların yarım oturuma ayrıca bir şey göstermediği aşağıda
        if ((await send(r.method, path)).status !== 401) continue;
        const res = await send(r.method, path, p.cookie);
        const blocked = res.status === 403 && code(res) === (stage === 'code' ? 'TWO_FACTOR_PENDING' : 'TWO_FACTOR_SETUP');
        if (!blocked) open.push(name);
      }
      expect(open.sort()).toEqual([...OPEN_FOR[stage]].sort());
    };

    it('kod bekleyen oturum: yalnız kod girebilir, öteki her uç kapalı', async () => {
      const { p } = await guarded();
      const res = await login(p);
      expect(res.body).toMatchObject({ role: 'ADMIN', twoFactor: 'code', permissions: [], staffRole: null });
      await sweep(p, 'code');
    }, 60_000);

    it('kurulum bekleyen oturum: yalnız kurabilir, öteki her uç kapalı', async () => {
      const p = await create('MODERATOR');
      const res = await login(p);
      expect(res.body).toMatchObject({ role: 'MODERATOR', twoFactor: 'setup', permissions: [], staffRole: null });
      expect((await send('get', '/auth/me', p.cookie).expect(200)).body).toMatchObject({ twoFactor: 'setup', permissions: [] });
      await sweep(p, 'setup');
    }, 60_000);

    it('herkese açık uçta misafirdir: kendi taslağının fotoğrafını göremez; kod girince görür', async () => {
      const { p } = await guarded();
      const key = `listings/e2e-iki-${runId}.webp`;
      const file = app.get(PhotoStorage).absolute(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, 'foto');
      const draft = await prisma.listing.create({
        data: { ownerId: p.id, title: `Taslak ${runId}`, photos: { create: { storageKey: key, thumbKey: key, width: 1, height: 1 } } },
        select: { id: true, photos: { select: { id: true } } },
      });
      try {
        const photo = `/listing-photos/${draft.photos[0]!.id}/sm`;
        await login(p);
        await send('get', photo, p.cookie).expect(404);
        p.cookie = cookieOf(await post(`${T2}/verify`, p, { code: await appCode(p) }).expect(200))!;
        await send('get', photo, p.cookie).expect(200);
      } finally {
        await prisma.listing.delete({ where: { id: draft.id } });
        await rm(file);
      }
    });

    it('yarım oturum 30 dakika yaşar; kod girilince olağan süreye uzar ve çerez yenilenir', async () => {
      const { p } = await guarded();
      await login(p);
      const before = p.cookie;
      const row = await prisma.session.findFirstOrThrow({ where: { userId: p.id, twoFactorAt: null } });
      expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60_000);
      const res = await post(`${T2}/verify`, p, { code: await appCode(p) }).expect(200);
      expect(res.body).toMatchObject({ twoFactor: 'on' });
      expect(res.body.permissions.length).toBeGreaterThan(0);
      const after = await prisma.session.findUniqueOrThrow({ where: { id: row.id } });
      expect(after.expiresAt.getTime() - Date.now()).toBeGreaterThan(24 * HOUR);
      expect(cookieOf(res)).not.toBe(before);
      await send('get', '/auth/me', before).expect(401);
    });

    it('üye etkilenmez; kurulum uçları ona kapalıdır', async () => {
      const p = await create('MEMBER');
      expect((await login(p)).body).toMatchObject({ twoFactor: 'none' });
      await send('get', '/my/listings', p.cookie).expect(200);
      expect((await send('get', '/my/account/security', p.cookie).expect(200)).body.twoFactor).toBeNull();
      for (const path of ['setup/email', 'setup/check-email', 'setup/finish', 'verify']) {
        await post(`${T2}/${path}`, p, path === 'setup/email' ? {} : { code: '123456' }).expect(403);
      }
      await post(`${T2}/backup-codes`, p).expect(409);
    });
  });

  describe('kurulum', () => {
    it('e-posta kodu olmadan anahtar verilmez; 5 yanlışta kod ölür; dakikada bir e-posta gider', async () => {
      const p = await create('ADMIN');
      await login(p);
      expect(code(await post(`${T2}/setup/check-email`, p, { code: '123456' }).expect(400))).toBe('CODE_EXPIRED');
      expect(code(await post(`${T2}/setup/finish`, p, { code: '123456' }).expect(400))).toBe('CODE_EXPIRED');
      await post(`${T2}/setup/email`, p).expect(200);
      const again = await post(`${T2}/setup/email`, p).expect(200);
      expect(again.body.resendIn).toBeLessThanOrEqual(60);
      const right = await emailCode(p);
      expect(mailbox.inbox(p.email).filter((m) => /kurulum/.test(m.subject))).toHaveLength(1);
      expect(mailbox.inbox(p.email).some((m) => m.subject.includes(right))).toBe(false);
      const wrong = right === '000000' ? '111111' : '000000';
      for (let i = 0; i < 4; i++) expect(code(await post(`${T2}/setup/check-email`, p, { code: wrong }).expect(400))).toBe('WRONG_CODE');
      expect(code(await post(`${T2}/setup/check-email`, p, { code: wrong }).expect(400))).toBe('CODE_EXPIRED');
      expect(code(await post(`${T2}/setup/check-email`, p, { code: right }).expect(400))).toBe('CODE_EXPIRED');
      expect((await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } })).pendingSecret).toBeNull();
    });

    it('saatte en çok 5 kod e-postası gider', async () => {
      const p = await create('ADMIN');
      await login(p);
      for (let i = 0; i < 5; i++) {
        await post(`${T2}/setup/email`, p).expect(200);
        await prisma.twoFactor.update({ where: { userId: p.id }, data: { emailSentAt: new Date(Date.now() - 61_000) } });
      }
      expect(code(await post(`${T2}/setup/email`, p).expect(429))).toBe('TOO_MANY_CODES');
    });

    it('kurulumu başka oturum bitiremez; süresi geçen kod geçmez', async () => {
      const p = await create('ADMIN');
      await login(p);
      await post(`${T2}/setup/email`, p).expect(200);
      const right = await emailCode(p);
      const other = { ...p };
      await login(other);
      expect(code(await post(`${T2}/setup/check-email`, other, { code: right }).expect(400))).toBe('CODE_EXPIRED');
      await prisma.twoFactor.update({ where: { userId: p.id }, data: { emailCodeUntil: new Date(Date.now() - 1000) } });
      expect(code(await post(`${T2}/setup/check-email`, p, { code: right }).expect(400))).toBe('CODE_EXPIRED');
    });

    it('biten kurulum: yetkiler açılır, öteki oturumlar kapanır, sırlar düz saklanmaz, e-posta gider', async () => {
      const p = await create('MODERATOR');
      const other = { ...p };
      await login(other);
      await login(p);
      const codes = await setup(p);
      expect(new Set(codes).size).toBe(10);
      expect((await send('get', '/auth/me', p.cookie).expect(200)).body).toMatchObject({ twoFactor: 'on' });
      await send('get', '/auth/me', other.cookie).expect(401);
      const row = await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id }, include: { user: { include: { backupCodes: true } } } });
      expect(row).toMatchObject({ pendingSecret: null, emailCodeHash: null, setupSessionId: null });
      const stored = JSON.stringify(row);
      for (const c of codes) expect(stored).not.toContain(c.replace('-', ''));
      await workSettled(5_000);
      expect(mailbox.inbox(p.email).some((m) => m.subject === 'İki adımlı giriş kuruldu')).toBe(true);
      // Yanıtlarda anahtar ve özet yok
      const seen = JSON.stringify([(await send('get', '/my/account/security', p.cookie)).body, (await send('get', '/my/account/export', p.cookie)).body]);
      expect(seen).not.toMatch(/secret|codeHash|v1\./);
    });

    it('kod bekleyen oturum kendi telefonunu kaydedemez (şifreyi çalan kişi)', async () => {
      const { p } = await guarded();
      await login(p);
      for (const path of ['setup/email', 'setup/check-email', 'setup/finish', 'backup-codes']) {
        expect(code(await post(`${T2}/${path}`, p, { code: '123456' }).expect(403))).toBe('TWO_FACTOR_PENDING');
      }
    });

    it('telefon değiştirmek ve yedek kod yenilemek yeni girilmiş kod ve şifre ister', async () => {
      const { p, codes } = await guarded();
      const old = await secretOf(p);
      expect(code(await post(`${T2}/setup/email`, p).expect(403))).toBe('REAUTH_REQUIRED');
      expect(code(await post(`${T2}/backup-codes`, p).expect(403))).toBe('REAUTH_REQUIRED');
      await post('/my/account/confirm-password', p, { password: PASSWORD }).expect(200);
      await prisma.session.updateMany({ where: { userId: p.id }, data: { twoFactorAt: new Date(Date.now() - 16 * 60_000) } });
      expect(code(await post(`${T2}/setup/email`, p).expect(403))).toBe('TWO_FACTOR_REQUIRED');
      expect(code(await post(`${T2}/backup-codes`, p).expect(403))).toBe('TWO_FACTOR_REQUIRED');
      await post(`${T2}/verify`, p, { code: await appCode(p) }).expect(200);
      const renewed = (await post(`${T2}/backup-codes`, p).expect(200)).body as { codes: string[] };
      expect(renewed.codes.some((c) => codes.includes(c))).toBe(false);
      await prisma.twoFactor.update({ where: { userId: p.id }, data: { emailSentAt: null } });
      await setup(p);
      expect((await secretOf(p)).equals(old)).toBe(false);
      await login(p);
      expect(code(await post(`${T2}/verify`, p, { backupCode: renewed.codes[0] }).expect(400))).toBe('WRONG_CODE');
    });
  });

  describe('kodlar ve kilit', () => {
    it('aynı kod ikinci kez geçmez; aynı anda gelen iki istekten yalnız biri geçer', async () => {
      const { p } = await guarded();
      const [a, b] = [{ ...p }, { ...p }];
      await login(a);
      await login(b);
      const c = await appCode(p);
      const results = await Promise.all([post(`${T2}/verify`, a, { code: c }), post(`${T2}/verify`, b, { code: c })]);
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 400]);
      await login(a);
      const again = await post(`${T2}/verify`, a, { code: c }).expect(400);
      expect(again.body.message).toMatch(/az önce kullanıldı/);
    });

    it('yedek kod: yazımı esnek, bir kez geçer, e-postayla bildirilir', async () => {
      const { p, codes } = await guarded();
      const [a, b] = [{ ...p }, { ...p }];
      await login(a);
      await login(b);
      const typed = ` ${codes[0]!.toLowerCase().replace('-', ' ')} `;
      const results = await Promise.all([post(`${T2}/verify`, a, { backupCode: typed }), post(`${T2}/verify`, b, { backupCode: typed })]);
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 400]);
      await workSettled(5_000);
      const mail = mailbox.inbox(p.email).filter((m) => m.subject === 'Yedek kodla giriş yapıldı');
      expect(mail).toHaveLength(1);
      expect(mail[0]!.text).toContain('Kalan yedek kod: 9');
    });

    it('5 yanlışta kilitlenir: doğru kod ve yedek kod da geçmez; aynı anda gelen denemeler sınırı aşmaz', async () => {
      const { p, codes } = await guarded();
      await login(p);
      const wrong = await wrongCode(p);
      const results = await Promise.all(Array.from({ length: 12 }, () => post(`${T2}/verify`, p, { code: wrong })));
      expect(results.filter((r) => r.status === 400)).toHaveLength(4);
      expect(results.filter((r) => code(r) === 'TWO_FACTOR_LOCKED')).toHaveLength(8);
      expect((await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } })).failures).toBe(5);
      await post(`${T2}/verify`, p, { code: await appCode(p) }).expect(429);
      await post(`${T2}/verify`, p, { backupCode: codes[0] }).expect(429);
      await workSettled(5_000);
      expect(mailbox.inbox(p.email).filter((m) => /yanlış doğrulama/.test(m.subject))).toHaveLength(1);
      // Yeniden giriş yapmak kilidi kaldırmaz
      await login(p);
      await post(`${T2}/verify`, p, { code: await appCode(p) }).expect(429);
    });

    it('arada doğru kod girilse de günün üçüncü kilidi 24 saattir; kilide varmayan denemeler sahibine bildirilir', async () => {
      const { p } = await guarded();
      await login(p);
      const wrong = await wrongCode(p);
      const fail = async (times: number) => {
        for (let i = 0; i < times; i++) await post(`${T2}/verify`, p, { code: wrong });
      };
      const minutes = async () => {
        const { lockedUntil } = await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } });
        return Math.round((lockedUntil!.getTime() - Date.now()) / 60_000);
      };
      const ownerSignsIn = async () => {
        await prisma.twoFactor.update({ where: { userId: p.id }, data: { lockedUntil: null } });
        await post(`${T2}/verify`, p, { code: await appCode(p) })
          .expect(200)
          .then((res) => (p.cookie = cookieOf(res) ?? p.cookie));
      };
      const warnings = async () => {
        await workSettled(5_000);
        return mailbox.inbox(p.email).filter((m) => m.subject === 'Girişinizden önce yanlış kodlar denendi').length;
      };
      await fail(2);
      await ownerSignsIn();
      expect(await warnings()).toBe(0);
      await fail(3);
      await ownerSignsIn();
      expect(await warnings()).toBe(1);
      for (const expected of [15, 15, 24 * 60]) {
        await fail(5);
        expect(await minutes()).toBe(expected);
        await ownerSignsIn();
      }
    });

    it('şifre yenileme kilidi günde bir kez kaldırır; iki adımlı giriş ve yedek kodlar yerinde kalır', async () => {
      const { p } = await guarded();
      const lock = () => prisma.twoFactor.update({ where: { userId: p.id }, data: { failures: 15, lockedUntil: new Date(Date.now() + 24 * HOUR) } });
      const reset = async () => {
        await prisma.passwordResetToken.deleteMany({ where: { userId: p.id } });
        await send('post', '/auth/forgot-password', '', { email: p.email }).expect(204);
        await workSettled(5_000);
        const token = mailbox.lastResetToken(p.email);
        await send('post', '/auth/reset-password', '', { token, password: PASSWORD, passwordConfirm: PASSWORD }).expect(204);
      };
      await lock();
      await reset();
      expect(await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } })).toMatchObject({ failures: 0, lockedUntil: null });
      expect((await login(p)).body.twoFactor).toBe('code');
      expect(await prisma.twoFactorBackupCode.count({ where: { userId: p.id, usedAt: null } })).toBe(10);
      await lock();
      await reset();
      expect((await prisma.twoFactor.findUniqueOrThrow({ where: { userId: p.id } })).lockedUntil).not.toBeNull();
    });

    it('12 saat sonra yönetim uçları kod ister, üyelik uçları sürer; kod girilince panel açılır', async () => {
      const { p } = await guarded();
      await prisma.session.updateMany({ where: { userId: p.id }, data: { twoFactorAt: new Date(Date.now() - 12 * HOUR - 1000) } });
      for (const path of ['/admin/users', '/admin/roles', '/admin/inbox']) {
        expect(code(await send('get', path, p.cookie).expect(403)), path).toBe('TWO_FACTOR_REQUIRED');
      }
      await send('get', '/my/listings', p.cookie).expect(200);
      expect((await send('get', '/auth/me', p.cookie).expect(200)).body.permissions.length).toBeGreaterThan(0);
      const res = await post(`${T2}/verify`, p, { code: await appCode(p) }).expect(200);
      expect(cookieOf(res)).toBeUndefined();
      await send('get', '/admin/users', p.cookie).expect(200);
    });
  });

  describe('sıfırlama ve rol', () => {
    it('yalnız Sistem Yöneticisi, şifresini doğrulayıp gerekçeyle sıfırlar; kendine yapamaz', async () => {
      const { p: admin } = await guarded();
      const { p: target } = await guarded('MODERATOR');
      const { p: mod } = await guarded('MODERATOR');
      const path = `/admin/users/${target.id}/two-factor/reset`;
      await post(path, mod, { reason: REASON }).expect(403);
      expect(code(await post(path, admin, { reason: REASON }).expect(403))).toBe('REAUTH_REQUIRED');
      await post('/my/account/confirm-password', admin, { password: PASSWORD }).expect(200);
      await post(path, admin, {}).expect(400);
      await post(`/admin/users/${admin.id}/two-factor/reset`, admin, { reason: REASON }).expect(403);
      const res = await post(path, admin, { reason: REASON }).expect(200);
      expect(res.body.twoFactor).toEqual({ enabledAt: null, backupCodesLeft: 0 });
      await send('get', '/auth/me', target.cookie).expect(401);
      expect(await prisma.twoFactorBackupCode.count({ where: { userId: target.id } })).toBe(0);
      const log = await prisma.auditLog.findFirstOrThrow({ where: { targetId: target.id, action: 'user.two-factor-reset' } });
      expect(log).toMatchObject({ actorId: admin.id, reason: REASON });
      await workSettled(5_000);
      expect(mailbox.inbox(target.email).some((m) => m.subject === 'İki adımlı girişiniz sıfırlandı')).toBe(true);
      await post(path, admin, { reason: REASON }).expect(409);
      expect((await login(target)).body.twoFactor).toBe('setup');
    });

    it('kimin kurduğunu yalnız Sistem Yöneticisi görür; süzgeç kurmamışları getirir', async () => {
      const { p: admin } = await guarded();
      const { p: mod } = await guarded('MODERATOR');
      const bare = await create('MODERATOR');
      const q = encodeURIComponent(`e2e-iki-${runId}`);
      const list = (await send('get', `/admin/users?staff=1&noTwoFactor=1&q=${q}`, admin.cookie).expect(200)).body as {
        items: { id: string; twoFactor: boolean }[];
        total: number;
        staffWithoutTwoFactor: number;
      };
      expect(list.items.map((i) => i.id)).toContain(bare.id);
      expect(list.items.map((i) => i.id)).not.toContain(mod.id);
      expect(list.items.every((i) => i.twoFactor === false)).toBe(true);
      expect(list.total).toBe(list.staffWithoutTwoFactor);
      const seen = await send('get', `/admin/users?staff=1&q=${q}`, mod.cookie);
      if (seen.status === 200) {
        expect(seen.body.staffWithoutTwoFactor).toBeNull();
        expect((seen.body.items as { twoFactor: unknown }[]).every((i) => i.twoFactor === null)).toBe(true);
      } else expect(seen.status).toBe(403);
      await send('get', '/admin/users?staff=1&noTwoFactor=1', mod.cookie).expect(403);
    });

    it('yetki verilen üyenin açık oturumu yarım kalır, bekleyen e-posta değişikliği düşer; ekipten çıkınca kayıt silinir', async () => {
      const { p: admin } = await guarded();
      await post('/my/account/confirm-password', admin, { password: PASSWORD }).expect(200);
      const p = await create('MEMBER');
      await login(p);
      await prisma.emailChangeToken.create({
        data: { userId: p.id, newEmail: testEmail('yeni'), tokenHash: randomUUID(), expiresAt: new Date(Date.now() + HOUR) },
      });
      await post(`/admin/users/${p.id}/role`, admin, { role: 'MODERATOR', reason: REASON }).expect(200);
      expect(await prisma.emailChangeToken.count({ where: { userId: p.id, usedAt: null } })).toBe(0);
      expect(code(await send('get', '/my/listings', p.cookie).expect(403))).toBe('TWO_FACTOR_SETUP');
      const open = await prisma.session.findFirstOrThrow({ where: { userId: p.id } });
      expect(open.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60_000);
      await login(p);
      await setup(p);
      await post(`/admin/users/${p.id}/role`, admin, { role: 'MEMBER', reason: REASON }).expect(200);
      expect(await prisma.twoFactor.count({ where: { userId: p.id } })).toBe(0);
      expect(await prisma.twoFactorBackupCode.count({ where: { userId: p.id } })).toBe(0);
      await send('get', '/my/listings', p.cookie).expect(200);
    });

    it('yerelde kurulum zorunlu değildir; kuran hesaptan yine istenir', async () => {
      process.env.REQUIRE_TWO_FACTOR = '';
      try {
        const p = await create('ADMIN');
        expect((await login(p)).body).toMatchObject({ twoFactor: 'none' });
        await send('get', '/admin/users', p.cookie).expect(200);
        await setup(p);
        expect((await login(p)).body).toMatchObject({ twoFactor: 'code', permissions: [] });
      } finally {
        process.env.REQUIRE_TWO_FACTOR = '1';
      }
    });
  });
});
