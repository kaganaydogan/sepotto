/**
 * Karar #84 · Adres, sipariş ve test kartlı ödeme. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini ve ilanlarını
 * oluşturur, sonunda yalnız kendi kurduğu kimlikleri siler.
 *
 * Kontrol listesi (karar #84):
 *   1. Adres: giriş ister; il-ilçe listeden (yanlış ilçe 400); telefon tek biçime iner; ilk adres varsayılan; tek varsayılan;
 *      varsayılan silinince en son eklenen varsayılan olur; en çok 10; başkasının adresi her uçta 404.
 *   2. Sipariş: stok düşer, sepetin satın alınan satırları silinir (satın alınamayan kalır), paket satıcı başına, ad/fiyat/adres
 *      KOPYALANIR (ilan sonradan değişse de sipariş değişmez).
 *   3. Tutar sunucuda: istemcinin toplamı farklıysa sipariş yok (409 ORDER_TOTAL_CHANGED); istekte fiyat alanı kabul edilmez.
 *   4. Kart: gerçek kartın son 4 hanesi ya da uyuşmayan marka 422; kart numarası alanı istekte kabul edilmez (sıkı şema).
 *   5. Taksit: sepetin en dar kuralı (ikinci el varsa en çok 3, peşin fiyatına); sıfırda vade farklı taksitli toplam.
 *   6. Onaylar zorunlu, metin sürümü güncel olmalı; aynı anahtarla ikinci istek aynı siparişi döner (tek sipariş).
 *   7. Son ürüne aynı anda iki sipariş: yalnız biri alır, stok eksiye düşmez.
 *   8. Sipariş yalnız alıcısına açılır; başkasına ve olmayan numaraya aynı 404. Başka hesabın adresiyle sipariş verilemez.
 *   9. Sipariş e-postası yalnız yeni siparişte gider (tekrar istekte gitmez).
 *  10. Toplam aynı kalsa da sepet içeriği değiştiyse (başka sekmede ürün değişti) sipariş açılmaz; stok ve sepet değişmez.
 *  11. Karar #96: sipariş beklerken hesap dondurulursa sipariş olmaz; gönderilemeyen satıcı e-postası kısa bildirim e-postasıyla yeniden denenir.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { ADDRESS_LIMIT, LEGAL_VERSION, type Address, type CartResponse, type OrderDetail } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { NotificationMailer } from '../src/notifications/notification-mailer.service.js';
import { OrdersService } from '../src/orders/orders.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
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

/** E-postaları yakalayan postacı: siparişin e-postası denetlenir, gerçek gönderim olmaz */
class CapturingMailer extends Mailer {
  readonly sent: Mail[] = [];
  /** Doğruysa her gönderim hata verir (posta sunucusu kapalı) */
  failing = false;
  send(mail: Mail): Promise<void> {
    if (this.failing) return Promise.reject(new Error('posta sunucusu kapalı'));
    this.sent.push(mail);
    return Promise.resolve();
  }
}

const ADDRESS = {
  title: 'Ev',
  fullName: 'Deniz Aydın',
  phone: '+90 500 000 27 47',
  city: 'İstanbul',
  district: 'Kadıköy',
  neighborhood: 'Caferağa Mah.',
  line: 'Moda Cad. No: 18 D: 5',
};

describe('Karar #84 · Adres ve sipariş (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let orders: OrdersService;
  const mailer = new CapturingMailer();
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '', phone: '' };
  let ipSeq = 0;

  beforeAll(async () => {
    // Ters proxy ayarı açık: her istek ayrı istemci adresinden gelir (sipariş sınırı testleri birbirini etkilemesin)
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(Mailer)
        .useValue(mailer)
        .compile();
      app = configureApp(moduleRef.createNestApplication());
      await app.init();
    } finally {
      if (previous === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = previous;
    }
    prisma = app.get(PrismaService);
    orders = app.get(OrdersService);
    const passwordHash = await hashPassword(PASSWORD);
    for (const name of ['satici', 'satici2', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'yaris1', 'yaris2', 'baska', 'd1', 'd5', 'd6', 'donan', 'postali']) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role: 'MEMBER', status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.84.0.${++ipSeq}`)
          .send({ email: testEmail(name), password: PASSWORD }),
      );
    }
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
    category.phone = (
      await prisma.category.create({ data: { name: `E2E ${runId} Telefon`, parentId: category.main, maxInstallments: 0 } })
    ).id;
  });

  afterAll(async () => {
    // Yalnız bu testin kendi kimlikleri: önce siparişler (ilan ve kullanıcıya bağlı), sonra ilanlar, kullanıcılar, kategoriler
    const userIds = Object.values(userId);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    await prisma.$transaction([
      prisma.order.deleteMany({ where: { buyerId: { in: userIds } } }),
      prisma.listing.deleteMany({ where: { id: { in: listings.map((l) => l.id) } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      prisma.category.deleteMany({ where: { id: { in: [category.sub, category.phone] } } }),
      prisma.category.deleteMany({ where: { id: category.main } }),
    ]);
    await app.close();
  });

  const as = (who: string) => {
    const a = request(app.getHttpServer());
    const c = `${SESSION_COOKIE}=${sid[who]}`;
    const ip = () => `10.84.1.${++ipSeq % 250}`;
    return {
      get: (p: string) => a.get(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      post: (p: string, body?: object) => a.post(p).set('Cookie', c).set('X-Forwarded-For', ip()).send(body),
      patch: (p: string, body: object) => a.patch(p).set('Cookie', c).set('X-Forwarded-For', ip()).send(body),
      del: (p: string) => a.delete(p).set('Cookie', c).set('X-Forwarded-For', ip()),
    };
  };
  const addAddress = async (who: string, extra: object = {}) =>
    (
      await as(who)
        .post('/api/v1/my/addresses', { ...ADDRESS, ...extra })
        .expect(201)
    ).body as Address;
  const cart = async (who: string) => (await as(who).get('/api/v1/my/cart').expect(200)).body as CartResponse;
  const addToCart = (who: string, no: number, quantity = 1) => as(who).post(`/api/v1/my/cart/items/${no}`, { quantity }).expect(200);
  /** Sipariş isteği: ekrandaki sepetin içerik anahtarı alıcının o anki sepetinden */
  const orderBody = async (who: string, addressId: string, expectedTotal: number, extra: object = {}) => ({
    cartKey: (await cart(who)).summary.contentKey,
    idempotencyKey: randomUUID(),
    addressId,
    installments: 1,
    card: { brand: 'VISA', bank: 'Akbank', last4: '4242' },
    legalVersion: LEGAL_VERSION,
    acceptPreInfo: true,
    acceptContract: true,
    expectedTotal,
    ...extra,
  });

  let seq = 0;
  async function listing(data: Partial<Prisma.ListingUncheckedCreateInput> = {}) {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId.satici,
        categoryId: category.sub,
        title: `${runId} sipariş ilanı ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price: 100,
        condition: 'USED',
        city: 'İzmir',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        stock: 5,
        ...data,
      },
      select: { id: true, number: true },
    });
  }

  it('1. adres kuralları: liste, telefon, varsayılan, sınır, başkasının adresi', async () => {
    await request(app.getHttpServer()).get('/api/v1/my/addresses').expect(401);
    const bad = await as('a1')
      .post('/api/v1/my/addresses', { ...ADDRESS, district: 'Çankaya' })
      .expect(400);
    expect(bad.body.fieldErrors).toHaveProperty('district');
    expect(
      (
        await as('a1')
          .post('/api/v1/my/addresses', { ...ADDRESS, phone: '0212 123 45 67' })
          .expect(400)
      ).body.fieldErrors,
    ).toHaveProperty('phone');
    // Sıkı şema: TC kimlik no gibi fazladan alan reddedilir
    await as('a1')
      .post('/api/v1/my/addresses', { ...ADDRESS, tcKimlik: '12345678901' })
      .expect(400);

    const first = await addAddress('a1');
    expect(first).toMatchObject({ phone: '05000002747', isDefault: true });
    const second = await addAddress('a1', { title: 'İş', isDefault: true });
    const list = (await as('a1').get('/api/v1/my/addresses').expect(200)).body as Address[];
    expect(list.filter((a) => a.isDefault).map((a) => a.id)).toEqual([second.id]);
    expect(list[0].id).toBe(second.id);
    // Varsayılan silinince en son eklenen (geriye kalan) varsayılan olur
    await as('a1').del(`/api/v1/my/addresses/${second.id}`).expect(204);
    expect(((await as('a1').get('/api/v1/my/addresses').expect(200)).body as Address[])[0]).toMatchObject({
      id: first.id,
      isDefault: true,
    });

    // Başkasının adresi: okuma, değiştirme, silme, varsayılan yapma hep 404
    await as('baska').patch(`/api/v1/my/addresses/${first.id}`, ADDRESS).expect(404);
    await as('baska').del(`/api/v1/my/addresses/${first.id}`).expect(404);
    await as('baska').post(`/api/v1/my/addresses/${first.id}/default`).expect(404);
    expect(await prisma.address.count({ where: { id: first.id } })).toBe(1);

    // En çok 10 adres
    for (let i = await prisma.address.count({ where: { userId: userId.a1 } }); i < ADDRESS_LIMIT; i++) await addAddress('a1');
    expect((await as('a1').post('/api/v1/my/addresses', ADDRESS).expect(409)).body.code).toBe('ADDRESS_LIMIT');
  });

  it('2. sipariş: stok düşer, satın alınan satırlar sepetten çıkar, paket satıcı başına, bilgiler kopyalanır', async () => {
    const a = await addAddress('a2');
    const l1 = await listing({ price: 250, stock: 4, shippingPayer: 'BUYER', shippingFee: 40 });
    const l2 = await listing({ ownerId: userId.satici2, price: 100, stock: 1 });
    const sameSeller = await listing({ price: 50, stock: 1, shippingPayer: 'BUYER', shippingFee: 25 });
    const gone = await listing({ stock: 1 });
    await addToCart('a2', l1.number, 2);
    await addToCart('a2', l2.number, 1);
    await addToCart('a2', sameSeller.number, 1);
    await addToCart('a2', gone.number, 1);
    await prisma.listing.update({ where: { id: gone.id }, data: { stock: 0 } });
    const c = await cart('a2');
    expect(c.summary.total).toBe(690); // 2 × 250 + 100 + 50 + kargo 40 (satıcı başına bir kez, en yükseği: karar #126)

    const { number } = (await as('a2').post('/api/v1/my/orders', await orderBody('a2', a.id, 690)).expect(201)).body as { number: string };
    expect(number).toMatch(/^SP-\d{8}$/);
    expect((await prisma.listing.findUnique({ where: { id: l1.id }, select: { stock: true } }))?.stock).toBe(2);
    expect((await prisma.listing.findUnique({ where: { id: l2.id }, select: { stock: true } }))?.stock).toBe(0);
    const left = await prisma.cartItem.findMany({ where: { userId: userId.a2 }, select: { listingId: true } });
    expect(left.map((r) => r.listingId)).toEqual([gone.id]);

    // İlan ve adres sonradan değişse de sipariş değişmez
    await prisma.listing.update({ where: { id: l1.id }, data: { price: 999, title: 'Yeni başlık' } });
    await as('a2')
      .patch(`/api/v1/my/addresses/${a.id}`, { ...ADDRESS, line: 'Başka Sok. No: 1' })
      .expect(200);
    const o = (await as('a2').get(`/api/v1/my/orders/${number}`).expect(200)).body as OrderDetail;
    expect(o).toMatchObject({ number, itemsTotal: 650, shippingTotal: 40, total: 690, installments: 1, card: { last4: '4242' } });
    expect(o.shippingAddress.line).toBe(ADDRESS.line);
    expect(o.packages).toHaveLength(2);
    const p1 = o.packages.find((p) => p.items.some((i) => i.listingNo === l1.number))!;
    expect(p1).toMatchObject({ status: 'PLACED', itemsTotal: 550, shippingFee: 40 });
    const first = p1.items.find((i) => i.listingNo === l1.number)!;
    expect(first).toMatchObject({ unitPrice: 250, quantity: 2 });
    expect(first.title).not.toBe('Yeni başlık');
    expect(JSON.stringify(o)).not.toContain(userId.satici);
  });

  it('3. tutar sunucuda: farklı toplam 409; istekte fiyat alanı 400', async () => {
    const a = await addAddress('a3');
    const l = await listing({ price: 120 });
    await addToCart('a3', l.number);
    const changed = await as('a3').post('/api/v1/my/orders', await orderBody('a3', a.id, 100)).expect(409);
    expect(changed.body.code).toBe('ORDER_TOTAL_CHANGED');
    await as('a3')
      .post('/api/v1/my/orders', { ...await orderBody('a3', a.id, 120), price: 1 })
      .expect(400);
    expect(await prisma.order.count({ where: { buyerId: userId.a3 } })).toBe(0);
    expect((await prisma.listing.findUnique({ where: { id: l.id }, select: { stock: true } }))?.stock).toBe(5);
  });

  it('4. kart: gerçek kartın son 4 hanesi ve uyuşmayan marka 422; kart numarası istekte kabul edilmez', async () => {
    const a = await addAddress('a4');
    const l = await listing();
    await addToCart('a4', l.number);
    const real = await as('a4')
      .post('/api/v1/my/orders', await orderBody('a4', a.id, 100, { card: { brand: 'VISA', bank: null, last4: '1234' } }))
      .expect(422);
    expect(real.body.code).toBe('CARD_NOT_ALLOWED');
    await as('a4')
      .post('/api/v1/my/orders', await orderBody('a4', a.id, 100, { card: { brand: 'MASTERCARD', bank: null, last4: '4242' } }))
      .expect(422);
    // Reddedilen test kartı da geçmez (tarayıcıda durur; sunucuya gelirse yine ret)
    await as('a4')
      .post('/api/v1/my/orders', await orderBody('a4', a.id, 100, { card: { brand: 'VISA', bank: null, last4: '0002' } }))
      .expect(422);
    await as('a4')
      .post('/api/v1/my/orders', await orderBody('a4', a.id, 100, { card: { brand: 'VISA', bank: null, last4: '4242', number: '4242424242424242' } }))
      .expect(400);
    expect(await prisma.order.count({ where: { buyerId: userId.a4 } })).toBe(0);
  });

  it('5. taksit: sepetin en dar kuralı', async () => {
    const a = await addAddress('a5');
    const used = await listing({ price: 300 });
    await addToCart('a5', used.number);
    const c = await cart('a5');
    expect(c.summary.installments).toMatchObject({ limitedBy: 'USED' });
    expect(c.summary.installments.options.map((o) => o.count)).toEqual([1, 2, 3]);
    expect(
      (
        await as('a5')
          .post('/api/v1/my/orders', await orderBody('a5', a.id, 300, { installments: 6 }))
          .expect(409)
      ).body.code,
    ).toBe('INSTALLMENT_NOT_AVAILABLE');
    // Sıfır ürün: vade farklı 6 taksit (toplam peşinden büyük) kaydedilir
    await as('a5').del(`/api/v1/my/cart/items/${used.number}`).expect(204);
    const fresh = await listing({ price: 1000, condition: 'NEW' });
    await addToCart('a5', fresh.number);
    const six = (await cart('a5')).summary.installments.options.find((o) => o.count === 6)!;
    expect(six.interestFree).toBe(false);
    const { number } = (
      await as('a5')
        .post('/api/v1/my/orders', await orderBody('a5', a.id, 1000, { installments: 6 }))
        .expect(201)
    ).body as {
      number: string;
    };
    const o = (await as('a5').get(`/api/v1/my/orders/${number}`).expect(200)).body as OrderDetail;
    expect(o).toMatchObject({ total: 1000, installments: 6, installmentTotal: six.total });
    // Taksit yasağı olan kategori (telefon, sınır 0): yalnız tek çekim
    const phone = await listing({ categoryId: category.phone, condition: 'NEW' });
    await addToCart('a5', phone.number);
    expect((await cart('a5')).summary.installments).toMatchObject({ limitedBy: 'CATEGORY', options: [{ count: 1 }] });
  });

  it('6. onaylar zorunlu, sürüm güncel; aynı anahtar tek sipariş ve tek e-posta', async () => {
    const a = await addAddress('a6');
    const l = await listing();
    await addToCart('a6', l.number);
    await as('a6')
      .post('/api/v1/my/orders', await orderBody('a6', a.id, 100, { acceptContract: false }))
      .expect(400);
    await as('a6')
      .post('/api/v1/my/orders', await orderBody('a6', a.id, 100, { acceptPreInfo: false }))
      .expect(400);
    expect(
      (
        await as('a6')
          .post('/api/v1/my/orders', await orderBody('a6', a.id, 100, { legalVersion: '2000-01-01' }))
          .expect(409)
      ).body.code,
    ).toBe('LEGAL_OUTDATED');
    const before = mailer.sent.length;
    const body = await orderBody('a6', a.id, 100);
    const first = (await as('a6').post('/api/v1/my/orders', body).expect(201)).body as { number: string };
    const again = (await as('a6').post('/api/v1/my/orders', body).expect(201)).body as { number: string };
    expect(again.number).toBe(first.number);
    expect(await prisma.order.count({ where: { buyerId: userId.a6 } })).toBe(1);
    const saved = await prisma.order.findFirstOrThrow({
      where: { buyerId: userId.a6 },
      select: { legalVersion: true, preInfoAcceptedAt: true },
    });
    expect(saved.legalVersion).toBe(LEGAL_VERSION);
    await orders.whenIdle();
    // Aynı anahtar ikinci e-posta göndermez: alıcıya bir, satıcıya bir (karar #90)
    const mails = mailer.sent.slice(before);
    const buyerMails = mails.filter((m) => m.to === testEmail('a6'));
    expect(buyerMails).toHaveLength(1);
    expect(buyerMails[0]).toMatchObject({ subject: `Siparişiniz alındı: ${first.number}` });
    expect(buyerMails[0].text).not.toContain('4242424242424242');
    const sellerMails = mails.filter((m) => m.to !== testEmail('a6'));
    expect(sellerMails).toHaveLength(1);
    expect(sellerMails[0]).toMatchObject({ subject: `Yeni sipariş: ${first.number}` });
    expect(sellerMails[0].text).not.toContain('4242');
  });

  it('7. son ürüne aynı anda iki sipariş: yalnız biri alır, stok eksiye düşmez', async () => {
    const l = await listing({ stock: 1 });
    const a1 = await addAddress('yaris1');
    const a2 = await addAddress('yaris2');
    await addToCart('yaris1', l.number);
    await addToCart('yaris2', l.number);
    const [r1, r2] = await Promise.all([
      as('yaris1').post('/api/v1/my/orders', await orderBody('yaris1', a1.id, 100)),
      as('yaris2').post('/api/v1/my/orders', await orderBody('yaris2', a2.id, 100)),
    ]);
    expect([r1.status, r2.status].sort((x, y) => x - y)).toEqual([201, 409]);
    expect((await prisma.listing.findUnique({ where: { id: l.id }, select: { stock: true } }))?.stock).toBe(0);
    expect(await prisma.orderItem.count({ where: { listingId: l.id } })).toBe(1);
  });

  it('8. sipariş yalnız alıcısına; başkasının adresiyle sipariş verilemez', async () => {
    const own = await addAddress('a7');
    const other = await addAddress('baska');
    const l = await listing();
    await addToCart('a7', l.number);
    expect((await as('a7').post('/api/v1/my/orders', await orderBody('a7', other.id, 100)).expect(404)).body.code).toBe('ADDRESS_NOT_FOUND');
    const { number } = (await as('a7').post('/api/v1/my/orders', await orderBody('a7', own.id, 100)).expect(201)).body as { number: string };
    const theirs = await as('baska').get(`/api/v1/my/orders/${number}`).expect(404);
    const missing = await as('baska').get('/api/v1/my/orders/SP-00000000').expect(404);
    expect(theirs.body.code).toBe(missing.body.code);
    await request(app.getHttpServer()).get(`/api/v1/my/orders/${number}`).expect(401);
    const res = await as('a7').get(`/api/v1/my/orders/${number}`).expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('9. boş ya da yalnız satın alınamayan sepet: sipariş yok; kendi ilanı satın alınamaz', async () => {
    const a = await addAddress('a8');
    expect((await as('a8').post('/api/v1/my/orders', await orderBody('a8', a.id, 0)).expect(409)).body.code).toBe('CART_EMPTY');
    const l = await listing({ stock: 1 });
    await addToCart('a8', l.number);
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
    expect((await as('a8').post('/api/v1/my/orders', await orderBody('a8', a.id, 100)).expect(409)).body.code).toBe('CART_EMPTY');
    expect(await prisma.cartItem.count({ where: { userId: userId.a8 } })).toBe(1);
  });

  it('10. aynı toplamlı farklı sepet: ekrandaki içerik değiştiyse sipariş yok, stok ve sepet olduğu gibi', async () => {
    const a = await addAddress('a9');
    const phone = await listing({ price: 1000, stock: 1 });
    const laptop = await listing({ price: 1000, stock: 1 });
    await addToCart('a9', phone.number);
    const seen = await orderBody('a9', a.id, 1000); // ödeme sayfası telefonla açıldı
    // Başka sekmede telefon çıkarıldı, aynı fiyatlı bilgisayar eklendi: toplam yine 1.000 TL
    await as('a9').del(`/api/v1/my/cart/items/${phone.number}`).expect(204);
    await addToCart('a9', laptop.number);
    expect((await cart('a9')).summary.total).toBe(1000);
    const res = await as('a9').post('/api/v1/my/orders', seen).expect(409);
    expect(res.body.code).toBe('ORDER_TOTAL_CHANGED');
    expect(await prisma.order.count({ where: { buyerId: userId.a9 } })).toBe(0);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: laptop.id }, select: { stock: true } })).stock).toBe(1);
    expect((await cart('a9')).lines.map((l) => l.number)).toEqual([laptop.number]);
    // Aynı ürün, farklı adet de içerik değişikliğidir
    const two = await listing({ price: 500, stock: 3 });
    await as('a9').del(`/api/v1/my/cart/items/${laptop.number}`).expect(204);
    await addToCart('a9', two.number, 2);
    const seenTwo = await orderBody('a9', a.id, 1000);
    await as('a9').patch(`/api/v1/my/cart/items/${two.number}`, { quantity: 1 }).expect(200);
    await addToCart('a9', (await listing({ price: 500, stock: 1 })).number);
    expect((await as('a9').post('/api/v1/my/orders', seenTwo).expect(409)).body.code).toBe('ORDER_TOTAL_CHANGED');
    // Güncel anahtarla sipariş verilir
    await as('a9').post('/api/v1/my/orders', await orderBody('a9', a.id, 1000)).expect(201);
  });

  it('11. sipariş yazılırken satıcı hesabını donduramaz: dondurma bekler ve yeni paketi görür', async () => {
    const a = await addAddress('baska', { isDefault: true });
    await addToCart('baska', (await listing({ ownerId: userId.d1 })).number);
    const body = await orderBody('baska', a.id, 100);
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let placing!: Promise<{ status: number }>;
    let freezing!: Promise<{ status: number; body: { code?: string } }>;
    // Paket yazımı bekletilir: sipariş satıcıyı "etkin" okumuş, paketi henüz yazmamışken dondurma gelir (okumalar beklemez)
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE "OrderPackage" IN SHARE MODE`;
      placing = as('baska').post('/api/v1/my/orders', body).then((r) => r);
      await wait(700);
      freezing = as('d1').post('/api/v1/my/account/freeze', { password: PASSWORD }).then((r) => r);
      await wait(1000);
    });
    expect((await placing).status).toBe(201);
    const frozen = await freezing;
    expect([frozen.status, frozen.body.code]).toEqual([409, 'OPEN_ORDERS']);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId.d1 }, select: { status: true } })).status).toBe('ACTIVE');
  });

  it('12. iki üye aynı anda birbirinden alırken sipariş kilitlenmez', async () => {
    const [a5, a6] = [await addAddress('d5'), await addAddress('d6')];
    for (let i = 0; i < 3; i++) {
      await addToCart('d5', (await listing({ ownerId: userId.d6 })).number);
      await addToCart('d6', (await listing({ ownerId: userId.d5 })).number);
      const bodies = [await orderBody('d5', a5.id, 100), await orderBody('d6', a6.id, 100)];
      const res = await Promise.all([as('d5').post('/api/v1/my/orders', bodies[0]), as('d6').post('/api/v1/my/orders', bodies[1])]);
      expect(res.map((r) => r.status)).toEqual([201, 201]);
    }
  });

  it('13. sipariş hesabı beklerken hesap dondurulursa sipariş olmaz; stok ve sepet değişmez', async () => {
    const a = await addAddress('donan');
    const l = await listing({ stock: 2 });
    await addToCart('donan', l.number);
    const body = await orderBody('donan', a.id, 100);
    let placing!: Promise<{ status: number; body: { code?: string } }>;
    await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM "User" WHERE id = ${userId.donan}::uuid FOR UPDATE`;
        placing = as('donan').post('/api/v1/my/orders', body).then((r) => r);
        await new Promise((r) => setTimeout(r, 1500)); // istek oturum denetimini geçti, hesap satırında bekliyor
        await tx.user.update({ where: { id: userId.donan }, data: { status: 'FROZEN', frozenAt: new Date() } });
      },
      { timeout: 15_000 },
    );
    const res = await placing;
    expect([res.status, res.body.code]).toEqual([401, 'UNAUTHENTICATED']);
    expect(await prisma.order.count({ where: { buyerId: userId.donan } })).toBe(0);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: l.id }, select: { stock: true } })).stock).toBe(2);
    expect(await prisma.cartItem.count({ where: { userId: userId.donan } })).toBe(1);
  });

  it('14. satıcıya giden sipariş e-postası gönderilemezse kısa bildirim e-postasıyla yeniden denenir', async () => {
    const a = await addAddress('postali');
    await addToCart('postali', (await listing({ ownerId: userId.satici2 })).number);
    const body = await orderBody('postali', a.id, 100);
    mailer.failing = true;
    let number = '';
    try {
      number = (await as('postali').post('/api/v1/my/orders', body).expect(201)).body.number as string;
      await orders.whenIdle();
    } finally {
      mailer.failing = false;
    }
    const pkg = await prisma.orderPackage.findFirstOrThrow({ where: { order: { number } }, select: { id: true } });
    const row = () => prisma.notification.findFirstOrThrow({ where: { type: 'ORDER_RECEIVED', targetId: pkg.id } });
    expect(await row()).toMatchObject({ emailedAt: null, emailPending: true, emailAttempts: 1 });
    const before = mailer.sent.length;
    await app.get(NotificationMailer).sendDue(new Date(Date.now() + 6 * 60_000));
    expect(mailer.sent.slice(before).filter((m) => m.to === testEmail('satici2')).map((m) => m.subject)).toContain('Yeni sipariş aldınız');
    expect((await row()).emailedAt).not.toBeNull();
  });
});
