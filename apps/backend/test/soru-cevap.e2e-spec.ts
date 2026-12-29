/**
 * Karar #82 · Soru ve cevap. Gerçek veritabanını kullanır; kendi hesaplarını, kategorilerini ve ilanlarını oluşturur, sonunda
 * yalnız kendi kurduğu kimlikleri siler. İlanlar onay akışından geçirilmeden doğrudan yazılır: burada denenen soru kurallarıdır.
 *
 * Kontrol listesi:
 *   1. Herkes yalnız cevaplanmış soruları görür; görünmeyen ilan ile olmayan ilan aynı 404. Yanıtta soranın kimliği yok.
 *   2. Soru sorma: giriş ister; kendi ilanına, stoğu biten ya da kapalı ilana soru sorulamaz; telefon / e-posta yazılamaz;
 *      aynı metin çift kayıt açmaz; ilanda 3 bekleyen, saatte 10 soru sınırı.
 *   3. Bekleyen soruyu yalnız soran ("mine") ve satıcı ("inbox") görür.
 *   4. Cevap: yalnız ilan sahibi, bir kez (aynı anda iki cevaptan biri geçer); cevap soruyu yayımlar, sayı artar.
 *   5. Satıcı cevaplanmamış soruyu yayımlamaz; soran "yayımlanmadı" görür.
 *   6. Moderatör / yönetici gerekçeyle kaldırır, işlem geçmişine yazılır; üye kaldıramaz.
 *   7. Soranı askıya alınan soru gizlenir, cevaplanamaz; İlanlarım'daki sayı yalnız gerçekten bekleyenleri sayar.
 *   8. Sayfalama, veritabanı kısıtları.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import {
  CONTACT_NOT_ALLOWED,
  QUESTION_HOURLY_LIMIT,
  QUESTION_PENDING_LIMIT,
  QUESTIONS_PAGE_SIZE,
  type ListingDetail,
  type ListingQuestions,
  type MyListingListResponse,
  type OwnQuestion,
  type PublicQuestion,
} from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { hashPassword } from '../src/auth/password.js';
import { SESSION_COOKIE } from '../src/auth/session.js';
import { ASK_THROTTLE } from '../src/questions/questions.controller.js';
import type { Prisma, Role } from '../src/generated/prisma/client.js';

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

describe('Karar #82 · Soru ve cevap (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const sid: Record<string, string> = {};
  const userId: Record<string, string> = {};
  const category = { main: '', sub: '' };

  beforeAll(async () => {
    // Ters proxy ayarı açık: her istek ayrı istemci adresinden gelir (adres başına sınır testleri birbirini etkilemesin);
    // sınırın kendisi 9. testte tek adresten denenir
    const previous = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      app = configureApp(moduleRef.createNestApplication());
      await app.init();
    } finally {
      if (previous === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = previous;
    }
    prisma = app.get(PrismaService);

    const passwordHash = await hashPassword(PASSWORD);
    const accounts: [string, Role][] = [
      ['satici', 'MEMBER'],
      ['alici', 'MEMBER'],
      ['alici2', 'MEMBER'],
      ['baska', 'MEMBER'],
      ['askiya', 'MEMBER'], // 7. test askıya alır
      ['yaris', 'MEMBER'], // eşzamanlılık testi (saatlik sayısı başka testi etkilemesin)
      ['hazir', 'MEMBER'], // doğrudan yazılan hazır soruların sahibi: HTTP ile soru sormaz (saatlik sayımı etkilemesin)
      ['moderator', 'MODERATOR'],
    ];
    for (const [name, role] of accounts) {
      const u = await prisma.user.create({
        data: { email: testEmail(name), passwordHash, firstName: 'Test', lastName: name, role, status: 'ACTIVE' },
        select: { id: true },
      });
      userId[name] = u.id;
      sid[name] = sidFrom(await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: testEmail(name), password: PASSWORD }));
    }
    category.main = (await prisma.category.create({ data: { name: `E2E ${runId} Ana` } })).id;
    category.sub = (await prisma.category.create({ data: { name: `E2E ${runId} Alt`, parentId: category.main } })).id;
  });

  afterAll(async () => {
    // Yalnız bu testin KENDİ kurduğu kimlikler (önekle arama yok). Sorular ilanla ve kullanıcıyla birlikte silinir (Cascade).
    const userIds = Object.values(userId);
    const listings = await prisma.listing.findMany({ where: { ownerId: { in: userIds } }, select: { id: true } });
    const questions = await prisma.listingQuestion.findMany({ where: { listing: { ownerId: { in: userIds } } }, select: { id: true } });
    await prisma.$transaction([
      prisma.auditLog.deleteMany({ where: { targetId: { in: [...questions.map((q) => q.id), ...listings.map((l) => l.id), ...userIds] } } }),
      prisma.listing.deleteMany({ where: { id: { in: listings.map((l) => l.id) } } }),
      prisma.user.deleteMany({ where: { id: { in: userIds } } }),
      prisma.category.deleteMany({ where: { id: category.sub } }),
      prisma.category.deleteMany({ where: { id: category.main } }),
    ]);
    await app.close();
  });

  let ipCounter = 0;
  const nextIp = () => (ipCounter++, `10.82.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`);
  const http = (ip = nextIp()) => {
    const agent = request(app.getHttpServer());
    const at = <T extends request.Test>(t: T) => t.set('X-Forwarded-For', ip);
    return { get: (p: string) => at(agent.get(p)), post: (p: string) => at(agent.post(p)) };
  };
  const as = (who: string, ip?: string) => ({
    get: (p: string) => http(ip).get(p).set('Cookie', `${SESSION_COOKIE}=${sid[who]}`),
    post: (p: string, body: object = {}) => http(ip).post(p).set('Cookie', `${SESSION_COOKIE}=${sid[who]}`).send(body),
  });
  const Q = (no: number) => `/api/v1/listings/${no}/questions`;

  let seq = 0;
  /** Doğrudan yazılan ilan; varsayılan: satıcının, yayında, stoklu, açık kategoride */
  async function listing(data: Partial<Prisma.ListingUncheckedCreateInput> = {}) {
    seq++;
    return prisma.listing.create({
      data: {
        ownerId: userId.satici,
        categoryId: category.sub,
        title: `${runId} soru ilanı ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price: 100,
        condition: 'USED',
        city: 'İzmir',
        status: 'PUBLISHED',
        publishedAt: new Date(),
        ...data,
      },
      select: { id: true, number: true },
    });
  }
  const ask = (who: string, no: number, text: string, ip?: string) => as(who, ip).post(Q(no), { text });
  const list = async (who: string | null, no: number, page = 1) =>
    ((who ? as(who).get(`${Q(no)}?page=${page}`) : http().get(`${Q(no)}?page=${page}`)).expect(200) as Promise<request.Response>).then(
      (r) => r.body as ListingQuestions,
    );
  /** Doğrudan yazılan cevaplanmış soru (sıralama ve sayfa testleri için) */
  const answered = (listingId: string, i: number, askerId = userId.hazir) =>
    prisma.listingQuestion.create({
      data: {
        listingId,
        askerId,
        text: `Hazır soru numarası ${i}?`,
        status: 'ANSWERED',
        answer: `Hazır cevap ${i}`,
        answeredAt: new Date(Date.now() - (100 - i) * 60_000),
      },
      select: { id: true },
    });

  it('1. misafir yalnız cevaplanmış soruları görür; görünmeyen ilan 404; yanıtta soranın kimliği yok', async () => {
    const l = await listing();
    await answered(l.id, 1);
    await prisma.listingQuestion.create({ data: { listingId: l.id, askerId: userId.alici2, text: 'Bekleyen soru metni?' } });

    const guest = await list(null, l.number);
    expect(guest.answered.items.map((q) => q.text)).toEqual(['Hazır soru numarası 1?']);
    expect(guest).toMatchObject({ mine: [], inbox: [], canAsk: true, askBlocked: null, canModerate: false });
    expect(Object.keys(guest.answered.items[0]).sort()).toEqual(['answer', 'answeredAt', 'askedAt', 'id', 'mine', 'text']);
    const raw = JSON.stringify(guest);
    for (const secret of [userId.hazir, userId.alici2, testEmail('hazir'), 'askerId']) expect(raw).not.toContain(secret);

    const draft = await listing({ status: 'DRAFT', publishedAt: null });
    const a = (await http().get(Q(draft.number)).expect(404)).body;
    const b = (await http().get(Q(2_000_000_000)).expect(404)).body;
    expect({ code: a.code, message: a.message }).toEqual({ code: b.code, message: b.message });
    await http().get('/api/v1/listings/abc/questions').expect(400);
    await http().get(`${Q(l.number)}?page=0`).expect(400);
  });

  it('2. soru sorma: giriş ister; kendi ilanına, stoğu biten ya da kapalı ilana sorulmaz; iletişim bilgisi ve kısa metin reddedilir', async () => {
    const l = await listing();
    await http().post(Q(l.number)).send({ text: 'Kutusu ve faturası duruyor mu?' }).expect(401);
    expect((await ask('satici', l.number, 'Kendi ilanıma soru soruyorum?').expect(403)).body.code).toBe('OWN_LISTING');
    const soldOut = await listing({ stock: 0 });
    expect((await ask('alici', soldOut.number, 'Yeniden stok gelecek mi acaba?').expect(409)).body.code).toBe('LISTING_SOLD_OUT');
    expect((await list('alici', soldOut.number)).askBlocked).toBe('SOLD_OUT');
    expect((await list('satici', l.number)).askBlocked).toBe('OWN_LISTING');
    const paused = await listing({ status: 'INACTIVE' });
    await ask('alici', paused.number, 'Bu ilan neden pasif durumda?').expect(404);

    for (const text of ['Beni 0500 000 57 45 numaradan arar mısınız?', 'Bana deniz@ornek.com adresinden yazın lütfen']) {
      const res = await ask('alici', l.number, text).expect(400);
      expect(res.body.fieldErrors).toEqual({ text: [CONTACT_NOT_ALLOWED] });
    }
    expect((await ask('alici', l.number, '   kısa   ').expect(400)).body.fieldErrors.text[0]).toMatch(/en az 10/);
    expect((await ask('alici', l.number, 'x'.repeat(501)).expect(400)).body.fieldErrors.text[0]).toMatch(/en fazla 500/);
    expect(await prisma.listingQuestion.count({ where: { listingId: { in: [l.id, soldOut.id, paused.id] } } })).toBe(0);
  });

  it('2. aynı metin çift kayıt açmaz; ilanda en çok 3 bekleyen soru; saatte en çok 10 soru', async () => {
    const l = await listing();
    const first = (await ask('alici', l.number, '  Kargoya ne zaman verirsiniz?  ').expect(201)).body as OwnQuestion;
    expect(first).toMatchObject({ text: 'Kargoya ne zaman verirsiniz?', status: 'PENDING' });
    // Çift tıklama: aynı metin aynı kaydı döndürür
    expect(((await ask('alici', l.number, 'Kargoya ne zaman verirsiniz?').expect(201)).body as OwnQuestion).id).toBe(first.id);
    await ask('alici', l.number, 'Faturası var mı, kimin adına?').expect(201);
    await ask('alici', l.number, 'Pazarlık payı var mı acaba?').expect(201);
    const over = await ask('alici', l.number, 'Dördüncü sorum da şu olsun?').expect(409);
    expect(over.body.code).toBe('QUESTION_PENDING_LIMIT');
    expect(await prisma.listingQuestion.count({ where: { listingId: l.id } })).toBe(QUESTION_PENDING_LIMIT);

    // Saatlik sınır bütün ilanlarda sayılır (alici2: bu saatte sınır kadar soru, hepsi başka ilanda)
    const other = await listing();
    await prisma.listingQuestion.createMany({
      data: Array.from({ length: QUESTION_HOURLY_LIMIT }, (_, i) => ({ listingId: other.id, askerId: userId.alici2, text: `Saatlik sınır sorusu ${i}`, status: 'REMOVED' as const, removedAt: new Date() })),
    });
    const limited = await ask('alici2', l.number, 'Bir saat dolmadan yeni soru?').expect(429);
    expect(limited.body.code).toBe('QUESTION_RATE_LIMIT');
  });

  it('2. aynı anda gelen sorular sınırı aşamaz (soranın satırı kilitlenir)', async () => {
    // Birçok ilanda aynı anda: her ilanda sınırın iki katı soru. Kilit olmasa sayım ile kayıt arasına başka istek girer, sınır aşılır.
    const many = await Promise.all(Array.from({ length: 3 }, () => listing()));
    const results = await Promise.all(
      many.flatMap((l) => Array.from({ length: QUESTION_PENDING_LIMIT * 2 }, (_, i) => ask('yaris', l.number, `Eşzamanlı soru numarası ${i}?`))),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(Math.min(QUESTION_HOURLY_LIMIT, many.length * QUESTION_PENDING_LIMIT));
    for (const l of many) expect(await prisma.listingQuestion.count({ where: { listingId: l.id } })).toBeLessThanOrEqual(QUESTION_PENDING_LIMIT);
    expect(await prisma.listingQuestion.count({ where: { askerId: userId.yaris } })).toBeLessThanOrEqual(QUESTION_HOURLY_LIMIT);
  });

  it('3. bekleyen soruyu yalnız soran (mine) ve satıcı (inbox) görür', async () => {
    const l = await listing();
    const q = (await ask('alici', l.number, 'Ekranında çizik var mı?').expect(201)).body as OwnQuestion;
    expect((await list(null, l.number)).answered.total).toBe(0);
    expect((await list('alici', l.number)).mine).toEqual([q]);
    expect((await list('alici2', l.number)).mine).toEqual([]);
    const owner = await list('satici', l.number);
    expect(owner.inbox).toEqual([{ id: q.id, text: q.text, askedAt: q.askedAt }]);
    expect(owner.mine).toEqual([]);
    expect((await list('moderator', l.number)).inbox).toEqual([]);
    // İkinci sayfada kişiye özel listeler gelmez
    expect((await list('satici', l.number, 2)).inbox).toEqual([]);
  });

  it('4. cevap: yalnız ilan sahibi, bir kez; cevap soruyu yayımlar; aynı anda iki cevaptan biri geçer', async () => {
    const l = await listing();
    const q = (await ask('alici', l.number, 'Orijinal şarj aleti kutuda mı?').expect(201)).body as OwnQuestion;
    const A = `/api/v1/questions/${q.id}/answer`;
    for (const who of ['baska', 'moderator', 'alici']) expect((await as(who).post(A, { text: 'Evet var.' }).expect(404)).body.code).toBe('QUESTION_NOT_FOUND');
    expect((await as('satici').post(A, { text: 'Arayın: 0500 000 57 45' }).expect(400)).body.fieldErrors.text).toEqual([CONTACT_NOT_ALLOWED]);
    await as('satici').post(A, { text: 'x' }).expect(400);
    await http().post(A).send({ text: 'Misafir cevabı' }).expect(401);
    await as('satici').post('/api/v1/questions/abc/answer', { text: 'Evet var.' }).expect(400);

    const detailCount = async () => ((await http().get(`/api/v1/listings/${l.number}`).expect(200)).body as ListingDetail).questionCount;
    expect(await detailCount()).toBe(0);
    const results = await Promise.all([as('satici').post(A, { text: 'Evet, kutusunda.' }), as('satici').post(A, { text: 'Evet, orijinal.' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe('QUESTION_ALREADY_ANSWERED');
    const winner = results.find((r) => r.status === 200)!.body as PublicQuestion;

    const pub = await list(null, l.number);
    expect(pub.answered.items).toEqual([{ ...winner, mine: false }]);
    expect((await list('alici', l.number)).answered.items[0].mine).toBe(true);
    expect((await list('alici', l.number)).mine).toEqual([]);
    expect((await list('satici', l.number)).inbox).toEqual([]);
    expect(await detailCount()).toBe(1);
    // Cevap sonradan değiştirilemez
    expect((await as('satici').post(A, { text: 'Fikrimi değiştirdim.' }).expect(409)).body.code).toBe('QUESTION_ALREADY_ANSWERED');

    // İlan herkese kapanınca (pasif) satıcı da işlem yapamaz; sorular da görünmez
    const q2 = (await ask('alici', l.number, 'Garantisi devam ediyor mu?').expect(201)).body as OwnQuestion;
    await prisma.listing.update({ where: { id: l.id }, data: { status: 'INACTIVE' } });
    await as('satici').post(`/api/v1/questions/${q2.id}/answer`, { text: 'Evet devam ediyor.' }).expect(404);
    await http().get(Q(l.number)).expect(404);
  });

  it('5. satıcı cevaplanmamış soruyu yayımlamaz; soran "yayımlanmadı" görür; cevaplanan soru böyle kaldırılamaz', async () => {
    const l = await listing();
    const q = (await ask('alici', l.number, 'Takas düşünür müsünüz?').expect(201)).body as OwnQuestion;
    const R = `/api/v1/questions/${q.id}/reject`;
    await as('baska').post(R).expect(404);
    await as('alici').post(R).expect(404);
    await as('satici').post(R).expect(204);
    await as('satici').post(R).expect(204); // tekrar: değişiklik yok
    expect((await list('alici', l.number)).mine).toEqual([{ ...q, status: 'REMOVED' }]);
    expect((await list('satici', l.number)).inbox).toEqual([]);
    expect(await prisma.listingQuestion.findUnique({ where: { id: q.id }, select: { removedById: true, removeReason: true } })).toEqual({
      removedById: userId.satici,
      removeReason: null,
    });
    // Yayımlanmayan soru cevaplanamaz
    expect((await as('satici').post(`/api/v1/questions/${q.id}/answer`, { text: 'Hayır.' }).expect(409)).body.code).toBe('QUESTION_REMOVED');

    const done = await answered(l.id, 1);
    expect((await as('satici').post(`/api/v1/questions/${done.id}/reject`).expect(409)).body.code).toBe('QUESTION_ALREADY_ANSWERED');
    expect((await list(null, l.number)).answered.total).toBe(1);
  });

  it('6. moderatör gerekçeyle kaldırır ve işlem geçmişine yazılır; üye kaldıramaz', async () => {
    const l = await listing();
    const q = await answered(l.id, 1);
    const M = `/api/v1/admin/questions/${q.id}/remove`;
    await as('satici').post(M, { reason: 'Uygunsuz içerik' }).expect(403);
    await as('alici').post(M, { reason: 'Uygunsuz içerik' }).expect(403);
    await as('moderator').post(M, {}).expect(400);
    await as('moderator').post(M, { reason: 'Uygunsuz içerik' }).expect(204);
    await as('moderator').post(M, { reason: 'Uygunsuz içerik' }).expect(204); // tekrar: ikinci kayıt yok
    await as('moderator').post(`/api/v1/admin/questions/${randomUUID()}/remove`, { reason: 'Uygunsuz içerik' }).expect(404);

    expect((await list(null, l.number)).answered.total).toBe(0);
    expect((await list('moderator', l.number)).canModerate).toBe(true);
    const logs = await prisma.auditLog.findMany({ where: { targetId: q.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actorId: userId.moderator, action: 'question.remove', targetType: 'ListingQuestion', reason: 'Uygunsuz içerik' });
    expect(logs[0].metadata).toMatchObject({ listingNumber: l.number, previousStatus: 'ANSWERED', question: 'Hazır soru numarası 1?', answer: 'Hazır cevap 1' });
  });

  it('7. soranı askıya alınan soru gizlenir ve cevaplanamaz; İlanlarım yalnız gerçekten bekleyenleri sayar', async () => {
    const l = await listing();
    await answered(l.id, 1, userId.askiya);
    const pending = (await ask('askiya', l.number, 'Askıdan önce sorulmuş soru?').expect(201)).body as OwnQuestion;
    await ask('baska', l.number, 'Başka üyenin bekleyen sorusu?').expect(201);

    const mine = async () =>
      ((await as('satici').get('/api/v1/my/listings?status=PUBLISHED&pageSize=50').expect(200)).body as MyListingListResponse).items.find(
        (i) => i.number === l.number,
      )!.pendingQuestions;
    expect(await mine()).toBe(2);

    await prisma.user.update({ where: { id: userId.askiya }, data: { status: 'SUSPENDED' } });
    try {
      expect((await list(null, l.number)).answered.total).toBe(0);
      expect((await list('satici', l.number)).inbox.map((q) => q.text)).toEqual(['Başka üyenin bekleyen sorusu?']);
      expect(await mine()).toBe(1);
      // Satıcının kutusunda görünmeyen soru yokmuş gibi (askı kalkınca geri gelir; "kaldırıldı" denmez)
      const res = await as('satici').post(`/api/v1/questions/${pending.id}/answer`, { text: 'Geç cevap.' }).expect(404);
      expect(res.body.code).toBe('QUESTION_NOT_FOUND');
      // Cevaplanmış olanın durumu da ele verilmez ("zaten cevaplandı" değil, yokmuş gibi); "Yayımlama" da aynı
      const [shown] = await prisma.listingQuestion.findMany({ where: { listingId: l.id, askerId: userId.askiya, status: 'ANSWERED' } });
      for (const action of ['answer', 'reject'] as const) {
        const r = await as('satici').post(`/api/v1/questions/${shown!.id}/${action}`, { text: 'Yeniden.' }).expect(404);
        expect(r.body.code).toBe('QUESTION_NOT_FOUND');
      }
    } finally {
      await prisma.user.update({ where: { id: userId.askiya }, data: { status: 'ACTIVE' } });
    }
    // Askı kalkınca geri gelir
    expect((await list(null, l.number)).answered.total).toBe(1);
  });

  it('8. sayfalama: en son cevaplanan önce, sayfalar arasında tekrar yok; kısıtlar uygulama dışından da geçerli', async () => {
    const l = await listing();
    for (let i = 1; i <= QUESTIONS_PAGE_SIZE + 2; i++) await answered(l.id, i);
    const first = await list(null, l.number);
    const second = await list(null, l.number, 2);
    expect(first.answered).toMatchObject({ total: QUESTIONS_PAGE_SIZE + 2, page: 1, pageSize: QUESTIONS_PAGE_SIZE });
    expect(first.answered.items[0].text).toBe(`Hazır soru numarası ${QUESTIONS_PAGE_SIZE + 2}?`);
    expect(second.answered.items.map((q) => q.text)).toEqual(['Hazır soru numarası 2?', 'Hazır soru numarası 1?']);
    const ids = [...first.answered.items, ...second.answered.items].map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);

    const base = { listingId: l.id, askerId: userId.alici };
    await expect(prisma.listingQuestion.create({ data: { ...base, text: 'Cevapsız yayımlanan?', status: 'ANSWERED' } })).rejects.toThrow(/ListingQuestion_answered|ListingQuestion_answer_pair/);
    await expect(prisma.listingQuestion.create({ data: { ...base, text: 'y'.repeat(501) } })).rejects.toThrow(/ListingQuestion_text_length/);
    await expect(prisma.listingQuestion.create({ data: { ...base, text: 'Kaldırma tarihi yok?', status: 'REMOVED' } })).rejects.toThrow(/ListingQuestion_removed/);
    await expect(prisma.listingQuestion.create({ data: { ...base, text: 'Tarihsiz cevap?', answer: 'Cevap' } })).rejects.toThrow(/ListingQuestion_answer_pair/);
  });

  it('8b. geri çekme (karar #127): yalnız soran ve yalnız cevaplanmamışken; kimse görmez, satıcının bildirimi kalkar, saatlik sınırda sayılır', async () => {
    const l = await listing();
    const own = (await ask('baska', l.number, 'Bu soruyu birazdan geri çekeceğim?').expect(201)).body as OwnQuestion;
    const notices = () => prisma.notification.count({ where: { type: 'QUESTION_RECEIVED', targetId: own.id } });
    const withdraw = (who: string, id = own.id) => as(who).post(`/api/v1/questions/${id}/withdraw`);
    expect(await notices()).toBe(1);

    await http().post(`/api/v1/questions/${own.id}/withdraw`).expect(401);
    for (const who of ['alici', 'satici', 'moderator']) await withdraw(who).expect(404);
    await withdraw('baska').expect(204);
    await withdraw('baska').expect(204); // ikinci tıklama

    expect((await list('baska', l.number)).mine).toEqual([]);
    expect((await list('satici', l.number)).inbox).toEqual([]);
    expect(await notices()).toBe(0);
    const my = (await as('baska').get('/api/v1/my/questions').expect(200)).body as { items: { id: string }[] };
    expect(my.items.some((q) => q.id === own.id)).toBe(false);
    for (const action of ['answer', 'reject']) {
      const res = await as('satici').post(`/api/v1/questions/${own.id}/${action}`, { text: 'Bu cevap artık verilemez.' }).expect(409);
      expect(res.body.code).toBe('QUESTION_WITHDRAWN');
    }
    // Kayıt durur: sor / geri çek ile saatlik sınır aşılamaz
    expect(await prisma.listingQuestion.count({ where: { id: own.id, status: 'WITHDRAWN' } })).toBe(1);

    const published = await answered(l.id, 1, userId.baska);
    expect((await withdraw('baska', published.id).expect(409)).body.code).toBe('QUESTION_ALREADY_ANSWERED');
  });

  it('9. aynı adresten gelen soru yağmuru adres başına sınırda durur (hesap değiştirse de)', async () => {
    const l = await listing();
    const ip = '10.82.250.1';
    const statuses: number[] = [];
    // Geçersiz metin: kayıt açılmaz, ama sınır isteği sayar (çok hesapla deneme yapan da durur)
    for (let i = 0; i <= ASK_THROTTLE.limit; i++) statuses.push((await ask(i % 2 ? 'alici' : 'baska', l.number, 'kısa', ip)).status);
    expect(statuses.slice(0, ASK_THROTTLE.limit).every((s) => s === 400)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    // Başka adres etkilenmez
    await ask('alici', l.number, 'kısa').expect(400);
  });
});
