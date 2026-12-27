/**
 * Karar #88 · Mesajlar. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini, ilanlarını, siparişlerini ve
 * konuşmalarını kurar, sonunda yalnız kendi kimliklerini siler.
 *
 * Kontrol listesi:
 *   1. Detaydan konuşma başlat, aynı ilan için tekrar aç: aynı konuşma kullanılır; aynı gönderim iki mesaj açmaz; kendi ilanına
 *      yazılmaz (400); herkese açık olmayan ilana konuşma açılmaz (404).
 *   2. İki hesap gönderir, okur, yanıtlar: tarih ve okundu bilgisi, okunmamış sayısı, liste süzgeçleri ve arama.
 *   3. Üçüncü hesap konuşmayı açamaz, mesaj gönderemez, okundu / engel / sil yapamaz (hepsi 404); misafir 401.
 *   4. Engel: iki yönde de yeni mesaj durur (engellenen nedenini görmez), engelleyen yeni konuşma da açılamaz; kalkınca yazılır.
 *   5. İlan kapanınca yeni mesaj durur, eski mesajlar okunur; o ilandan siparişi olan alıcı kapanan ilanda da yazar.
 *   6. Askıdaki kullanıcıya mesaj gönderilmez (karar #23); askı kalkınca gönderilir.
 *   7. "Konuşmayı sil" yalnız silenin ekranından kaldırır; yeni mesajla konuşma geri gelir, yalnız yeni mesajlar görünür.
 *   8. Yeni hesap günde en çok 20 yeni konuşma açar; açık konuşmaya yazmak sınırsızdır.
 *   9. Şema: boş, yalnız boşluk ve 1000 karakteri aşan mesaj, bozuk kimlik ve süzgeç 400.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  LEGAL_VERSION,
  MESSAGE_MAX,
  NEW_ACCOUNT_DAILY_CONVERSATIONS,
  type ConversationDetail,
  type ConversationsPage,
  type ListingConversation,
  type MessageView,
  type MessagesPage,
  type StartConversationResult,
  type UnreadMessages,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { Mailer, type Mail } from '../src/mail/mailer-base.js';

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

describe('Karar #88 · Mesajlar (e2e)', () => {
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
    for (const name of ['satici', 'alici', 'alici2', 'baska', 'yeni']) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: `Kişi ${name}`, role: 'MEMBER', status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.88.0.${++ipSeq}`)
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
      // Mesajlar konuşmayla birlikte silinir (ON DELETE CASCADE); engeller kullanıcıyla
      prisma.conversation.deleteMany({ where: { OR: [{ buyerId: { in: userIds } }, { sellerId: { in: userIds } }] } }),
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
    const ip = () => `10.88.1.${++ipSeq % 250}`;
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
        title: `${runId} mesaj ilanı ${seq}`,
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

  const start = (who: string, listingNo: number, body = 'Merhaba, ürün hâlâ satışta mı?', clientMessageId = randomUUID()) =>
    as(who).post('/api/v1/my/conversations').send({ listingNo, body, clientMessageId });
  const send = (who: string, id: string, body: string, clientMessageId = randomUUID()) =>
    as(who).post(`/api/v1/my/conversations/${id}/messages`).send({ body, clientMessageId });
  const detail = async (who: string, id: string) => (await as(who).get(`/api/v1/my/conversations/${id}`).expect(200)).body as ConversationDetail;
  const history = async (who: string, id: string) =>
    (await as(who).get(`/api/v1/my/conversations/${id}/messages`).expect(200)).body as MessagesPage;
  const list = async (who: string, query = '') => (await as(who).get(`/api/v1/my/conversations${query}`).expect(200)).body as ConversationsPage;
  const unread = async (who: string) => ((await as(who).get('/api/v1/my/messages/unread').expect(200)).body as UnreadMessages).count;

  async function opened(who: string, listingNo: number) {
    const r = (await start(who, listingNo).expect(200)).body as StartConversationResult;
    return r.conversationId;
  }

  it('1. aynı ilan + aynı alıcı tek konuşma; aynı gönderim tek mesaj; kendi ilanı 400; yayında olmayan ilan 404', async () => {
    const l = await listing();
    const before = (await as('alici').get(`/api/v1/my/conversations/listing/${l.number}`).expect(200)).body as ListingConversation;
    expect(before).toMatchObject({ conversationId: null, lock: null, seller: { name: 'Test K.' }, listing: { number: l.number, canBuy: true } });
    // Herkese gösterilen satıcı bilgisinde kimlik ve e-posta yok
    expect(JSON.stringify(before)).not.toContain(userId.satici);
    expect(JSON.stringify(before)).not.toContain('@sepotto.test');

    const cid = randomUUID();
    const first = (await start('alici', l.number, '  Merhaba, satışta mı?  ', cid).expect(200)).body as StartConversationResult;
    expect(first.message).toMatchObject({ body: 'Merhaba, satışta mı?', mine: true, readAt: null, clientMessageId: cid });

    const again = (await start('alici', l.number, 'İkinci soru').expect(200)).body as StartConversationResult;
    expect(again.conversationId).toBe(first.conversationId);
    const after = (await as('alici').get(`/api/v1/my/conversations/listing/${l.number}`).expect(200)).body as ListingConversation;
    expect(after.conversationId).toBe(first.conversationId);

    // Bağlantı kopup aynı gönderim yeniden gelirse (aynı anda da) ikinci mesaj açılmaz
    const [a, b] = await Promise.all([send('alici', first.conversationId, 'Tekrar', cid), send('alici', first.conversationId, 'Tekrar', cid)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((a.body as MessageView).id).toBe(first.message.id);
    expect((b.body as MessageView).id).toBe(first.message.id);
    expect((await history('alici', first.conversationId)).items).toHaveLength(2);

    await start('satici', l.number)
      .expect(400)
      .expect((r) => expect(r.body.code).toBe('OWN_LISTING'));
    const pending = await listing('satici', 'PENDING_REVIEW');
    await start('alici', pending.number).expect(404);
    await as('alici').get(`/api/v1/my/conversations/listing/${pending.number}`).expect(404);
    await start('alici', 999_999_999).expect(404);
  });

  it('2. iki hesap gönderir, okur, yanıtlar: okundu bilgisi, okunmamış sayısı, süzgeçler ve arama', async () => {
    const l = await listing();
    const id = await opened('alici', l.number);
    await send('alici', id, 'Kargoyla gönderebilir misiniz?').expect(200);

    const startUnread = await unread('satici');
    expect(startUnread).toBeGreaterThanOrEqual(2);
    const row = (await list('satici', '?filtre=satarken')).items.find((c) => c.id === id);
    expect(row).toMatchObject({ role: 'seller', unread: 2, lock: null, other: { name: 'Test K.' }, listing: { number: l.number, open: true } });
    expect(row?.last).toMatchObject({ body: 'Kargoyla gönderebilir misiniz?', mine: false, read: false });
    expect((await list('satici', '?filtre=alirken')).items.some((c) => c.id === id)).toBe(false);
    expect((await list('satici', '?filtre=okunmamis')).items.some((c) => c.id === id)).toBe(true);
    expect((await list('satici', `?q=${encodeURIComponent(l.title)}`)).items.some((c) => c.id === id)).toBe(true);
    expect((await list('satici', '?q=hicbiryerdeyok')).items.some((c) => c.id === id)).toBe(false);
    // Kişi görünen adıyla bulunur ("Test K."); gizlenen soyadın devamıyla bulunmaz, yoksa harf harf denenerek öğrenilirdi
    const found = async (q: string) => (await list('satici', `?q=${encodeURIComponent(q)}`)).items.some((c) => c.id === id);
    for (const q of ['Test', 'Test K', 'test k.']) expect(await found(q), q).toBe(true);
    for (const q of ['Kişi', 'Test Ki', 'Kişi alici', 'Test A']) expect(await found(q), q).toBe(false);

    // Alıcının mesajları okunmadı: okundu bilgisi boş
    expect((await history('alici', id)).items.every((m) => m.mine && m.readAt === null)).toBe(true);
    await as('satici').post(`/api/v1/my/conversations/${id}/read`).expect(204);
    expect(await unread('satici')).toBe(startUnread - 2);
    const read = await history('alici', id);
    expect(read.items.every((m) => m.readAt !== null && !Number.isNaN(Date.parse(m.at)))).toBe(true);
    // Karşı tarafın mesajında okundu bilgisi ve gönderim kimliği gösterilmez
    expect((await history('satici', id)).items.every((m) => !m.mine && m.readAt === null && m.clientMessageId === null)).toBe(true);

    const reply = (await send('satici', id, 'Evet, yarın kargoya veririm.').expect(200)).body as MessageView;
    expect(reply.mine).toBe(true);
    const buyerList = (await list('alici', '?filtre=alirken')).items.find((c) => c.id === id);
    expect(buyerList).toMatchObject({ role: 'buyer', unread: 1, last: { body: 'Evet, yarın kargoya veririm.', mine: false } });
    // Yanıt yazan, gelenleri görmüştür
    await send('alici', id, 'Teşekkürler').expect(200);
    expect((await history('satici', id)).items.find((m) => m.id === reply.id)?.readAt).not.toBeNull();
    expect((await list('alici')).items.find((c) => c.id === id)?.unread).toBe(0);
  });

  it('3. üçüncü hesap konuşmayı açamaz ve hiçbir işlem yapamaz (404); misafir 401', async () => {
    const l = await listing();
    const id = await opened('alici', l.number);
    const other = as('baska');
    await other.get(`/api/v1/my/conversations/${id}`).expect(404);
    await other.get(`/api/v1/my/conversations/${id}/messages`).expect(404);
    await send('baska', id, 'Araya giriyorum').expect(404);
    await other.post(`/api/v1/my/conversations/${id}/read`).expect(404);
    await other.post(`/api/v1/my/conversations/${id}/block`).expect(404);
    await other.delete(`/api/v1/my/conversations/${id}`).expect(404);
    expect((await list('baska')).items.some((c) => c.id === id)).toBe(false);
    expect((await history('alici', id)).items).toHaveLength(1);
    await anon().get('/api/v1/my/conversations').expect(401);
    await anon().get(`/api/v1/my/conversations/${id}`).expect(401);
  });

  it('4. engel iki yönde yeni mesajı durdurur, yeni konuşmayı da; kalkınca yazılır', async () => {
    const l = await listing();
    const l2 = await listing();
    const id = await opened('alici', l.number);
    await as('satici').post(`/api/v1/my/conversations/${id}/block`).expect(204);
    await as('satici').post(`/api/v1/my/conversations/${id}/block`).expect(204); // ikinci kez: bir şey olmaz

    await send('alici', id, 'Engelli miyim?')
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MESSAGE_LOCKED'));
    await send('satici', id, 'Engelleyen de yazamaz').expect(409);
    expect((await detail('alici', id)).lock).toBe('UNAVAILABLE'); // engellenen nedenini görmez
    expect((await detail('satici', id)).lock).toBe('BLOCKED');
    expect((await list('satici')).items.find((c) => c.id === id)?.lock).toBe('BLOCKED');
    // Engel kişiyedir: aynı satıcının başka ilanına da konuşma açılmaz
    await start('alici', l2.number).expect(409);
    expect(((await as('alici').get(`/api/v1/my/conversations/listing/${l2.number}`).expect(200)).body as ListingConversation).lock).toBe(
      'UNAVAILABLE',
    );
    // Eski mesajlar okunur
    expect((await history('alici', id)).items).toHaveLength(1);

    await as('satici').delete(`/api/v1/my/conversations/${id}/block`).expect(204);
    await send('alici', id, 'Şimdi oldu').expect(200);
    expect((await detail('alici', id)).lock).toBeNull();
  });

  it('5. ilan kapanınca yeni mesaj durur, eski mesajlar okunur; siparişi olan alıcı yazar', async () => {
    const l = await listing();
    const id = await opened('alici', l.number);
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
    await send('alici', id, 'Hâlâ var mı?')
      .expect(409)
      .expect((r) => expect(r.body.message).toContain('satışta'));
    await send('satici', id, 'Satıcı da yazamaz').expect(409);
    const d = await detail('alici', id);
    expect(d).toMatchObject({ lock: 'LISTING_CLOSED', listing: { open: false, thumbUrl: null, canBuy: false } });
    expect((await history('alici', id)).items).toHaveLength(1);
    // Kapalı ilana yeni konuşma açılmaz; varlığı da ele verilmez
    await as('alici2').get(`/api/v1/my/conversations/listing/${l.number}`).expect(404);
    await start('alici2', l.number).expect(404);

    // Siparişten sonra ilan kapansa da alıcı (ve satıcı) yazar
    const l2 = await listing();
    const addressId = (await as('alici2').post('/api/v1/my/addresses').send(ADDRESS).expect(201)).body.id as string;
    await as('alici2').post(`/api/v1/my/cart/items/${l2.number}`).send({ quantity: 1 }).expect(200);
    const { total, contentKey } = ((await as('alici2').get('/api/v1/my/cart').expect(200)).body as { summary: { total: number; contentKey: string } })
      .summary;
    await as('alici2')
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
    await prisma.listing.update({ where: { id: l2.id }, data: { status: 'COMPLETED' } });
    const fromOrder = (await start('alici2', l2.number, 'Siparişim ne zaman kargoda?').expect(200)).body as StartConversationResult;
    expect((await detail('alici2', fromOrder.conversationId)).lock).toBeNull();
    await send('satici', fromOrder.conversationId, 'Yarın kargoda.').expect(200);
  });

  it('6. askıdaki kullanıcıya mesaj gönderilmez; askı kalkınca gönderilir', async () => {
    const l = await listing();
    const id = await opened('alici', l.number);
    await prisma.user.update({ where: { id: userId.alici }, data: { status: 'SUSPENDED' } });
    try {
      await send('satici', id, 'Askıdaki alıcıya')
        .expect(409)
        .expect((r) => expect(r.body.code).toBe('MESSAGE_LOCKED'));
      expect((await detail('satici', id)).lock).toBe('UNAVAILABLE');
    } finally {
      await prisma.user.update({ where: { id: userId.alici }, data: { status: 'ACTIVE' } });
    }
    await send('satici', id, 'Askı kalktı').expect(200);
  });

  it('7. "konuşmayı sil" yalnız silenin ekranından kaldırır; yeni mesajla geri gelir', async () => {
    const l = await listing();
    const id = await opened('alici', l.number);
    await send('satici', id, 'Silinmeden önceki yanıt').expect(200);
    await as('alici').delete(`/api/v1/my/conversations/${id}`).expect(204);
    expect((await list('alici')).items.some((c) => c.id === id)).toBe(false);
    expect((await history('alici', id)).items).toHaveLength(0);
    expect((await detail('alici', id)).clearedAt).not.toBeNull();
    // Karşı taraf etkilenmez
    expect((await history('satici', id)).items).toHaveLength(2);
    expect((await list('satici')).items.some((c) => c.id === id)).toBe(true);

    await send('satici', id, 'Silindikten sonraki mesaj').expect(200);
    const back = (await list('alici')).items.find((c) => c.id === id);
    expect(back).toMatchObject({ unread: 1, last: { body: 'Silindikten sonraki mesaj' } });
    expect((await history('alici', id)).items.map((m) => m.body)).toEqual(['Silindikten sonraki mesaj']);
  });

  it('8. yeni hesap günde en çok 20 yeni konuşma açar; açık konuşmaya yazmak sınırsız', async () => {
    const extra = await Promise.all(Array.from({ length: NEW_ACCOUNT_DAILY_CONVERSATIONS }, () => listing()));
    await prisma.conversation.createMany({
      data: extra.map((l) => ({ listingId: l.id, buyerId: userId.yeni, sellerId: userId.satici })),
    });
    const next = await listing();
    await start('yeni', next.number)
      .expect(429)
      .expect((r) => expect(r.body.code).toBe('CONVERSATION_DAILY_LIMIT'));
    // Açık konuşmaya (ilk mesajla bile) yazılır
    const r = (await start('yeni', extra[0]!.number, 'Açık konuşmaya').expect(200)).body as StartConversationResult;
    await send('yeni', r.conversationId, 'Bir mesaj daha').expect(200);
  });

  it('9. şema: boş, yalnız boşluk, sınırı aşan mesaj; bozuk kimlik ve süzgeç 400', async () => {
    const l = await listing();
    const id = await opened('alici', l.number);
    await send('alici', id, '').expect(400);
    await send('alici', id, '  \n\n  ').expect(400);
    await send('alici', id, 'a'.repeat(MESSAGE_MAX + 1)).expect(400);
    await send('alici', id, 'a'.repeat(MESSAGE_MAX)).expect(200);
    await as('alici').post(`/api/v1/my/conversations/${id}/messages`).send({ body: 'Kimliksiz' }).expect(400);
    await as('alici').get('/api/v1/my/conversations/abc').expect(400);
    await as('alici').get('/api/v1/my/conversations?filtre=yanlis').expect(400);
    await as('alici').get(`/api/v1/my/conversations/${id}/messages?before=${randomUUID()}`).expect(404);
    await as('alici').post('/api/v1/my/conversations').send({ listingNo: 'abc', body: 'x', clientMessageId: randomUUID() }).expect(400);
  });
});
