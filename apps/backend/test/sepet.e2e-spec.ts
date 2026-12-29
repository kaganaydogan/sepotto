/**
 * Karar #83 · Sepet. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini ve ilanlarını oluşturur, sonunda yalnız kendi
 * kurduğu kimlikleri siler. İlanlar onay akışından geçirilmeden doğrudan yazılır: burada denenen sepet kurallarıdır.
 *
 * Kontrol listesi (karar #83):
 *   1. Giriş ister; misafire 401. Boş sepet.
 *   2. Ekleme: aynı ilan tek satır, adet artar; adet stoğu aşamaz (ekleme ve değiştirme); kendi ilanı 403; kapalı ilan ile olmayan
 *      ilan aynı 404; tükenen ve TL dışı ilan 409; adet 1–999 tam sayı; istekte fiyat kabul edilmez.
 *   3. Tutarlar sunucuda: satır tutarı, kargo ilan başına bir kez (adetten bağımsız), satıcı sayısı, rozet.
 *   4. Fiyat değişirse güncel fiyat ve eklendiği andaki fiyat; stok azalırsa adet stoğa iner (kayıtlı adet ayrı).
 *   5. Satın alınamayanlar: tükenen (fotoğraflı), kapanan (eklenme anındaki başlık, fotoğraf yok: yeni başlık sızmaz), satıcısı
 *      askıya alınan; toplama ve rozete girmez; "Hepsini kaldır" yalnız onları siler.
 *   6. Başka hesabın sepeti okunamaz, değiştirilemez.
 *   7. Aynı anda gelen eklemeler: tek satır, stok aşılmaz; en çok 50 farklı ürün.
 *   8. Favorilere taşı; veritabanı kısıtı (adet 1–999).
 *   9. Misafir sepeti (oturumsuz önizleme): sunucunun toplamı, stoğa inen adet; herkese açık olmayan ilan ile hiç olmayan numara
 *      aynı yanıtı alır (taslağın başlığı, kategorisi, varlığı sızmaz); sıkı şema, en çok 50 satır, aynı numara iki kez olmaz.
 *  10. Girişte aktarma: giriş ister; büyük adet (toplanmaz), stokla sınırlı; kendi / kapalı / tükenen ilan atlanır; tekrar
 *      gönderilince ikiye katlanmaz; 50 satır sınırı aşılmaz.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { CART_LIMIT, type CartChangeResponse, type CartResponse } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import type { Prisma } from '../src/generated/prisma/client.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const PASSWORD = 'Dogru1234';

function sidFrom(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const sid = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))?.split(';')[0].split('=')[1];
  if (!sid) throw new Error(`Giriş başarısız: ${res.status} ${JSON.stringify(res.body)}`);
  return sid;
}

describe('Karar #83 · Sepet (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);
    const passwordHash = await hashPassword(PASSWORD);
    // Her test kendi alıcısını kullanır: sepetler birbirini etkilemez
    for (const name of ['satici', 'satici2', 'askiya', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10']) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role: 'MEMBER', status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
  });

  afterAll(async () => {
    // Yalnız bu testin kendi kimlikleri. Sepet satırları ve favoriler ilanla / kullanıcıyla birlikte silinir (Cascade).
    const userIds = Object.values(userId);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    await prisma.$transaction([
      prisma.listing.deleteMany({ where: { id: { in: listings.map((l) => l.id) } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      prisma.category.deleteMany({ where: { id: category.sub } }),
      prisma.category.deleteMany({ where: { id: category.main } }),
    ]);
    await app.close();
  });

  const as = (who: string) => {
    const a = request(app.getHttpServer())
    const c = `${SESSION_COOKIE}=${sid[who]}`
    return {
      get: (p: string) => a.get(p).set('Cookie', c),
      post: (p: string, body?: object) => a.post(p).set('Cookie', c).send(body),
      patch: (p: string, body: object) => a.patch(p).set('Cookie', c).send(body),
      del: (p: string) => a.delete(p).set('Cookie', c),
    };
  };
  const add = (who: string, no: number, quantity = 1) => as(who).post(`/api/v1/my/cart/items/${no}`, { quantity });
  const cart = async (who: string) => (await as(who).get('/api/v1/my/cart').expect(200)).body as CartResponse;
  const count = async (who: string) => ((await as(who).get('/api/v1/my/cart/count').expect(200)).body as { count: number }).count;

  let seq = 0;
  async function listing(data: Partial<Prisma.ListingUncheckedCreateInput> = {}) {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId.satici,
        categoryId: category.sub,
        title: `${runId} sepet ilanı ${seq}`,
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

  it('1. giriş ister; boş sepet', async () => {
    const l = await listing();
    await request(app.getHttpServer()).get('/api/v1/my/cart').expect(401);
    await request(app.getHttpServer()).post(`/api/v1/my/cart/items/${l.number}`).send({ quantity: 1 }).expect(401);
    expect(await cart('a1')).toMatchObject({ lines: [], unavailable: [], summary: { itemCount: 0, total: 0 }, limit: CART_LIMIT });
    const res = await as('a1').get('/api/v1/my/cart').expect(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('2. ekleme kuralları: tek satır, stok sınırı, kendi / kapalı / tükenen / TL dışı ilan, adet doğrulaması, istekte fiyat yok', async () => {
    const l = await listing({ stock: 3 });
    expect((await add('a1', l.number, 2).expect(200)).body).toEqual({ quantity: 2, count: 2 } satisfies CartChangeResponse);
    expect((await add('a1', l.number, 1).expect(200)).body).toEqual({ quantity: 3, count: 3 });
    const over = await add('a1', l.number, 1).expect(409);
    expect(over.body).toMatchObject({ code: 'CART_STOCK_LIMIT', message: 'Stokta 3 adet var; 3 tanesi zaten sepetinizde.' });
    expect(await prisma.cartItem.count({ where: { userId: userId.a1 } })).toBe(1);
    // Değiştirme de stoğu aşamaz; 1 ile stok arası
    expect((await as('a1').patch(`/api/v1/my/cart/items/${l.number}`, { quantity: 1 }).expect(200)).body).toEqual({ quantity: 1, count: 1 });
    expect((await as('a1').patch(`/api/v1/my/cart/items/${l.number}`, { quantity: 4 }).expect(409)).body.code).toBe('CART_STOCK_LIMIT');

    const own = await listing({ ownerId: userId.a1 });
    expect((await add('a1', own.number).expect(403)).body.code).toBe('OWN_LISTING');
    const draft = await listing({ status: 'DRAFT', publishedAt: null });
    const missing = 999_999_999;
    const a = (await add('a1', draft.number).expect(404)).body;
    const b = (await add('a1', missing).expect(404)).body;
    expect({ code: a.code, message: a.message }).toEqual({ code: b.code, message: b.message });
    expect((await add('a1', (await listing({ stock: 0 })).number).expect(409)).body.code).toBe('LISTING_SOLD_OUT');
    expect((await add('a1', (await listing({ currency: 'USD' })).number).expect(409)).body.code).toBe('LISTING_NOT_PURCHASABLE');

    for (const quantity of [0, -1, 1000, 1.5, '2', null]) {
      expect((await as('a1').post(`/api/v1/my/cart/items/${l.number}`, { quantity }).expect(400)).body.code).toBe('VALIDATION_ERROR');
    }
    // Sıkı şema: fiyat ya da başka alan gönderilemez (tutar hep sunucuda)
    expect((await as('a1').post(`/api/v1/my/cart/items/${l.number}`, { quantity: 1, price: 1 }).expect(400)).body.code).toBe('VALIDATION_ERROR');
    expect((await as('a1').patch(`/api/v1/my/cart/items/${(await listing()).number}`, { quantity: 1 }).expect(404)).body.code).toBe(
      'CART_ITEM_NOT_FOUND',
    );
  });

  it('3. tutarlar sunucuda: satır tutarı, kargo satıcı başına bir kez, satıcı sayısı, rozet', async () => {
    const free = await listing({ price: 1250.5, stock: 4 });
    const paid = await listing({ ownerId: userId.satici2, price: 99.99, shippingPayer: 'BUYER', shippingFee: 49.9, stock: 5 });
    await add('a2', free.number, 2).expect(200);
    await add('a2', paid.number, 3).expect(200);
    const c = await cart('a2');
    expect(c.lines.map((l) => [l.number, l.quantity, l.price, l.shippingFee])).toEqual([
      [free.number, 2, 1250.5, null],
      [paid.number, 3, 99.99, 49.9],
    ]);
    // 2 × 1250,50 + 3 × 99,99 = 2800,97; kargo 49,90 bir kez (adet 3 olsa da)
    // Özette taksit seçenekleri de var (ayrı birim testi: cart-installments.spec.ts)
    expect(c.summary).toMatchObject({ itemCount: 5, itemsTotal: 2800.97, shippingTotal: 49.9, total: 2850.87, sellerCount: 2 });
    expect(await count('a2')).toBe(5);
    // Karar #126: aynı satıcının ikinci ücretli ürünü kargoyu toplamaz, yükseği geçerli olur; alıcının ücretsiz gönderilen ürünü etkilemez
    const dearer = await listing({ ownerId: userId.satici2, price: 10, shippingPayer: 'BUYER', shippingFee: 60 });
    await add('a2', dearer.number, 1).expect(200);
    const both = await cart('a2');
    expect(both.summary).toMatchObject({ shippingTotal: 60, total: 2870.97, sellerCount: 2 });
    expect(Object.values(both.summary.shippingBySeller).sort((a, b) => a - b)).toEqual([0, 60]);
    await as('a2').del(`/api/v1/my/cart/items/${dearer.number}`).expect(204);
    expect(c.lines[0].seller).toMatchObject({ displayName: 'Test S.' });
    expect(JSON.stringify(c)).not.toContain(userId.satici); // satıcının kimliği ve e-postası yok
    expect(JSON.stringify(c)).not.toContain(testEmail('satici'));
  });

  it('4. fiyat değişirse güncel fiyat + eklendiği andaki fiyat; stok azalırsa adet stoğa iner', async () => {
    const l = await listing({ price: 500, stock: 4 });
    await add('a3', l.number, 3).expect(200);
    await prisma.listing.update({ where: { id: l.id }, data: { price: 450, stock: 2 } });
    const line = (await cart('a3')).lines[0];
    expect(line).toMatchObject({ price: 450, priceAtAdd: 500, quantity: 2, savedQuantity: 3, stock: 2 });
    expect((await cart('a3')).summary.itemsTotal).toBe(900);
    expect(await count('a3')).toBe(2);
  });

  it('5. satın alınamayanlar: tükenen, kapanan (yeni başlık sızmaz), satıcısı askıda; toplama girmez; "Hepsini kaldır"', async () => {
    const ok = await listing({ price: 10 });
    const sold = await listing({ price: 20 });
    const closed = await listing({ price: 30 });
    const suspended = await listing({ ownerId: userId.askiya, price: 40 });
    for (const l of [ok, sold, closed, suspended]) await add('a4', l.number).expect(200);
    await prisma.listing.update({ where: { id: sold.id }, data: { stock: 0 } });
    await prisma.listing.update({ where: { id: closed.id }, data: { status: 'INACTIVE', title: `${runId} GİZLİ YENİ BAŞLIK` } });
    await prisma.user.update({ where: { id: userId.askiya }, data: { status: 'SUSPENDED' } });
    try {
      const c = await cart('a4');
      expect(c.lines.map((l) => l.number)).toEqual([ok.number]);
      expect(c.summary).toMatchObject({ itemCount: 1, total: 10 });
      expect(await count('a4')).toBe(1);
      const byNo = Object.fromEntries(c.unavailable.map((u) => [u.number, u]));
      expect(byNo[sold.number]).toMatchObject({ reason: 'SOLD_OUT' });
      expect(byNo[closed.number]).toMatchObject({ reason: 'NOT_AVAILABLE', title: `${runId} sepet ilanı ${seq - 1}`, coverThumbUrl: null })
      expect(byNo[suspended.number]).toMatchObject({ reason: 'NOT_AVAILABLE' });
      expect(JSON.stringify(c)).not.toContain('GİZLİ YENİ BAŞLIK');
      // Satın alınamayanın adedi değiştirilemez
      expect((await as('a4').patch(`/api/v1/my/cart/items/${sold.number}`, { quantity: 1 }).expect(409)).body.code).toBe('LISTING_SOLD_OUT');

      await as('a4').del('/api/v1/my/cart/unavailable').expect(204);
      const after = await cart('a4');
      expect(after.unavailable).toEqual([]);
      expect(after.lines.map((l) => l.number)).toEqual([ok.number]);
    } finally {
      await prisma.user.update({ where: { id: userId.askiya }, data: { status: 'ACTIVE' } });
    }
  });

  it('6. başka hesabın sepeti okunamaz, değiştirilemez', async () => {
    const l = await listing();
    await add('a5', l.number, 2).expect(200);
    expect((await cart('a6')).lines).toEqual([]);
    expect((await as('a6').patch(`/api/v1/my/cart/items/${l.number}`, { quantity: 1 }).expect(404)).body.code).toBe('CART_ITEM_NOT_FOUND');
    await as('a6').del(`/api/v1/my/cart/items/${l.number}`).expect(204);
    await as('a6').post(`/api/v1/my/cart/items/${l.number}/save-for-later`).expect(404);
    expect((await cart('a5')).lines.map((x) => [x.number, x.quantity])).toEqual([[l.number, 2]]);
  });

  it('7. aynı anda gelen eklemeler tek satır ve stoğu aşmaz; en çok 50 farklı ürün', async () => {
    const l = await listing({ stock: 3 });
    const results = await Promise.all(Array.from({ length: 6 }, () => add('a7', l.number, 1)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'CART_STOCK_LIMIT')).toBe(true);
    const rows = await prisma.cartItem.findMany({ where: { userId: userId.a7 }, select: { quantity: true } });
    expect(rows).toEqual([{ quantity: 3 }]);

    // Sınır: 49 satır daha doğrudan yazılır, 51. ilan reddedilir; aynı anda gelen iki farklı ekleme sınırı aşamaz
    const many = await Promise.all(Array.from({ length: CART_LIMIT - 1 }, () => listing()));
    await prisma.cartItem.createMany({ data: many.map((m) => ({ userId: userId.a7, listingId: m.id, quantity: 1, titleAtAdd: 'x' })) });
    const [x, y] = await Promise.all([listing(), listing()]);
    const both = await Promise.all([add('a7', x.number), add('a7', y.number)]);
    expect(both.map((r) => r.status).sort()).toEqual([409, 409]);
    expect(both.every((r) => r.body.code === 'CART_LIMIT')).toBe(true);
    await as('a7').del(`/api/v1/my/cart/items/${many[0].number}`).expect(204);
    const race = await Promise.all([add('a7', x.number), add('a7', y.number)]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.cartItem.count({ where: { userId: userId.a7 } })).toBe(CART_LIMIT);
    // Mevcut satırın adedini artırmak sınıra takılmaz
    await add('a7', many[1].number).expect(200);
  });

  it('8. favorilere taşı; veritabanı kısıtı adet 1–999', async () => {
    const l = await listing();
    await add('a8', l.number, 2).expect(200);
    await as('a8').post(`/api/v1/my/cart/items/${l.number}/save-for-later`).expect(204);
    expect((await cart('a8')).lines).toEqual([]);
    expect(await prisma.favorite.count({ where: { userId: userId.a8, listingId: l.id } })).toBe(1);
    await as('a8').post(`/api/v1/my/cart/items/${l.number}/save-for-later`).expect(404);

    for (const quantity of [0, 1000]) {
      await expect(prisma.cartItem.create({ data: { userId: userId.a8, listingId: l.id, quantity, titleAtAdd: 'x' } })).rejects.toThrow();
    }
  });

  const preview = (items: object[]) => request(app.getHttpServer()).post('/api/v1/cart/preview').send({ items });

  it('9. misafir sepeti: sunucunun toplamı; kapalı ilan ile olmayan numara aynı yanıt (sızıntı yok); sıkı şema', async () => {
    const a = await listing({ price: 250, stock: 2, shippingPayer: 'BUYER', shippingFee: 30 });
    const sold = await listing({ stock: 0 });
    const draft = await listing({ status: 'DRAFT', title: `${runId} gizli taslak` });
    const missing = 2_000_000_000;
    const res = await preview([
      { number: a.number, quantity: 5 },
      { number: sold.number, quantity: 1, title: 'Eski başlık' },
      { number: draft.number, quantity: 1, title: 'Misafirin başlığı' },
      { number: missing, quantity: 1 },
    ]).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as CartResponse;
    // Adet stoğa iner (5 → 2); kargo ilan başına bir kez
    expect(body.lines).toHaveLength(1);
    expect(body.lines[0]).toMatchObject({ number: a.number, quantity: 2, savedQuantity: 5, price: 250, priceAtAdd: null });
    expect(body.summary).toMatchObject({ itemCount: 2, itemsTotal: 500, shippingTotal: 30, total: 530, sellerCount: 1 });
    // Tükenen herkese açık ilan: kendi başlığı; taslak ve olmayan numara: tek tip, ilandan hiçbir şey yok
    const un = Object.fromEntries(body.unavailable.map((u) => [u.number, u]));
    expect(un[sold.number]).toMatchObject({ reason: 'SOLD_OUT', title: `${runId} sepet ilanı ${seq - 1}` });
    expect(un[draft.number]).toEqual({ number: draft.number, title: 'Misafirin başlığı', coverThumbUrl: null, reason: 'NOT_AVAILABLE', categoryId: null });
    expect(un[missing]).toEqual({ number: missing, title: `İlan no ${missing}`, coverThumbUrl: null, reason: 'NOT_AVAILABLE', categoryId: null });
    expect(JSON.stringify(body)).not.toContain('gizli taslak');
    // Sıkı şema: fiyat alanı, aynı numara iki kez, 50'den fazla satır, geçersiz adet reddedilir
    await preview([{ number: a.number, quantity: 1, price: 1 }]).expect(400);
    await preview([{ number: a.number, quantity: 1 }, { number: a.number, quantity: 2 }]).expect(400);
    await preview(Array.from({ length: CART_LIMIT + 1 }, (_, i) => ({ number: i + 1, quantity: 1 }))).expect(400);
    await preview([{ number: a.number, quantity: 0 }]).expect(400);
    expect((await preview([]).expect(200)).body).toMatchObject({ lines: [], unavailable: [], summary: { total: 0 } });
    // Hiçbir şey yazmaz
    expect(await prisma.cartItem.count({ where: { listingId: { in: [a.id, sold.id, draft.id] } } })).toBe(0);
  });

  it('10. girişte aktarma: büyük adet, stok sınırı, kurala uymayan atlanır, tekrar gönderilince ikiye katlanmaz, 50 satır sınırı', async () => {
    const merge = (who: string, items: object[]) => as(who).post('/api/v1/my/cart/merge', { items });
    const x = await listing({ stock: 5 });
    const y = await listing({ stock: 2 });
    const own = await listing({ ownerId: userId.a9 });
    const draft = await listing({ status: 'DRAFT' });
    const sold = await listing({ stock: 0 });
    await request(app.getHttpServer()).post('/api/v1/my/cart/merge').send({ items: [] }).expect(401);
    await add('a9', x.number, 4).expect(200);
    const items = [
      { number: x.number, quantity: 2 },
      { number: y.number, quantity: 9 },
      { number: own.number, quantity: 1 },
      { number: draft.number, quantity: 1 },
      { number: sold.number, quantity: 1 },
    ];
    expect((await merge('a9', items).expect(200)).body).toEqual({ count: 6 });
    const qty = async () =>
      Object.fromEntries((await cart('a9')).lines.map((l) => [l.number, l.quantity]));
    // x: hesaptaki 4 > misafirin 2 → 4 (toplanmaz); y: 9 → stok 2; kendi, taslak, tükenen atlanır
    expect(await qty()).toEqual({ [x.number]: 4, [y.number]: 2 });
    expect(await prisma.cartItem.count({ where: { userId: userId.a9 } })).toBe(2);
    // Kayıtlı adet de stokla sınırlı (yanıt zaten stoğa indirir; veritabanına 9 yazılmamalı)
    expect((await prisma.cartItem.findFirst({ where: { userId: userId.a9, listingId: y.id }, select: { quantity: true } }))?.quantity).toBe(2);
    // Aynı liste yeniden gelince değişmez; büyük adet gelince büyür (stokla sınırlı)
    await merge('a9', items).expect(200);
    expect(await qty()).toEqual({ [x.number]: 4, [y.number]: 2 });
    await merge('a9', [{ number: x.number, quantity: 99 }]).expect(200);
    expect(await qty()).toEqual({ [x.number]: 5, [y.number]: 2 });
    await merge('a9', [{ number: x.number, quantity: 1, price: 1 }]).expect(400);

    // 50 satır sınırı: dolu sepete yeni ürün eklenmez, var olanın adedi güncellenir
    const many = await Promise.all(Array.from({ length: CART_LIMIT - 1 }, () => listing()));
    await prisma.cartItem.createMany({ data: many.map((m) => ({ userId: userId.a10, listingId: m.id, quantity: 1, titleAtAdd: 'x' })) });
    const [p, q] = await Promise.all([listing(), listing()]);
    await merge('a10', [{ number: p.number, quantity: 1 }, { number: q.number, quantity: 1 }, { number: many[0].number, quantity: 3 }]).expect(200);
    expect(await prisma.cartItem.count({ where: { userId: userId.a10 } })).toBe(CART_LIMIT);
    expect(await prisma.cartItem.count({ where: { userId: userId.a10, listingId: q.id } })).toBe(0);
    expect((await prisma.cartItem.findFirst({ where: { userId: userId.a10, listingId: many[0].id }, select: { quantity: true } }))?.quantity).toBe(3);
  });
});
