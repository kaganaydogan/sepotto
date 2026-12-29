/**
 * Karar #89 · Şikâyetler. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini, ilanlarını, siparişlerini,
 * konuşmalarını ve şikâyetlerini kurar, sonunda yalnız kendi kimliklerini siler.
 *
 * Kontrol listesi:
 *   1. Neden seçip şikâyet gönder; kuyrukta doğru ilana bağlı tek kayıt. Aynı açık şikâyet ikinci kayıt açmaz (aynı anda da).
 *      Kendi ilanı 400, yayında olmayan ilan 404, misafir 401, şema hataları 400.
 *   2. Kuyruk ilan ilan toplanır; 3 ve üstü farklı kişinin şikâyet ettiği vaka öne geçer; tür ve arama süzgeci.
 *   3. Gerekçeli kapatma: karar veren, zaman, gerekçe kayda ve işlem geçmişine yazılır; ilan yayında kalır; ikinci karar 409;
 *      moderatörün görmediği yeni şikâyet açık kalır.
 *   4. Başka şikâyette kaldırma: ilan yayından kalkar (aramada ve eski bağlantıda yok), şikâyetler "işlem yapıldı"; görülen sürüm
 *      eskiyse 409. İlgisiz üye şikâyet detayını açamaz (403); yetkili kendi hakkındaki şikâyete karar veremez.
 *   5. Değerlendirme şikâyeti: satıcı şikâyet eder, yazar kendi değerlendirmesini edemez; kaldırma kararı değerlendirmeyi kaldırır.
 *   6. Konuşma şikâyeti: yalnız taraflar; karşı taraf yazmadıysa 409; engelle birlikte; askı yalnız yönetici; yazışma şikâyet anına kadar.
 *   7. İçerik başka yoldan kalkınca şikâyetler kendiliğinden kapanır (sahibi siler, İlanlar ekranından kaldırma, hesabın askıya alınması).
 *   8. Günlük sınır; yetkilinin bildirim zilinde açık şikâyet sayısı.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  LEGAL_VERSION,
  REPORT_DAILY_LIMIT,
  type CreateReportResult,
  type MyOpenReports,
  type ReportCaseDetail,
  type ReportCasesPage,
  type StaffInbox,
  type StartConversationResult,
  type BulkResult,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';

loadEnv();

// Rakamsız: boş veritabanında ilan numarası kısadır, numarayla arama başlıktaki koda denk gelmesin
const runId = randomUUID()
  .slice(0, 8)
  .replace(/\d/g, (d) => 'ghijklmnop'[Number(d)]!);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.split(';')[0]
    .split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

class SilentMailer extends Mailer {
  send(_mail: Mail): Promise<void> {
    return Promise.resolve();
  }
}

const ADDRESS = {
  title: 'Ev',
  fullName: 'Deniz Aydın',
  phone: '05000002747',
  city: 'İstanbul',
  district: 'Kadıköy',
  neighborhood: 'Caferağa Mah.',
  line: 'Moda Cad. No: 18 D: 5',
};

describe('Karar #89 · Şikâyetler (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };
  let ipSeq = 0;

  beforeAll(async () => {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Mailer)
        .useValue(new SilentMailer())
        .compile();
      app = configureApp(moduleRef.createNestApplication());
      await app.init();
    } finally {
      if (previous === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = previous;
    }
    prisma = app.get(PrismaService);
    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, role] of [
      ['satici', 'MEMBER'],
      ['alici', 'MEMBER'],
      ['alici2', 'MEMBER'],
      ['alici3', 'MEMBER'],
      ['baska', 'MEMBER'],
      ['moderator', 'MODERATOR'],
      ['yonetici', 'ADMIN'],
    ] as const) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: `Kişi ${name}`, role, status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.89.0.${++ipSeq}`)
          .send({ email: testEmail(name), password: PASSWORD }),
      );
    }
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
  });

  afterAll(async () => {
    const userIds = Object.values(userId);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    await prisma.$transaction([
      prisma.report.deleteMany({ where: { OR: [{ reporterId: { in: userIds } }, { reportedUserId: { in: userIds } }] } }),
      prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } }),
      prisma.conversation.deleteMany({ where: { OR: [{ buyerId: { in: userIds } }, { sellerId: { in: userIds } }] } }),
      prisma.review.deleteMany({ where: { authorId: { in: userIds } } }),
      prisma.order.deleteMany({ where: { buyerId: { in: userIds } } }),
      prisma.listing.deleteMany({ where: { id: { in: listings.map((l) => l.id) } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      prisma.category.deleteMany({ where: { id: category.sub } }),
      prisma.category.deleteMany({ where: { id: category.main } }),
    ]);
    await app.close();
  });

  const as = (who: string) => {
    const a = request(app.getHttpServer());
    const c = `${SESSION_COOKIE}=${sid[who]}`;
    const ip = () => `10.89.1.${++ipSeq % 250}`;
    return {
      get: (p: string) => a.get(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      post: (p: string) => a.post(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      delete: (p: string) => a.delete(p).set('Cookie', c).set('X-Forwarded-For', ip()),
    };
  };
  const anon = () => request(app.getHttpServer());

  let seq = 0;
  async function listing(owner = 'satici', status: 'PUBLISHED' | 'PENDING_REVIEW' = 'PUBLISHED') {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId[owner],
        categoryId: category.sub,
        title: `${runId} şikâyet ilanı ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price: 100,
        condition: 'NEW',
        city: 'İzmir',
        status,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        stock: 10,
      },
      select: { id: true, number: true, title: true },
    });
  }

  const report = (who: string, body: Record<string, unknown>) => as(who).post('/api/v1/reports').send(body);
  const reportListing = (who: string, listingNo: number, reason = 'FRAUD', description?: string) =>
    report(who, { type: 'LISTING', listingNo, reason, ...(description && { description }) });
  const cases = async (who: string, query = '') => (await as(who).get(`/api/v1/admin/reports${query}`).expect(200)).body as ReportCasesPage;
  /** Konuşma vakası kişi kişidir: `?kisi=` (karar #89) */
  const kisi = (person?: string) => (person ? `?kisi=${person}` : '');
  const detail = async (who: string, slug: string, id: string, person?: string) =>
    (await as(who).get(`/api/v1/admin/reports/${slug}/${id}${kisi(person)}`).expect(200)).body as ReportCaseDetail;
  const decide = (who: string, slug: string, id: string, c: ReportCaseDetail, decision: 'CLOSE' | 'ACTION', reason = 'İncelendi, karar verildi.') =>
    as(who)
      .post(`/api/v1/admin/reports/${slug}/${id}/decision${kisi(c.type === 'CONVERSATION' ? c.person.id : undefined)}`)
      .send({ decision, reason, upTo: c.upTo, version: c.version });
  const openReports = async (who: string) => (await as(who).get('/api/v1/my/reports/open').expect(200)).body as MyOpenReports;

  it('1. şikâyet tek kayıt açar; tekrarı (aynı anda da) yeni kayıt açmaz; kendi ilanı 400, yayında olmayan 404, misafir 401', async () => {
    const l = await listing();
    const first = (await reportListing('alici', l.number, 'FRAUD', '  Kapora istiyor.  ').expect(200)).body as CreateReportResult;
    expect(first.created).toBe(true);
    const again = (await reportListing('alici', l.number, 'MISLEADING').expect(200)).body as CreateReportResult;
    expect(again).toEqual({ id: first.id, created: false });
    const rows = await prisma.report.findMany({ where: { listingId: l.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      targetType: 'LISTING',
      reporterId: userId.alici,
      reportedUserId: userId.satici,
      reason: 'FRAUD',
      description: 'Kapora istiyor.',
      status: 'OPEN',
    });
    expect((await openReports('alici')).listings).toContain(l.number);

    // Aynı anda iki istek: tek kayıt
    const l2 = await listing();
    const [a, b] = await Promise.all([reportListing('alici2', l2.number), reportListing('alici2', l2.number)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((a.body as CreateReportResult).id).toBe((b.body as CreateReportResult).id);
    expect(await prisma.report.count({ where: { listingId: l2.id } })).toBe(1);

    await reportListing('satici', l.number)
      .expect(400)
      .expect((r) => expect(r.body.code).toBe('OWN_LISTING'));
    const pending = await listing('satici', 'PENDING_REVIEW');
    await reportListing('alici', pending.number).expect(404);
    await reportListing('alici', 999_999_999).expect(404);
    await anon().post('/api/v1/reports').send({ type: 'LISTING', listingNo: l.number, reason: 'FRAUD' }).expect(401);

    // Şema: hedefe uymayan neden, "Diğer"de kısa açıklama, fazladan alan, uzun açıklama
    await reportListing('alici3', l.number, 'SPAM').expect(400);
    await reportListing('alici3', l.number, 'OTHER', 'kısa').expect(400);
    await reportListing('alici3', l.number, 'OTHER', 'Ürün başka bir ilanın fotoğrafıyla verilmiş.').expect(200);
    await report('alici3', { type: 'LISTING', listingNo: l.number, reason: 'FRAUD', extra: 1 }).expect(400);
    await report('baska', { type: 'LISTING', listingNo: l.number, reason: 'FRAUD', description: 'a'.repeat(501) }).expect(400);
    await report('baska', { type: 'BOGUS', listingNo: l.number, reason: 'FRAUD' }).expect(400);
  });

  it('2. kuyruk ilan ilan toplanır; 3 farklı kişinin şikâyet ettiği öne geçer; tür ve arama süzgeci; üye 403', async () => {
    const older = await listing();
    await reportListing('baska', older.number, 'MISLEADING').expect(200);
    const hot = await listing();
    for (const who of ['alici', 'alici2', 'alici3']) await reportListing(who, hot.number, who === 'alici3' ? 'COUNTERFEIT' : 'FRAUD').expect(200);

    const page = await cases('moderator', `?q=${encodeURIComponent(runId)}`);
    const hotIdx = page.items.findIndex((c) => c.targetId === hot.id);
    const olderIdx = page.items.findIndex((c) => c.targetId === older.id);
    expect(hotIdx).toBeGreaterThanOrEqual(0);
    expect(hotIdx).toBeLessThan(olderIdx);
    expect(page.items[hotIdx]).toMatchObject({
      type: 'LISTING',
      status: 'OPEN',
      reports: 3,
      reporters: 3,
      priority: true,
      reasons: [
        { reason: 'FRAUD', count: 2 },
        { reason: 'COUNTERFEIT', count: 1 },
      ],
      subject: { listingNumber: hot.number, person: { id: userId.satici } },
    });
    expect(page.items[olderIdx]).toMatchObject({ reports: 1, priority: false });

    const byNumber = await cases('moderator', `?q=${hot.number}`);
    expect(byNumber.items.map((c) => c.targetId)).toEqual([hot.id]);
    expect((await cases('moderator', `?type=REVIEW&q=${hot.number}`)).items).toHaveLength(0);
    await as('moderator').get('/api/v1/admin/reports?status=BOGUS').expect(400);

    // Üye yönetim uçlarına giremez
    await as('baska').get('/api/v1/admin/reports').expect(403);
    await as('baska').get(`/api/v1/admin/reports/ilan/${hot.id}`).expect(403);
    await anon().get('/api/v1/admin/reports').expect(401);
  });

  it('3. gerekçeli kapatma kayda ve işlem geçmişine yazılır, ilan yayında kalır; ikinci karar 409; görülmeyen şikâyet açık kalır', async () => {
    const l = await listing();
    await reportListing('alici', l.number).expect(200);
    const seen = await detail('moderator', 'ilan', l.id);
    expect(seen.open).toHaveLength(1);
    expect(seen.actionBlock).toBeNull();
    expect(seen.canDecide).toBe(true);
    // Moderatör bakarken yeni şikâyet gelir
    await new Promise((r) => setTimeout(r, 5));
    await reportListing('alici2', l.number).expect(200);

    const after = (await decide('moderator', 'ilan', l.id, seen, 'CLOSE', 'İlan kurallara uygun.').expect(200)).body as ReportCaseDetail;
    expect(after.open).toHaveLength(1); // görülmeyen kaldı
    expect(after.open[0]!.reporter?.id).toBe(userId.alici2);
    expect(after.history).toHaveLength(1);
    expect(after.history[0]).toMatchObject({ status: 'CLOSED', resolution: 'İlan kurallara uygun.', resolvedBy: 'Test Kişi moderator' });

    const closed = await prisma.report.findFirstOrThrow({ where: { listingId: l.id, reporterId: userId.alici } });
    expect(closed).toMatchObject({ status: 'CLOSED', resolvedById: userId.moderator, resolution: 'İlan kurallara uygun.' });
    expect(closed.resolvedAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'report.close', targetId: l.id, actorId: userId.moderator } })).toBe(1);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id } })).status).toBe('PUBLISHED');
    expect((await openReports('alici')).listings).not.toContain(l.number);

    // Aynı (eski) görünümle ikinci karar: görülen şikâyet kalmadı
    await decide('moderator', 'ilan', l.id, seen, 'CLOSE')
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('REPORT_CHANGED'));
    const rest = await detail('moderator', 'ilan', l.id);
    await decide('moderator', 'ilan', l.id, rest, 'CLOSE').expect(200);
    await decide('moderator', 'ilan', l.id, rest, 'CLOSE')
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('REPORT_RESOLVED'));
    // Kapatıldıktan sonra aynı kişi yeniden şikâyet edebilir
    expect(((await reportListing('alici', l.number).expect(200)).body as CreateReportResult).created).toBe(true);
    // Kapanan sekmede iki ayrı karar
    const closedTab = await cases('moderator', `?status=CLOSED&q=${l.number}`);
    expect(closedTab.items).toHaveLength(2);
  });

  it('4. kaldırma kararı ilanı yayından kaldırır, aramada ve bağlantıda yok; eski sürüm 409; ilgisiz üye 403; kendi hakkında 403', async () => {
    const l = await listing();
    await reportListing('alici', l.number, 'PROHIBITED_ITEM').expect(200);
    await reportListing('alici2', l.number, 'FRAUD').expect(200);
    const c = await detail('moderator', 'ilan', l.id);

    // Sahibi bu arada ilanı düzenlerse (sürüm değişir) moderatör görmediği içeriği kaldıramaz
    await prisma.listing.update({ where: { id: l.id }, data: { title: `${l.title} (düzenlendi)` } });
    await decide('moderator', 'ilan', l.id, c, 'ACTION', 'Yasaklı ürün satılamaz.')
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('LISTING_CHANGED'));
    expect(await prisma.report.count({ where: { listingId: l.id, status: 'OPEN' } })).toBe(2);

    const fresh = await detail('moderator', 'ilan', l.id);
    const done = (await decide('moderator', 'ilan', l.id, fresh, 'ACTION', 'Yasaklı ürün satılamaz.').expect(200)).body as ReportCaseDetail;
    expect(done.open).toHaveLength(0);
    expect(done.history[0]).toMatchObject({ status: 'ACTIONED', resolution: 'Yasaklı ürün satılamaz.' });
    expect(done.listing.status).toBe('REMOVED');
    expect(done.actionBlock).toBe('STATE');
    expect(await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, select: { status: true, statusReason: true } })).toEqual({
      status: 'REMOVED',
      statusReason: 'Yasaklı ürün satılamaz.',
    });
    expect(await prisma.auditLog.count({ where: { targetId: l.id, action: { in: ['listing.remove', 'report.action'] } } })).toBe(2);

    // Eski bağlantı ve arama
    await anon().get(`/api/v1/listings/${l.number}`).expect(404);
    const search = (await anon().get(`/api/v1/listings?q=${encodeURIComponent(l.title)}`).expect(200)).body as { items: { number: number }[] };
    expect(search.items.some((i) => i.number === l.number)).toBe(false);
    // Kalkan ilan artık şikâyet edilemez
    await reportListing('alici3', l.number).expect(404);

    // İlgisiz üye şikâyet detayını ve kararını açamaz
    await as('baska').get(`/api/v1/admin/reports/ilan/${l.id}`).expect(403);
    await as('baska').post(`/api/v1/admin/reports/ilan/${l.id}/decision`).send({ decision: 'CLOSE', reason: 'Deneme gerekçe', upTo: fresh.upTo, version: fresh.version }).expect(403);

    // Moderatörün kendi ilanına gelen şikâyete kendisi karar veremez; yönetici verir
    const own = await listing('moderator');
    await reportListing('alici', own.number, 'FRAUD', 'Dün satın aldığım kişi bu.').expect(200);
    const ownCase = await detail('moderator', 'ilan', own.id);
    // Şikâyet edilen yetkili, kimin şikâyet ettiğini görmez; başka yetkili görür (karar #96)
    expect(ownCase.open).toEqual([expect.objectContaining({ reason: 'FRAUD', reporter: null, description: null })]);
    expect(JSON.stringify(ownCase)).not.toContain(testEmail('alici'));
    expect((await detail('yonetici', 'ilan', own.id)).open[0]!.reporter?.id).toBe(userId.alici);
    expect(ownCase).toMatchObject({ canDecide: false, actionBlock: 'OWN' });
    await decide('moderator', 'ilan', own.id, ownCase, 'CLOSE')
      .expect(403)
      .expect((r) => expect(r.body.code).toBe('OWN_REPORT'));
    await decide('yonetici', 'ilan', own.id, await detail('yonetici', 'ilan', own.id), 'CLOSE').expect(200);

    await as('moderator').get(`/api/v1/admin/reports/ilan/${randomUUID()}`).expect(404);
    await as('moderator').get(`/api/v1/admin/reports/bogus/${own.id}`).expect(400);
  });

  it('5. değerlendirme: satıcı şikâyet eder, yazar edemez; kaldırma kararı değerlendirmeyi kaldırır', async () => {
    const l = await listing();
    const reviewId = await deliveredReview('alici', l.number);
    await report('alici', { type: 'REVIEW', reviewId, reason: 'SPAM' })
      .expect(400)
      .expect((r) => expect(r.body.code).toBe('OWN_REVIEW'));
    await report('satici', { type: 'REVIEW', reviewId, reason: 'FRAUD' }).expect(400); // değerlendirmede bu neden yok
    expect(((await report('satici', { type: 'REVIEW', reviewId, reason: 'INAPPROPRIATE', description: 'Hakaret içeriyor.' }).expect(200)).body as CreateReportResult).created).toBe(true);
    await report('baska', { type: 'REVIEW', reviewId: randomUUID(), reason: 'SPAM' }).expect(404);

    const page = await cases('moderator', `?type=REVIEW&q=${l.number}`);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ type: 'REVIEW', targetId: reviewId, subject: { person: { id: userId.alici }, rating: 2 } });

    const c = await detail('moderator', 'degerlendirme', reviewId);
    expect(c.review).toMatchObject({ id: reviewId, status: 'PUBLISHED', rating: 2 });
    const done = (await decide('moderator', 'degerlendirme', reviewId, c, 'ACTION', 'Hakaret ve uygunsuz dil içeriyor.').expect(200))
      .body as ReportCaseDetail;
    expect(done.review?.status).toBe('REMOVED');
    expect(done.history[0]!.status).toBe('ACTIONED');
    const reviews = (await anon().get(`/api/v1/listings/${l.number}/reviews`).expect(200)).body as { reviews: { items: { id: string }[] } };
    expect(reviews.reviews.items.some((r) => r.id === reviewId)).toBe(false);
    // Kaldırılan değerlendirme artık şikâyet edilemez
    await report('baska', { type: 'REVIEW', reviewId, reason: 'SPAM' }).expect(404);
  });

  it('5b. açık şikâyeti olan değerlendirme yazarınca silinemez (şikâyet kaybolmaz); kapatılınca silinir', async () => {
    const l = await listing();
    const reviewId = await deliveredReview('alici2', l.number);
    await report('baska', { type: 'REVIEW', reviewId, reason: 'SPAM' }).expect(200);
    await as('alici2')
      .delete(`/api/v1/my/reviews/${reviewId}`)
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('REVIEW_UNDER_REVIEW'));
    expect(await prisma.report.count({ where: { reviewId, status: 'OPEN' } })).toBe(1);
    const c = await detail('moderator', 'degerlendirme', reviewId);
    await decide('moderator', 'degerlendirme', reviewId, c, 'CLOSE').expect(200);
    await as('alici2').delete(`/api/v1/my/reviews/${reviewId}`).expect(204);
  });

  it('5c. soru (karar #128): yayımlanmış soru şikâyet edilir, kendi sorusu ve bekleyen edilemez; ilan sahibi karar veremez; karar soruyu kaldırır', async () => {
    const l = await listing('moderator');
    const question = (status: 'PENDING' | 'ANSWERED') =>
      prisma.listingQuestion.create({
        data: {
          listingId: l.id,
          askerId: userId.alici!,
          text: 'Uygunsuz bir soru metni burada mı?',
          status,
          ...(status === 'ANSWERED' && { answer: 'Satıcının cevabı.', answeredAt: new Date() }),
        },
        select: { id: true },
      });
    const pending = await question('PENDING');
    await report('baska', { type: 'QUESTION', questionId: pending.id, reason: 'SPAM' }).expect(404);
    const q = await question('ANSWERED');
    await report('alici', { type: 'QUESTION', questionId: q.id, reason: 'SPAM' })
      .expect(400)
      .expect((r) => expect(r.body.code).toBe('OWN_QUESTION'));
    await report('baska', { type: 'QUESTION', questionId: q.id, reason: 'FRAUD' }).expect(400); // soruda bu neden yok
    const twice = await Promise.all([1, 2].map(() => report('baska', { type: 'QUESTION', questionId: q.id, reason: 'INAPPROPRIATE' }).expect(200)));
    expect(twice.filter((r) => (r.body as CreateReportResult).created)).toHaveLength(1);
    expect((await openReports('baska')).questions).toEqual([q.id]);

    const page = await cases('yonetici', `?type=QUESTION&q=${l.number}`);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ targetId: q.id, subject: { person: { id: userId.alici }, excerpt: 'Uygunsuz bir soru metni burada mı?' } });

    // Cevabı kendisi yazmış olan yetkili karar veremez
    const own = await detail('moderator', 'soru', q.id);
    expect(own).toMatchObject({ canDecide: false, actionBlock: 'OWN' });
    await decide('moderator', 'soru', q.id, own, 'CLOSE').expect(403);
    // İlan sayfasındaki "Kaldır" da aynı kurala uyar: şikâyet açık kalır
    const direct = await as('moderator').post(`/api/v1/admin/questions/${q.id}/remove`).send({ reason: 'Uygunsuz içerik' }).expect(403);
    expect(direct.body.code).toBe('OWN_LISTING');
    expect(await prisma.report.count({ where: { questionId: q.id, status: 'OPEN' } })).toBe(1);

    const c = await detail('yonetici', 'soru', q.id);
    expect(c.question).toMatchObject({ id: q.id, status: 'ANSWERED', answer: 'Satıcının cevabı.' });
    // Karar önce soruyu bekler, beklerken şikâyetleri kilitlemez: öbür ekrandan kaldıranla karşılıklı kilitlenmez
    const deciding = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ListingQuestion" WHERE "id" = ${q.id}::uuid FOR UPDATE`;
      const pending = Promise.resolve(decide('yonetici', 'soru', q.id, c, 'ACTION', 'Hakaret ve uygunsuz dil içeriyor.'));
      await new Promise((r) => setTimeout(r, 400));
      await tx.$queryRaw`SELECT 1 FROM "Report" WHERE "questionId" = ${q.id}::uuid FOR UPDATE NOWAIT`;
      return { pending };
    });
    const done = (await deciding.pending).body as ReportCaseDetail;
    expect(done.question?.status).toBe('REMOVED');
    expect(done.history[0]!.status).toBe('ACTIONED');
    expect((await openReports('baska')).questions).toEqual([]);
    expect(await prisma.auditLog.count({ where: { targetId: q.id, action: 'question.remove' } })).toBe(1);
  });

  it('5d. toplu kapatma (karar #129): açık vakalar kapanır, kendi hakkındaki ve karara bağlanmış olan nedeniyle döner; içerik kalır', async () => {
    const [a, b, c] = [await listing(), await listing(), await listing('moderator')];
    for (const l of [a, b, c]) await reportListing('alici3', l.number).expect(200);
    const item = async (l: { id: string; number: number }) => {
      const i = (await cases('yonetici', `?q=${l.number}`)).items.find((x) => x.targetId === l.id)!;
      return { type: i.type, targetId: i.targetId, personId: i.subject.person.id, upTo: i.lastAt };
    };
    const items = [await item(a), await item(b), await item(c)];
    const reason = 'İlanlar kurallara uygun.';
    const close = (who: string, body: object) => as(who).post('/api/v1/admin/reports/bulk-close').send(body);
    await close('baska', { items, reason }).expect(403);
    await close('moderator', { items: [], reason }).expect(400);
    await close('moderator', { items, reason: 'ok' }).expect(400);

    const first = (await close('moderator', { items, reason }).expect(200)).body as BulkResult;
    expect(first.done).toBe(2);
    expect(first.failed.map((f) => f.key)).toEqual([`LISTING:${c.id}:${userId.moderator}`]);
    const again = (await close('moderator', { items: items.slice(0, 1), reason }).expect(200)).body as BulkResult;
    expect(again.done).toBe(0);
    expect(again.failed[0]!.message).toContain('karara bağlandı');
    expect(await prisma.report.count({ where: { listingId: { in: [a.id, b.id] }, status: 'CLOSED', resolution: reason } })).toBe(2);
    expect(await prisma.listing.count({ where: { id: { in: [a.id, b.id] }, status: 'PUBLISHED' } })).toBe(2);
    expect(await prisma.auditLog.count({ where: { targetId: { in: [a.id, b.id] }, action: 'report.close' } })).toBe(2);
  });

  it('6. konuşma: yalnız taraflar; karşı taraf yazmadıysa 409; engelle birlikte; askı yalnız yönetici; yazışma şikâyet anına kadar', async () => {
    const l = await listing();
    const conv = ((await as('alici').post('/api/v1/my/conversations').send({ listingNo: l.number, body: 'Merhaba, satışta mı?', clientMessageId: randomUUID() }).expect(200))
      .body as StartConversationResult).conversationId;
    // Satıcı henüz yazmadı: alıcının şikâyet edeceği mesaj yok
    await report('alici', { type: 'CONVERSATION', conversationId: conv, reason: 'FRAUD' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('NOTHING_TO_REPORT'));
    await as('satici').post(`/api/v1/my/conversations/${conv}/messages`).send({ body: 'Kapora olarak IBAN’a 500 TL atın.', clientMessageId: randomUUID() }).expect(200);
    await report('baska', { type: 'CONVERSATION', conversationId: conv, reason: 'FRAUD' }).expect(404);

    await report('alici', { type: 'CONVERSATION', conversationId: conv, reason: 'OFF_PLATFORM', block: true }).expect(200);
    expect(await prisma.block.count({ where: { blockerId: userId.alici, blockedId: userId.satici } })).toBe(1);
    expect((await openReports('alici')).conversations).toContain(conv);

    // Şikâyetten sonra yazılan mesaj yetkiliye açılmaz
    await new Promise((r) => setTimeout(r, 5));
    await prisma.message.create({ data: { conversationId: conv, senderId: userId.alici, body: 'Şikâyetten sonra yazıldı', clientMessageId: randomUUID() } });

    const c = await detail('moderator', 'mesaj', conv, userId.satici);
    expect(c.actionBlock).toBe('ROLE');
    expect(c.person.id).toBe(userId.satici);
    expect(c.conversation?.messages.map((m) => m.body)).toEqual(['Merhaba, satışta mı?', 'Kapora olarak IBAN’a 500 TL atın.']);
    await decide('moderator', 'mesaj', conv, c, 'ACTION', 'Site dışında ödeme istedi.')
      .expect(403)
      .expect((r) => expect(r.body.code).toBe('FORBIDDEN_ACTION'));

    const a = await detail('yonetici', 'mesaj', conv, userId.satici);
    expect(a.actionBlock).toBeNull();
    // Askı bu ekrandan da şifre ister (karar #93)
    expect((await decide('yonetici', 'mesaj', conv, a, 'ACTION', 'Site dışında ödeme istedi.').expect(403)).body.code).toBe('REAUTH_REQUIRED');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId.satici } })).status).toBe('ACTIVE');
    await as('yonetici').post('/api/v1/my/account/confirm-password').send({ password: PASSWORD }).expect(200);
    await decide('yonetici', 'mesaj', conv, a, 'ACTION', 'Site dışında ödeme istedi.').expect(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId.satici } })).status).toBe('SUSPENDED');
    expect(await prisma.report.count({ where: { conversationId: conv, status: 'ACTIONED' } })).toBe(1);
    // Testin geri kalanı için askı kaldırılır
    await prisma.user.update({ where: { id: userId.satici }, data: { status: 'ACTIVE', statusReason: null } });
    sid.satici = sidFrom(
      await request(app.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', `10.89.2.${++ipSeq % 250}`).send({ email: testEmail('satici'), password: PASSWORD }),
    );
    await prisma.block.deleteMany({ where: { blockerId: userId.alici } });
  });

  it('6b. konuşmada iki taraf birbirini şikâyet ederse iki ayrı vaka; tarafı olan yetkili karar veremez; kişisiz adres 400', async () => {
    // Moderatör satıcı, alıcı ona yazar; iki taraf birbirini şikâyet eder
    const l = await listing('moderator');
    const conv = ((await as('alici2').post('/api/v1/my/conversations').send({ listingNo: l.number, body: 'Merhaba, son fiyat?', clientMessageId: randomUUID() }).expect(200))
      .body as StartConversationResult).conversationId;
    await as('moderator').post(`/api/v1/my/conversations/${conv}/messages`).send({ body: 'Ödemeyi elden yapalım.', clientMessageId: randomUUID() }).expect(200);
    await report('moderator', { type: 'CONVERSATION', conversationId: conv, reason: 'HARASSMENT' }).expect(200);
    await report('alici2', { type: 'CONVERSATION', conversationId: conv, reason: 'OFF_PLATFORM' }).expect(200);

    const page = await cases('yonetici', '?type=CONVERSATION');
    const mine = page.items.filter((c) => c.targetId === conv);
    expect(mine.map((c) => c.subject.person.id).sort()).toEqual([userId.alici2, userId.moderator].sort());
    for (const c of mine) expect(c.reports).toBe(1);

    // Moderatör kendi şikâyet ettiğine karar veremez (tarafı olduğu konuşma)
    const own = await detail('moderator', 'mesaj', conv, userId.alici2);
    expect(own).toMatchObject({ canDecide: false, actionBlock: 'OWN' });
    expect(own.person.id).toBe(userId.alici2);
    await decide('moderator', 'mesaj', conv, own, 'CLOSE')
      .expect(403)
      .expect((r) => expect(r.body.code).toBe('OWN_REPORT'));
    // Kendi hakkındaki konuşma vakasını hiç görmez: karşı taraf zaten şikâyet edendir (karar #96)
    const seen = await cases('moderator', '?type=CONVERSATION');
    expect(seen.items.filter((c) => c.targetId === conv).map((c) => c.subject.person.id)).toEqual([userId.alici2]);
    await as('moderator').get(`/api/v1/admin/reports/mesaj/${conv}?kisi=${userId.moderator}`).expect(404);
    const aboutModerator = await detail('yonetici', 'mesaj', conv, userId.moderator);
    await decide('moderator', 'mesaj', conv, aboutModerator, 'CLOSE').expect(404);
    const bell = (await as('moderator').get('/api/v1/admin/inbox').expect(200)).body as StaffInbox;
    expect(bell.reports!.open).toBe((await cases('moderator')).counts.OPEN);
    const adminBell = (await as('yonetici').get('/api/v1/admin/inbox').expect(200)).body as StaffInbox;
    expect(adminBell.reports!.open).toBe(bell.reports!.open + 1);
    // Yönetici yalnız alıcı hakkındaki vakayı kapatır; moderatör hakkındaki açık kalır
    const aboutBuyer = await detail('yonetici', 'mesaj', conv, userId.alici2);
    await decide('yonetici', 'mesaj', conv, aboutBuyer, 'CLOSE').expect(200);
    expect(await prisma.report.findFirstOrThrow({ where: { conversationId: conv, reportedUserId: userId.moderator } })).toMatchObject({ status: 'OPEN' });
    expect(await prisma.report.findFirstOrThrow({ where: { conversationId: conv, reportedUserId: userId.alici2 } })).toMatchObject({ status: 'CLOSED' });

    await as('yonetici').get(`/api/v1/admin/reports/mesaj/${conv}`).expect(400);
    await as('yonetici').get(`/api/v1/admin/reports/mesaj/${conv}?kisi=abc`).expect(400);
    await as('yonetici').get(`/api/v1/admin/reports/mesaj/${conv}?kisi=${randomUUID()}`).expect(404);
  });

  it('7. içerik başka yoldan kalkınca şikâyetler kendiliğinden kapanır', async () => {
    // Sahibi siler → kapatıldı (karar veren yok)
    const deleted = await listing();
    await reportListing('alici', deleted.number).expect(200);
    await as('satici').delete(`/api/v1/my/listings/${deleted.id}`).expect(204);
    expect(await prisma.report.findFirstOrThrow({ where: { listingId: deleted.id } })).toMatchObject({
      status: 'CLOSED',
      resolvedById: null,
      resolution: 'İlan sahibi ilanı sildi',
    });

    // Pasife alınan ilan geri dönebilir: şikâyet açık kalır
    const paused = await listing();
    await reportListing('alici', paused.number).expect(200);
    await as('satici').post(`/api/v1/my/listings/${paused.id}/deactivate`).expect(200);
    expect(await prisma.report.count({ where: { listingId: paused.id, status: 'OPEN' } })).toBe(1);

    // İlanlar ekranından kaldırma → işlem yapıldı
    const removed = await listing();
    await reportListing('alici2', removed.number).expect(200);
    const { updatedAt } = await prisma.listing.findUniqueOrThrow({ where: { id: removed.id }, select: { updatedAt: true } });
    await as('moderator').post(`/api/v1/admin/listings/${removed.id}/remove`).send({ version: updatedAt.toISOString(), reason: 'Yasaklı ürün satılamaz.' }).expect(200);
    expect(await prisma.report.findFirstOrThrow({ where: { listingId: removed.id } })).toMatchObject({
      status: 'ACTIONED',
      resolvedById: userId.moderator,
      resolution: 'Yasaklı ürün satılamaz.',
    });

    // Kullanıcılar ekranından askı → o kişi hakkındaki mesaj şikâyetleri işlem yapıldı
    const l = await listing('baska');
    const conv = ((await as('alici3').post('/api/v1/my/conversations').send({ listingNo: l.number, body: 'Merhaba', clientMessageId: randomUUID() }).expect(200))
      .body as StartConversationResult).conversationId;
    await as('baska').post(`/api/v1/my/conversations/${conv}/messages`).send({ body: 'Hakaret içeren bir yanıt', clientMessageId: randomUUID() }).expect(200);
    await report('alici3', { type: 'CONVERSATION', conversationId: conv, reason: 'HARASSMENT' }).expect(200);
    await as('yonetici').post('/api/v1/my/account/confirm-password').send({ password: PASSWORD }).expect(200); // karar #93: hassas işlem
    await as('yonetici').post(`/api/v1/admin/users/${userId.baska}/suspend`).send({ reason: 'Tekrarlayan hakaret.' }).expect(200);
    expect(await prisma.report.findFirstOrThrow({ where: { conversationId: conv } })).toMatchObject({ status: 'ACTIONED', resolvedById: userId.yonetici });
    await prisma.user.update({ where: { id: userId.baska }, data: { status: 'ACTIVE', statusReason: null } });
    sid.baska = sidFrom(
      await request(app.getHttpServer()).post('/api/v1/auth/login').set('X-Forwarded-For', `10.89.2.${++ipSeq % 250}`).send({ email: testEmail('baska'), password: PASSWORD }),
    );
  });

  it('8. günlük sınır; yetkilinin zilinde açık şikâyet vakaları', async () => {
    const l = await listing();
    const before: StaffInbox = (await as('moderator').get('/api/v1/admin/inbox').expect(200)).body;
    await reportListing('alici', l.number).expect(200);
    await reportListing('alici2', l.number).expect(200);
    const after: StaffInbox = (await as('moderator').get('/api/v1/admin/inbox').expect(200)).body;
    // İki şikâyet tek vaka
    expect(after.reports!.open).toBe(before.reports!.open + 1);
    expect(after.reports!.new).toBeGreaterThanOrEqual(1);

    // 24 saatte en çok REPORT_DAILY_LIMIT: kişinin bugünkü şikâyetleri tamamlanır (kapalı kayıtlarla, tekillik çakışmasın)
    const today = await prisma.report.count({ where: { reporterId: userId.alici3, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    const fillers = await Promise.all(Array.from({ length: REPORT_DAILY_LIMIT - today }, () => listing()));
    await prisma.report.createMany({
      data: fillers.map((f) => ({
        targetType: 'LISTING' as const,
        listingId: f.id,
        reporterId: userId.alici3,
        reportedUserId: userId.satici,
        reason: 'MISLEADING' as const,
        status: 'CLOSED' as const,
        resolvedAt: new Date(),
      })),
    });
    await reportListing('alici3', l.number)
      .expect(429)
      .expect((r) => expect(r.body.code).toBe('REPORT_DAILY_LIMIT'));
  });

  /** Alıcı ilanı satın alır, satıcı kargoya verir, alıcı teslim alıp 2 yıldız ve yorum yazar; değerlendirmenin kimliği döner */
  async function deliveredReview(who: string, number: number): Promise<string> {
    const addressId = ((await as(who).post('/api/v1/my/addresses').send(ADDRESS).expect(201)).body as { id: string }).id;
    await as(who).post(`/api/v1/my/cart/items/${number}`).send({ quantity: 1 }).expect(200);
    const { total, contentKey } = ((await as(who).get('/api/v1/my/cart').expect(200)).body as { summary: { total: number; contentKey: string } }).summary;
    const { number: orderNo } = (
      await as(who)
        .post('/api/v1/my/orders')
        .send({
          idempotencyKey: randomUUID(),
          addressId,
          installments: 1,
          card: { brand: 'VISA', bank: null, last4: '4242' },
          legalVersion: LEGAL_VERSION,
          acceptPreInfo: true,
          acceptContract: true,
          expectedTotal: total,
          cartKey: contentKey,
        })
        .expect(201)
    ).body as { number: string };
    const pkg = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number: orderNo } }, select: { id: true, items: { select: { id: true } } } });
    await as('satici').post(`/api/v1/my/sales/${pkg.id}/ship`).send({ carrier: 'ARAS', trackingNo: 'AR-1' }).expect(204);
    await as(who).post(`/api/v1/my/orders/packages/${pkg.id}/deliver`).expect(204);
    const res = await as(who)
      .post('/api/v1/my/reviews')
      .field('orderItemId', pkg.items[0]!.id)
      .field('rating', '2')
      .field('comment', 'Ürün geç geldi, paketleme de özensizdi.')
      .expect(201);
    return (res.body as { id: string }).id;
  }
});
