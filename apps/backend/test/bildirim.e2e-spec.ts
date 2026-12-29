/**
 * Karar #90 · Bildirimler. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini, ilanlarını, siparişlerini, konuşmalarını
 * kurar, sonunda yalnız kendi kimliklerini siler (bildirimler hesapla birlikte gider).
 *
 * Kontrol listesi:
 *   1. Mesaj gönder: alıcıda tek bildirim, gönderende yok; aynı konuşmadaki yeni mesaj aynı satırda birikir; konuşma okununca okunur.
 *   2. İlanı reddet: bildirim sahibini İlanlarım'daki ilgili sekmeye götürür; onayda ilanın kendisine. Gerekçe bildirimde yok.
 *   3. Bir bildirimi, sonra tümünü okundu yap; sayaç listeyle eşleşir; sayım anından sonra gelen okunmamış kalır.
 *   4. Kapalı hedef açıklama döner; başkasının bildirimi 404; misafir 401; bozuk kimlik 400.
 *   5. Soru ve cevap; sipariş adımları (yeni sipariş e-postası dahil); değerlendirme; şikâyet sonucu ("incelendi", hedefsiz).
 *   6. Fiyat düşüşü: favoriye ekleyene yeniden onayda gider, okunmadıkça birikir; fiyat artışında gitmez.
 *   7. Okunmuş eski bildirim temizlenir, okunmamış kalır.
 *   8. Tek bildirim silinir; "okunmuşları sil" okunmamışa dokunmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  LEGAL_VERSION,
  NOTIFICATION_KEEP_DAYS,
  type NotificationOpenResult,
  type NotificationsPage,
  type NotificationType,
  type ReportCaseDetail,
  type StartConversationResult,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const DAY = 86_400_000;

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies
    .find((c) => c.startsWith(`${SESSION_COOKIE}=`))
    ?.split(';')[0]
    .split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

class CapturingMailer extends Mailer {
  readonly sent: Mail[] = [];
  send(mail: Mail): Promise<void> {
    this.sent.push(mail);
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

describe('Karar #90 · Bildirimler (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mailer = new CapturingMailer();
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };
  let ipSeq = 0;

  beforeAll(async () => {
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(Mailer).useValue(mailer).compile();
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
      ['baska', 'MEMBER'],
      ['moderator', 'MODERATOR'],
    ] as const) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: `Kişi ${name}`, role, status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.90.0.${++ipSeq}`)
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
    const ip = () => `10.90.1.${++ipSeq % 250}`;
    return {
      get: (p: string) => a.get(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      post: (p: string) => a.post(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      put: (p: string) => a.put(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      delete: (p: string) => a.delete(p).set('Cookie', c).set('X-Forwarded-For', ip()),
    };
  };
  const anon = () => request(app.getHttpServer());

  let seq = 0;
  async function listing(owner = 'satici', status: 'PUBLISHED' | 'PENDING_REVIEW' = 'PUBLISHED', price = 100) {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId[owner],
        categoryId: category.sub,
        title: `${runId} bildirim ilanı ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price,
        publishedPrice: status === 'PUBLISHED' ? price : null,
        condition: 'NEW',
        city: 'İzmir',
        status,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        stock: 10,
      },
      select: { id: true, number: true, title: true, updatedAt: true },
    });
  }

  const list = async (who: string, page = 1) => (await as(who).get(`/api/v1/my/notifications?page=${page}`).expect(200)).body as NotificationsPage;
  const unread = async (who: string) => ((await as(who).get('/api/v1/my/notifications/unread').expect(200)).body as { count: number }).count;
  const open = async (who: string, id: string) => (await as(who).post(`/api/v1/my/notifications/${id}/open`).expect(200)).body as NotificationOpenResult;
  /** Kişinin bu türdeki bildirimleri (veritabanından, en yeni üstte) */
  const rows = (who: string, type?: string) =>
    prisma.notification.findMany({
      where: { userId: userId[who], ...(type && { type: type as never }) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

  it('1. mesaj: alıcıda tek bildirim, gönderende yok; aynı konuşmada birikir; konuşma okununca bildirim de okunur', async () => {
    const l = await listing();
    const start = (
      await as('alici')
        .post('/api/v1/my/conversations')
        .send({ listingNo: l.number, body: 'Merhaba, hâlâ satışta mı? Numaram 0500 000 00 00', clientMessageId: randomUUID() })
        .expect(200)
    ).body as StartConversationResult;
    const first = await rows('satici', 'NEW_MESSAGE');
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ targetId: start.conversationId, count: 1, subject: l.title, readAt: null });
    // Mesaj içeriği bildirimde yok
    expect(JSON.stringify(await list('satici'))).not.toContain('Merhaba');
    expect(await rows('alici', 'NEW_MESSAGE')).toHaveLength(0);

    await as('alici').post(`/api/v1/my/conversations/${start.conversationId}/messages`).send({ body: 'Kargo ne zaman?', clientMessageId: randomUUID() }).expect(200);
    const grouped = await rows('satici', 'NEW_MESSAGE');
    expect(grouped).toHaveLength(1);
    expect(grouped[0]!.count).toBe(2);
    const item = (await list('satici')).items.find((n) => n.id === grouped[0]!.id)!;
    expect(item).toMatchObject({ type: 'NEW_MESSAGE', title: '2 yeni mesajınız var', count: 2, read: false });

    // Konuşmayı açan satıcının bildirimi okunur; yanıtı alıcıya tek bildirim olarak gider
    await as('satici').post(`/api/v1/my/conversations/${start.conversationId}/read`).expect(204);
    expect((await rows('satici', 'NEW_MESSAGE'))[0]!.readAt).not.toBeNull();
    await as('satici').post(`/api/v1/my/conversations/${start.conversationId}/messages`).send({ body: 'Yarın veririm.', clientMessageId: randomUUID() }).expect(200);
    expect(await rows('alici', 'NEW_MESSAGE')).toHaveLength(1);
    expect(await open('alici', (await rows('alici', 'NEW_MESSAGE'))[0]!.id)).toEqual({ href: `/mesajlar/${start.conversationId}`, notice: null });

    // Okunduktan sonra gelen yeni mesaj yeni satır açar
    await as('alici').post(`/api/v1/my/conversations/${start.conversationId}/messages`).send({ body: 'Tamam.', clientMessageId: randomUUID() }).expect(200);
    expect(await rows('satici', 'NEW_MESSAGE')).toHaveLength(2);
  });

  it('2. ilan reddedilince sahibine bildirim, İlanlarım › Reddedilen; onayda ilanın kendisine; gerekçe bildirimde yok', async () => {
    const l = await listing('satici', 'PENDING_REVIEW');
    await as('moderator')
      .post(`/api/v1/admin/listings/${l.id}/reject`)
      .send({ version: l.updatedAt.toISOString(), reason: 'Fotoğraflar ürünü göstermiyor.' })
      .expect(200);
    const [rejected] = await rows('satici', 'LISTING_REJECTED');
    expect(rejected).toMatchObject({ targetId: l.id, subject: l.title });
    expect(JSON.stringify(await list('satici'))).not.toContain('Fotoğraflar ürünü');
    expect(await open('satici', rejected!.id)).toEqual({ href: '/ilanlarim?durum=reddedilen', notice: null });

    const p = await listing('satici', 'PENDING_REVIEW');
    await as('moderator').post(`/api/v1/admin/listings/${p.id}/approve`).send({ version: p.updatedAt.toISOString() }).expect(200);
    const approved = (await rows('satici', 'LISTING_APPROVED')).find((n) => n.targetId === p.id)!;
    expect(await open('satici', approved.id)).toEqual({ href: `/ilan/${p.number}`, notice: null });
    // Moderatörün kendisine bildirim gitmez
    expect(await rows('moderator')).toHaveLength(0);
  });

  it('3. tek tek ve toplu okundu; sayaç listeyle eşleşir; sayım anından sonra gelen okunmamış kalır', async () => {
    const before = await list('satici');
    expect(await unread('satici')).toBe(before.unread);
    expect(before.unread).toBe(before.items.filter((n) => !n.read).length);
    const target = before.items.find((n) => !n.read)!;
    await open('satici', target.id);
    expect(await unread('satici')).toBe(before.unread - 1);
    expect((await list('satici')).items.find((n) => n.id === target.id)!.read).toBe(true);

    const snapshot = await list('satici');
    // Liste okunduktan sonra yeni bildirim gelir: "tümünü okundu yap" onu okumaz
    const l = await listing('satici', 'PENDING_REVIEW');
    await as('moderator').post(`/api/v1/admin/listings/${l.id}/approve`).send({ version: l.updatedAt.toISOString() }).expect(200);
    await as('satici').post('/api/v1/my/notifications/read-all').send({ asOf: snapshot.asOf }).expect(204);
    const after = await list('satici');
    expect(after.unread).toBe(1);
    expect(after.items.filter((n) => !n.read).map((n) => n.type)).toEqual(['LISTING_APPROVED']);
    expect(await unread('satici')).toBe(1);
    await as('satici').post('/api/v1/my/notifications/read-all').send({ asOf: after.asOf }).expect(204);
    expect(await unread('satici')).toBe(0);
    await as('satici').post('/api/v1/my/notifications/read-all').send({ asOf: 'dün' }).expect(400);
    await as('satici').post('/api/v1/my/notifications/read-all').send({ asOf: after.asOf, extra: 1 }).expect(400);
  });

  it('3b. sekmeler: her tür kendi sekmesinde, sayılar listeyle eşleşir, başkasınınki sayılmaz; bozuk sekme 400', async () => {
    const at = new Date();
    const seed = (who: string, type: NotificationType, read = false) =>
      prisma.notification.create({ data: { userId: userId[who], type, subject: `Sekme ${type}`, targetId: randomUUID(), createdAt: at, readAt: read ? at : null } });
    const made = await Promise.all([
      seed('satici', 'ORDER_SHIPPED'),
      seed('satici', 'ORDER_RECEIVED', true),
      seed('satici', 'PRICE_DROPPED'),
      seed('satici', 'REVIEW_RECEIVED', true),
    ]);
    // Başkasının ve sitede gösterilmeyen (`silent`) satır hiçbir sayıda yok
    const other = await seed('baska', 'ORDER_SHIPPED');
    const hidden = await prisma.notification.create({
      data: { userId: userId.satici, type: 'ORDER_SHIPPED', subject: 'Sessiz', targetId: randomUUID(), silent: true },
    });
    const tab = async (sekme: string) =>
      (await as('satici').get(`/api/v1/my/notifications?sekme=${sekme}`).expect(200)).body as NotificationsPage;

    const visible = await prisma.notification.findMany({ where: { userId: userId.satici, silent: false } });
    const all = await tab('tumu');
    expect(all.total).toBe(visible.length);
    expect(all.counts.tumu).toBe(visible.length);
    expect(all.counts.okunmamis).toBe(visible.filter((n) => !n.readAt).length);
    expect(all.unread).toBe(all.counts.okunmamis);
    // Konu sekmeleri birbirini tamamlar: hiçbir tür açıkta kalmaz, iki kez sayılmaz
    expect(all.counts.siparis + all.counts.satis + all.counts.ilan + all.counts.mesaj).toBe(all.counts.tumu);

    for (const [sekme, row] of [['siparis', made[0]], ['satis', made[1]], ['ilan', made[2]], ['mesaj', made[3]]] as const) {
      const page = await tab(sekme);
      expect(page.total, sekme).toBe(all.counts[sekme]);
      const ids = page.items.map((n) => n.id);
      expect(ids, sekme).toContain(row.id);
      for (const m of [...made.filter((x) => x.id !== row.id), other, hidden]) expect(ids, sekme).not.toContain(m.id);
      expect(page.counts).toEqual(all.counts);
    }
    const unreadTab = await tab('okunmamis');
    expect(unreadTab.total).toBe(all.counts.okunmamis);
    expect(unreadTab.items.every((n) => !n.read)).toBe(true);

    await as('satici').get('/api/v1/my/notifications?sekme=hepsi').expect(400);
    await prisma.notification.deleteMany({ where: { id: { in: [...made, other, hidden].map((n) => n.id) } } });
  });

  it('4. kapalı hedef açıklama döner; başkasının bildirimi 404; misafir 401; bozuk kimlik 400', async () => {
    const l = await listing('satici', 'PENDING_REVIEW');
    await as('moderator').post(`/api/v1/admin/listings/${l.id}/approve`).send({ version: l.updatedAt.toISOString() }).expect(200);
    const n = (await rows('satici', 'LISTING_APPROVED')).find((x) => x.targetId === l.id)!;
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'DELETED' } });
    expect(await open('satici', n.id)).toEqual({ href: null, notice: 'Bu ilan artık yok.' });

    await as('baska').post(`/api/v1/my/notifications/${n.id}/open`).expect(404);
    await as('baska').post(`/api/v1/my/notifications/${randomUUID()}/open`).expect(404);
    await as('baska').post('/api/v1/my/notifications/abc/open').expect(400);
    await anon().get('/api/v1/my/notifications').expect(401);
    await anon().get('/api/v1/my/notifications/unread').expect(401);
    await anon().post(`/api/v1/my/notifications/${n.id}/open`).expect(401);
    await as('baska').get('/api/v1/my/notifications?page=0').expect(400);
    // Başkasının listesinde görünmez
    expect((await list('baska')).items.some((x) => x.id === n.id)).toBe(false);
  });

  it('5a. soru satıcıya, cevap sorana gider; soru kaldırılınca açıklama', async () => {
    const l = await listing();
    const q = (await as('alici').post(`/api/v1/listings/${l.number}/questions`).send({ text: 'Rengi fotoğraftaki gibi mi?' }).expect(201)).body as {
      id: string;
    };
    const [received] = await rows('satici', 'QUESTION_RECEIVED');
    expect(received).toMatchObject({ targetId: q.id, subject: l.title });
    expect(await open('satici', received!.id)).toEqual({ href: `/ilan/${l.number}#soru-ve-cevap`, notice: null });
    expect(await rows('alici', 'QUESTION_RECEIVED')).toHaveLength(0);

    await as('satici').post(`/api/v1/questions/${q.id}/answer`).send({ text: 'Evet, aynısı.' }).expect(200);
    const [answered] = await rows('alici', 'QUESTION_ANSWERED');
    expect(answered).toMatchObject({ targetId: q.id });
    expect(await open('alici', answered!.id)).toEqual({ href: `/ilan/${l.number}#soru-ve-cevap`, notice: null });

    await as('moderator').post(`/api/v1/admin/questions/${q.id}/remove`).send({ reason: 'Uygunsuz içerik.' }).expect(204);
    expect(await open('alici', answered!.id)).toEqual({ href: null, notice: 'Bu soru kaldırıldı.' });
  });

  it('5b. sipariş: satıcıya yeni sipariş (e-postası da), alıcıya kargo; takip düzeltmesi yeni bildirim açmaz; iade talebi ve reddi', async () => {
    const l = await listing();
    const orderNo = await buy('alici', l.number);
    const pkg = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number: orderNo } }, select: { id: true } });

    const [received] = await rows('satici', 'ORDER_RECEIVED');
    expect(received).toMatchObject({ targetId: pkg.id, subject: l.title });
    expect(await open('satici', received!.id)).toEqual({ href: `/satislarim?sekme=tumu&q=${orderNo}`, notice: null });
    // Alıcı satıcının bildirimini açamaz
    await as('alici').post(`/api/v1/my/notifications/${received!.id}/open`).expect(404);
    await expect.poll(() => mailer.sent.filter((m) => m.to === testEmail('satici')).length).toBe(1);
    const sellerMail = mailer.sent.find((m) => m.to === testEmail('satici'))!;
    expect(sellerMail.subject).toBe(`Yeni sipariş: ${orderNo}`);
    expect(sellerMail.text).toContain(l.title);
    // Alıcının adresi satıcının e-postasında yok
    expect(sellerMail.text).not.toContain(ADDRESS.line);

    await as('satici').post(`/api/v1/my/sales/${pkg.id}/ship`).send({ carrier: 'ARAS', trackingNo: 'AR-1' }).expect(204);
    await as('satici').post(`/api/v1/my/sales/${pkg.id}/ship`).send({ carrier: 'ARAS', trackingNo: 'AR-2' }).expect(204);
    const shipped = await rows('alici', 'ORDER_SHIPPED');
    expect(shipped).toHaveLength(1);
    expect(await open('alici', shipped[0]!.id)).toEqual({ href: `/siparislerim/${orderNo}`, notice: null });

    await as('alici').post(`/api/v1/my/orders/packages/${pkg.id}/deliver`).expect(204);
    const { id: itemId } = await prisma.orderItem.findFirstOrThrow({ where: { packageId: pkg.id }, select: { id: true } });
    await as('alici').post(`/api/v1/my/orders/packages/${pkg.id}/return`).send({ items: [{ itemId, quantity: 1 }], reason: 'CHANGED_MIND' }).expect(204);
    expect(await rows('satici', 'RETURN_REQUESTED')).toHaveLength(1);
    await as('satici').post(`/api/v1/my/sales/${pkg.id}/return/reject`).send({ reason: 'Ürün kullanılmış geldi' }).expect(204);
    const [rejected] = await rows('alici', 'RETURN_REJECTED');
    expect(rejected).toMatchObject({ targetId: pkg.id });
    expect(JSON.stringify(await list('alici'))).not.toContain('kullanılmış');

    // İptal: alıcı iptal edince satıcıya, satıcı iptal edince alıcıya
    const l2 = await listing();
    const o2 = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number: await buy('alici2', l2.number) } }, select: { id: true } });
    await as('alici2').post(`/api/v1/my/orders/packages/${o2.id}/cancel`).send({ reason: 'CHANGED_MIND' }).expect(204);
    expect((await rows('satici', 'ORDER_CANCELLED_BY_BUYER')).map((n) => n.targetId)).toEqual([o2.id]);
    const l3 = await listing();
    const o3 = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number: await buy('alici2', l3.number) } }, select: { id: true } });
    await as('satici').post(`/api/v1/my/sales/${o3.id}/cancel`).send({ reason: 'OUT_OF_STOCK' }).expect(204);
    expect((await rows('alici2', 'ORDER_CANCELLED_BY_SELLER')).map((n) => n.targetId)).toEqual([o3.id]);
  });

  it('5c. değerlendirme satıcıya, yanıt yazara, kaldırma yazara (siparişine götürür); şikâyet sonucu yalnız "incelendi"', async () => {
    const l = await listing();
    const orderNo = await buy('alici', l.number);
    const pkg = await prisma.orderPackage.findFirstOrThrow({
      where: { order: { number: orderNo } },
      select: { id: true, items: { select: { id: true } } },
    });
    await as('satici').post(`/api/v1/my/sales/${pkg.id}/ship`).send({ carrier: 'ARAS', trackingNo: 'AR-3' }).expect(204);
    await as('alici').post(`/api/v1/my/orders/packages/${pkg.id}/deliver`).expect(204);
    const review = (
      await as('alici').post('/api/v1/my/reviews').field('orderItemId', pkg.items[0]!.id).field('rating', '2').field('comment', 'Ürün geç geldi, paketleme özensizdi.').expect(201)
    ).body as { id: string };
    const [received] = await rows('satici', 'REVIEW_RECEIVED');
    expect(received).toMatchObject({ targetId: review.id, subject: l.title });
    expect(await open('satici', received!.id)).toEqual({ href: `/ilan/${l.number}#degerlendirmeler`, notice: null });

    await as('satici').post(`/api/v1/reviews/${review.id}/reply`).send({ text: 'Geri bildiriminiz için teşekkürler.' }).expect(200);
    expect(await rows('alici', 'REVIEW_REPLIED')).toHaveLength(1);

    // Satıcı şikâyet eder, moderatör kaldırır: yazara "kaldırıldı", şikâyet edene "incelendi" (gerekçesiz, hedefsiz)
    await as('satici').post('/api/v1/reports').send({ type: 'REVIEW', reviewId: review.id, reason: 'INAPPROPRIATE' }).expect(200);
    const c = (await as('moderator').get(`/api/v1/admin/reports/degerlendirme/${review.id}`).expect(200)).body as ReportCaseDetail;
    await as('moderator')
      .post(`/api/v1/admin/reports/degerlendirme/${review.id}/decision`)
      .send({ decision: 'ACTION', reason: 'Hakaret içeriyor, kaldırıldı.', upTo: c.upTo, version: c.version })
      .expect(200);
    const [removed] = await rows('alici', 'REVIEW_REMOVED');
    expect(await open('alici', removed!.id)).toEqual({ href: `/siparislerim/${orderNo}`, notice: null });
    const [resolved] = await rows('satici', 'REPORT_RESOLVED');
    expect(resolved).toMatchObject({ targetId: null });
    expect(await open('satici', resolved!.id)).toEqual({ href: null, notice: null });
    expect(JSON.stringify(await list('satici'))).not.toContain('Hakaret');
    expect(JSON.stringify(await list('alici'))).not.toContain('Hakaret');
    // Değerlendirme artık yayında değil: satıcının eski bildirimi açıklama döner
    expect(await open('satici', received!.id)).toEqual({ href: null, notice: 'Bu değerlendirme artık yayında değil.' });
  });

  it('6. fiyat düşüşü favoriye ekleyene yeniden onayda gider, okunmadıkça birikir; artışta gitmez; ilan kapanınca açıklama', async () => {
    const l = await listing('satici', 'PUBLISHED', 500);
    await as('alici').put(`/api/v1/my/favorites/${l.number}`).expect((r) => expect([200, 204]).toContain(r.status));
    const reapprove = async (price: number) => {
      const p = await prisma.listing.update({ where: { id: l.id }, data: { status: 'PENDING_REVIEW', price }, select: { updatedAt: true } });
      await as('moderator').post(`/api/v1/admin/listings/${l.id}/approve`).send({ version: p.updatedAt.toISOString() }).expect(200);
    };
    await reapprove(450);
    let drops = await rows('alici', 'PRICE_DROPPED');
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ targetId: l.id, count: 1 });
    await reapprove(400);
    drops = await rows('alici', 'PRICE_DROPPED');
    expect(drops).toHaveLength(1);
    expect(drops[0]!.count).toBe(2);
    await reapprove(600);
    expect((await rows('alici', 'PRICE_DROPPED'))[0]!.count).toBe(2);
    // Favoriye eklemeyen ve sahibi bildirim almaz
    expect(await rows('baska', 'PRICE_DROPPED')).toHaveLength(0);
    expect(await rows('satici', 'PRICE_DROPPED')).toHaveLength(0);

    expect(await open('alici', drops[0]!.id)).toEqual({ href: `/ilan/${l.number}`, notice: null });
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
    expect(await open('alici', drops[0]!.id)).toEqual({ href: null, notice: 'Bu ilan artık yayında değil.' });
  });

  it('7. okunmuş eski bildirim temizlenir, okunmamış ve yeni okunmuş kalır', async () => {
    const old = new Date(Date.now() - (NOTIFICATION_KEEP_DAYS + 1) * DAY);
    const make = (readAt: Date | null) =>
      prisma.notification.create({
        data: { userId: userId.baska, type: 'LISTING_APPROVED', subject: 'Eski', targetId: randomUUID(), readAt, createdAt: old },
        select: { id: true },
      });
    const oldRead = await make(old);
    const oldUnread = await make(null);
    const recentRead = await make(new Date());
    await app.get(NotificationsService).cleanUp();
    const left = await prisma.notification.findMany({ where: { id: { in: [oldRead.id, oldUnread.id, recentRead.id] } }, select: { id: true } });
    expect(left.map((n) => n.id).sort()).toEqual([oldUnread.id, recentRead.id].sort());
  });

  it('8. tek bildirim silinir (başkasınınki 404); "okunmuşları sil" okunmamışa ve sayım anından sonra gelene dokunmaz', async () => {
    const make = (readAt: Date | null, createdAt = new Date(Date.now() - 60_000)) =>
      prisma.notification.create({
        data: { userId: userId.alici2, type: 'LISTING_APPROVED', subject: 'Silme', targetId: randomUUID(), readAt, createdAt },
        select: { id: true },
      });
    const one = await make(null);
    await as('baska').delete(`/api/v1/my/notifications/${one.id}`).expect(404);
    await as('alici2').delete(`/api/v1/my/notifications/${one.id}`).expect(204);
    await as('alici2').delete(`/api/v1/my/notifications/${one.id}`).expect(404);
    await as('alici2').delete('/api/v1/my/notifications/abc').expect(400);
    await anon().delete(`/api/v1/my/notifications/${randomUUID()}`).expect(401);

    const read = await make(new Date());
    const unreadOne = await make(null);
    const snapshot = await list('alici2');
    const later = await make(new Date(), new Date(Date.now() + 60_000));
    await as('alici2').post('/api/v1/my/notifications/delete-read').send({ asOf: snapshot.asOf }).expect(204);
    const ids = (await rows('alici2')).map((n) => n.id);
    expect(ids).not.toContain(read.id);
    expect(ids).toContain(unreadOne.id);
    expect(ids).toContain(later.id);
    await as('alici2').post('/api/v1/my/notifications/delete-read').send({}).expect(400);
  });

  /** Alıcı ilanı satın alır; sipariş numarası döner */
  async function buy(who: string, number: number): Promise<string> {
    const addressId = ((await as(who).post('/api/v1/my/addresses').send(ADDRESS).expect(201)).body as { id: string }).id;
    await as(who).post(`/api/v1/my/cart/items/${number}`).send({ quantity: 1 }).expect(200);
    const { total, contentKey } = ((await as(who).get('/api/v1/my/cart').expect(200)).body as { summary: { total: number; contentKey: string } }).summary;
    const res = await as(who)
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
      .expect(201);
    return (res.body as { number: string }).number;
  }
});
