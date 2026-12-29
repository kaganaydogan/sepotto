/**
 * Karar #87 · Değerlendirme. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini, ilanlarını ve siparişlerini kurar,
 * sonunda yalnız kendi kimliklerini ve fotoğraf dosyalarını siler.
 *
 * Kontrol listesi:
 *   1. Teslim alınmamış ürün değerlendirilemez; teslimden sonra puan, yorum ve fotoğraf; ortalama ilan sayfasında ve satıcıda güncellenir.
 *   2. Almadığın ürünü (başkasının sipariş satırı) değerlendiremezsin (404); aynı ürüne ikinci değerlendirme olmaz, aynı anda gelen iki
 *      istekte de (biri 201, öteki 409).
 *   3. Şema: puan 1–5, yorum 10–1000 ve iletişim bilgisi yok, en çok 3 fotoğraf, fotoğraf olmayan dosya reddedilir.
 *   4. Yazar düzenler (çıkarılan fotoğrafın dosyası silinir) ve siler; başkası düzenleyemez ve silemez (404).
 *   5. Satıcı bir kez yanıtlar; başkası yanıtlayamaz (404); yanıtta iletişim bilgisi yok.
 *   6. Moderatör kaldırır: ortalamadan düşer, listeden ve fotoğraf adresinden çıkar, işlem geçmişine yazılır; yazarı düzenleyemez
 *      (409); üye kaldıramaz (403).
 *   7. Yalnız yıldız veren ortalamaya girer, listede görünmez; süzgeçler (puan, fotoğraflı) ve sıralama.
 *   8. Yazarı askıya alınan değerlendirme gizlenir, askı kalkınca geri gelir.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { access, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  LEGAL_VERSION,
  type ListingDetail,
  type MyReview,
  type MySalesPage,
  type OrderDetail,
  type PendingReviews,
  type ReviewsPage,
  type SellerPage,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';
import { expectNoMetadata, gpsPhoto } from './gps-photo.js';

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

const COMMENT = 'Ürün anlatıldığı gibi geldi, çok memnun kaldım.';

describe('Karar #87 · Değerlendirme (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: PhotoStorage;
  let png: Buffer;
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
    storage = app.get(PhotoStorage);
    png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#2a9d8f' } }).png().toBuffer();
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
          .set('X-Forwarded-For', `10.87.0.${++ipSeq}`)
          .send({ email: testEmail(name), password: PASSWORD }),
      );
    }
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
    for (const who of ['alici', 'alici2']) {
      addressId[who] = (await as(who).post('/api/v1/my/addresses').send(ADDRESS).expect(201)).body.id as string;
    }
  });

  afterAll(async () => {
    const userIds = Object.values(userId);
    const reviews = await prisma.review.findMany({ where: { authorId: { in: userIds } }, select: { id: true } });
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } }),
      prisma.review.deleteMany({ where: { authorId: { in: userIds } } }),
      prisma.order.deleteMany({ where: { buyerId: { in: userIds } } }),
      prisma.listing.deleteMany({ where: { id: { in: listings.map((l) => l.id) } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      prisma.category.deleteMany({ where: { id: category.sub } }),
      prisma.category.deleteMany({ where: { id: category.main } }),
    ]);
    // Testin yazdığı fotoğraf dosyaları (silinen değerlendirmelerinkiler de): klasörler kimlikle adlandırılır
    for (const id of [...reviews.map((r) => r.id), ...createdReviewIds]) {
      await rm(path.join(storage.root, 'reviews', id), { recursive: true, force: true });
    }
    await app.close();
  });

  const createdReviewIds: string[] = [];

  const as = (who: string) => {
    const a = request(app.getHttpServer());
    const c = `${SESSION_COOKIE}=${sid[who]}`;
    const ip = () => `10.87.1.${++ipSeq % 250}`;
    return {
      get: (p: string) => a.get(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      post: (p: string) => a.post(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      patch: (p: string) => a.patch(p).set('Cookie', c).set('X-Forwarded-For', ip()),
      delete: (p: string) => a.delete(p).set('Cookie', c).set('X-Forwarded-For', ip()),
    };
  };
  const anon = () => request(app.getHttpServer());

  let seq = 0;
  async function listing(condition: 'NEW' | 'USED' = 'NEW') {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId.satici,
        categoryId: category.sub,
        title: `${runId} değerlendirme ilanı ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price: 100,
        condition,
        city: 'İzmir',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        stock: 10,
      },
      select: { id: true, number: true },
    });
  }

  /** Alıcı bir ilanı satın alır; satıcı kargoya verir; `deliver` ise alıcı teslim alır. Sipariş satırının kimliği döner. */
  async function bought(who: string, number: number, deliver = true) {
    await as(who).post(`/api/v1/my/cart/items/${number}`).send({ quantity: 1 }).expect(200);
    const { total, contentKey } = ((await as(who).get('/api/v1/my/cart').expect(200)).body as { summary: { total: number; contentKey: string } })
      .summary;
    const { number: orderNo } = (
      await as(who)
        .post('/api/v1/my/orders')
        .send({
          idempotencyKey: randomUUID(),
          addressId: addressId[who],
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
    if (deliver) await as(who).post(`/api/v1/my/orders/packages/${pkg.id}/deliver`).expect(204);
    return { itemId: pkg.items[0]!.id, packageId: pkg.id, orderNo };
  }

  function write(who: string, fields: Record<string, string>, photos = 0) {
    let r = as(who).post('/api/v1/my/reviews');
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    for (let i = 0; i < photos; i++) r = r.attach('photos', png, { filename: `f${i}.png`, contentType: 'image/png' });
    return r;
  }

  const reviewsOf = async (number: number, query = '') =>
    (await anon().get(`/api/v1/listings/${number}/reviews${query}`).expect(200)).body as ReviewsPage;
  const detailOf = async (number: number) => (await anon().get(`/api/v1/listings/${number}`).expect(200)).body as ListingDetail;

  it('1. teslimden önce olmaz; sonra puan + yorum + fotoğraf; ortalama ilan ve satıcıda güncellenir', async () => {
    const l = await listing();
    const early = await bought('alici', l.number, false);
    const pendingIds = async () => ((await as('alici').get('/api/v1/my/reviews/pending').expect(200)).body as PendingReviews).items.map((p) => p.item.id);
    expect(await pendingIds()).not.toContain(early.itemId); // teslim alınmadı
    await write('alici', { orderItemId: early.itemId, rating: '5' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('REVIEW_NOT_DELIVERED'));
    await as('alici').post(`/api/v1/my/orders/packages/${early.packageId}/deliver`).expect(204);
    expect(await pendingIds()).toContain(early.itemId);
    expect(((await as('baska').get('/api/v1/my/reviews/pending').expect(200)).body as PendingReviews).total).toBe(0);

    const res = await write('alici', { orderItemId: early.itemId, rating: '4', comment: COMMENT }, 2).expect(201);
    const mine = res.body as MyReview;
    createdReviewIds.push(mine.id);
    expect(mine).toMatchObject({ rating: 4, comment: COMMENT, removed: false, reply: null });
    expect(mine.photos).toHaveLength(2);
    await anon().get(mine.photos[0]!.thumbUrl).expect(200).expect('Content-Type', 'image/webp');

    const page = await reviewsOf(l.number);
    expect(page.stats).toMatchObject({ average: 4, count: 1, distribution: [0, 0, 0, 1, 0], withContent: 1, withPhotos: 1 });
    expect(page.reviews.items[0]).toMatchObject({ rating: 4, comment: COMMENT, author: 'Test K.', canReply: false, item: null });
    // Herkese açık yanıtta kimlik ve e-posta yok
    expect(JSON.stringify(page)).not.toContain(userId.alici);
    expect(JSON.stringify(page)).not.toContain('@sepotto.test');

    expect(await pendingIds()).not.toContain(early.itemId);
    // İlan kartında (satıcı sayfası listesi) sıfır ürünün puanı; satıcıya Satışlarım özeti
    const handle = (await prisma.user.findUniqueOrThrow({ where: { id: userId.satici }, select: { sellerHandle: true } })).sellerHandle;
    const card = ((await anon().get(`/api/v1/sellers/${handle}`).expect(200)).body as SellerPage).listings.items.find((i) => i.number === l.number);
    expect(card?.rating).toEqual({ average: 4, count: 1 });
    const sales = (await as('satici').get('/api/v1/my/sales').expect(200)).body as MySalesPage;
    expect(sales.reviews).toMatchObject({ handle, awaitingReply: expect.any(Number), rating: { count: expect.any(Number) } });
    expect(sales.reviews.awaitingReply).toBeGreaterThanOrEqual(1);

    const d = await detailOf(l.number);
    expect(d.rating).toEqual({ average: 4, count: 1 });
    expect(d.seller.rating).toMatchObject({ count: expect.any(Number) });
    // Siparişlerim'de alıcı kendi değerlendirmesini görür
    const order = (await as('alici').get(`/api/v1/my/orders/${early.orderNo}`).expect(200)).body as OrderDetail;
    expect(order.packages[0]!.items[0]!.review).toMatchObject({ id: mine.id, rating: 4 });
  });

  it('2. almadığın ürün 404; aynı ürüne ikinci değerlendirme 409 (aynı anda gelen iki istekte de)', async () => {
    const l = await listing();
    const b = await bought('alici', l.number);
    await write('baska', { orderItemId: b.itemId, rating: '5' }).expect(404);
    await write('satici', { orderItemId: b.itemId, rating: '5' }).expect(404);
    await anon().post('/api/v1/my/reviews').field('orderItemId', b.itemId).field('rating', '5').expect(401);

    const [a, c] = await Promise.all([write('alici', { orderItemId: b.itemId, rating: '5' }), write('alici', { orderItemId: b.itemId, rating: '4' })]);
    expect([a.status, c.status].sort((x, y) => x - y)).toEqual([201, 409]);
    expect(await prisma.review.count({ where: { orderItemId: b.itemId } })).toBe(1);
  });

  it('3. şema: puan, yorum uzunluğu ve iletişim bilgisi, en çok 3 fotoğraf, sahte dosya', async () => {
    const l = await listing();
    const b = await bought('alici', l.number);
    await write('alici', { orderItemId: b.itemId, rating: '6' }).expect(400);
    await write('alici', { orderItemId: b.itemId, rating: '0' }).expect(400);
    await write('alici', { orderItemId: b.itemId, rating: '5', comment: 'kısa' }).expect(400);
    await write('alici', { orderItemId: b.itemId, rating: '5', comment: 'Beni 0500 000 27 47 numarasından arayın lütfen' }).expect(400);
    await write('alici', { orderItemId: b.itemId, rating: '5' }, 4).expect(400);
    // Çok parçalı istek (karar #120): öteki alanlar geçerli olsa da daha okunurken geri çevrilir
    const extra = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`fazla${i}`, 'x']));
    await write('alici', { ...extra, orderItemId: b.itemId, rating: '5' })
      .expect(400)
      .expect((r) => expect(r.body).toMatchObject({ code: 'BAD_REQUEST' }));
    await as('alici')
      .post('/api/v1/my/reviews')
      .field('orderItemId', b.itemId)
      .field('rating', '5')
      .attach('photos', Buffer.from('%PDF-1.4 sahte'), { filename: 'resim.png', contentType: 'image/png' })
      .expect(400)
      .expect((r) => expect(r.body.code).toBe('PHOTO_INVALID'));
    expect(await prisma.review.count({ where: { orderItemId: b.itemId } })).toBe(0);
  });

  it('3. değerlendirme fotoğrafında konum kalmaz: büyük ve küçük boy (karar #108)', async () => {
    const l = await listing();
    const { itemId } = await bought('alici', l.number);
    const photo = await gpsPhoto();
    const res = await as('alici')
      .post('/api/v1/my/reviews')
      .field('orderItemId', itemId)
      .field('rating', '5')
      .field('comment', COMMENT)
      .attach('photos', photo, { filename: 'telefon.jpg', contentType: 'image/jpeg' })
      .expect(201);
    const review = res.body as MyReview;
    createdReviewIds.push(review.id);
    for (const u of [review.photos[0]!.url, review.photos[0]!.thumbUrl]) await expectNoMetadata(anon().get(u));
  });

  it('4. yazar düzenler (çıkan fotoğrafın dosyası silinir) ve siler; başkası 404', async () => {
    const l = await listing();
    const b = await bought('alici', l.number);
    const r = (await write('alici', { orderItemId: b.itemId, rating: '2', comment: COMMENT }, 2).expect(201)).body as MyReview;
    createdReviewIds.push(r.id);
    const [keep, drop] = r.photos;
    const dropFile = (await prisma.reviewPhoto.findUniqueOrThrow({ where: { id: drop!.id }, select: { storageKey: true } })).storageKey;

    await as('baska').patch(`/api/v1/my/reviews/${r.id}`).field('rating', '1').expect(404);
    await as('baska').delete(`/api/v1/my/reviews/${r.id}`).expect(404);
    // Başka değerlendirmenin fotoğrafını "kalsın" diye göndermek işe yaramaz
    await as('alici').patch(`/api/v1/my/reviews/${r.id}`).field('rating', '5').field('keepPhotoIds', randomUUID()).expect(404);

    const edited = (
      await as('alici')
        .patch(`/api/v1/my/reviews/${r.id}`)
        .field('rating', '5')
        .field('comment', '')
        .field('keepPhotoIds', keep!.id)
        .attach('photos', png, { filename: 'yeni.png', contentType: 'image/png' })
        .expect(200)
    ).body as MyReview;
    expect(edited).toMatchObject({ rating: 5, comment: null });
    expect(edited.photos.map((p) => p.id)[0]).toBe(keep!.id);
    expect(edited.photos).toHaveLength(2);
    await expect(access(storage.absolute(dropFile))).rejects.toThrow();
    expect((await reviewsOf(l.number)).reviews.items[0]!.editedAt).not.toBeNull();

    await as('alici').delete(`/api/v1/my/reviews/${r.id}`).expect(204);
    expect(await prisma.review.count({ where: { id: r.id } })).toBe(0);
    expect((await reviewsOf(l.number)).stats).toBeNull();
    // Silinen ürün yeniden değerlendirilebilir
    createdReviewIds.push(((await write('alici', { orderItemId: b.itemId, rating: '3' }).expect(201)).body as MyReview).id);
  });

  it('5. satıcı bir kez yanıtlar; başkası yanıtlayamaz; yanıtta iletişim bilgisi yok', async () => {
    const l = await listing();
    const b = await bought('alici', l.number);
    const r = (await write('alici', { orderItemId: b.itemId, rating: '3', comment: COMMENT }).expect(201)).body as MyReview;

    const seen = (await as('satici').get(`/api/v1/listings/${l.number}/reviews`).expect(200)).body as ReviewsPage;
    expect(seen.reviews.items[0]!.canReply).toBe(true);
    await as('baska').post(`/api/v1/reviews/${r.id}/reply`).send({ text: 'Teşekkürler' }).expect(404);
    await as('alici').post(`/api/v1/reviews/${r.id}/reply`).send({ text: 'Teşekkürler' }).expect(404);
    await as('satici').post(`/api/v1/reviews/${r.id}/reply`).send({ text: 'Bize satis@ornek.com adresinden yazın' }).expect(400);
    await as('satici').post(`/api/v1/reviews/${r.id}/reply`).send({ text: 'Geri bildiriminiz için teşekkürler.' }).expect(200);
    await as('satici')
      .post(`/api/v1/reviews/${r.id}/reply`)
      .send({ text: 'İkinci yanıt' })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('REVIEW_ALREADY_REPLIED'));
    const after = (await as('satici').get(`/api/v1/listings/${l.number}/reviews`).expect(200)).body as ReviewsPage;
    expect(after.reviews.items[0]).toMatchObject({ canReply: false, reply: { text: 'Geri bildiriminiz için teşekkürler.', stale: false } });

    // Alıcı yanıttan sonra değiştirir: satıcıya bir kez bildirim gider, eski yanıt işaretlenir, satıcı bir kez daha yanıtlar
    const told = () => prisma.notification.count({ where: { userId: userId.satici, type: 'REVIEW_RECEIVED', targetId: r.id } });
    await prisma.notification.deleteMany({ where: { userId: userId.satici, type: 'REVIEW_RECEIVED', targetId: r.id } });
    await as('alici').patch(`/api/v1/my/reviews/${r.id}`).field('rating', '4').field('comment', 'Satıcı ilgilendi, sorun çözüldü.').expect(200);
    expect(await told()).toBe(1);
    const list = async () => ((await as('satici').get(`/api/v1/listings/${l.number}/reviews`).expect(200)).body as ReviewsPage).reviews.items[0];
    expect(await list()).toMatchObject({ rating: 4, canReply: true, reply: { stale: true } });
    await as('satici').post(`/api/v1/reviews/${r.id}/reply`).send({ text: 'Sorunun çözülmesine sevindik.' }).expect(200);
    expect(await list()).toMatchObject({ canReply: false, reply: { text: 'Sorunun çözülmesine sevindik.', stale: false } });
    await as('satici').post(`/api/v1/reviews/${r.id}/reply`).send({ text: 'Üçüncü yanıt' }).expect(409);
  });

  it('6. moderatör kaldırır: ortalamadan ve listeden düşer, fotoğraf kapanır, işlem geçmişi; yazar düzenleyemez; üye kaldıramaz', async () => {
    const l = await listing();
    const b1 = await bought('alici', l.number);
    const b2 = await bought('alici2', l.number);
    const bad = (await write('alici', { orderItemId: b1.itemId, rating: '1', comment: 'Uygunsuz bir yorum metni burada.' }, 1).expect(201))
      .body as MyReview;
    createdReviewIds.push(bad.id);
    await write('alici2', { orderItemId: b2.itemId, rating: '5', comment: COMMENT }).expect(201);
    expect((await reviewsOf(l.number)).stats).toMatchObject({ average: 3, count: 2 });

    await as('baska').post(`/api/v1/admin/reviews/${bad.id}/remove`).send({ reason: 'Uygunsuz içerik' }).expect(403);
    const modView = (await as('moderator').get(`/api/v1/listings/${l.number}/reviews`).expect(200)).body as ReviewsPage;
    expect(modView.canModerate).toBe(true);
    await as('moderator').post(`/api/v1/admin/reviews/${bad.id}/remove`).send({ reason: 'Uygunsuz içerik' }).expect(204);
    await as('moderator').post(`/api/v1/admin/reviews/${bad.id}/remove`).send({ reason: 'Yeniden kaldırma denemesi' }).expect(204); // ikinci kez: değişiklik yok

    const page = await reviewsOf(l.number);
    expect(page.stats).toMatchObject({ average: 5, count: 1 });
    expect(page.reviews.items.map((r) => r.id)).not.toContain(bad.id);
    await anon().get(bad.photos[0]!.thumbUrl).expect(404);
    await as('alici').get(bad.photos[0]!.thumbUrl).expect(200); // yazarı kendi fotoğrafını görür

    expect(await prisma.auditLog.count({ where: { action: 'review.remove', targetId: bad.id } })).toBe(1);
    await as('alici').patch(`/api/v1/my/reviews/${bad.id}`).field('rating', '5').expect(409);
    await as('alici').delete(`/api/v1/my/reviews/${bad.id}`).expect(409);
    const order = (await as('alici').get(`/api/v1/my/orders/${b1.orderNo}`).expect(200)).body as OrderDetail;
    expect(order.packages[0]!.items[0]!.review).toMatchObject({ removed: true, comment: null, photos: [] });
  });

  it('7. yalnız yıldız ortalamaya girer, listede yok; süzgeçler ve sıralama; ikinci elde satıcı sayfası ürün adıyla', async () => {
    const l = await listing('USED');
    const b1 = await bought('alici', l.number);
    const b2 = await bought('alici2', l.number);
    createdReviewIds.push(((await write('alici', { orderItemId: b1.itemId, rating: '2', comment: COMMENT }, 1).expect(201)).body as MyReview).id);
    await write('alici2', { orderItemId: b2.itemId, rating: '4' }).expect(201);

    const all = await reviewsOf(l.number);
    expect(all.stats).toMatchObject({ average: 3, count: 2, withContent: 1, withPhotos: 1 });
    expect(all.reviews.total).toBe(1);
    expect((await reviewsOf(l.number, '?puan=4')).reviews.total).toBe(0);
    expect((await reviewsOf(l.number, '?puan=2&foto=1')).reviews.total).toBe(1);
    await anon().get(`/api/v1/listings/${l.number}/reviews?puan=9`).expect(400);
    await anon().get(`/api/v1/listings/${l.number}/reviews?sirala=rastgele`).expect(400);

    const handle = (await prisma.user.findUniqueOrThrow({ where: { id: userId.satici }, select: { sellerHandle: true } })).sellerHandle;
    const seller = (await anon().get(`/api/v1/sellers/${handle}/reviews?sirala=dusuk`).expect(200)).body as ReviewsPage;
    expect(seller.reviews.items[0]!.item).toEqual({ title: expect.stringContaining('değerlendirme ilanı'), listingNo: l.number });
    // İlan kapanınca numarası verilmez (bağlantı ölmesin, kapalı ilan sızmasın)
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
    const closed = (await anon().get(`/api/v1/sellers/${handle}/reviews?sirala=dusuk`).expect(200)).body as ReviewsPage;
    expect(closed.reviews.items.find((r) => r.rating === 2)!.item!.listingNo).toBeNull();
    await anon().get(`/api/v1/listings/${l.number}/reviews`).expect(404);
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'PUBLISHED' } });
  });

  it('8. yazarı askıya alınan değerlendirme gizlenir, askı kalkınca geri gelir', async () => {
    const l = await listing();
    const b = await bought('alici2', l.number);
    await write('alici2', { orderItemId: b.itemId, rating: '5', comment: COMMENT }).expect(201);
    expect((await reviewsOf(l.number)).stats?.count).toBe(1);
    await prisma.user.update({ where: { id: userId.alici2 }, data: { status: 'SUSPENDED' } });
    expect((await reviewsOf(l.number)).stats).toBeNull();
    expect((await detailOf(l.number)).rating).toBeNull();
    await prisma.user.update({ where: { id: userId.alici2 }, data: { status: 'ACTIVE' } });
    expect((await reviewsOf(l.number)).stats?.count).toBe(1);
  });
});
