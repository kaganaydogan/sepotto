/**
 * Karar #92 · Yönetim › Siparişler, iade itirazı ve kendiliğinden iptal. Gerçek (test) veritabanını kullanır; kendi hesaplarını,
 * kategorilerini ve ilanlarını oluşturur, sonunda yalnız kendi kurduğu kimlikleri siler.
 *
 * Kontrol listesi (karar #92):
 *   1. Yetki: moderatör ve üye yönetim sipariş uçlarını açamaz (403); yönetici taraf olduğu siparişe müdahale edemez, not yazamaz.
 *   2. Yönetici iptali: kargoya verilmemiş pakette; stok geri gelir, iki taraf "Sepotto iptal etti"yi gerekçe ve notla görür, ikisine
 *      bildirim gider, işlem geçmişine yazılır. İkinci iptal stoğu yeniden artırmaz. Karar #125: kargodaki
 *      paketin tutarı iade edilir, stok geri gelmez.
 *   3. Teslim edildi say: kargodaki pakette; alıcıya bildirim, iade süresi başlar.
 *   4. İtiraz: yalnız reddedilen iadeye, bir kez, 7 gün içinde, yalnız alıcı. Satıcıya bildirim; açık itiraz hesabı dondurmayı engeller.
 *      Alıcı haklı → iade onaylanır (satıcının adresi yoksa, buradaki gibi, tutar hemen ödenir); satıcı haklı → red geçerli. Karar iki tarafa gösterilir, ikinci karar 409.
 *   5. Kendiliğinden: son günden 3 iş günü sonra kargoya verilmeyen paket iptal (satıcı geç kaldı); 5 iş günü karara bağlanmayan itiraz
 *      alıcı lehine kapanır.
 *   6. Liste: dikkat süzgeçleri ve sayıları, durum, kişi, sipariş no ve tarih süzgeçleri; özet; detayda adres, ödeme ve not.
 *   7. Askı + açık satışları iptal: kargoya verilmemiş paketler iptal, kargodaki sürer; satıcı karnesi.
 *   8. Aynı pakete aynı anda alıcı iptali ve yönetici iptali: yalnız biri olur, stok bir kez döner.
 *   9. Karar #93: aşama sayıları, e-postayla arama, özetin alt bilgileri, detayda alıcı / satıcı bilgisi ve paketin bildirim kaydı;
 *      kendiliğinden iptal günü gelen pakette satıcıya bir kez uyarı (kargoya verilmişse gitmez).
 *  10. Karar #96: yönetici, satıcılarından biri olduğu siparişin öbür paketine de dokunamaz; uyarı taraması, günü gelmemiş paketler çok olsa da
 *      günü gelenleri atlamaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { LEGAL_VERSION, type AdminOrderDetail, type AdminOrdersPage, type AdminUserDetail, type OrderDetail } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { OrderSweeper } from '../src/orders/order-sweeper.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';
const DAY = 24 * 60 * 60 * 1000;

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

const ACCOUNTS = {
  satici: 'MEMBER',
  alici: 'MEMBER',
  yonetici: 'ADMIN',
  moderator: 'MODERATOR',
} as const;

describe('Karar #92 · Yönetim › Siparişler ve iade itirazı (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sweeper: OrderSweeper;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };
  let addressId = '';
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
    sweeper = app.get(OrderSweeper);
    const passwordHash = await hashPassword(PASSWORD);
    for (const [name, role] of Object.entries(ACCOUNTS)) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: `${runId}${name}`, role, status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.92.0.${++ipSeq}`)
          .send({ email: testEmail(name), password: PASSWORD }),
      );
    }
    // Karar #93: müdahaleler şifre doğrulaması ister (bu oturumda 15 dakika)
    await request(app.getHttpServer())
      .post('/api/v1/my/account/confirm-password')
      .set('Cookie', `${SESSION_COOKIE}=${sid.yonetici}`)
      .set('X-Forwarded-For', `10.92.0.${++ipSeq}`)
      .send({ password: PASSWORD })
      .expect(200);
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
    addressId = (await as('alici').post('/api/v1/my/addresses', ADDRESS).expect(201)).body.id as string;
  });

  afterAll(async () => {
    const userIds = Object.values(userId);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { userId: { in: userIds } } }),
      prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } }),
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
    const ip = () => `10.92.1.${++ipSeq % 250}`;
    return {
      get: (p: string) => a.get(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      post: (p: string, body?: object) => a.post(p).set('Cookie', c).set('X-Forwarded-For', ip()).send(body),
    };
  };

  let seq = 0;
  async function listing(data: Partial<Prisma.ListingUncheckedCreateInput> = {}) {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId.satici,
        categoryId: category.sub,
        title: `${runId} yönetim ilanı ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price: 100,
        condition: 'NEW',
        city: 'İzmir',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        stock: 5,
        ...data,
      },
      select: { id: true, number: true },
    });
  }

  const stockOf = async (id: string) => (await prisma.listing.findUniqueOrThrow({ where: { id }, select: { stock: true } })).stock;

  /** Alıcı ilanı sepete koyup sipariş verir; tek paketin kimliği ve sipariş no döner */
  async function order(listingNo: number, quantity = 1) {
    await as('alici').post(`/api/v1/my/cart/items/${listingNo}`, { quantity }).expect(200);
    const { total, contentKey } = ((await as('alici').get('/api/v1/my/cart').expect(200)).body as { summary: { total: number; contentKey: string } })
      .summary;
    const { number } = (
      await as('alici')
        .post('/api/v1/my/orders', {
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
    const pkg = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number } }, select: { id: true } });
    return { number, id: pkg.id };
  }

  const buyerView = async (number: string) => ((await as('alici').get(`/api/v1/my/orders/${number}`).expect(200)).body as OrderDetail).packages[0]!;
  const adminView = async (number: string) => (await as('yonetici').get(`/api/v1/admin/orders/${number}`).expect(200)).body as AdminOrderDetail;
  const adminList = async (query: string) => (await as('yonetici').get(`/api/v1/admin/orders?${query}`).expect(200)).body as AdminOrdersPage;
  const notices = (who: string, type: string) => prisma.notification.count({ where: { userId: userId[who], type: type as never } });
  const SHIP = { carrier: 'ARAS', trackingNo: '4021 9937 118' };
  const CANCEL = { reason: 'SELLER_UNRESPONSIVE', note: 'Satıcıya iki gün ulaşılamadı.' };

  /** Teslim edilmiş, iadesi istenmiş ve reddedilmiş paket */
  async function rejectedReturn(stock = 3) {
    const l = await listing({ stock });
    const o = await order(l.number);
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(204);
    const item = await prisma.orderItem.findFirstOrThrow({ where: { packageId: o.id }, select: { id: true } });
    await as('alici')
      .post(`/api/v1/my/orders/packages/${o.id}/return`, { items: [{ itemId: item.id, quantity: 1 }], reason: 'DEFECTIVE', note: 'Ekranı çizik geldi.' })
      .expect(204);
    await as('satici').post(`/api/v1/my/sales/${o.id}/return/reject`, { reason: 'Ürün gönderirken sağlamdı, fotoğrafı var.' }).expect(204);
    return { ...o, listingId: l.id };
  }

  /** Paketin son iadesine itiraz (iadesi yoksa var olmayan bir kimlikle) */
  const objection = async (who: string, packageId: string, status: number, body: object = DISPUTE) => {
    const r = await prisma.orderReturn.findFirst({ where: { packageId }, orderBy: { requestedAt: 'desc' }, select: { id: true } });
    return as(who).post(`/api/v1/my/orders/packages/${packageId}/dispute`, { returnId: r?.id ?? packageId, ...body }).expect(status);
  };
  const DISPUTE = { note: 'Fotoğraflar ekte, ekran kutudan çizik çıktı.' };
  /** Son iadenin (en çok bir) itirazı */
  const disputeOf = (p: OrderDetail['packages'][number]) => p.returns.at(-1)?.disputes[0] ?? null;

  it('1. yetki: moderatör ve üye açamaz; yönetici taraf olduğu siparişe müdahale edemez', async () => {
    const l = await listing();
    const o = await order(l.number);
    for (const who of ['moderator', 'alici', 'satici']) {
      await as(who).get('/api/v1/admin/orders').expect(403);
      await as(who).get('/api/v1/admin/orders/summary').expect(403);
      await as(who).get(`/api/v1/admin/orders/${o.number}`).expect(403);
      await as(who).post(`/api/v1/admin/orders/packages/${o.id}/cancel`, CANCEL).expect(403);
      await as(who).post(`/api/v1/admin/orders/${o.number}/notes`, { text: 'not' }).expect(403);
    }
    expect((await buyerView(o.number)).status).toBe('PLACED');

    // Yöneticinin kendi ilanından verilen sipariş: yönetici satıcı, müdahale ve not yok
    const own = await listing({ ownerId: userId.yonetici });
    const mine = await order(own.number);
    const d = await adminView(mine.number);
    expect(d.conflict).toBe(true);
    expect(d.packages[0]!.can).toEqual({ cancel: false, deliver: false, decide: false });
    expect((await as('yonetici').post(`/api/v1/admin/orders/packages/${mine.id}/cancel`, CANCEL).expect(403)).body.code).toBe('ORDER_CONFLICT');
    expect((await as('yonetici').post(`/api/v1/admin/orders/${mine.number}/notes`, { text: 'Kendi siparişim' }).expect(403)).body.code).toBe(
      'ORDER_CONFLICT',
    );
    expect((await buyerView(mine.number)).status).toBe('PLACED');

    // Şifresi doğrulanmamış yönetici oturumu müdahale edemez (karar #93)
    const fresh = sidFrom(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `10.92.0.${++ipSeq}`)
        .send({ email: testEmail('yonetici'), password: PASSWORD }),
    );
    const reauth = await request(app.getHttpServer())
      .post(`/api/v1/admin/orders/packages/${o.id}/cancel`)
      .set('Cookie', `${SESSION_COOKIE}=${fresh}`)
      .set('X-Forwarded-For', `10.92.1.${++ipSeq % 250}`)
      .send(CANCEL)
      .expect(403);
    expect(reauth.body.code).toBe('REAUTH_REQUIRED');

    // Olmayan sipariş / paket 404; bozuk numara 400; sıkı şema fazladan alanı reddeder
    await as('yonetici').get('/api/v1/admin/orders/SP-00000000').expect(404);
    await as('yonetici').get('/api/v1/admin/orders/12345').expect(400);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${randomUUID()}/cancel`, CANCEL).expect(404);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/cancel`, { ...CANCEL, status: 'CANCELLED' }).expect(400);
  });

  it('2. yönetici iptali: stok döner, iki taraf görür ve bildirim alır, işlem geçmişine yazılır', async () => {
    const l = await listing({ stock: 3 });
    const o = await order(l.number, 2);
    expect(await stockOf(l.id)).toBe(1);

    // Kısa not ve bilinmeyen gerekçe reddedilir
    expect((await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/cancel`, { ...CANCEL, note: 'kısa' }).expect(400)).body.fieldErrors).toHaveProperty(
      'note',
    );
    await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/cancel`, { ...CANCEL, reason: 'SELLER_LATE' }).expect(400);

    await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/cancel`, CANCEL).expect(204);
    expect(await stockOf(l.id)).toBe(3);
    const p = await buyerView(o.number);
    expect(p).toMatchObject({ status: 'CANCELLED', cancel: { by: 'PLATFORM', reason: 'SELLER_UNRESPONSIVE', note: CANCEL.note } });
    expect(p.events.at(-1)).toMatchObject({ status: 'CANCELLED', actor: 'PLATFORM' });
    const sale = ((await as('satici').get('/api/v1/my/sales?sekme=iptal').expect(200)).body as { items: { id: string; cancel: unknown }[] }).items.find(
      (s) => s.id === o.id,
    );
    expect(sale?.cancel).toMatchObject({ by: 'PLATFORM', note: CANCEL.note });
    expect(await notices('alici', 'ORDER_CANCELLED_BY_SEPOTTO')).toBe(1);
    expect(await notices('satici', 'SALE_CANCELLED_BY_SEPOTTO')).toBe(1);
    // Satıcıya sipariş e-postasını sipariş işlemi gönderdi: geçmişte "gitti" görünür
    const received = (await adminView(o.number)).packages[0]!.notices.find((n) => n.type === 'ORDER_RECEIVED');
    expect(received).toMatchObject({ emailPending: true });
    expect(received?.emailedAt).not.toBeNull();
    const log = await prisma.auditLog.findFirstOrThrow({ where: { actorId: userId.yonetici, action: 'order.cancel' }, orderBy: { createdAt: 'desc' } });
    expect(log).toMatchObject({ targetType: 'order', reason: CANCEL.note, metadata: { number: o.number, packageId: o.id, reason: 'SELLER_UNRESPONSIVE' } });

    // İkinci iptal 409, stok yeniden artmaz; kargodaki pakette tutar iade edilir, stok gelmez
    expect((await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/cancel`, CANCEL).expect(409)).body.code).toBe('PACKAGE_STATE_CHANGED');
    expect(await stockOf(l.id)).toBe(3);
    const l2 = await listing();
    const o2 = await order(l2.number);
    await as('satici').post(`/api/v1/my/sales/${o2.id}/ship`, SHIP).expect(204);
    expect((await adminView(o2.number)).packages[0]!.can).toEqual({ cancel: true, deliver: true, decide: false });
    await as('yonetici').post(`/api/v1/admin/orders/packages/${o2.id}/cancel`, CANCEL).expect(204);
    expect(await buyerView(o2.number)).toMatchObject({ status: 'CANCELLED', refunded: 100, cancel: { by: 'PLATFORM', note: CANCEL.note } });
    expect(await stockOf(l2.id)).toBe(4);
    expect(await prisma.auditLog.count({ where: { actorId: userId.yonetici, action: 'order.refund' } })).toBe(1);
    expect((await adminView(o2.number)).packages[0]!.can).toEqual({ cancel: false, deliver: false, decide: false });
  });

  it('3. teslim edildi say: kargodaki pakette; alıcıya bildirim, iade süresi başlar', async () => {
    const l = await listing();
    const o = await order(l.number);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/deliver`, { note: 'Kargo teslim etti, kayıt düşmedi.' }).expect(409);
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/deliver`, { note: 'Kargo teslim etti, kayıt düşmedi.' }).expect(204);
    const p = await buyerView(o.number);
    expect(p.status).toBe('DELIVERED');
    expect(p.events.at(-1)).toMatchObject({ status: 'DELIVERED', actor: 'PLATFORM', reason: null });
    expect(p.returnDeadline).not.toBeNull();
    expect(await notices('alici', 'ORDER_MARKED_DELIVERED')).toBe(1);
    expect(await prisma.auditLog.count({ where: { actorId: userId.yonetici, action: 'order.deliver' } })).toBe(1);
  });

  it('4. itiraz: yalnız reddedilen iadeye, bir kez, süresinde; karar iki tarafa görünür, stok kendiliğinden artmaz', async () => {
    // Reddedilmemiş pakete itiraz edilemez; satıcı itiraz edemez
    const l0 = await listing();
    const plain = await order(l0.number);
    await objection('alici', plain.id, 409);

    const a = await rejectedReturn(3);
    expect(await stockOf(a.listingId)).toBe(2);
    await objection('satici', a.id, 404);
    expect(disputeOf(await buyerView(a.number))).toBeNull();
    // Açıklama zorunlu
    await objection('alici', a.id, 400, {});

    // Açıklama sınırı
    await objection('alici', a.id, 400, { note: 'x'.repeat(1001) });
    await objection('alici', a.id, 204);
    expect((await objection('alici', a.id, 409)).body.code).toBe('DISPUTE_EXISTS');
    expect(await notices('satici', 'DISPUTE_OPENED')).toBe(1);
    expect(disputeOf(await buyerView(a.number))).toMatchObject({ kind: 'RETURN_REJECTED', note: DISPUTE.note, decision: null });

    // Açık itiraz hesabı dondurmayı engeller (iki taraf için de süren iş)
    const blockers = (await as('alici').get('/api/v1/my/account/blockers').expect(200)).body as { packageId: string }[];
    expect(blockers.map((b) => b.packageId)).toContain(a.id);

    // Yönetim listesinde "itiraz" süzgecinde
    expect((await adminList('dikkat=itiraz')).items.map((i) => i.id)).toContain(a.id);
    expect((await adminView(a.number)).packages[0]!.can.decide).toBe(true);

    // Alıcı haklı: İade edildi, iki tarafa bildirim, karar görünür
    await as('yonetici').post(`/api/v1/admin/orders/packages/${a.id}/dispute`, { outcome: 'BUYER', note: 'Fotoğraflar kusuru gösteriyor.' }).expect(204);
    expect(await stockOf(a.listingId)).toBe(2);
    const won = await buyerView(a.number);
    expect(won.status).toBe('RETURNED');
    expect(disputeOf(won)?.decision).toMatchObject({ by: 'PLATFORM', outcome: 'BUYER', note: 'Fotoğraflar kusuru gösteriyor.' });
    expect(won.events.at(-1)).toMatchObject({ status: 'RETURNED', actor: 'PLATFORM' });
    expect(await notices('alici', 'DISPUTE_DECIDED')).toBe(1);
    expect(await notices('satici', 'SALE_DISPUTE_DECIDED')).toBe(1);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${a.id}/dispute`, { outcome: 'SELLER', note: 'Fikir değiştirdim.' }).expect(409);
    expect(await stockOf(a.listingId)).toBe(2);

    // Satıcı haklı: paket Teslim edildi kalır, stok dönmez, ikinci karar 409
    const b = await rejectedReturn(3);
    await objection('alici', b.id, 204);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${b.id}/dispute`, { outcome: 'SELLER', note: 'Gönderim videosu ürünü sağlam gösteriyor.' }).expect(204);
    const lost = await buyerView(b.number);
    expect(lost.status).toBe('DELIVERED');
    expect(disputeOf(lost)?.decision).toMatchObject({ outcome: 'SELLER', note: 'Gönderim videosu ürünü sağlam gösteriyor.' });
    expect(await stockOf(b.listingId)).toBe(2);
    await as('yonetici').post(`/api/v1/admin/orders/packages/${b.id}/dispute`, { outcome: 'BUYER', note: 'Yeniden bakıldı.' }).expect(409);
    expect(await prisma.auditLog.count({ where: { actorId: userId.yonetici, action: { in: ['order.dispute-buyer', 'order.dispute-seller'] } } })).toBe(2);

    // Süre: redden 7 gün sonra itiraz edilemez
    const c = await rejectedReturn(3);
    await prisma.orderReturn.updateMany({ where: { packageId: c.id }, data: { rejectedAt: new Date(Date.now() - 7 * DAY - 60_000) } });
    expect((await objection('alici', c.id, 409)).body.code).toBe('DISPUTE_WINDOW_CLOSED');
  });

  it('5. kendiliğinden: geç kalan paket iptal, karara bağlanmayan itiraz alıcı lehine', async () => {
    // Son gün 2 gün önce: gecikmede ama iptal günü gelmedi
    const l1 = await listing({ stock: 2 });
    const late = await order(l1.number);
    const twoDaysAgo = new Date(Date.now() - 2 * DAY);
    await prisma.orderPackage.update({ where: { id: late.id }, data: { shipBy: new Date(twoDaysAgo.toISOString().slice(0, 10)) } });
    await sweeper.sweep();
    expect((await buyerView(late.number)).status).toBe('PLACED');
    const lateRow = (await adminList('dikkat=gecikme')).items.find((i) => i.id === late.id);
    expect(lateRow?.lateDays).toBeGreaterThanOrEqual(1);

    // Son gün 10 gün önce: kendiliğinden iptal, stok döner, iki tarafa bildirim
    await prisma.orderPackage.update({ where: { id: late.id }, data: { shipBy: new Date(new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10)) } });
    await sweeper.sweep();
    const p = await buyerView(late.number);
    expect(p).toMatchObject({ status: 'CANCELLED', cancel: { by: 'SYSTEM', reason: 'SELLER_LATE' } });
    expect(await stockOf(l1.id)).toBe(2);
    expect(await notices('alici', 'ORDER_CANCELLED_BY_SEPOTTO')).toBeGreaterThanOrEqual(1);

    // İtiraz 10 gün önce açılmış: alıcı lehine kapanır (sistem)
    const d = await rejectedReturn(3);
    await objection('alici', d.id, 204);
    await prisma.dispute.updateMany({ where: { packageId: d.id }, data: { openedAt: new Date(Date.now() - 10 * DAY) } });
    await sweeper.sweep();
    const auto = await buyerView(d.number);
    expect(auto.status).toBe('RETURNED');
    expect(disputeOf(auto)?.decision).toMatchObject({ by: 'SYSTEM', outcome: 'BUYER', note: null });
    expect(await stockOf(d.listingId)).toBe(2);
  });

  it('6. liste süzgeçleri, özet ve detay; iç not yalnız yönetimde', async () => {
    const l = await listing();
    const o = await order(l.number);

    const byNumber = await adminList(`q=${o.number}`);
    expect(byNumber.items.map((i) => i.id)).toEqual([o.id]);
    expect((await adminList(`q=${o.number.slice(3)}`)).items.map((i) => i.id)).toContain(o.id);
    // Kalem sayısı pakete göre: tek ürünlü ve iki ürünlü sipariş yan yana (karar #117)
    await as('alici').post(`/api/v1/my/cart/items/${(await listing()).number}`, { quantity: 1 }).expect(200);
    const two = await order((await listing()).number, 2);
    const counts = new Map((await adminList(`kullanici=${userId.alici}`)).items.map((i) => [i.id, i.itemCount]));
    expect([counts.get(o.id), counts.get(two.id)]).toEqual([1, 2]);
    const byName = await adminList(`q=${encodeURIComponent(`${runId}alici`)}`);
    expect(byName.items.length).toBeGreaterThan(0);
    expect(byName.items.every((i) => i.buyer.id === userId.alici || i.seller.id === userId.alici)).toBe(true);
    const byUser = await adminList(`kullanici=${userId.satici}`);
    expect(byUser.items.every((i) => i.seller.id === userId.satici || i.buyer.id === userId.satici)).toBe(true);
    expect(
      (await adminList(`kullanici=${userId.satici}&asama=kargo-bekleyen`)).items.every((i) => i.status === 'PLACED' || i.status === 'PREPARING'),
    ).toBe(true);
    await as('yonetici').get('/api/v1/admin/orders?durum=alindi').expect(200); // eski süzgeç yok sayılır (sıkı değil, sorgu)
    await as('yonetici').get('/api/v1/admin/orders?asama=hepsi').expect(400);

    const today = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    expect((await adminList(`from=${today}&to=${today}&kullanici=${userId.alici}`)).items.map((i) => i.id)).toContain(o.id);
    expect((await adminList(`from=2020-01-01&to=2020-01-31&kullanici=${userId.alici}`)).total).toBe(0);
    await as('yonetici').get('/api/v1/admin/orders?from=2026-12-16&to=2026-12-15').expect(400);
    await as('yonetici').get('/api/v1/admin/orders?dikkat=hepsi').expect(400);

    // Satır: e-posta ve telefon yok
    const row = byNumber.items[0]!;
    expect(JSON.stringify(row)).not.toContain(ADDRESS.phone);
    expect(JSON.stringify(row)).not.toContain('@sepotto.test');
    expect(row).toMatchObject({ orderNumber: o.number, status: 'PLACED', itemCount: 1, dispute: null });

    const summary = (await as('yonetici').get('/api/v1/admin/orders/summary').expect(200)).body as { today: { orders: number }; open: number };
    expect(summary.today.orders).toBeGreaterThan(0);
    expect(summary.open).toBeGreaterThan(0);

    // Detay: adres, ödeme, alıcının e-postası; not ekle
    const d = await adminView(o.number);
    expect(d).toMatchObject({
      buyer: { id: userId.alici, email: testEmail('alici') },
      shippingAddress: { phone: ADDRESS.phone },
      billingAddress: null,
      payment: { cardLast4: '4242', installments: 1 },
      conflict: false,
    });
    expect(d.packages[0]!.autoCancelDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await as('yonetici').post(`/api/v1/admin/orders/${o.number}/notes`, { text: '   ' }).expect(400);
    const note = (await as('yonetici').post(`/api/v1/admin/orders/${o.number}/notes`, { text: 'Satıcıyı aradım, yarın kargolayacak.' }).expect(201)).body;
    expect(note).toMatchObject({ text: 'Satıcıyı aradım, yarın kargolayacak.', author: `Test ${runId}yonetici` });
    expect((await adminView(o.number)).notes.map((n) => n.text)).toEqual(['Satıcıyı aradım, yarın kargolayacak.']);
    expect(JSON.stringify((await as('alici').get(`/api/v1/my/orders/${o.number}`).expect(200)).body)).not.toContain('yarın kargolayacak');
  });

  it('7. askı + açık satışları iptal; satıcı karnesi', async () => {
    const card = (await as('yonetici').get(`/api/v1/admin/users/${userId.satici}`).expect(200)).body as AdminUserDetail;
    expect(card.seller).toMatchObject({ days: 90 });
    expect(card.seller!.sales).toBeGreaterThan(0);
    expect(card.seller!.disputes).toBeGreaterThanOrEqual(3);
    expect(card.seller!.disputesLost).toBeGreaterThanOrEqual(2);
    expect(card.seller!.lateCancels).toBeGreaterThanOrEqual(1);
    expect(card.seller!.openToShip).toBeGreaterThan(0);
    expect((await as('yonetici').get(`/api/v1/admin/users/${userId.alici}`).expect(200)).body.seller).toBeNull();
    // Kullanıcıyı görebilen ama siparişi göremeyen ekip üyesine satış karnesi gitmez
    const extra = await prisma.userPermission.create({
      data: { userId: userId.moderator, permission: 'user.view', reason: 'Karne denemesi', grantedById: userId.yonetici },
      select: { id: true },
    });
    const limited = (await as('moderator').get(`/api/v1/admin/users/${userId.satici}`).expect(200)).body as AdminUserDetail;
    expect(limited).toMatchObject({ seller: null, activity: { sales: null, orders: null } });
    await prisma.userPermission.delete({ where: { id: extra.id } });

    const l = await listing({ stock: 4 });
    const open = await order(l.number);
    const shipped = await order(l.number);
    await as('satici').post(`/api/v1/my/sales/${shipped.id}/ship`, SHIP).expect(204);
    expect(await stockOf(l.id)).toBe(2);
    // Listenin kargo sütunu (karar #105): firmanın adı ve takip numarası; kargolanmamış pakette ikisi de boş
    const kargo = async (number: string) => (await adminList(`q=${number}`)).items.map((i) => [i.carrier, i.trackingNo]);
    expect(await kargo(shipped.number)).toEqual([[expect.stringMatching(/aras/i), expect.stringMatching(/^4021/)]]);
    expect(await kargo(open.number)).toEqual([[null, null]]);

    await as('yonetici')
      .post(`/api/v1/admin/users/${userId.satici}/suspend`, { reason: 'Sahte ilan şüphesi inceleniyor.', cancelOpenSales: true })
      .expect(200);
    expect((await buyerView(open.number)).cancel).toMatchObject({ by: 'PLATFORM', reason: 'SELLER_SUSPENDED', note: null });
    expect((await buyerView(shipped.number)).status).toBe('SHIPPED');
    expect(await stockOf(l.id)).toBe(3);
    expect(await prisma.orderPackage.count({ where: { sellerId: userId.satici, status: { in: ['PLACED', 'PREPARING'] } } })).toBe(0);
    // Askı gerekçesi alıcıya gösterilmez
    expect(JSON.stringify(await buyerView(open.number))).not.toContain('Sahte ilan');
  });

  it('9. aşama sayıları, e-postayla arama, özet, detay bilgileri ve satıcıya iptal uyarısı', async () => {
    await prisma.user.update({ where: { id: userId.satici }, data: { status: 'ACTIVE', statusReason: null, phone: '05000002233' } });
    // 7. testteki askı satıcının oturumlarını kapattı: yeniden giriş
    sid.satici = sidFrom(
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `10.92.0.${++ipSeq}`)
        .send({ email: testEmail('satici'), password: PASSWORD }),
    );
    const l = await listing({ stock: 3 });
    const o = await order(l.number);

    // Aşama sayıları: her aşamanın sayısı o aşamaya süzülen listenin toplamıyla aynı; toplamları "tümü"
    const page = await adminList(`kullanici=${userId.alici}`);
    for (const st of ['kargo-bekleyen', 'kargoda', 'teslim', 'iade', 'iptal'] as const) {
      expect((await adminList(`kullanici=${userId.alici}&asama=${st}`)).total).toBe(page.stages[st]);
    }
    expect(page.stages.tumu).toBe(page.total);
    expect(Object.entries(page.stages).filter(([k]) => k !== 'tumu').reduce((a, [, n]) => a + n, 0)).toBe(page.stages.tumu);

    // E-postayla arama
    expect((await adminList(`q=${encodeURIComponent(testEmail('alici'))}`)).items.map((i) => i.id)).toContain(o.id);

    // Özet: kargo bekleyen sayısı ve alt bilgiler
    const sum = (await as('yonetici').get('/api/v1/admin/orders/summary').expect(200)).body as {
      toShip: number;
      dueToday: number;
      cancelTomorrow: number;
    };
    expect(sum.toShip).toBeGreaterThan(0);
    expect(sum.dueToday).toBeGreaterThanOrEqual(0);

    // Detay: alıcının sipariş / iade sayısı, satıcının iletişimi ve karnesi, paketin bildirim kaydı (satıcıya "yeni sipariş")
    const d = await adminView(o.number);
    expect(d.buyer.orders).toBeGreaterThan(1);
    expect(d.buyer.returns).toBeGreaterThanOrEqual(2);
    const pk = d.packages[0]!;
    expect(pk.seller).toMatchObject({ email: testEmail('satici'), phone: '05000002233' });
    expect(pk.seller.card.sales).toBeGreaterThan(0);
    expect(pk.notices).toEqual([expect.objectContaining({ to: 'SELLER', type: 'ORDER_RECEIVED' })]);

    // Uyarı: son günü 4 gün önce (kendiliğinden iptal günü bugün ya da yarın: hafta sonuna göre). Bugün olacak biçimde ayarlanır.
    const toWarn = await order(l.number);
    const shipped = await order(l.number);
    const { autoCancelDay, istanbulDay } = await import('@sepotto/shared');
    const now = new Date();
    const todayIso = (() => {
      const t = istanbulDay(now);
      return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
    })();
    let shipBy: Date | null = null;
    for (let back = 2; back <= 8 && !shipBy; back++) {
      const cand = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back));
      const c = autoCancelDay({ year: cand.getUTCFullYear(), month: cand.getUTCMonth() + 1, day: cand.getUTCDate() });
      if (`${c.year}-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}` === todayIso) shipBy = cand;
    }
    if (shipBy) {
      await prisma.orderPackage.updateMany({ where: { id: { in: [toWarn.id, shipped.id] } }, data: { shipBy } });
      await as('satici').post(`/api/v1/my/sales/${shipped.id}/ship`, SHIP).expect(204);
      const before = await notices('satici', 'SALE_CANCEL_WARNING');
      await sweeper.sweep(now);
      await sweeper.sweep(now); // ikinci tarama yeniden göndermez
      expect(await notices('satici', 'SALE_CANCEL_WARNING')).toBe(before + 1);
      expect((await prisma.orderPackage.findUniqueOrThrow({ where: { id: toWarn.id }, select: { lateWarnedAt: true } })).lateWarnedAt).not.toBeNull();
      expect((await prisma.orderPackage.findUniqueOrThrow({ where: { id: shipped.id }, select: { lateWarnedAt: true } })).lateWarnedAt).toBeNull();
      expect((await buyerView(toWarn.number)).status).toBe('PLACED'); // iptal yarın
    }
  });

  it('10. her yerden arama (karar #93): yönetici sipariş, ilan, kişi bulur; moderatör yalnız ilan; üye hiç', async () => {
    const l = await listing();
    const o = await order(l.number);
    const digits = o.number.replace(/^SP-/, '');
    type Found = { listings: { id: string }[]; orders: { number: string }[]; users: { id: string }[] };
    const search = async (who: string, q: string) =>
      (await as(who).get(`/api/v1/admin/search?q=${encodeURIComponent(q)}`).expect(200)).body as Found;

    expect((await search('yonetici', o.number)).orders.map((x) => x.number)).toContain(o.number);
    expect((await search('yonetici', digits)).orders.map((x) => x.number)).toContain(o.number);
    expect((await search('yonetici', String(l.number))).listings.map((x) => x.id)).toContain(l.id);
    const byMail = await search('yonetici', testEmail('alici'));
    expect(byMail.users.map((x) => x.id)).toContain(userId.alici);
    expect(byMail.orders.map((x) => x.number)).toContain(o.number);
    // Satıcının e-postasıyla da: satışları gelir
    expect((await search('yonetici', testEmail('satici'))).orders.map((x) => x.number)).toContain(o.number);

    // Moderatör: ilan evet, sipariş ve kişi hiç (alanlar boş döner)
    const mod = await search('moderator', testEmail('alici'));
    expect(mod.orders).toEqual([]);
    expect(mod.users).toEqual([]);
    expect((await search('moderator', String(l.number))).listings.map((x) => x.id)).toContain(l.id);
    expect((await search('moderator', o.number)).orders).toEqual([]);

    for (const who of ['alici', 'satici']) await as(who).get('/api/v1/admin/search?q=abc').expect(403);
    await request(app.getHttpServer()).get('/api/v1/admin/search?q=abc').expect(401);
    // Şema: boş ya da çok uzun sorgu 400
    await as('yonetici').get('/api/v1/admin/search?q=').expect(400);
    await as('yonetici').get(`/api/v1/admin/search?q=${'a'.repeat(101)}`).expect(400);
  });

  it('8. aynı anda alıcı iptali ve yönetici iptali: yalnız biri olur, stok bir kez döner', async () => {
    await prisma.user.update({ where: { id: userId.satici }, data: { status: 'ACTIVE', statusReason: null } });
    const l = await listing({ stock: 2 });
    const o = await order(l.number);
    expect(await stockOf(l.id)).toBe(1);
    const [x, y] = await Promise.all([
      as('alici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'CHANGED_MIND' }),
      as('yonetici').post(`/api/v1/admin/orders/packages/${o.id}/cancel`, CANCEL),
    ]);
    expect([x.status, y.status].sort()).toEqual([204, 409]);
    expect(await stockOf(l.id)).toBe(2);
  });

  it('11. iki satıcılı sipariş: satıcılardan biri olan yönetici öbür paketi iptal edemez, askıyla da iptal olmaz', async () => {
    const theirs = await listing({ stock: 4 });
    const mine = await listing({ ownerId: userId.yonetici });
    await as('alici').post(`/api/v1/my/cart/items/${mine.number}`, { quantity: 1 }).expect(200);
    const { number } = await order(theirs.number);
    const pkg = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number }, sellerId: userId.satici }, select: { id: true } });
    const res = await as('yonetici').post(`/api/v1/admin/orders/packages/${pkg.id}/cancel`, CANCEL).expect(403);
    expect(res.body.code).toBe('ORDER_CONFLICT');

    const plain = await order(theirs.number); // yöneticinin taraf olmadığı sipariş: askıyla iptal olur
    await as('yonetici')
      .post(`/api/v1/admin/users/${userId.satici}/suspend`, { reason: 'Sahte ilan şüphesi inceleniyor.', cancelOpenSales: true })
      .expect(200);
    const statusOf = async (id: string) => (await prisma.orderPackage.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
    expect([await statusOf(pkg.id), await statusOf(plain.id)]).toEqual(['PLACED', 'CANCELLED']);
    expect(await stockOf(theirs.id)).toBe(3);
    await prisma.user.update({ where: { id: userId.satici }, data: { status: 'ACTIVE', statusReason: null } });
  });

  it('12. iptal uyarısı: günü gelmemiş 200’den çok gecikmiş paket, günü gelen paketin uyarısını engellemez', async () => {
    const { autoCancelDay } = await import('@sepotto/shared');
    // Sabit gün: 16 Aralık 2026 çarşamba, 12.00 TSİ (resmî tatil yok)
    const now = new Date('2026-12-16T09:00:00Z');
    const cancelDay = (d: Date) => {
      const c = autoCancelDay({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
      return Date.UTC(c.year, c.month - 1, c.day);
    };
    const today = Date.UTC(2026, 11, 16);
    const back = Array.from({ length: 7 }, (_, i) => new Date(today - (i + 2) * DAY));
    const dueDay = back.find((d) => cancelDay(d) === today)!;
    const laterDay = back.find((d) => cancelDay(d) > today)!;
    expect([dueDay, laterDay].every(Boolean)).toBe(true);

    const l = await listing({ stock: 3 });
    const template = await order(l.number);
    const { id: _id, number: _number, idempotencyKey: _key, ...base } = await prisma.order.findUniqueOrThrow({ where: { number: template.number } });
    const fillers = Array.from({ length: 205 }, (_, i) => ({ id: randomUUID(), number: `SP-${runId.slice(0, 4)}${1000 + i}` }));
    await prisma.order.createMany({
      data: fillers.map((f) => ({
        ...base,
        ...f,
        idempotencyKey: randomUUID(),
        shippingAddress: base.shippingAddress as Prisma.InputJsonValue,
        billingAddress: base.billingAddress as Prisma.InputJsonValue,
      })) as Prisma.OrderCreateManyInput[],
    });
    await prisma.orderPackage.createMany({
      data: fillers.map((f) => ({ orderId: f.id, sellerId: userId.satici, itemsTotal: 100, shippingFee: 0, shipBy: laterDay })),
    });
    const target = await order(l.number);
    await prisma.orderPackage.update({ where: { id: target.id }, data: { shipBy: dueDay } });
    await sweeper.sweep(now);
    expect((await prisma.orderPackage.findUniqueOrThrow({ where: { id: target.id }, select: { lateWarnedAt: true } })).lateWarnedAt).not.toBeNull();
    expect(await prisma.orderPackage.count({ where: { orderId: { in: fillers.map((f) => f.id) }, lateWarnedAt: { not: null } } })).toBe(0);
  });
});
