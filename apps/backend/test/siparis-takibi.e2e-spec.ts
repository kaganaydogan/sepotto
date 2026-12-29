/**
 * Karar #86 · Siparişlerim ve Satışlarım. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini ve ilanlarını oluşturur,
 * sonunda yalnız kendi kurduğu kimlikleri siler.
 *
 * Kontrol listesi (karar #86):
 *   1. Durumlar iki hesapla sırayla ilerler (hazırla → kargo → teslim); alıcı ve satıcı aynı durumu ve geçmişi görür. Satıcı
 *      alıcının adını ve adresini görür; telefonunu yalnız teslime kadar görür.
 *   2. İptal: stok geri gelir; iptal edilen paket ilerletilemez (409).
 *   3. Alıcı satıcı işlemini, satıcı alıcı işlemini deneyemez (404); yanlış durumdaki işlem 409.
 *   4. Üçüncü hesap siparişi, paketi ve adresi açamaz (her uçta 404, listelerinde görünmez).
 *   5. İade: süre (sıfır 14, ikinci el 3 gün), "Vazgeçtim" yalnız bütün ürünler sıfırsa; reddedilen paket yeniden istenemez;
 *      onaylanan iadede stok kendiliğinden artmaz (iadenin sonrası: iade-ve-teslimat.e2e-spec.ts).
 *   6. Kendiliğinden geçişler: kargodan 14 gün sonra teslim, 3 iş günü yanıtlanmayan iade onayı.
 *   7. "Satıcı zamanında kargoya vermedi" yalnız son gün geçince.
 *   8. Aynı pakete aynı anda alıcı iptali ve satıcı kargosu: yalnız biri olur, stok bir kez döner.
 *   9. Süre kullanıcı işleminde de geçerli: tarama gelmeden süresi dolan iade reddedilemez (kendiliğinden onaylanır,
 *      stok bir kez döner); kargodan 14 gün sonra basılan "Teslim aldım" teslim anını ileri taşımaz.
 *  10. Hiç siparişi olmayan üye ile seçili dönemde siparişi olmayan üye ayırt edilir (`hasOrders`).
 *  11. Kapanan ilanın fotoğrafı (karar #101): alıcı yalnız kendi siparişindeki kapağın küçük boyunu görür.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { LEGAL_VERSION, type MyOrdersPage, type MySalesPage, type OrderDetail } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';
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

describe('Karar #86 · Siparişlerim ve Satışlarım (e2e)', () => {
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
    for (const name of ['satici', 'alici', 'baska']) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role: 'MEMBER', status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.86.0.${++ipSeq}`)
          .send({ email: testEmail(name), password: PASSWORD }),
      );
    }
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
    const ip = () => `10.86.1.${++ipSeq % 250}`;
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
        title: `${runId} takip ilanı ${seq}`,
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
  /** Paketin bütün ürünleri için iade isteği */
  const wholeReturn = async (id: string, reason: string, note?: string) => ({
    items: (await prisma.orderItem.findMany({ where: { packageId: id }, select: { id: true, quantity: true } })).map((i) => ({ itemId: i.id, quantity: i.quantity })),
    reason,
    note,
  });
  const askReturn = async (id: string, reason: string, note?: string) =>
    as('alici').post(`/api/v1/my/orders/packages/${id}/return`, await wholeReturn(id, reason, note));
  const approval = () => ({ addressId: addressId.satici, carrier: 'YURTICI' });

  it('1. durumlar iki hesapla ilerler; iki taraf aynı durumu görür; satıcı telefonu yalnız teslime kadar görür', async () => {
    const l = await listing();
    const o = await order([{ number: l.number }]);
    expect((await detail(o.number)).packages[0]).toMatchObject({ status: 'PLACED', events: [{ status: 'PLACED', actor: 'BUYER' }] });

    await as('satici').post(`/api/v1/my/sales/${o.id}/prepare`).expect(204);
    expect((await sale(o.id))?.status).toBe('PREPARING');
    expect((await detail(o.number)).packages[0].status).toBe('PREPARING');

    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    const shipped = await sale(o.id);
    expect(shipped).toMatchObject({ status: 'SHIPPED', carrier: 'ARAS', trackingNo: '4021 9937 118' });
    expect(shipped?.buyer).toEqual({
      fullName: ADDRESS.fullName,
      neighborhood: ADDRESS.neighborhood,
      line: ADDRESS.line,
      district: ADDRESS.district,
      city: ADDRESS.city,
      phone: ADDRESS.phone,
    });

    // Kargodayken takip no düzeltilir; ilk kargo anı değişmez
    const firstShippedAt = shipped?.shippedAt;
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, { carrier: 'YURTICI', trackingNo: 'YK-1' }).expect(204);
    expect(await sale(o.id)).toMatchObject({ carrier: 'YURTICI', trackingNo: 'YK-1', shippedAt: firstShippedAt });

    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(204);
    const done = (await detail(o.number)).packages[0];
    expect(done.status).toBe('DELIVERED');
    expect(done.events.map((e) => e.status)).toEqual(['PLACED', 'PREPARING', 'SHIPPED', 'SHIPPED', 'DELIVERED']);
    const sold = await sale(o.id);
    expect(sold?.status).toBe('DELIVERED');
    expect(JSON.stringify(sold)).not.toContain(ADDRESS.phone);

    const mine = (await as('alici').get('/api/v1/my/orders?sekme=teslim').expect(200)).body as MyOrdersPage;
    expect(mine.items.map((i) => i.number)).toContain(o.number);
  });

  it('2. iptal stoğu geri getirir; iptal edilen paket ilerletilemez', async () => {
    const l = await listing({ stock: 3 });
    const o = await order([{ number: l.number, quantity: 2 }]);
    expect(await stockOf(l.id)).toBe(1);
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'CHANGED_MIND' }).expect(204);
    expect(await stockOf(l.id)).toBe(3);
    expect((await detail(o.number)).packages[0]).toMatchObject({ status: 'CANCELLED', cancel: { by: 'BUYER', reason: 'CHANGED_MIND' } });

    expect((await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(409)).body.code).toBe('PACKAGE_STATE_CHANGED');
    await as('satici').post(`/api/v1/my/sales/${o.id}/prepare`).expect(409);
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'CHANGED_MIND' }).expect(409);
    expect(await stockOf(l.id)).toBe(3); // ikinci iptal stoğu yeniden artırmaz

    // Satıcı iptali: "Diğer" not ister; "Stokta kalmadı" ve "Ürün hasar gördü"de stok geri gelmez (olmayan ürün yeniden satılmasın)
    const l2 = await listing({ stock: 1 });
    const o2 = await order([{ number: l2.number }]);
    expect((await as('satici').post(`/api/v1/my/sales/${o2.id}/cancel`, { reason: 'OTHER' }).expect(400)).body.fieldErrors).toHaveProperty(
      'note',
    );
    await as('satici').post(`/api/v1/my/sales/${o2.id}/cancel`, { reason: 'OUT_OF_STOCK', note: 'Kusura bakmayın' }).expect(204);
    expect(await stockOf(l2.id)).toBe(0);
    expect((await detail(o2.number)).packages[0].cancel).toMatchObject({ by: 'SELLER', note: 'Kusura bakmayın' });
    for (const [reason, left] of [['DAMAGED', 1], ['BUYER_ASKED', 2]] as const) {
      const l3 = await listing({ stock: 2 });
      const o3 = await order([{ number: l3.number }]);
      await as('satici').post(`/api/v1/my/sales/${o3.id}/cancel`, { reason }).expect(204);
      expect(await stockOf(l3.id)).toBe(left);
    }
  });

  it('3. alıcı satıcı işlemini, satıcı alıcı işlemini yapamaz', async () => {
    const l = await listing();
    const o = await order([{ number: l.number }]);
    await as('alici').post(`/api/v1/my/sales/${o.id}/prepare`).expect(404);
    await as('alici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(404);
    await as('alici').post(`/api/v1/my/sales/${o.id}/cancel`, { reason: 'OUT_OF_STOCK' }).expect(404);
    await as('satici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'CHANGED_MIND' }).expect(404);
    await as('satici').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(404);
    await as('satici').get(`/api/v1/my/orders/${o.number}`).expect(404);
    // Sırası gelmemiş işlem: kargoya verilmeden teslim aldım
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(409);
    // Sıkı şema: durum ya da tutar gibi fazladan alan reddedilir
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, { ...SHIP, status: 'DELIVERED' }).expect(400);
    expect((await detail(o.number)).packages[0].status).toBe('PLACED');
  });

  it('4. üçüncü hesap siparişi, paketi ve adresi açamaz', async () => {
    const l = await listing();
    const o = await order([{ number: l.number }]);
    await as('baska').get(`/api/v1/my/orders/${o.number}`).expect(404);
    await as('baska').post(`/api/v1/my/sales/${o.id}/prepare`).expect(404);
    await as('baska').post(`/api/v1/my/sales/${o.id}/return/approve`, { ...approval(), addressId: addressId.baska }).expect(404);
    await as('baska').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(404);
    await as('baska').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'CHANGED_MIND' }).expect(404);
    await as('baska').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(404);
    const theirs = (await as('baska').get('/api/v1/my/orders?donem=tumu').expect(200)).body as MyOrdersPage;
    const sales = (await as('baska').get('/api/v1/my/sales?sekme=tumu').expect(200)).body as MySalesPage;
    expect(JSON.stringify([theirs, sales])).not.toContain(o.number);
    expect(JSON.stringify([theirs, sales])).not.toContain(ADDRESS.line);
    await request(app.getHttpServer()).get('/api/v1/my/sales').expect(401);
    await request(app.getHttpServer()).get('/api/v1/my/orders').expect(401);
  });

  async function delivered(data: Partial<Prisma.ListingUncheckedCreateInput>[]) {
    const ls = await Promise.all(data.map((d) => listing(d)));
    const o = await order(ls.map((l) => ({ number: l.number })));
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(204);
    return { ...o, listings: ls };
  }

  it('5. iade: süre, cayma yalnız sıfırda, ret bir kez, onayda stok kendiliğinden artmaz', async () => {
    // İkinci el: "Vazgeçtim" yok; kusur gerekçesi olur
    const used = await delivered([{ condition: 'USED', stock: 1 }]);
    const mind = await askReturn(used.id, 'CHANGED_MIND');
    expect([mind.status, mind.body.code]).toEqual([422, 'REASON_NOT_ALLOWED']);
    // 3 gün geçince süre dolar
    await prisma.orderPackage.update({ where: { id: used.id }, data: { deliveredAt: new Date(Date.now() - 3 * DAY - 60_000) } });
    const late = await askReturn(used.id, 'DEFECTIVE');
    expect([late.status, late.body.code]).toEqual([409, 'RETURN_WINDOW_CLOSED']);

    // Sıfır: 13. günde cayma olur; satıcı reddeder; yeniden istenemez
    const fresh = await delivered([{ condition: 'NEW', stock: 1 }]);
    await prisma.orderPackage.update({ where: { id: fresh.id }, data: { deliveredAt: new Date(Date.now() - 13 * DAY) } });
    expect((await askReturn(fresh.id, 'CHANGED_MIND', 'Bedeni olmadı')).status).toBe(204);
    expect((await sale(fresh.id))?.returns[0]).toMatchObject({ reason: 'CHANGED_MIND', note: 'Bedeni olmadı' });
    await as('satici').post(`/api/v1/my/sales/${fresh.id}/return/reject`, { reason: 'kısa' }).expect(400);
    await as('satici').post(`/api/v1/my/sales/${fresh.id}/return/reject`, { reason: 'Ürün kullanılmış geldi' }).expect(204);
    const rejected = (await detail(fresh.number)).packages[0];
    expect(rejected).toMatchObject({ status: 'DELIVERED', returns: [{ status: 'REJECTED', rejectReason: 'Ürün kullanılmış geldi' }] });
    const again = await askReturn(fresh.id, 'DEFECTIVE');
    expect([again.status, again.body.code]).toEqual([409, 'RETURN_ALREADY_REJECTED']);
    expect(await stockOf(fresh.listings[0].id)).toBe(0);

    // Karışık paket (sıfır + ikinci el): süre 14 gün, cayma yok; onaylanınca stok artmaz (ürün henüz satıcıda değil)
    const mixed = await delivered([
      { condition: 'NEW', stock: 1 },
      { condition: 'USED', stock: 1 },
    ]);
    await prisma.orderPackage.update({ where: { id: mixed.id }, data: { deliveredAt: new Date(Date.now() - 10 * DAY) } });
    expect((await askReturn(mixed.id, 'CHANGED_MIND')).status).toBe(422);
    expect((await askReturn(mixed.id, 'WRONG_ITEM')).status).toBe(204);
    await as('satici').post(`/api/v1/my/sales/${mixed.id}/return/approve`, approval()).expect(204);
    expect((await detail(mixed.number)).packages[0].status).toBe('RETURN_APPROVED');
    expect(await stockOf(mixed.listings[0].id)).toBe(0);
    expect(await stockOf(mixed.listings[1].id)).toBe(0);
    // İkinci onay sonucu değiştirmez
    await as('satici').post(`/api/v1/my/sales/${mixed.id}/return/approve`, approval()).expect(409);
    expect(await stockOf(mixed.listings[0].id)).toBe(0);
  });

  it('6. kendiliğinden geçişler: kargodan 14 gün sonra teslim, 3 iş günü yanıtsız iade onayı', async () => {
    const l = await listing({ stock: 2 });
    const o = await order([{ number: l.number }]);
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    const shippedAt = (await prisma.orderPackage.findUniqueOrThrow({ where: { id: o.id }, select: { shippedAt: true } })).shippedAt!;

    await sweeper.sweep(new Date(shippedAt.getTime() + 13 * DAY));
    expect((await detail(o.number)).packages[0].status).toBe('SHIPPED');
    await sweeper.sweep(new Date(shippedAt.getTime() + 14 * DAY + 60_000));
    const p = (await detail(o.number)).packages[0];
    expect(p).toMatchObject({ status: 'DELIVERED', deliveredAt: new Date(shippedAt.getTime() + 14 * DAY).toISOString() });
    expect(p.events.at(-1)).toMatchObject({ status: 'DELIVERED', actor: 'SYSTEM' });

    // İade isteği bir pazartesi öğlen (Türkiye) yapılmış olsun: perşembe biter, cuma onaylanır
    await prisma.orderPackage.update({ where: { id: o.id }, data: { deliveredAt: new Date() } });
    expect((await askReturn(o.id, 'CHANGED_MIND')).status).toBe(204);
    const monday = new Date('2026-12-14T09:00:00Z');
    await prisma.orderReturn.updateMany({ where: { packageId: o.id }, data: { requestedAt: monday } });
    await sweeper.sweep(new Date('2026-12-17T20:00:00Z')); // perşembe 23:00
    expect((await detail(o.number)).packages[0].status).toBe('RETURN_REQUESTED');
    await sweeper.sweep(new Date('2026-12-18T06:00:00Z')); // cuma 09:00
    const back = (await detail(o.number)).packages[0];
    expect(back).toMatchObject({ status: 'RETURN_APPROVED', returns: [{ carrier: 'ARAS', address: { line: ADDRESS.line } }] });
    expect(JSON.stringify(back.returns)).not.toContain(ADDRESS.phone);
    // (Testte kendiliğinden teslim ileri bir tarihe yazıldı: geçmiş tarihe göre sıralı olduğundan son adıma değil, adımın kendisine bakılır)
    expect(back.events.find((e) => e.status === 'RETURN_APPROVED')).toMatchObject({ actor: 'SYSTEM' });
    expect(await stockOf(l.id)).toBe(1);
  });

  it('6b. taramada bir pakette çıkan hata öbür paketleri durdurmaz', async () => {
    const l = await listing({ stock: 2 });
    const [bad, good] = [await order([{ number: l.number }]), await order([{ number: l.number }])];
    for (const o of [bad, good]) await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    await prisma.orderPackage.update({ where: { id: bad.id }, data: { shippedAt: new Date(Date.now() - 20 * DAY) } });
    await prisma.orderPackage.update({ where: { id: good.id }, data: { shippedAt: new Date(Date.now() - 15 * DAY) } });
    // Bozuk paketin geçişi veritabanında reddedilsin
    await prisma.$executeRawUnsafe(`ALTER TABLE "OrderPackage" ADD CONSTRAINT "test_bozuk" CHECK ("id" <> '${bad.id}' OR "status" <> 'DELIVERED') NOT VALID`);
    try {
      await sweeper.sweep();
    } finally {
      await prisma.$executeRawUnsafe('ALTER TABLE "OrderPackage" DROP CONSTRAINT "test_bozuk"');
    }
    expect((await prisma.orderPackage.findUniqueOrThrow({ where: { id: bad.id } })).status).toBe('SHIPPED');
    expect((await prisma.orderPackage.findUniqueOrThrow({ where: { id: good.id } })).status).toBe('DELIVERED');
  });

  it('7. "Satıcı zamanında kargoya vermedi" yalnız son gün geçince', async () => {
    const l = await listing();
    const o = await order([{ number: l.number }]);
    expect(
      (await as('alici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'SELLER_LATE' }).expect(422)).body.code,
    ).toBe('REASON_NOT_ALLOWED');
    // Son gün dün: geçti ama kendiliğinden iptale (son günden sonra 3 iş günü, karar #92) daha var; saatten ve haftanın gününden bağımsız
    await prisma.orderPackage.update({ where: { id: o.id }, data: { shipBy: new Date(Date.now() - DAY) } });
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'SELLER_LATE' }).expect(204);
    const sales = (await as('satici').get('/api/v1/my/sales?sekme=iptal').expect(200)).body as MySalesPage;
    expect(sales.items.find((s) => s.id === o.id)?.cancel).toMatchObject({ by: 'BUYER', reason: 'SELLER_LATE' });
  });

  it('8. aynı anda alıcı iptali ve satıcı kargosu: yalnız biri olur', async () => {
    const l = await listing({ stock: 1 });
    const o = await order([{ number: l.number }]);
    const [cancel, ship] = await Promise.all([
      as('alici').post(`/api/v1/my/orders/packages/${o.id}/cancel`, { reason: 'CHANGED_MIND' }),
      as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP),
    ]);
    expect([cancel.status, ship.status].sort((a, b) => a - b)).toEqual([204, 409]);
    const status = (await detail(o.number)).packages[0].status;
    expect(status).toBe(cancel.status === 204 ? 'CANCELLED' : 'SHIPPED');
    expect(await stockOf(l.id)).toBe(cancel.status === 204 ? 1 : 0);
  });

  it('9. süre kullanıcı işleminde de geçerli: süresi dolan iade reddedilemez; geç "Teslim aldım" teslim anını taşımaz', async () => {
    const l = await listing({ stock: 1 });
    const o = await order([{ number: l.number }]);
    await as('satici').post(`/api/v1/my/sales/${o.id}/ship`, SHIP).expect(204);
    await as('alici').post(`/api/v1/my/orders/packages/${o.id}/deliver`).expect(204);
    expect((await askReturn(o.id, 'CHANGED_MIND')).status).toBe(204);
    // İstek 10 gün önce yapılmış olsun (3 iş günü çoktan geçti); tarama henüz çalışmadı
    await prisma.orderReturn.updateMany({ where: { packageId: o.id }, data: { requestedAt: new Date(Date.now() - 10 * DAY) } });
    const rejected = await as('satici').post(`/api/v1/my/sales/${o.id}/return/reject`, { reason: 'Ürün kullanılmış geldi' }).expect(409);
    expect(rejected.body.code).toBe('RETURN_AUTO_APPROVED');
    const p = (await detail(o.number)).packages[0];
    expect(p).toMatchObject({ status: 'RETURN_APPROVED', returns: [{ status: 'APPROVED', rejectedAt: null }] });
    expect(p.events.at(-1)).toMatchObject({ status: 'RETURN_APPROVED', actor: 'SYSTEM' });
    expect(await stockOf(l.id)).toBe(0);
    // Geç onayda seçilen adres kullanılmaz: satıcı bilgilendirilir
    await as('satici').post(`/api/v1/my/sales/${o.id}/return/approve`, approval()).expect(409);
    expect(await stockOf(l.id)).toBe(0);

    // Kargodan 15 gün sonra "Teslim aldım": teslim anı kargo + 14 gün (iade süresi ileri kaymaz)
    const l2 = await listing({ stock: 1 });
    const o2 = await order([{ number: l2.number }]);
    await as('satici').post(`/api/v1/my/sales/${o2.id}/ship`, SHIP).expect(204);
    const shippedAt = new Date(Date.now() - 15 * DAY);
    await prisma.orderPackage.update({ where: { id: o2.id }, data: { shippedAt } });
    await as('alici').post(`/api/v1/my/orders/packages/${o2.id}/deliver`).expect(204);
    const p2 = (await detail(o2.number)).packages[0];
    expect(p2).toMatchObject({ status: 'DELIVERED', deliveredAt: new Date(shippedAt.getTime() + 14 * DAY).toISOString() });
    // (kargo anı testte geriye alındı: olay sırasına değil olayın kendisine bakılır)
    expect(p2.events.find((e) => e.status === 'DELIVERED')).toMatchObject({ actor: 'SYSTEM' });
  });

  it('10. hiç siparişi olmayan üye ile seçili dönemde siparişi olmayan üye ayırt edilir', async () => {
    const page = async (who: string, query = '') => (await as(who).get(`/api/v1/my/orders${query}`).expect(200)).body as MyOrdersPage;
    expect(await page('baska')).toMatchObject({ total: 0, hasOrders: false });

    const l = await listing();
    await order([{ number: l.number }]);
    expect((await page('alici')).hasOrders).toBe(true);
    // Bütün siparişleri bir yıl öncesine alınır: son 3 ayda yok, ama üyenin siparişi var
    const orders = await prisma.order.findMany({ where: { buyerId: userId.alici }, select: { id: true, createdAt: true } });
    await prisma.order.updateMany({ where: { buyerId: userId.alici }, data: { createdAt: new Date(Date.now() - 365 * DAY) } });
    try {
      const recent = await page('alici');
      expect(recent).toMatchObject({ total: 0, hasOrders: true });
      expect(recent.counts.tumu).toBe(0);
      expect((await page('alici', '?donem=tumu')).total).toBe(orders.length);
    } finally {
      await prisma.$transaction(orders.map((o) => prisma.order.update({ where: { id: o.id }, data: { createdAt: o.createdAt } })));
    }
  });

  it('11. ilan kapanınca alıcı kendi siparişindeki fotoğrafı görür; başka kimse ve başka fotoğraf açılmaz', async () => {
    const l = await listing();
    const image = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#3b8686' } }).webp().toBuffer();
    const files: string[] = [];
    const storage = app.get(PhotoStorage);
    for (const isCover of [true, false]) {
      const id = randomUUID();
      const keys = { lg: storage.key(l.id, id, 'lg'), sm: storage.key(l.id, id, 'sm') };
      await storage.savePhoto(keys, { lg: image, sm: image, width: 40, height: 30 });
      files.push(keys.lg, keys.sm);
      await prisma.listingPhoto.create({
        data: { id, listingId: l.id, storageKey: keys.lg, thumbKey: keys.sm, width: 40, height: 30, sortOrder: isCover ? 0 : 1, isCover },
      });
    }
    try {
      const [cover, second] = await prisma.listingPhoto.findMany({ where: { listingId: l.id }, orderBy: { sortOrder: 'asc' }, select: { id: true } });
      const url = (id: string, size: 'sm' | 'lg') => `/api/v1/listing-photos/${id}/${size}`;
      const o = await order([{ number: l.number }]);
      expect((await detail(o.number)).packages[0].items[0].coverThumbUrl).toBe(url(cover.id, 'sm'));
      await request(app.getHttpServer()).get(url(cover.id, 'sm')).expect(200);

      for (const status of ['INACTIVE', 'REMOVED', 'DELETED'] as const) {
        await prisma.listing.update({ where: { id: l.id }, data: { status } });
        await as('alici').get(url(cover.id, 'sm')).expect(200);
        await as('alici').get(url(cover.id, 'lg')).expect(404); // sipariş ekranları yalnız küçük boyu gösterir
        await as('alici').get(url(second.id, 'sm')).expect(404); // siparişe yazılmayan fotoğraf
        await as('baska').get(url(cover.id, 'sm')).expect(404);
        await request(app.getHttpServer()).get(url(cover.id, 'sm')).expect(404);
      }
    } finally {
      await storage.remove(files);
    }
  });
});
