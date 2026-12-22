/**
 * Karar #94 · Yönetim › Raporlar. Gerçek (test) veritabanını kullanır. Kayıtlarını 2019'un Mart ayına kurar: o günlerde başka kayıt
 * olmadığından sayılar kesindir. Sonunda yalnız kendi kurduklarını siler.
 *
 * Kontrol listesi:
 *   1. Yetki: yalnız Sistem Yöneticisi; moderatör ve üye 403, oturumsuz 401 (rapor, son 14 gün, CSV).
 *   2. Doğrulama: bilinmeyen aralık, olmayan gün, tek uç, ters aralık 400; ilerideki gün bugüne çekilir, en çok 366 gün.
 *   3. Sayılar: Türkiye gününe göre (gece yarısı kaydı doğru günde); ilan ilk onaya gelişinde bir kez, taslak sayılmaz; iki paketli sipariş
 *      bir sipariş iki paket; tutar siparişin ödenen toplamı; aynı ilana iki şikâyet bir vaka.
 *   4. Rapordaki her sayı, aynı günlerle süzülmüş listenin toplamıyla aynı.
 *   5. İnceleme: ortanca ve iş günü dilimleri; onaya geliş önceki dönemde olsa da karar günü sayılır.
 *   6. Önceki dönem: aynı uzunluk; ilk üyeden önceye taşarsa `complete: false`.
 *   7. CSV: gün gün, noktalı virgül ve ondalık virgül; yanıtta ve CSV'de kişisel veri yok.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomInt, randomUUID } from 'node:crypto';
import { LEGAL_VERSION, type RecentStatistics, type Statistics, type StatisticsMetric } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer } from '../src/mail/mailer.js';
import type { ListingStatus } from '../src/generated/prisma/client.js';
import { TestMailbox } from './test-mailbox.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const RANGE = 'from=2019-03-04&to=2019-03-10';
/** Türkiye saatiyle bir an */
const at = (day: string, time = '12:00') => new Date(`2019-${day}T${time}:00+03:00`);

describe('Karar #94 · Raporlar (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const listingIds: string[] = [];
  const categoryIds: string[] = [];
  let ipSeq = 0;
  const ip = () => `10.95.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;
  const get = (who: string | null, path: string) => {
    const r = request(app.getHttpServer()).get(`/api/v1/admin/${path}`).set('X-Forwarded-For', ip());
    return who ? r.set('Cookie', `${SESSION_COOKIE}=${sid[who]}`) : r;
  };
  const report = async (query = RANGE) => (await get('yonetici', `statistics?${query}`).expect(200)).body as Statistics;
  const sum = (s: Statistics, m: StatisticsMetric) => s.days.reduce((total, d) => total + d[m], 0);

  /** İlan ve durum geçmişi: [durum, an] adımları (ilki taslak) */
  async function listing(steps: [ListingStatus, Date][], categoryId: string) {
    const l = await prisma.listing.create({
      data: {
        ownerId: userId.satici,
        categoryId,
        title: `Rapor ${runId}`,
        description: 'Rapor testinin ilanı.',
        price: 100,
        condition: 'USED',
        city: 'Ankara',
        status: steps[steps.length - 1][0],
        createdAt: steps[0][1],
        statusHistory: {
          create: steps.map(([toStatus, createdAt], i) => ({
            fromStatus: i === 0 ? null : steps[i - 1][0],
            toStatus,
            createdAt,
            actorId: userId.satici,
          })),
        },
      },
    });
    listingIds.push(l.id);
    return l;
  }

  beforeAll(async () => {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Mailer)
        .useValue(new TestMailbox())
        .compile();
      app = configureApp(moduleRef.createNestApplication());
      await app.init();
    } finally {
      if (previous === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = previous;
    }
    prisma = app.get(PrismaService);
    const passwordHash = await hashPassword(PASSWORD);
    const user = async (name: string, data: { role?: 'ADMIN' | 'MODERATOR'; createdAt?: Date; verified?: boolean }) => {
      const u = await prisma.user.create({
        data: {
          email: testEmail(name),
          passwordHash,
          firstName: 'Rapor',
          lastName: `${runId}${name}`,
          role: data.role ?? 'MEMBER',
          status: 'ACTIVE',
          emailVerifiedAt: data.verified === false ? null : new Date(),
          ...(data.createdAt && { createdAt: data.createdAt }),
        },
      });
      userId[name] = u.id;
    };
    await user('yonetici', { role: 'ADMIN' });
    await user('moderator', { role: 'MODERATOR' });
    await user('uye', {});
    // İlk üye 20 Şubat 2019: önceki dönemin tam olup olmadığı buna göre
    await user('satici', { createdAt: at('02-20') });
    await user('satici2', { createdAt: at('02-26') });
    // Gece yarısı sınırları: 4 Mart 00:10 (UTC'de 3 Mart) ve 10 Mart 23:50 aralıkta, 11 Mart 00:10 dışarıda
    await user('alici', { createdAt: at('03-04', '00:10') });
    await user('alici2', { createdAt: at('03-10', '23:50'), verified: false });
    await user('sonraki', { createdAt: at('03-11', '00:10') });
    for (const name of ['yonetici', 'moderator', 'uye']) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', ip())
        .send({ email: testEmail(name), password: PASSWORD });
      const cookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
      if (!cookie) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
      sid[name] = cookie.split(';')[0].split('=')[1];
    }

    const parent = await prisma.category.create({ data: { name: `E2E ${runId} Rapor` } });
    const child = await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: parent.id } });
    categoryIds.push(child.id, parent.id);

    // Yayında: 5 Mart gönderildi, 2 saatte onaylandı
    const live = await listing(
      [
        ['DRAFT', at('03-05', '09:00')],
        ['PENDING_REVIEW', at('03-05', '10:00')],
        ['PUBLISHED', at('03-05', '12:00')],
      ],
      child.id,
    );
    // Reddedilip yeniden gönderildi: yeni ilan olarak bir kez (6 Mart), iki karar (4 saat; perşembe → cuma, 30 saat)
    await listing(
      [
        ['DRAFT', at('03-06', '09:00')],
        ['PENDING_REVIEW', at('03-06', '10:00')],
        ['REJECTED', at('03-06', '14:00')],
        ['PENDING_REVIEW', at('03-07', '10:00')],
        ['PUBLISHED', at('03-08', '16:00')],
      ],
      child.id,
    );
    // Önceki dönemde (cuma 1 Mart) geldi, 7 Mart'ta karar verildi: yeni ilan değil, karar sayılır (144 saat)
    await listing(
      [
        ['DRAFT', at('03-01', '09:00')],
        ['PENDING_REVIEW', at('03-01', '10:00')],
        ['REJECTED', at('03-07', '10:00')],
      ],
      child.id,
    );
    // Onaya hiç gitmeyen taslak sayılmaz
    await listing([['DRAFT', at('03-06')]], child.id);

    const address = {
      title: 'Ev',
      fullName: 'Rapor Alıcı',
      phone: '05000000000',
      city: 'Ankara',
      district: 'Çankaya',
      neighborhood: 'Merkez',
      line: 'Sokak 1',
    };
    const pkg = (seller: string, status: 'DELIVERED' | 'CANCELLED', day: Date) => ({
      sellerId: userId[seller],
      status,
      itemsTotal: 100,
      shippingFee: 0,
      shipBy: new Date('2019-03-08T00:00:00Z'),
      createdAt: day,
      ...(status === 'DELIVERED'
        ? { carrier: 'PTT', trackingNo: '1', shippedAt: day, deliveredAt: day }
        : { cancelledAt: day, cancelledBy: 'BUYER' as const, cancelReason: 'CHANGED_MIND' }),
      items: { create: { listingId: live.id, listingNo: live.number, title: live.title, unitPrice: 100, quantity: 1, shippingFee: 0 } },
    });
    const order = (day: Date, installmentTotal: number, packages: ReturnType<typeof pkg>[]) =>
      prisma.order.create({
        data: {
          number: `SP-${randomInt(10_000_000, 100_000_000)}`,
          buyerId: userId.alici,
          itemsTotal: packages.length * 100,
          shippingTotal: 0,
          total: packages.length * 100,
          installments: 1,
          installmentTotal,
          cardLast4: '0000',
          shippingAddress: address,
          billingAddress: address,
          legalVersion: LEGAL_VERSION,
          preInfoAcceptedAt: day,
          contractAcceptedAt: day,
          idempotencyKey: randomUUID(),
          createdAt: day,
          packages: { create: packages },
        },
      });
    const first = at('03-06', '15:00');
    await order(first, 210.5, [pkg('satici', 'DELIVERED', first), pkg('satici2', 'CANCELLED', first)]);
    const second = at('03-08', '15:00');
    await order(second, 100, [pkg('satici', 'DELIVERED', second)]);
    const before = at('03-02', '15:00');
    await order(before, 100, [pkg('satici', 'DELIVERED', before)]);

    // Aynı ilana iki şikâyet: iki şikâyet, bir vaka
    for (const [reporter, reason] of [
      ['alici', 'MISLEADING'],
      ['satici2', 'FRAUD'],
    ] as const) {
      await prisma.report.create({
        data: {
          targetType: 'LISTING',
          listingId: live.id,
          reporterId: userId[reporter],
          reportedUserId: userId.satici,
          reason,
          createdAt: at('03-09'),
        },
      });
    }
  });

  afterAll(async () => {
    const ids = Object.values(userId);
    await prisma.$transaction([
      prisma.report.deleteMany({ where: { listingId: { in: listingIds } } }),
      prisma.order.deleteMany({ where: { buyerId: { in: ids } } }),
      prisma.listing.deleteMany({ where: { id: { in: listingIds } } }),
      ...categoryIds.map((id) => prisma.category.deleteMany({ where: { id } })),
      prisma.user.deleteMany({ where: { id: { in: ids } } }),
    ]);
    await app.close();
  });

  it('1. yetki: yalnız Sistem Yöneticisi', async () => {
    for (const path of ['statistics', 'statistics/recent', 'statistics/export']) {
      await get(null, path).expect(401);
      await get('uye', path).expect(403);
      await get('moderator', path).expect(403);
      const res = await get('yonetici', path).expect(200);
      expect(res.headers['cache-control']).toContain('no-store');
    }
  });

  it('2. doğrulama: bozuk aralık 400; ileri gün bugüne çekilir, en çok 366 gün', async () => {
    for (const q of [
      'aralik=8',
      'from=2019-02-30&to=2019-03-01',
      'from=2019-03-04',
      'to=2019-03-04',
      'from=2019-03-05&to=2019-03-04',
      'from=2019-03-04%27&to=2019-03-10',
    ]) {
      await get('yonetici', `statistics?${q}`).expect(400);
    }
    const s = await report('from=2019-01-01&to=2100-01-01');
    expect(s.range.to).toBe(s.today);
    expect(s.days).toHaveLength(366);
    expect((await report('')).range.preset).toBe('30');
  });

  it('3. sayılar Türkiye gününe göre ve tekrarsız', async () => {
    const s = await report();
    expect(s.days.map((d) => d.day)).toEqual(['04', '05', '06', '07', '08', '09', '10'].map((d) => `2019-03-${d}`));
    const row = (m: StatisticsMetric) => s.days.map((d) => d[m]);
    expect(row('members')).toEqual([1, 0, 0, 0, 0, 0, 1]);
    expect(row('listings')).toEqual([0, 1, 1, 0, 0, 0, 0]);
    expect(row('orders')).toEqual([0, 0, 1, 0, 1, 0, 0]);
    expect(row('revenue')).toEqual([0, 0, 210.5, 0, 100, 0, 0]);
    expect(row('reports')).toEqual([0, 0, 0, 0, 0, 2, 0]);
    expect(s.listings).toMatchObject({ PUBLISHED: 2, REJECTED: 0 });
    // İki paketli sipariş bir sipariş, iki paket
    expect(Object.values(s.packages).reduce((a, b) => a + b, 0)).toBe(3);
    expect(s.cases).toMatchObject({ OPEN: 1, ACTIONED: 0, CLOSED: 0 });
    expect(s.reasons).toHaveLength(2);
    // Alt kategorideki ilan ana kategoride toplanır
    expect(s.categories).toEqual([{ id: categoryIds[1], name: `E2E ${runId} Rapor`, count: 2 }]);
    expect(s.memberSteps).toEqual({ registered: 2, verified: 1, ordered: 1, listed: 0 });
  });

  it('4. rapordaki sayı = aynı günlerle süzülmüş liste', async () => {
    const s = await report();
    const list = async (path: string) =>
      (await get('yonetici', `${path}${path.includes('?') ? '&' : '?'}${RANGE}`).expect(200)).body as {
        total: number;
        counts: Record<string, number>;
        stages: Record<string, number>;
      };
    const listings = await list('listings');
    expect(listings.total).toBe(sum(s, 'listings'));
    for (const [status, count] of Object.entries(s.listings)) expect(listings.counts[status]).toBe(count);
    expect((await list(`listings?categoryId=${categoryIds[1]}`)).total).toBe(s.categories[0].count);
    expect((await list('users')).total).toBe(sum(s, 'members'));
    const orders = await list('orders');
    for (const [stage, count] of Object.entries(s.packages)) expect(orders.stages[stage]).toBe(count);
    const cases = await list('reports');
    for (const [status, count] of Object.entries(s.cases)) expect(cases.counts[status]).toBe(count);
    // "Tümü" bütün vakaları açar: rapordaki toplamla aynı (karar #96)
    const all = (await get('yonetici', `reports?status=ALL&${RANGE}`).expect(200)).body as { total: number; items: unknown[] };
    expect([all.total, all.items.length]).toEqual([1, 1]);
    expect(all.total).toBe(Object.values(s.cases).reduce((a, b) => a + b, 0));
    // Listelerin gün süzgeci de bozuk değeri reddeder
    for (const path of ['listings', 'users', 'reports']) await get('yonetici', `${path}?from=2019-02-30&to=2019-03-01`).expect(400);
  });

  it('5. inceleme süresi: karar gününe göre; ortanca ve iş günü dilimleri', async () => {
    const { review } = await report();
    // Bekleme: 2 sa, 4 sa (aynı gün), 30 sa (1 iş günü), 144 sa (cuma → perşembe)
    expect(review.decisions).toBe(4);
    expect(review.speeds).toEqual({ sameDay: 2, oneDay: 1, twoDays: 0, longer: 1 });
    expect(review.medianMinutes).toBe(17 * 60);
  });

  it('6. önceki dönem: aynı uzunluk; ilk üyeden önceye taşarsa eksik', async () => {
    const s = await report();
    expect(s.previous).toEqual({ from: '2019-02-25', to: '2019-03-03', complete: true });
    const before = (m: StatisticsMetric) => s.previousDays.reduce((total, d) => total + d[m], 0);
    expect([before('members'), before('listings'), before('orders')]).toEqual([1, 1, 1]);
    expect((await report('from=2019-02-20&to=2019-02-26')).previous.complete).toBe(false);
  });

  it('7. CSV ve son 14 gün; yanıtlarda kişisel veri yok', async () => {
    const csv = await get('yonetici', `statistics/export?${RANGE}`).expect(200);
    expect(csv.headers['content-disposition']).toBe('attachment; filename="sepotto-rapor-2019-03-04_2019-03-10.csv"');
    const lines = csv.text.replace('\uFEFF', '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('Gün;Yeni üye;Yeni ilan;Sipariş;Sipariş tutarı;Şikâyet');
    expect(lines).toHaveLength(8);
    expect(lines[3]).toBe('2019-03-06;0;1;1;210,50;0');
    const recent = (await get('yonetici', 'statistics/recent').expect(200)).body as RecentStatistics;
    expect(recent.days).toHaveLength(14);
    // `runId` soyadlarında, e-postalarda ve ilan başlığında var; yanıtta yalnız kategori adında geçebilir
    const text = JSON.stringify({ ...(await report()), categories: [] }) + csv.text;
    expect(text).not.toContain(runId);
    expect(text).not.toMatch(/@|Çankaya|05000000000/);
  });
});
