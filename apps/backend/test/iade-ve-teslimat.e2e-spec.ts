/**
 * Karar #124, #125, #126 · ürün seçerek iade, iadenin adımları, ulaşmayan paket ve satıcı başına tek kargo ücreti. Gerçek (test)
 * veritabanını kullanır; kendi hesaplarını, kategorilerini ve ilanlarını oluşturur, sonunda yalnız kendi kurduğu kimlikleri siler.
 *
 * Kontrol listesi:
 *   1. Ürün ve adet seçilerek iade: onay (adres, firma) → alıcı gönderir → satıcı alır; tutar yalnız seçilenler, paket Teslim edildi'ye
 *      döner. Kalanlar da iade edilince paket İade edildi, iadelerin toplamı kargo dahil ödenen tutar. Satıcının telefonu gitmez.
 *   2. Sınırlar: başka paketin ürünü, fazla adet, aynı ürün iki kez, boş seçim; başkasının adresi; üçüncü kişi 404; sırası gelmemiş işlem 409.
 *   3. Vazgeçme: kargoya verilene kadar; sonra yeniden istenebilir.
 *   4. İade edilen üründe sorun: tutar durur, taraflar işlem yapamaz; yönetici satıcıyı haklı bulursa iade kabul edilmez.
 *   5. Süreler: gönderilmeyen iade kapanır; satıcının sonuçlandırmadığı iadenin tutarı ödenir.
 *   6. Reddedilen iadede alıcı haklı: iade onaylanır, ürün satıcıya gönderilir, sonra tutar ödenir.
 *   7. Ulaşmayan paket: bildirim 14 günlük kendiliğinden teslimi durdurur; yeniden gönderim süreyi baştan başlatır; tutar iadesi paketi
 *      kapatır, stok gelmez; "Paket geldi" teslim sayılır.
 *   8. Satıcı "teslim edildi" derse ya da yanıt vermezse Sepotto karar verir; süresinde karar verilmezse alıcı lehine.
 *   9. Kargo ücreti satıcı başına bir kez, en yükseği; pakette de aynı.
 *  10. Aynı iadeye aynı anda iki "Teslim aldım": tutar ve stok bir kez.
 *  11. Her redde ayrı itiraz edilir; paketteki iade ya da itiraz sürerken öbür ürünlerin süresi durur, bitmiş süre yeniden açılmaz.
 *  12. Sepotto'nun incelediği paket satıcının "İşlem bekleyen"inde sayılmaz; yeniden gönderim geç kargo, tutar iadesi satıcı iptali değildir.
 *  13. Onaylanmış iade yeniden onaylanamaz; kargoya verilmemiş paket "ulaşmadı" gerekçesiyle iptal edilemez.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { LEGAL_VERSION, type MySalesPage, type OrderDetail } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { OrderSweeper } from '../src/orders/order-sweeper.service.js';
import { sellerScorecard } from '../src/orders/seller-card.js';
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

const ACCOUNTS = { satici: 'MEMBER', alici: 'MEMBER', baska: 'MEMBER', yonetici: 'ADMIN' } as const;

const ADDRESS = {
  title: 'Ev',
  fullName: 'Deniz Aydın',
  phone: '05000002747',
  city: 'İstanbul',
  district: 'Kadıköy',
  neighborhood: 'Caferağa Mah.',
  line: 'Moda Cad. No: 18 D: 5',
};

describe('Karar #124, #125, #126 · iade, ulaşmayan paket, satıcı başına kargo (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let sweeper: OrderSweeper;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };
  const addressId: Record<string, string> = {};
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
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.124.0.${++ipSeq}`)
          .send({ email: testEmail(name), password: PASSWORD }),
      );
    }
    // Müdahaleler şifre doğrulaması ister (bu oturumda 15 dakika)
    await as('yonetici').post('/api/v1/my/account/confirm-password', { password: PASSWORD }).expect(200);
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
    for (const who of ['alici', 'baska', 'satici']) {
      addressId[who] = (await as(who).post('/api/v1/my/addresses', ADDRESS).expect(201)).body.id as string;
    }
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
    const ip = () => `10.124.1.${++ipSeq % 250}`;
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
        title: `${runId} iade ilanı ${seq}`,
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

  /** Alıcı ilanları sepete koyup sipariş verir; tek paketin kimliği ve sipariş no döner */
  async function order(lines: { number: number; quantity?: number }[]) {
    for (const l of lines) await as('alici').post(`/api/v1/my/cart/items/${l.number}`, { quantity: l.quantity ?? 1 }).expect(200);
    const { total, contentKey } = ((await as('alici').get('/api/v1/my/cart').expect(200)).body as { summary: { total: number; contentKey: string } })
      .summary;
    const { number } = (
      await as('alici')
        .post('/api/v1/my/orders', {
          idempotencyKey: randomUUID(),
          addressId: addressId.alici,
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

  const detail = async (number: string) => (await as('alici').get(`/api/v1/my/orders/${number}`).expect(200)).body as OrderDetail;
  const sale = async (id: string) =>
    ((await as('satici').get('/api/v1/my/sales?sekme=tumu').expect(200)).body as MySalesPage).items.find((s) => s.id === id);
  const SHIP = { carrier: 'ARAS', trackingNo: '4021 9937 118' };
  const approval = () => ({ addressId: addressId.satici, carrier: 'YURTICI' });

  const act = (who: string, path: string, body?: object) => as(who).post(`/api/v1/my/${path}`, body);
  const buyerDo = (id: string, action: string, body?: object) => act('alici', `orders/packages/${id}/${action}`, body);
  const sellerDo = (id: string, action: string, body?: object) => act('satici', `sales/${id}/${action}`, body);
  const view = async (number: string) => (await detail(number)).packages[0];
  const notices = (who: string, type: string) => prisma.notification.count({ where: { userId: userId[who], type: type as never } });
  const code = (r: request.Response) => [r.status, (r.body as { code?: string }).code];

  /** Teslim edilmiş paket: her ilan için adet; ürün satırları ilan sırasıyla döner */
  async function delivered(lines: { data?: Partial<Prisma.ListingUncheckedCreateInput>; quantity?: number }[]) {
    const ls: { id: string; number: number }[] = [];
    for (const l of lines) ls.push(await listing(l.data));
    const o = await order(ls.map((l, i) => ({ number: l.number, quantity: lines[i].quantity })));
    await sellerDo(o.id, 'ship', SHIP).expect(204);
    await buyerDo(o.id, 'deliver').expect(204);
    const rows = await prisma.orderItem.findMany({ where: { packageId: o.id }, select: { id: true, listingId: true } });
    return { ...o, listings: ls, items: ls.map((l) => rows.find((r) => r.listingId === l.id)!.id) };
  }
  const pick = (itemId: string, quantity = 1, reason = 'CHANGED_MIND') => ({ items: [{ itemId, quantity }], reason });

  /** Paketin son (ya da sırasıyla seçilen) iadesine itiraz */
  const object = async (id: string, note: string, nth = -1) => {
    const returns = await prisma.orderReturn.findMany({ where: { packageId: id }, orderBy: { requestedAt: 'asc' }, select: { id: true } });
    return buyerDo(id, 'dispute', { returnId: returns.at(nth)!.id, note });
  };

  /** İade kargoda: istendi, onaylandı, gönderildi */
  async function sentBack(quantity = 1) {
    const o = await delivered([{ quantity }]);
    await buyerDo(o.id, 'return', pick(o.items[0], quantity)).expect(204);
    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-1' }).expect(204);
    return o;
  }
  async function shipped() {
    const l = await listing({ stock: 2 });
    const o = await order([{ number: l.number }]);
    await sellerDo(o.id, 'ship', SHIP).expect(204);
    return { ...o, listingId: l.id };
  }
  const MISSING = { reason: 'MARKED_DELIVERED', note: 'Komşulara da bırakılmamış.' };
  const adminDecide = (id: string, outcome: 'BUYER' | 'SELLER') =>
    as('yonetici').post(`/api/v1/admin/orders/packages/${id}/dispute`, { outcome, note: 'Kargo kaydı incelendi.' });

  it('1. ürün ve adet seçilerek iade; kalanlar da dönünce toplam, kargo dahil ödenen tutardır', async () => {
    const fee = { shippingPayer: 'BUYER' as const, shippingFee: 30 };
    const o = await delivered([{ data: { price: 100, stock: 5, ...fee }, quantity: 3 }, { data: { price: 45.5, stock: 1 } }]);
    const [a, b] = o.items;
    await buyerDo(o.id, 'return', { ...pick(a, 2), note: 'İkisi büyük geldi' }).expect(204);
    expect(await view(o.number)).toMatchObject({ status: 'RETURN_REQUESTED', returns: [{ status: 'REQUESTED', amount: 200, items: [{ itemId: a, quantity: 2 }] }] });
    expect(code(await buyerDo(o.id, 'return', pick(b)))).toEqual([409, 'PACKAGE_STATE_CHANGED']);

    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    const approved = await view(o.number);
    expect(approved).toMatchObject({ status: 'RETURN_APPROVED', returns: [{ carrier: 'YURTICI', address: { fullName: ADDRESS.fullName, line: ADDRESS.line } }] });
    expect(JSON.stringify(approved.returns)).not.toContain(ADDRESS.phone);

    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-1' }).expect(204);
    const firstShippedAt = (await view(o.number)).returns[0].shippedAt;
    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-2' }).expect(204);
    expect((await sale(o.id))?.returns[0]).toMatchObject({ status: 'SHIPPED', trackingNo: 'IADE-2', shippedAt: firstShippedAt });
    expect(await notices('satici', 'RETURN_SENT_BACK')).toBe(1);

    await sellerDo(o.id, 'return/receive', { restock: true }).expect(204);
    const part = await view(o.number);
    expect(part).toMatchObject({ status: 'DELIVERED', refunded: 200, returns: [{ status: 'REFUNDED', address: null, restocked: false }] });
    expect(part.items.map((i) => [i.returnedQuantity, i.returnableQuantity]).sort()).toEqual([[0, 1], [2, 1]]);
    expect(await stockOf(o.listings[0].id)).toBe(4); // 5 − 3 + 2
    expect(await notices('alici', 'RETURN_REFUNDED')).toBe(1);

    // Kalanlar: 100 + 45,50 + kargo 30
    await buyerDo(o.id, 'return', { items: [{ itemId: a, quantity: 1 }, { itemId: b, quantity: 1 }], reason: 'NOT_AS_DESCRIBED' }).expect(204);
    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-3' }).expect(204);
    await sellerDo(o.id, 'return/receive', { restock: false }).expect(204);
    const all = await view(o.number);
    expect(all).toMatchObject({ status: 'RETURNED', refunded: 375.5, paidTotal: 375.5 });
    expect(all.returns.map((r) => r.amount)).toEqual([200, 175.5]);
    expect([await stockOf(o.listings[0].id), await stockOf(o.listings[1].id)]).toEqual([4, 0]);
  });

  it('2. sınırlar: ürün, adet, adres, taraf ve sıra', async () => {
    const o = await delivered([{ quantity: 2 }]);
    const other = await delivered([{}]);
    const [a] = o.items;
    expect(code(await buyerDo(o.id, 'return', pick(other.items[0])))).toEqual([422, 'RETURN_ITEM_NOT_FOUND']);
    expect(code(await buyerDo(o.id, 'return', pick(a, 3)))).toEqual([409, 'RETURN_QUANTITY']);
    await buyerDo(o.id, 'return', { items: [], reason: 'CHANGED_MIND' }).expect(400);
    await buyerDo(o.id, 'return', { items: [{ itemId: a, quantity: 1 }, { itemId: a, quantity: 1 }], reason: 'CHANGED_MIND' }).expect(400);
    await buyerDo(o.id, 'return', { ...pick(a), amount: 1 }).expect(400);
    await act('baska', `orders/packages/${o.id}/return`, pick(a)).expect(404);

    // Sırası gelmemiş işlemler
    await buyerDo(o.id, 'return/ship', { trackingNo: 'X-1' }).expect(409);
    await buyerDo(o.id, 'return/withdraw').expect(409);
    await sellerDo(o.id, 'return/receive', { restock: true }).expect(409);
    await buyerDo(o.id, 'missing', MISSING).expect(409);
    await buyerDo(o.id, 'return', pick(a)).expect(204);
    await buyerDo(o.id, 'return/ship', { trackingNo: 'X-1' }).expect(409);

    // Onayda yalnız satıcının kendi adresi; adres ve firma zorunlu
    expect(code(await sellerDo(o.id, 'return/approve', { addressId: addressId.baska, carrier: 'ARAS' }))).toEqual([404, 'ADDRESS_NOT_FOUND']);
    await sellerDo(o.id, 'return/approve', {}).expect(400);
    for (const [path, body] of [['return/approve', approval()], ['return/receive', { restock: true }], ['refund', undefined], ['resend', SHIP]] as const) {
      await act('baska', `sales/${o.id}/${path}`, body).expect(404);
      await act('alici', `sales/${o.id}/${path}`, body).expect(404);
    }
    expect((await view(o.number)).status).toBe('RETURN_REQUESTED');
  });

  it('3. vazgeçme: kargoya verilene kadar; sonra yeniden istenebilir', async () => {
    const o = await delivered([{}]);
    await buyerDo(o.id, 'return', pick(o.items[0])).expect(204);
    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    await buyerDo(o.id, 'return/withdraw').expect(204);
    expect(await view(o.number)).toMatchObject({ status: 'DELIVERED', refunded: 0, returns: [{ status: 'WITHDRAWN' }] });
    expect(await notices('satici', 'RETURN_WITHDRAWN')).toBe(1);
    await buyerDo(o.id, 'return', pick(o.items[0])).expect(204);
    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-1' }).expect(204);
    await buyerDo(o.id, 'return/withdraw').expect(409);
  });

  it('4. iade edilen üründe sorun: karar Sepotto’nun; satıcı haklıysa tutar ödenmez', async () => {
    const o = await sentBack();
    await sellerDo(o.id, 'return/problem', { reason: 'USED_OR_DAMAGED' }).expect(400);
    await sellerDo(o.id, 'return/problem', { reason: 'USED_OR_DAMAGED', note: 'Kutusu yok, kullanılmış.' }).expect(204);
    expect(await notices('alici', 'RETURN_PROBLEM')).toBe(1);
    expect(code(await sellerDo(o.id, 'return/receive', { restock: false }))).toEqual([409, 'IN_REVIEW']);
    expect(code(await sellerDo(o.id, 'return/problem', { reason: 'DIFFERENT_ITEM', note: 'Başka ürün geldi.' }))).toEqual([409, 'IN_REVIEW']);
    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-9' }).expect(409);
    await adminDecide(o.id, 'SELLER').expect(204);
    expect(await view(o.number)).toMatchObject({
      status: 'DELIVERED',
      refunded: 0,
      returns: [{ status: 'REJECTED', disputeUntil: null, disputes: [{ kind: 'RETURN_PROBLEM', decision: { outcome: 'SELLER' } }] }],
    });
    // Karar kesindir: ne itiraz ne yeni iade
    expect(code(await object(o.id, 'Kabul etmiyorum.'))).toEqual([409, 'DISPUTE_EXISTS']);
    expect(code(await buyerDo(o.id, 'return', pick(o.items[0], 1, 'DEFECTIVE')))).toEqual([409, 'RETURN_ALREADY_REJECTED']);

    const won = await sentBack();
    await sellerDo(won.id, 'return/problem', { reason: 'MISSING_PARTS', note: 'Şarj aleti yok.' }).expect(204);
    await adminDecide(won.id, 'BUYER').expect(204);
    expect(await view(won.number)).toMatchObject({ status: 'RETURNED', refunded: 100 });
  });

  it('5. süreler: gönderilmeyen iade kapanır, sonuçlandırılmayan iadenin tutarı ödenir', async () => {
    const o = await delivered([{}]);
    await buyerDo(o.id, 'return', pick(o.items[0])).expect(204);
    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    const approvedAt = (days: number) => prisma.orderReturn.updateMany({ where: { packageId: o.id }, data: { approvedAt: new Date(Date.now() - days * DAY) } });
    await approvedAt(13);
    await sweeper.sweep();
    expect((await view(o.number)).status).toBe('RETURN_APPROVED');
    await approvedAt(16);
    await sweeper.sweep();
    expect(await view(o.number)).toMatchObject({ status: 'DELIVERED', refunded: 0, returns: [{ status: 'WITHDRAWN' }] });
    expect(await notices('alici', 'RETURN_LAPSED')).toBe(1);

    const back = await sentBack();
    await prisma.orderReturn.updateMany({ where: { packageId: back.id }, data: { shippedAt: new Date(Date.now() - 12 * DAY) } });
    await sweeper.sweep();
    await sweeper.sweep();
    expect(await view(back.number)).toMatchObject({ status: 'RETURNED', refunded: 100 });
    expect(await stockOf(back.listings[0].id)).toBe(4); // satıcı ürünü görmeden stok artmaz
    expect(await notices('satici', 'SALE_RETURN_REFUNDED')).toBe(1);
  });

  it('6. reddedilen iadede alıcı haklı: ürün önce satıcıya döner, sonra tutar ödenir', async () => {
    const o = await delivered([{}]);
    await buyerDo(o.id, 'return', pick(o.items[0], 1, 'DEFECTIVE')).expect(204);
    await sellerDo(o.id, 'return/reject', { reason: 'Gönderirken sağlamdı.' }).expect(204);
    expect((await object(o.id, 'Kutudan kırık çıktı.')).status).toBe(204);
    expect(code(await buyerDo(o.id, 'return', pick(o.items[0])))).toEqual([409, 'RETURN_IN_REVIEW']);
    await adminDecide(o.id, 'BUYER').expect(204);
    // Satıcının varsayılan adresi ve gönderdiği firma
    expect(await view(o.number)).toMatchObject({ status: 'RETURN_APPROVED', refunded: 0, returns: [{ status: 'APPROVED', carrier: 'ARAS', address: { line: ADDRESS.line } }] });
    await buyerDo(o.id, 'return/ship', { trackingNo: 'IADE-1' }).expect(204);
    await sellerDo(o.id, 'return/receive', { restock: false }).expect(204);
    expect(await view(o.number)).toMatchObject({ status: 'RETURNED', refunded: 100 });
  });

  it('7. ulaşmayan paket: kendiliğinden teslim durur; yeniden gönderim, tutar iadesi, paket geldi', async () => {
    const o = await shipped();
    expect(code(await buyerDo(o.id, 'missing', { reason: 'NO_MOVEMENT' }))).toEqual([422, 'REASON_NOT_ALLOWED']);
    await prisma.orderPackage.update({ where: { id: o.id }, data: { shippedAt: new Date(Date.now() - 13 * DAY) } });
    await buyerDo(o.id, 'missing', MISSING).expect(204);
    await buyerDo(o.id, 'missing', MISSING).expect(409);
    expect((await sale(o.id))?.issue).toMatchObject({ reason: 'MARKED_DELIVERED', note: MISSING.note, dispute: null });
    await prisma.orderPackage.update({ where: { id: o.id }, data: { shippedAt: new Date(Date.now() - 20 * DAY) } });
    await sweeper.sweep();
    expect((await view(o.number)).status).toBe('NOT_DELIVERED');

    await sellerDo(o.id, 'resend', { carrier: 'YURTICI', trackingNo: 'YENI-1' }).expect(204);
    await sweeper.sweep();
    const again = await view(o.number);
    expect(again).toMatchObject({ status: 'SHIPPED', carrier: 'YURTICI', trackingNo: 'YENI-1' });
    expect(new Date(again.shippedAt!).getTime()).toBeGreaterThan(Date.now() - DAY);

    await buyerDo(o.id, 'missing', MISSING).expect(204);
    await sellerDo(o.id, 'refund').expect(204);
    expect(await view(o.number)).toMatchObject({ status: 'CANCELLED', refunded: 100, cancel: { by: 'SELLER' } });
    expect(await stockOf(o.listingId)).toBe(1);
    await sellerDo(o.id, 'refund').expect(409);
    expect(await notices('alici', 'PACKAGE_REFUNDED')).toBe(1);

    const came = await shipped();
    await buyerDo(came.id, 'missing', MISSING).expect(204);
    await buyerDo(came.id, 'deliver').expect(204);
    expect((await view(came.number)).status).toBe('DELIVERED');
    expect(await notices('satici', 'PACKAGE_ARRIVED')).toBe(1);
  });

  it('8. satıcı "teslim edildi" derse ya da yanıt vermezse Sepotto karar verir', async () => {
    const o = await shipped();
    await buyerDo(o.id, 'missing', MISSING).expect(204);
    await sellerDo(o.id, 'contest', { note: 'Kargo kaydında imza var.' }).expect(204);
    for (const [path, body] of [['resend', SHIP], ['refund', undefined], ['contest', { note: 'İkinci kez yazıldı.' }]] as const) {
      expect(code(await sellerDo(o.id, path, body))).toEqual([409, 'IN_REVIEW']);
    }
    await adminDecide(o.id, 'SELLER').expect(204);
    const kept = await view(o.number);
    expect(kept).toMatchObject({ status: 'DELIVERED', refunded: 0, issue: { dispute: { decision: { outcome: 'SELLER' } } } });
    expect(new Date(kept.returnDeadline!).getTime()).toBeGreaterThan(Date.now() + 13 * DAY); // iade süresi karardan başlar

    const silent = await shipped();
    await buyerDo(silent.id, 'missing', MISSING).expect(204);
    await prisma.deliveryIssue.updateMany({ where: { packageId: silent.id }, data: { openedAt: new Date(Date.now() - 10 * DAY) } });
    await sweeper.sweep();
    expect(await view(silent.number)).toMatchObject({ status: 'NOT_DELIVERED', issue: { dispute: { openedBy: 'SYSTEM', decision: null } } });
    await prisma.dispute.updateMany({ where: { packageId: silent.id }, data: { openedAt: new Date(Date.now() - 12 * DAY) } });
    await sweeper.sweep();
    expect(await view(silent.number)).toMatchObject({ status: 'CANCELLED', refunded: 100, issue: { dispute: { decision: { by: 'SYSTEM', outcome: 'BUYER' } } } });
  });

  it('9. kargo ücreti satıcı başına bir kez, en yükseği', async () => {
    const fees = [30, 45, 20];
    const ls: { id: string; number: number }[] = [];
    for (const shippingFee of fees) ls.push(await listing({ shippingPayer: 'BUYER', shippingFee }));
    const o = await order(ls.map((l) => ({ number: l.number })));
    const d = await detail(o.number);
    expect(d).toMatchObject({ itemsTotal: 300, shippingTotal: 45, total: 345 });
    expect(d.packages).toHaveLength(1);
    expect(d.packages[0]).toMatchObject({ shippingFee: 45, paidTotal: 345 });
  });

  it('10. aynı iadeye aynı anda iki "Teslim aldım": tutar ve stok bir kez', async () => {
    const o = await sentBack(2);
    const before = await stockOf(o.listings[0].id);
    const both = await Promise.all([1, 2].map(() => sellerDo(o.id, 'return/receive', { restock: true })));
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([204, 409]);
    expect(await stockOf(o.listings[0].id)).toBe(before + 2);
    expect(await view(o.number)).toMatchObject({ status: 'RETURNED', refunded: 200 });
  });

  it('11. her redde ayrı itiraz; öbür ürünlerin süresi iade sürerken durur', async () => {
    const o = await delivered([{}, {}, {}]);
    const [a, b, c] = o.items;
    // Teslim 12 gün önce; ilk ürünün iadesi 11 gün önce istendi, 5 gün önce sonuçlandı (6 gün durdu)
    await buyerDo(o.id, 'return', pick(a, 1, 'DEFECTIVE')).expect(204);
    await sellerDo(o.id, 'return/reject', { reason: 'Gönderirken sağlamdı.' }).expect(204);
    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const deliveredOn = (days: number) => prisma.orderPackage.update({ where: { id: o.id }, data: { shippedAt: ago(days + 1), deliveredAt: ago(days) } });
    await deliveredOn(12);
    await prisma.orderReturn.updateMany({ where: { packageId: o.id }, data: { requestedAt: ago(11), rejectedAt: ago(5) } });
    const left = new Date((await view(o.number)).returnDeadline!).getTime() - Date.now();
    expect(Math.round(left / DAY)).toBe(8); // 14 − 12 + 6
    await deliveredOn(18);
    await buyerDo(o.id, 'return', pick(b, 1, 'DEFECTIVE')).expect(204);
    await sellerDo(o.id, 'return/reject', { reason: 'Bu da sağlamdı.' }).expect(204);
    await deliveredOn(30);
    expect(code(await buyerDo(o.id, 'return', pick(c)))).toEqual([409, 'RETURN_WINDOW_CLOSED']);

    // İki redde de itiraz edilebilir; ikisi aynı anda incelenmez
    expect((await object(o.id, 'İkincisi de kırık çıktı.')).status).toBe(204);
    expect(code(await object(o.id, 'İlki de kırık çıktı.', 0))).toEqual([409, 'RETURN_IN_REVIEW']);
    await adminDecide(o.id, 'SELLER').expect(204);
    expect(code(await object(o.id, 'Yeniden bakılsın.'))).toEqual([409, 'DISPUTE_EXISTS']);
    expect((await object(o.id, 'İlki de kırık çıktı.', 0)).status).toBe(204);
  });

  it('12. inceleme satıcının işi sayılmaz; yeniden gönderim geç kargo, tutar iadesi satıcı iptali sayılmaz', async () => {
    const waiting = async () => ((await as('satici').get('/api/v1/my/sales').expect(200)).body as MySalesPage).items.map((s) => s.id);
    const o = await shipped();
    await buyerDo(o.id, 'missing', MISSING).expect(204);
    expect(await waiting()).toContain(o.id);
    await sellerDo(o.id, 'contest', { note: 'Kargo kaydında imza var.' }).expect(204);
    expect(await waiting()).not.toContain(o.id);
    const moving = (await as('satici').get('/api/v1/my/sales?sekme=kargo').expect(200)).body as MySalesPage;
    expect(moving.items.map((s) => s.id)).toContain(o.id);

    const card = async () => (await sellerScorecard(prisma, userId.satici))!;
    const before = await card();
    const lost = await shipped();
    // Son günü dün; ilk gönderi zamanında, yeniden gönderim bugün
    const yesterday = new Date(Date.now() - DAY);
    await prisma.orderPackage.update({ where: { id: lost.id }, data: { shipBy: new Date(yesterday.toISOString().slice(0, 10)), shippedAt: new Date(Date.now() - 3 * DAY) } });
    await prisma.orderPackageEvent.updateMany({ where: { packageId: lost.id, action: 'SHIP' }, data: { createdAt: new Date(Date.now() - 3 * DAY) } });
    await buyerDo(lost.id, 'missing', MISSING).expect(204);
    await sellerDo(lost.id, 'resend', { carrier: 'YURTICI', trackingNo: 'YENI-2' }).expect(204);
    expect((await card()).onTimeRate).toBe(1);
    await buyerDo(lost.id, 'missing', MISSING).expect(204);
    await sellerDo(lost.id, 'refund').expect(204);
    expect((await card()).sellerCancels).toBe(before.sellerCancels);
  });

  it('13. onaylanmış iade yeniden onaylanamaz; kargoya verilmemiş paket "ulaşmadı" diye iptal edilemez', async () => {
    const o = await delivered([{}]);
    await buyerDo(o.id, 'return', pick(o.items[0])).expect(204);
    await sellerDo(o.id, 'return/approve', approval()).expect(204);
    expect(code(await sellerDo(o.id, 'return/approve', { ...approval(), carrier: 'PTT' }))).toEqual([409, 'RETURN_AUTO_APPROVED']);
    expect((await view(o.number)).returns[0].carrier).toBe('YURTICI');

    const l = await listing();
    const early = await order([{ number: l.number }]);
    const cancel = (reason: string) => as('yonetici').post(`/api/v1/admin/orders/packages/${early.id}/cancel`, { reason, note: 'Alıcı yazdı, paket yok.' });
    expect(code(await cancel('NOT_DELIVERED'))).toEqual([422, 'REASON_NOT_ALLOWED']);
    await cancel('BUYER_REQUEST').expect(204);
    expect(await stockOf(l.id)).toBe(5);
  });
});
