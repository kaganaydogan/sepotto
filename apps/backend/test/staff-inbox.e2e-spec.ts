/**
 * Yetkilinin bildirim zili (karar #78): "bekleyen" iş bitince, "yeni" zil açılınca azalır.
 * Sayılar bütün veritabanını kapsar; testler mutlak sayıya değil kendi açtığı kayıtların farkına bakar (dosyalar sırayla koşar).
 * Kendi kullanıcılarını ve ilanlarını oluşturur, sonunda siler.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import type { StaffInbox } from '@sepotto/shared';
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
const INBOX = '/api/v1/admin/inbox';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

describe('Yetkilinin bildirim zili (e2e, karar #78)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sid: Record<string, string> = {};
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);

    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, role] of [
      ['yonetici', 'ADMIN'],
      ['moderator', 'MODERATOR'],
      ['uye', 'MEMBER'],
    ] as const) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
        select: { id: true },
      });
      ids[name] = u.id;
      sid[name] = sidFrom(await http().post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }
  });

  afterAll(async () => {
    const mine = { email: { startsWith: `e2e-${runId}-` } };
    await prisma.listing.deleteMany({ where: { owner: mine } });
    await prisma.user.deleteMany({ where: mine }); // oturumlar ve hesap talepleri de silinir (cascade);
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (p: string) => http().get(p).set('Cookie', `sid=${sid[who]}`),
    post: (p: string, body: object = {}) => http().post(p).set('Cookie', `sid=${sid[who]}`).send(body),
  });
  const inbox = async (who: string) => (await as(who).get(INBOX).expect(200)).body as StaffInbox;
  const seen = (who: string, asOf: string) => as(who).post(`${INBOX}/seen`, { asOf }).expect(204);
  /** Onay bekleyen bir ilan (gönderilme anı = şimdi). Zilin saydığı tek şey durum ve gönderilme anıdır. */
  const pendingListing = () =>
    prisma.listing.create({ data: { ownerId: ids.uye, title: `E2E ${runId}`, status: 'PENDING_REVIEW' }, select: { id: true } });

  it('zil açılınca "yeni" sıfırlanır, "bekleyen" değişmez; yeni ilan gelince yeniden artar', async () => {
    const first = await inbox('moderator');
    expect(first.seenAt).toBeNull(); // hiç açılmadı: bekleyenlerin hepsi yeni
    expect(first.listings!.new).toBe(first.listings!.pending);

    await seen('moderator', first.asOf);
    const afterSeen = await inbox('moderator');
    expect(afterSeen.listings!.new).toBe(0);
    expect(afterSeen.listings!.pending).toBe(first.listings!.pending);
    expect(afterSeen.seenAt).toBe(first.asOf);

    await pendingListing();
    const arrived = await inbox('moderator');
    expect(arrived.listings!.new).toBe(1);
    expect(arrived.listings!.pending).toBe(first.listings!.pending + 1);
  });

  it('arada gelen iş görülmüş sayılmaz: "gördüm" yalnız gösterilen sayımın anına kadar geçerli, zaman geri gitmez', async () => {
    const shown = await inbox('moderator');
    await pendingListing(); // zil açıkken (sayımdan SONRA) gelen ilan
    await seen('moderator', shown.asOf);
    expect((await inbox('moderator')).listings!.new).toBe(1);

    // Eski sekmeden gelen geç istek, ileri gitmiş zamanı geri almaz
    const now = await inbox('moderator');
    await seen('moderator', now.asOf);
    await seen('moderator', shown.asOf);
    expect((await inbox('moderator')).seenAt).toBe(now.asOf);
  });

  it('gelecek bir an gönderilse de sunucu saatini geçmez: sonra gelen iş gizlenmez', async () => {
    await seen('moderator', '2099-01-01T00:00:00.000Z');
    const after = await inbox('moderator');
    expect(new Date(after.seenAt!).getTime()).toBeLessThanOrEqual(Date.now());
    // Aynı milisaniyede açılan ilan "sonra" sayılmaz (gt): saat ilerlesin
    await new Promise((r) => setTimeout(r, 5));
    await pendingListing();
    expect((await inbox('moderator')).listings!.new).toBe(1);
  });

  it('zili açmak hesabın son güncelleme zamanını değiştirmez; görülme anı UTC olarak doğru yazılır', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: ids.yonetici }, select: { updatedAt: true } });
    const { asOf } = await inbox('yonetici');
    await seen('yonetici', asOf);
    const after = await prisma.user.findUniqueOrThrow({
      where: { id: ids.yonetici },
      select: { updatedAt: true, staffInboxSeenAt: true },
    });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(after.staffInboxSeenAt?.toISOString()).toBe(asOf);
  });

  it('yetkilinin kendi ilanı ona "yeni iş" sayılmaz (karar veremez); başka yetkiliye sayılır, bekleyende ikisinde de durur', async () => {
    const [mod, admin] = [await inbox('moderator'), await inbox('yonetici')];
    await seen('moderator', mod.asOf);
    await seen('yonetici', admin.asOf);
    await new Promise((r) => setTimeout(r, 5));
    await prisma.listing.create({ data: { ownerId: ids.moderator, title: `E2E kendi ${runId}`, status: 'PENDING_REVIEW' } });
    const [modAfter, adminAfter] = [await inbox('moderator'), await inbox('yonetici')];
    expect(modAfter.listings!.new).toBe(0);
    expect(modAfter.listings!.pending).toBe(mod.listings!.pending + 1);
    expect(adminAfter.listings!.new).toBe(1);
  });

  it('her yetkilinin zili kendine: birinin açması ötekinin sayısını düşürmez', async () => {
    const admin = await inbox('yonetici');
    const mod = await inbox('moderator');
    await seen('moderator', mod.asOf);
    expect((await inbox('yonetici')).listings!.new).toBe(admin.listings!.new);
  });

  it('hesap talepleri yalnız Sistem Yöneticisinde; yeni talep zilde sayılır', async () => {
    expect((await inbox('moderator')).requests).toBeNull();

    const before = await inbox('yonetici');
    await seen('yonetici', before.asOf);
    await prisma.accountRequest.create({ data: { userId: ids.uye, type: 'FREEZE', note: 'E2E' } });
    const after = await inbox('yonetici');
    expect(after.requests).toEqual({ open: before.requests!.open + 1, new: 1 });
  });

  it('üye ve misafir zile ulaşamaz; gövde doğrulanır', async () => {
    await as('uye').get(INBOX).expect(403);
    await as('uye').post(`${INBOX}/seen`, { asOf: new Date().toISOString() }).expect(403);
    await http().get(INBOX).expect(401);
    await as('moderator').post(`${INBOX}/seen`, { asOf: 'dün' }).expect(400);
    await as('moderator').post(`${INBOX}/seen`, {}).expect(400);
    // Bilinmeyen alan reddedilir (strictObject): başka hesabın zamanını yazmaya çalışmak işe yaramaz
    await as('moderator').post(`${INBOX}/seen`, { asOf: new Date().toISOString(), userId: ids.yonetici }).expect(400);
    // Veritabanının kabul etmediği yıl SQL'e ulaşmadan 400 (500 değil); saat farkı yazılmış normal an kabul edilir
    await as('moderator').post(`${INBOX}/seen`, { asOf: '0000-01-01T00:00:00Z' }).expect(400);
    await as('moderator').post(`${INBOX}/seen`, { asOf: '0000-01-01T00:30:00+01:00' }).expect(400);
    const { asOf } = await inbox('moderator');
    const withOffset = new Date(asOf).toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' }).replace(' ', 'T') + '+03:00';
    await seen('moderator', withOffset);
  });
});
