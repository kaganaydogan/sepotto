/**
 * Karar #81 · herkese açık satıcı sayfası (GET /sellers/:handle) ve İlan Detay'daki satıcı özeti, "Satıcının diğer ilanları" rafı.
 * Gerçek veritabanını kullanır; kendi kullanıcılarını, kategorilerini ve ilanlarını oluşturur, sonunda hepsini siler.
 * İlanlar onay akışından geçirilmeden doğrudan yazılır: burada denenen, görünürlük kuralı ve yanıtın içeriğidir.
 *
 * Kontrol listesi:
 *   1. Satıcı adresi veritabanında kendiliğinden üretilir: 12 onaltılık hane, hesaplar arasında benzersiz, kimlikten farklı.
 *   2. Sayfada yalnız listelenen ilanlar (yayında, stoklu, kategorisi açık, bu satıcının); en yeni önce, 24'lük sayfalar.
 *   3. Askıdaki, doğrulama bekleyen ya da olmayan satıcı aynı 404'ü alır; biçimi bozuk adres ve sayfa 400.
 *   4. Yanıtta kimlik, e-posta, telefon, rol, durum yok; "e-postası doğrulanmış" gerçek doğrulamaya bağlı.
 *   5. İlan Detay: satıcı özetinde adres ve listelenen ilan sayısı; raf bu ilan hariç en fazla 4 listelenen ilan.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { SEARCH_PAGE_SIZE, type ListingDetail, type SellerPage } from '@sepotto/shared';
import { loadEnv } from '../src/env.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import type { Prisma, UserStatus } from '../src/generated/prisma/client.js';

loadEnv();

const runId = randomUUID().slice(0, 8);
const testEmail = (name: string) => `e2e-${runId}-${name}@sepotto.test`;
const cat = (name: string) => `E2E ${runId} ${name}`;

describe('Karar #81 · Satıcı sayfası (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const user: Record<string, { id: string; sellerHandle: string }> = {};
  const category = { main: '', open: '', closed: '' };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication());
    await app.init();
    prisma = app.get(PrismaService);

    const accounts: [string, UserStatus, boolean][] = [
      ['satici', 'ACTIVE', true],
      ['dogrulanmamis', 'ACTIVE', false], // yönetici doğrulama bekleyen hesabı onayladı
      ['askida', 'SUSPENDED', true],
      ['bekleyen', 'PENDING', false],
      ['baska', 'ACTIVE', true],
    ];
    for (const [name, status, verified] of accounts) {
      user[name] = await prisma.user.create({
        data: {
          email: testEmail(name),
          passwordHash: 'x',
          firstName: 'Deniz',
          lastName: `Yılmaz${name}`,
          phone: '0500 000 22 33',
          showPhone: true,
          status,
          emailVerifiedAt: verified ? new Date() : null,
        },
        select: { id: true, sellerHandle: true },
      });
    }
    category.main = (await prisma.category.create({ data: { name: cat('Ana') } })).id;
    category.open = (await prisma.category.create({ data: { name: cat('Açık'), parentId: category.main } })).id;
    category.closed = (await prisma.category.create({ data: { name: cat('Kapalı'), parentId: category.main, isActive: false } })).id;
  });

  afterAll(async () => {
    // Yalnız bu testin oluşturduğu kimlikler silinir (önekle arama başka verilere dokunabilir)
    const userIds = Object.values(user).map((u) => u.id);
    await prisma.listing.deleteMany({ where: { ownerId: { in: userIds } } });
    await prisma.category.deleteMany({ where: { id: { in: [category.open, category.closed].filter(Boolean) } } });
    await prisma.category.deleteMany({ where: { id: category.main } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  let seq = 0;
  /** Doğrudan yazılan ilan; varsayılan: yayında, stoklu, açık kategoride. `minutesAgo` yayın sırasını belirler. */
  async function listing(owner: string, data: Partial<Prisma.ListingUncheckedCreateInput> & { minutesAgo?: number } = {}) {
    const { minutesAgo = seq++, ...rest } = data;
    return prisma.listing.create({
      data: {
        ownerId: user[owner].id,
        categoryId: category.open,
        title: `${runId} ilan ${seq}`,
        description: 'Yirmi karakterden uzun bir açıklama.',
        price: 100,
        condition: 'USED',
        city: 'İzmir',
        status: 'PUBLISHED',
        publishedAt: new Date(Date.now() - minutesAgo * 60_000),
        ...rest,
      },
      select: { id: true, number: true, title: true },
    });
  }
  const page = async (handle: string, p = 1) => (await http().get(`/api/v1/sellers/${handle}?page=${p}`).expect(200)).body as SellerPage;

  it('1. satıcı adresi kendiliğinden üretilir: 12 onaltılık hane, benzersiz, kimlikten farklı', () => {
    const handles = Object.values(user).map((u) => u.sellerHandle);
    for (const [i, h] of handles.entries()) {
      expect(h).toMatch(/^[0-9a-f]{12}$/);
      expect(Object.values(user)[i].id.replace(/-/g, '')).not.toContain(h);
    }
    expect(new Set(handles).size).toBe(handles.length);
  });

  it('2. yalnız listelenen ilanlar, en yeni önce; tükenen, taslak, bekleyen, kapalı kategori ve başkasının ilanı yok', async () => {
    const newest = await listing('satici', { minutesAgo: 1 });
    const older = await listing('satici', { minutesAgo: 50 });
    await listing('satici', { stock: 0 });
    await listing('satici', { status: 'DRAFT', publishedAt: null });
    await listing('satici', { status: 'PENDING_REVIEW' });
    await listing('satici', { status: 'REMOVED' });
    await listing('satici', { categoryId: category.closed });
    await listing('baska');

    const res = await page(user.satici.sellerHandle);
    expect(res.listings.items.map((i) => i.number)).toEqual([newest.number, older.number]);
    expect(res.listings).toMatchObject({ total: 2, page: 1, pageSize: SEARCH_PAGE_SIZE });
    expect(res.seller.listingCount).toBe(2);
  });

  it('2. 24\'lük sayfalar: 2. sayfa kalanları getirir, sayfalar arasında tekrar yok', async () => {
    const many = await Promise.all(Array.from({ length: SEARCH_PAGE_SIZE + 2 }, (_, i) => listing('baska', { minutesAgo: 100 + i })));
    const first = await page(user.baska.sellerHandle);
    const second = await page(user.baska.sellerHandle, 2);
    expect(first.listings.total).toBe(SEARCH_PAGE_SIZE + 3); // + önceki testteki "başkasının" ilanı
    expect(first.listings.items).toHaveLength(SEARCH_PAGE_SIZE);
    expect(second.listings.items).toHaveLength(3);
    const seen = [...first.listings.items, ...second.listings.items].map((i) => i.id);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toEqual(expect.arrayContaining(many.map((m) => m.id)));
  });

  it('3. askıdaki, doğrulama bekleyen ya da olmayan satıcı aynı 404; bozuk adres ve sayfa 400', async () => {
    await listing('askida');
    const bodies = [];
    for (const handle of [user.askida.sellerHandle, user.bekleyen.sellerHandle, '0123456789ab']) {
      bodies.push((await http().get(`/api/v1/sellers/${handle}`).expect(404)).body);
    }
    for (const b of bodies) expect({ code: b.code, message: b.message }).toEqual({ code: 'SELLER_NOT_FOUND', message: 'Satıcı bulunamadı' });
    for (const bad of ['ABCDEF123456', '0123', user.satici.id, '0123456789abc']) await http().get(`/api/v1/sellers/${bad}`).expect(400);
    for (const p of ['0', '-1', 'x', '1001']) await http().get(`/api/v1/sellers/${user.satici.sellerHandle}?page=${p}`).expect(400);
  });

  it('4. yanıtta kimlik, e-posta, telefon, rol, durum yok; doğrulama rozeti gerçek doğrulamaya bağlı', async () => {
    await listing('dogrulanmamis');
    const res = await http().get(`/api/v1/sellers/${user.satici.sellerHandle}`).expect(200).expect('Cache-Control', 'private, no-cache');
    const body = res.body as SellerPage;
    expect(Object.keys(body.seller).sort()).toEqual(['displayName', 'emailVerified', 'handle', 'initials', 'listingCount', 'memberSince', 'rating']);
    expect(body.seller).toMatchObject({ displayName: 'Deniz Y.', initials: 'DY', emailVerified: true });
    const raw = JSON.stringify(body);
    for (const secret of [user.satici.id, testEmail('satici'), '0500 000', 'ACTIVE', 'MEMBER', 'ownerId']) expect(raw).not.toContain(secret);
    expect((await page(user.dogrulanmamis.sellerHandle)).seller.emailVerified).toBe(false);
  });

  it('5. İlan Detay: satıcı özetinde adres ve ilan sayısı; raf bu ilan hariç en fazla 4 listelenen ilan, en yeni önce', async () => {
    const owner = 'dogrulanmamis';
    const shown = await listing(owner, { minutesAgo: 0 });
    const others = [];
    for (let i = 1; i <= 5; i++) others.push(await listing(owner, { minutesAgo: i }));
    await listing(owner, { stock: 0, minutesAgo: 0 });
    const d = (await http().get(`/api/v1/listings/${shown.number}`).expect(200)).body as ListingDetail;
    expect(d.seller).toMatchObject({ handle: user[owner].sellerHandle, listingCount: 7, emailVerified: false });
    expect(d.sellerListings.map((s) => s.number)).toEqual(others.slice(0, 4).map((o) => o.number));
    // Askı kalkınca satıcının ilanları geri gelir (3. testte askıdayken eklenen ilan rafa girer)
    const lone = await listing('askida');
    await prisma.user.update({ where: { id: user.askida.id }, data: { status: 'ACTIVE' } });
    try {
      const only = (await http().get(`/api/v1/listings/${lone.number}`).expect(200)).body as ListingDetail;
      expect(only.sellerListings).toHaveLength(1);
      expect(only.seller.listingCount).toBe(2);
    } finally {
      await prisma.user.update({ where: { id: user.askida.id }, data: { status: 'SUSPENDED' } });
    }
  });
});
