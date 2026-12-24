/**
 * Yönetim › Kullanıcılar — temel akış + güvenlik kontrolleri.
 * Gerçek veritabanını kullanır; kendi kullanıcılarını oluşturur, sonunda onları ve işlem kayıtlarını siler.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const API = '/api/v1/admin/users';

type Role = 'MEMBER' | 'MODERATOR' | 'ADMIN';
type Status = 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED';

/** `Set-Cookie` başlığından sid değerini çıkarır. */
function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

describe('Yönetim › Kullanıcılar (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  /** ad → kullanıcı kimliği */
  const ids: Record<string, string> = {};
  /** ad → oturum cookie'si */
  const sid: Record<string, string> = {};

  const accounts: [name: string, role: Role, status: Status, firstName?: string, lastName?: string][] = [
    ['yonetici', 'ADMIN', 'ACTIVE'],
    ['yonetici2', 'ADMIN', 'ACTIVE'],
    ['moderator', 'MODERATOR', 'ACTIVE'],
    ['uye', 'MEMBER', 'ACTIVE'],
    ['bekleyen1', 'MEMBER', 'PENDING', 'Şükrü', 'İnce'],
    ['bekleyen2', 'MEMBER', 'PENDING'],
    ['bekleyen3', 'MEMBER', 'PENDING'],
    ['bekleyen4', 'MEMBER', 'PENDING'],
    ['aktif', 'MEMBER', 'ACTIVE'],
    ['aktif2', 'MEMBER', 'ACTIVE'],
    ['askida', 'MEMBER', 'SUSPENDED'],
    ['oturumlu', 'MEMBER', 'ACTIVE'],
  ];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);

    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, role, status, firstName = 'Test', lastName = name] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName, lastName, role, status },
        select: { id: true },
      });
      ids[name] = u.id;
    }
    for (const name of ['yonetici', 'moderator', 'uye', 'aktif']) {
      sid[name] = sidFrom(await login(name).expect(200));
    }
    // Karar #93: askıya alma şifre doğrulaması ister; doğrulanmamış oturum 403 REAUTH_REQUIRED alır
    const fresh = sidFrom(await login('yonetici').expect(200));
    const blocked = await http().post(`${API}/${ids.aktif}/suspend`).set('Cookie', `sid=${fresh}`).send({ reason: 'Kurallara aykırı ilan' }).expect(403);
    expect(blocked.body.code).toBe('REAUTH_REQUIRED');
    await http().post('/api/v1/my/account/confirm-password').set('Cookie', `sid=${sid.yonetici}`).send({ password: PASSWORD }).expect(200);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { targetId: { in: Object.values(ids) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: `e2e-${runId}-` } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const login = (name: string) => http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD });
  const as = (who: string) => ({
    get: (path: string) => http().get(`${API}${path}`).set('Cookie', `sid=${sid[who]}`),
    post: (path: string, body?: object) =>
      http()
        .post(`${API}${path}`)
        .set('Cookie', `sid=${sid[who]}`)
        .send(body ?? {}),
  });
  const statusOf = async (name: string) =>
    (await prisma.user.findUniqueOrThrow({ where: { id: ids[name] }, select: { status: true } })).status;
  const auditOf = (name: string) =>
    prisma.auditLog.findMany({ where: { targetId: ids[name] }, orderBy: { createdAt: 'asc' } });

  // ───────────────────────── Kontrol listesi ─────────────────────────

  it('1. bekleyen hesabı bul, detayını aç, onayla → hesap giriş yapabilir', async () => {
    // Onay öncesi giriş: "onay bekliyor"
    expect((await login('bekleyen1').expect(403)).body.code).toBe('ACCOUNT_PENDING');

    // Listede bul: Türkçe büyük/küçük harf ve iki kelimeyle arama ("ŞÜKRÜ ince" → Şükrü İnce)
    const list = await as('yonetici').get(`?status=PENDING&q=${encodeURIComponent(`ŞÜKRÜ ince ${runId}`)}`).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: ids.bekleyen1, status: 'PENDING', firstName: 'Şükrü' });
    expect(list.body).toMatchObject({ total: 1, page: 1, pageSize: 20 });
    expect(list.body.counts).toMatchObject({ PENDING: 1, ACTIVE: 0 });

    // Detay
    const detail = await as('yonetici').get(`/${ids.bekleyen1}`).expect(200);
    expect(detail.body).toMatchObject({ email: testEmail('bekleyen1'), status: 'PENDING', history: [] });

    // Onay
    const approved = await as('yonetici').post(`/${ids.bekleyen1}/approve`).expect(200);
    expect(approved.body.status).toBe('ACTIVE');
    expect(approved.body.history[0]).toMatchObject({
      action: 'user.approve',
      actor: { id: ids.yonetici, email: testEmail('yonetici') },
      fromStatus: 'PENDING',
      toStatus: 'ACTIVE',
    });

    // Artık giriş yapabilir
    await login('bekleyen1').expect(200);
  });

  it('2. başka bekleyen hesabı gerekçeyle reddet → gerekçe işlem geçmişinde görünür', async () => {
    const reason = '  Üye listesinde kaydı bulunamadı  ';
    const res = await as('yonetici').post(`/${ids.bekleyen2}/reject`, { reason }).expect(200);
    expect(res.body).toMatchObject({ status: 'REJECTED', statusReason: reason.trim() });

    // Detaydaki geçmiş
    expect(res.body.history[0]).toMatchObject({ action: 'user.reject', reason: reason.trim() });

    // Genel işlem geçmişi ekranı: kim, hangi hesaba, ne zaman, ne yaptı, gerekçe
    const history = await as('yonetici').get('/history').expect(200);
    const entry = history.body.items.find((e: { target: { id: string } }) => e.target.id === ids.bekleyen2);
    expect(entry).toMatchObject({
      action: 'user.reject',
      reason: reason.trim(),
      actor: { id: ids.yonetici, name: 'Test yonetici' },
      target: { email: testEmail('bekleyen2') },
    });
    expect(new Date(entry.createdAt).getTime()).toBeGreaterThan(Date.now() - 60_000);

    // Reddedilen hesap giriş yapamaz; gerekçe kullanıcıya gösterilmez (karar #22)
    const denied = await login('bekleyen2').expect(403);
    expect(denied.body.code).toBe('ACCOUNT_REJECTED');
    expect(JSON.stringify(denied.body)).not.toContain('listesinde kaydı');
  });

  it('3. aktif hesabı askıya al → önceden açık oturumla yapılan korumalı işlem reddedilir', async () => {
    // Oturum şu an çalışıyor
    await http().get('/api/v1/auth/me').set('Cookie', `sid=${sid.aktif}`).expect(200);

    const res = await as('yonetici').post(`/${ids.aktif}/suspend`, { reason: 'Kurallara aykırı ilan' }).expect(200);
    expect(res.body.status).toBe('SUSPENDED');

    // Aynı cookie ile korumalı istekler artık reddedilir
    const me = await http().get('/api/v1/auth/me').set('Cookie', `sid=${sid.aktif}`).expect(401);
    expect(me.body.code).toBe('UNAUTHENTICATED');
    await http().post(`${API}/${ids.uye}/approve`).set('Cookie', `sid=${sid.aktif}`).expect(401);

    // Oturum kayıtları silindi; işlem geçmişinde kaç oturum kapandığı yazıyor (oturumun kendisi değil)
    expect(await prisma.session.count({ where: { userId: ids.aktif } })).toBe(0);
    const [log] = await auditOf('aktif');
    expect(log.metadata).toMatchObject({ sessionsClosed: 1, fromStatus: 'ACTIVE', toStatus: 'SUSPENDED' });

    // Yeniden giriş de yapamaz
    expect((await login('aktif').expect(403)).body.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('4. üye hesabıyla onay ve askı istekleri → reddedilir, durumlar değişmez', async () => {
    const approve = await as('uye').post(`/${ids.bekleyen3}/approve`).expect(403);
    expect(approve.body.code).toBe('FORBIDDEN');
    const suspend = await as('uye').post(`/${ids.aktif2}/suspend`, { reason: 'Deneme gerekçesi' }).expect(403);
    expect(suspend.body.code).toBe('FORBIDDEN');
    await as('uye').get('').expect(403);
    await as('uye').get(`/${ids.aktif2}`).expect(403);

    expect(await statusOf('bekleyen3')).toBe('PENDING');
    expect(await statusOf('aktif2')).toBe('ACTIVE');
    expect(await auditOf('bekleyen3')).toHaveLength(0);
    expect(await auditOf('aktif2')).toHaveLength(0);
  });

  // ───────────────────────── Yetki ─────────────────────────

  it('moderatör kullanıcı yönetimine erişemez (karar #19)', async () => {
    await as('moderator').get('').expect(403);
    await as('moderator').get('/history').expect(403);
    await as('moderator').post(`/${ids.bekleyen3}/approve`).expect(403);
    expect(await statusOf('bekleyen3')).toBe('PENDING');
  });

  it('oturumsuz istek → 401', async () => {
    await http().get(API).expect(401);
    await http().post(`${API}/${ids.bekleyen3}/approve`).expect(401);
    expect(await statusOf('bekleyen3')).toBe('PENDING');
  });

  it('başka siteden gelen istek (CSRF) → 403, durum değişmez', async () => {
    const res = await as('yonetici').post(`/${ids.bekleyen3}/approve`).set('Origin', 'https://kotu-site.example');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('BAD_ORIGIN');
    expect(await statusOf('bekleyen3')).toBe('PENDING');
  });

  // ───────────────────────── İş kuralları ─────────────────────────

  it('yönetici kendi hesabına işlem yapamaz (karar #21)', async () => {
    const res = await as('yonetici').post(`/${ids.yonetici}/suspend`, { reason: 'Kendimi askıya alıyorum' }).expect(403);
    expect(res.body.code).toBe('SELF_ACTION');
    expect(await statusOf('yonetici')).toBe('ACTIVE');
  });

  it('ADMIN hesabı askıya alınamaz (karar #21)', async () => {
    const res = await as('yonetici').post(`/${ids.yonetici2}/suspend`, { reason: 'Deneme gerekçesi' }).expect(403);
    expect(res.body.code).toBe('PROTECTED_ACCOUNT');
    expect(await statusOf('yonetici2')).toBe('ACTIVE');
  });

  it('izin verilmeyen geçişler 409 döner (karar #20)', async () => {
    // Aktif hesap "onaylanamaz", reddedilmiş hesap etkinleştirilemez, bekleyen askıya alınamaz
    expect((await as('yonetici').post(`/${ids.aktif2}/approve`).expect(409)).body.code).toBe('USER_STATE_CONFLICT');
    await as('yonetici').post(`/${ids.bekleyen2}/activate`).expect(409);
    await as('yonetici').post(`/${ids.bekleyen2}/approve`).expect(409);
    await as('yonetici').post(`/${ids.bekleyen3}/suspend`, { reason: 'Deneme gerekçesi' }).expect(409);
    expect(await statusOf('bekleyen2')).toBe('REJECTED');
    expect(await statusOf('bekleyen3')).toBe('PENDING');
  });

  it('iki yönetici aynı anda işlem yaparsa biri başarılı olur, diğeri 409 alır', async () => {
    const [a, b] = await Promise.all([
      as('yonetici').post(`/${ids.bekleyen4}/approve`),
      as('yonetici').post(`/${ids.bekleyen4}/reject`, { reason: 'Aynı anda ret' }),
    ]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    expect(await auditOf('bekleyen4')).toHaveLength(1); // yalnız başarılı olan kaydedildi
  });

  it('ret ve askıda gerekçe zorunlu: boş, yalnız boşluk, kısa, uzun → 400, durum değişmez (karar #22)', async () => {
    for (const body of [{}, { reason: '' }, { reason: '       ' }, { reason: 'abc' }, { reason: 'x'.repeat(501) }]) {
      const res = await as('yonetici').post(`/${ids.bekleyen3}/reject`, body).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.fieldErrors.reason).toHaveLength(1);
    }
    await as('yonetici').post(`/${ids.aktif2}/suspend`, { reason: ' ' }).expect(400);
    expect(await statusOf('bekleyen3')).toBe('PENDING');
    expect(await statusOf('aktif2')).toBe('ACTIVE');
  });

  it('istekteki fazladan alanlar (status, role) dikkate alınmaz', async () => {
    await as('yonetici')
      .post(`/${ids.aktif2}/suspend`, { reason: 'Geçici askı', status: 'ACTIVE', role: 'ADMIN' })
      .expect(200);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: ids.aktif2 } });
    expect(u).toMatchObject({ status: 'SUSPENDED', role: 'MEMBER' });
  });

  it('askıdaki hesap etkinleştirilir → gerekçe silinir, yeniden giriş yapabilir', async () => {
    // Gövdesiz istek de kabul edilir (gerekçe isteğe bağlı)
    const res = await http().post(`${API}/${ids.askida}/activate`).set('Cookie', `sid=${sid.yonetici}`).expect(200);
    expect(res.body).toMatchObject({ status: 'ACTIVE', statusReason: null });
    expect(res.body.history[0]).toMatchObject({ action: 'user.activate', reason: null });
    await login('askida').expect(200);
  });

  // ───────────────────────── Girdi ve veri sızıntısı ─────────────────────────

  it('bilinmeyen kullanıcı 404, bozuk kimlik 400 döner', async () => {
    expect((await as('yonetici').get(`/${randomUUID()}`).expect(404)).body.code).toBe('USER_NOT_FOUND');
    await as('yonetici').post(`/${randomUUID()}/approve`).expect(404);
    await as('yonetici').get('/abc').expect(400);
    await as('yonetici').get(`?page=abc`).expect(400);
    await as('yonetici').get(`?status=HACKER`).expect(400);
  });

  it("aramadaki % ve _ joker karakter gibi davranmaz", async () => {
    for (const q of [`% ${runId}`, `_ ${runId}`]) {
      const res = await as('yonetici').get(`?q=${encodeURIComponent(q)}`).expect(200);
      expect(res.body.items).toHaveLength(0);
    }
  });

  it('sekmeler ve arama: e-postanın bir parçasıyla bütün test hesapları bulunur', async () => {
    const res = await as('yonetici').get(`?q=${runId}`).expect(200);
    expect(res.body.total).toBe(accounts.length);
    const sum = Object.values(res.body.counts as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(sum).toBe(accounts.length);
  });

  it('Ekip sekmesi yalnız yönetim ekibini verir; ada göre sıralanır', async () => {
    const res = await as('yonetici').get(`?q=${runId}&staff=1&sirala=ad`).expect(200);
    const items = res.body.items as { id: string; role: Role; lastName: string }[];
    expect(items.map((u) => u.id).toSorted()).toEqual([ids.yonetici, ids.yonetici2, ids.moderator].toSorted());
    expect(items.map((u) => u.lastName)).toEqual(['moderator', 'yonetici', 'yonetici2']);
    expect(res.body.staffCount).toBe(3);
    expect(res.body.total).toBe(3);
    await as('yonetici').get('?sirala=rastgele').expect(400);
  });

  it('satırdaki sipariş sayıları yalnız siparişleri görebilene gider (karar #104)', async () => {
    const mine = await as('yonetici').get(`?q=${runId}`).expect(200);
    for (const u of mine.body.items) expect(u).toMatchObject({ listings: 0, sales: 0, orders: 0 });
    const extra = await prisma.userPermission.create({
      data: { userId: ids.moderator, permission: 'user.view', reason: 'e2e denemesi', grantedById: ids.yonetici },
    });
    const limited = await as('moderator').get(`?q=${runId}`).expect(200);
    await prisma.userPermission.delete({ where: { id: extra.id } });
    for (const u of limited.body.items) expect(u).toMatchObject({ listings: 0, sales: null, orders: null });
  });

  it('detaydaki etkinlik ve oturumlar yalnız o alanı görebilene gider (karar #105)', async () => {
    const full = await as('yonetici').get(`/${ids.oturumlu}`).expect(200);
    expect(full.body.activity).toEqual({ listings: 0, published: 0, sales: 0, orders: 0, reports: 0 });
    expect(full.body.sessions).toEqual([]);
    // Kendi oturumları burada listelenmez (Hesabım'dan yönetilir)
    expect((await as('yonetici').get(`/${ids.yonetici}`).expect(200)).body.sessions).toBeNull();

    const extra = await prisma.userPermission.create({
      data: { userId: ids.moderator, permission: 'user.view', reason: 'e2e denemesi', grantedById: ids.yonetici },
    });
    const limited = await as('moderator').get(`/${ids.oturumlu}`).expect(200);
    await as('moderator').post(`/${ids.oturumlu}/sessions/close`).expect(403);
    await as('moderator').post(`/${ids.oturumlu}/password-link`).expect(403);
    await prisma.userPermission.delete({ where: { id: extra.id } });
    expect(limited.body.activity).toMatchObject({ sales: null, orders: null });
    expect(limited.body.sessions).toBeNull();
  });

  it('oturum kapatma: tek cihaz, sonra hepsi; kişi 401 alır, işlem kaydına yazılır (karar #105)', async () => {
    const first = sidFrom(await login('oturumlu').expect(200));
    const second = sidFrom(await login('oturumlu').expect(200));
    const me = (sidValue: string) => http().get('/api/v1/auth/me').set('Cookie', `sid=${sidValue}`);
    const open = (await as('yonetici').get(`/${ids.oturumlu}`).expect(200)).body.sessions;
    expect(open).toHaveLength(2);
    expect(Object.keys(open[0]).sort()).toEqual(['createdAt', 'device', 'id', 'lastSeenAt']);

    const { id: sessionId } = await prisma.session.findFirstOrThrow({ where: { userId: ids.oturumlu }, orderBy: { createdAt: 'asc' } });
    const after = await as('yonetici').post(`/${ids.oturumlu}/sessions/close`, { sessionId }).expect(200);
    expect(after.body.sessions).toHaveLength(1);
    await me(first).expect(401);
    await me(second).expect(200);
    // Aynı oturum yeniden ya da başka hesabın kimliğiyle kapatılamaz
    expect((await as('yonetici').post(`/${ids.oturumlu}/sessions/close`, { sessionId }).expect(409)).body.code).toBe('SESSION_ALREADY_CLOSED');
    const foreign = await prisma.session.findFirstOrThrow({ where: { userId: ids.uye } });
    await as('yonetici').post(`/${ids.oturumlu}/sessions/close`, { sessionId: foreign.id }).expect(409);
    await me(sid.uye).expect(200);

    await as('yonetici').post(`/${ids.oturumlu}/sessions/close`).expect(200);
    await me(second).expect(401);
    const log = (await auditOf('oturumlu')).filter((l) => l.action === 'user.sessions-close');
    expect(log).toHaveLength(2);
    expect(log[1]!.metadata).toMatchObject({ sessionsClosed: 1 });
  });

  it('güvenlik işlemleri: şifre doğrulaması ister, kendi hesabına ve yetkisize kapalı (karar #105)', async () => {
    const stale = sidFrom(await login('yonetici').expect(200));
    for (const path of ['sessions/close', 'password-link']) {
      const res = await http().post(`${API}/${ids.oturumlu}/${path}`).set('Cookie', `sid=${stale}`).send({}).expect(403);
      expect(res.body.code).toBe('REAUTH_REQUIRED');
      expect((await as('yonetici').post(`/${ids.yonetici}/${path}`).expect(403)).body.code).toBe('SELF_ACTION');
      await as('uye').post(`/${ids.oturumlu}/${path}`).expect(403);
    }
  });

  it('şifre bağlantısı: kaydı yazılır, token hiçbir yerde görünmez, bir dakika içinde yinelenmez (karar #105)', async () => {
    const res = await as('yonetici').post(`/${ids.oturumlu}/password-link`).expect(200);
    const link = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: ids.oturumlu, usedAt: null } });
    expect(JSON.stringify(res.body)).not.toContain(link.tokenHash);
    const log = (await auditOf('oturumlu')).filter((l) => l.action === 'user.password-link');
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log[0]!.metadata)).not.toContain('yeni-sifre');
    expect((await as('yonetici').post(`/${ids.oturumlu}/password-link`).expect(409)).body.code).toBe('PASSWORD_LINK_RECENT');
    expect((await auditOf('oturumlu')).filter((l) => l.action === 'user.password-link')).toHaveLength(1);
    // Reddedilmiş hesaba gönderilmez
    await as('yonetici').post(`/${ids.bekleyen2}/password-link`).expect(409);
  });

  it('hiçbir yanıtta parola özeti veya oturum anahtarı yok (karar #24)', async () => {
    const hash = (await prisma.user.findUniqueOrThrow({ where: { id: ids.aktif2 } })).passwordHash;
    const responses = [
      await as('yonetici').get(`?q=${runId}`).expect(200),
      await as('yonetici').get(`/${ids.aktif2}`).expect(200),
      await as('yonetici').get('/history').expect(200),
    ];
    for (const res of responses) {
      const text = JSON.stringify(res.body);
      for (const forbidden of ['passwordHash', 'tokenHash', 'userAgent', 'reauthUntil', hash, sid.yonetici]) {
        expect(text).not.toContain(forbidden);
      }
    }
  });

  it('hesap talebi: listede türü ve ne zaman istendiği görünür, talep süzgecine girer', async () => {
    const createdAt = new Date(Date.now() - 3 * 86_400_000);
    const { id } = await prisma.accountRequest.create({ data: { userId: ids.aktif2!, type: 'DELETE', createdAt }, select: { id: true } });
    const find = async (query: string) =>
      ((await as('yonetici').get(`?q=${encodeURIComponent(testEmail('aktif2'))}${query}`).expect(200)).body.items as Record<string, unknown>[])[0];
    expect(await find('&openRequest=1')).toMatchObject({ id: ids.aktif2, openRequest: 'DELETE', openRequestAt: createdAt.toISOString() });
    await prisma.accountRequest.delete({ where: { id } });
    expect(await find('&openRequest=1')).toBeUndefined();
    expect(await find('')).toMatchObject({ openRequest: null, openRequestAt: null });
  });

  it('yönetim paneli özeti: sayılar filtreli listeyle aynı, yalnız ADMIN görür', async () => {
    const [summary, list, requests] = await Promise.all([
      as('yonetici').get('/summary').expect(200),
      as('yonetici').get('').expect(200),
      as('yonetici').get('?status=PENDING').expect(200),
    ]);
    // Sayaca tıklayınca açılan listede aynı sayı görünmeli (filtreli geçiş)
    expect(summary.body.counts).toEqual(list.body.counts);
    expect(summary.body.counts.PENDING).toBe(requests.body.total);
    const withRequests = await as('yonetici').get('?openRequest=1').expect(200);
    expect(summary.body.openRequests).toBe(withRequests.body.total);
    // Bu testin oluşturduğu hesaplar son 7 gün içinde
    expect(summary.body.newThisWeek).toBeGreaterThanOrEqual(accounts.length);
    // Bekleyenler: en eski önce, en fazla 5, hepsi PENDING
    const pending = summary.body.pending as { status: string; createdAt: string }[];
    expect(pending.length).toBeLessThanOrEqual(5);
    expect(pending.every((u) => u.status === 'PENDING')).toBe(true);
    const times = pending.map((u) => Date.parse(u.createdAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // Son işlemler: en yeni önce
    expect(summary.body.recent.length).toBeGreaterThan(0);
    expect(JSON.stringify(summary.body)).not.toContain('passwordHash');

    await as('moderator').get('/summary').expect(403);
    await as('uye').get('/summary').expect(403);
    await http().get(`${API}/summary`).expect(401);
  });

  it('işlem geçmişi tek bir hesaba göre süzülebilir', async () => {
    const res = await as('yonetici').get(`/history?userId=${ids.askida}`).expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0]).toMatchObject({ action: 'user.activate', target: { id: ids.askida } });
    await as('yonetici').get('/history?userId=abc').expect(400);
    await as('moderator').get(`/history?userId=${ids.askida}`).expect(403);
  });

  it('işlem geçmişini silen veya değiştiren uç yok', async () => {
    const [log] = await auditOf('aktif');
    await http().delete(`${API}/history/${log.id}`).set('Cookie', `sid=${sid.yonetici}`).expect(404);
    await http().patch(`${API}/history/${log.id}`).set('Cookie', `sid=${sid.yonetici}`).send({}).expect(404);
    await http().delete(`${API}/${ids.aktif2}`).set('Cookie', `sid=${sid.yonetici}`).expect(404);
    expect(await auditOf('aktif')).toHaveLength(1);
  });
});
