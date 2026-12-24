/**
 * Bütün uçlar birlikte (karar #106):
 *   - Oturumsuz erişilebilen uçların listesi sabittir. Yeni bir uç yanlışlıkla herkese açılırsa (ya da kapanırsa) bu test kırılır;
 *     bilerek açılıyorsa liste güncellenir.
 *   - Her yanıtta güvenlik başlıkları vardır; saklanabilen yanıtlar da sabit listedir, gerisi "hiç saklama"dır.
 * Uçlar sunucunun gerçek yol tablosundan okunur ve hepsine oturumsuz istek atılır.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Application, NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp, securityHeaders } from '../src/app.setup.js';
import { SESSION_COOKIE, hashToken, newToken } from '../src/auth/session.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

loadEnv();

const PUBLIC = [
  'POST /auth/email-change/confirm',
  'POST /auth/forgot-password',
  'POST /auth/login',
  'POST /auth/logout',
  'POST /auth/register',
  'POST /auth/reopen',
  'POST /auth/reset-password',
  'POST /auth/reset-password/check',
  'POST /auth/verification/check',
  'POST /auth/verification/confirm',
  'POST /auth/verification/resend',
  'POST /cart/preview',
  'GET /categories',
  'GET /health',
  'GET /listing-photos/:photoId/:size',
  'GET /listings',
  'GET /listings/:no',
  'GET /listings/:no/questions',
  'GET /listings/:no/reviews',
  'GET /listings/home',
  'GET /review-photos/:photoId/:size',
  'GET /sellers/:handle',
  'GET /sellers/:handle/reviews',
];

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
}

describe('Uçların güvenliği (e2e, karar #106)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let routes: { method: 'get' | 'post' | 'put' | 'patch' | 'delete'; path: string }[];
  const email = `e2e-uc-${randomUUID().slice(0, 8)}@sepotto.test`;
  let cookie = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    const { stack } = (app.getHttpAdapter().getInstance() as Application).router as unknown as { stack: Layer[] };
    routes = stack.flatMap(({ route }) =>
      route ? Object.keys(route.methods).map((method) => ({ method: method as (typeof routes)[number]['method'], path: route.path })) : [],
    );
    const user = await prisma.user.create({
      data: { email, passwordHash: 'x', firstName: 'Test', lastName: 'Uç', status: 'ACTIVE' },
      select: { id: true },
    });
    const token = newToken();
    await prisma.session.create({ data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 600_000) } });
    cookie = `${SESSION_COOKIE}=${token}`;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  /** ":id" gibi parçalara biçimi doğru, var olmayan bir kimlik konur */
  const call = (r: (typeof routes)[number]) => http()[r.method](r.path.replace(/:\w+/g, '019b0000-0000-7000-8000-000000000000'));

  it('oturumsuz yalnız listedeki uçlar yanıt verir; öteki her uç 401 döner', async () => {
    expect(routes.length).toBeGreaterThan(100);
    const open: string[] = [];
    for (const r of routes) {
      const res = await call(r);
      expect(res.status, `${r.method} ${r.path}`).toBeLessThan(500);
      if (res.status !== 401) open.push(`${r.method.toUpperCase()} ${r.path.replace('/api/v1', '')}`);
    }
    const byPath = (a: string, b: string) => a.localeCompare(b);
    expect(open.sort(byPath)).toEqual([...PUBLIC].sort(byPath));
  }, 60_000);

  it('her yanıtta başlıklar var; sunucunun adı yok; oturumlu yanıtlar hiçbir yerde saklanmaz', async () => {
    const cacheable: string[] = [];
    for (const r of routes.filter((x) => x.method === 'get')) {
      const res = await call(r).set('Cookie', cookie);
      const at = `GET ${r.path}`;
      expect(res.headers, at).toMatchObject({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
      expect(res.headers['content-security-policy'], at).toMatch(/default-src 'none'.*frame-ancestors 'none'/);
      expect(res.headers, at).not.toHaveProperty('x-powered-by');
      if (!res.headers['cache-control']?.includes('no-store')) cacheable.push(r.path.replace('/api/v1', ''));
    }
    // Tarayıcıda durabilir ama her seferinde sunucuya sorulur (no-cache); kişisel veri taşımaz
    expect(cacheable.sort()).toEqual([
      '/categories',
      '/listings',
      '/listings/:no',
      '/listings/:no/questions',
      '/listings/:no/reviews',
      '/listings/home',
      '/sellers/:handle',
      '/sellers/:handle/reviews',
    ]);
    const own = await http().get('/api/v1/auth/me').set('Cookie', cookie).expect(200);
    expect(own.headers['cache-control']).toBe('private, no-store');
  }, 60_000);

  it('HTTPS zorunluluğu yalnız site HTTPS ile yayındaysa söylenir (yerelde tarayıcı kilitlenmesin)', () => {
    const headersFor = (webUrl?: string) => {
      let sent: Record<string, string> = {};
      const next: NextFunction = () => {};
      securityHeaders(webUrl)({} as Request, { set: (h: Record<string, string>) => (sent = h) } as unknown as Response, next);
      return sent;
    };
    expect(headersFor('https://ornek.com')['Strict-Transport-Security']).toBe('max-age=31536000');
    expect(headersFor('http://localhost:5173')).not.toHaveProperty('Strict-Transport-Security');
    expect(headersFor()).not.toHaveProperty('Strict-Transport-Security');
  });
});
