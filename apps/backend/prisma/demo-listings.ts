/**
 * Örnek site (karar #111): sitenin her ekranı gerçek kullanımdaki gibi dolu görünür.
 *   - Vitrin: `demo-catalog.ts` içindeki ürünler, 12 satıcıya dağılmış yayında ilanlar.
 *   - Özel ilanlar: uye@sepotto.test (Ayşe) hesabında İlanlarım'ın her sekmesi, uye2@sepotto.test (Mehmet) ve satıcılarda onay kuyruğu.
 *   - Hareketler (`demo-activity.ts`): sipariş, değerlendirme, soru, mesaj, favori, bildirim, şikâyet, iade itirazı, ekip ve işlem geçmişi.
 *
 * Çalıştır:  pnpm db:demo            → kurar (kuruluysa hiçbir şey yapmaz)
 *            pnpm db:demo --sifirla  → örnek kayıtları silip bugüne göre baştan kurar
 * Önce:      pnpm db:seed (hesaplar ve kategoriler). Canlı veritabanında çalışmaz (karar #106).
 *
 * Yalnız örnek kayıtlar silinir (sabit kimlik aralığı, `demo-shared.ts`). Bir örnek ilana sitede elle sipariş verildiyse ya da mesaj
 * yazıldıysa ilan silinmez: "Satıldı" yapılıp örnek veriden çıkarılır, böylece o sipariş ve konuşma bozulmaz.
 * Fotoğraflar gerçek yükleme hattından geçer (PhotoStorage: içerik doğrulama + WEBP'ye yeniden kodlama). İşlem kayıtları
 * `metadata.demo = true` ile işaretlidir.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { brandKeyOf, cityByName, listingSearchText } from '@sepotto/shared';
import { Prisma, PrismaClient, type ListingStatus } from '../src/generated/prisma/client.js';
import { PhotoStorage, type ProcessedPhoto } from '../src/listings/photo-storage.js';
import { CATALOG } from './demo-catalog.js';
import { buildActivity, removeActivity } from './demo-activity.js';
import {
  DAY,
  HOUR,
  NOW,
  actorView,
  date,
  demoId,
  demoRange,
  ensurePeople,
  personView,
  randomizer,
  type People,
  type Person,
} from './demo-shared.js';
import { assertNotLive } from './not-live.js';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  // ortam değişkenleri kullanılır
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const storage = new PhotoStorage();
const RESET = process.argv.includes('--sifirla');
const { random, between, whole, shuffle } = randomizer(20261225);

interface Demo {
  /** Sabit sıra: ilanın `createKey`'i bundan üretilir */
  n: number;
  owner: Person;
  category: string;
  title: string;
  description: string;
  price: number | null;
  condition: 'NEW' | 'USED';
  city: string;
  brand?: string;
  stock: number;
  /** Karar #81: alıcının ödediği kargo ücreti (verilmezse ücretsiz kargo) */
  shippingFee?: number;
  invoice?: boolean;
  warranty?: 'NONE' | 'ACTIVE' | 'EXPIRED';
  attributes?: Record<string, string | number>;
  /** prisma/demo-photos/<ad>.jpg; kesit = aynı fotoğrafın yakın planı */
  photos: (string | Cut)[];
  status: ListingStatus;
  /** Son durum değişikliği kaç saat önce */
  hoursAgo: number;
  reason?: string;
}

/** Fotoğrafın bir bölümü: sol, üst, genişlik, yükseklik (0–1 oranında) */
interface Cut {
  from: string;
  area: [number, number, number, number];
}
/** İlan sayfasındaki galeri dolsun: bütün fotoğraf ve yakın planı */
const withDetail = (photo: string): (string | Cut)[] => [photo, { from: photo, area: [0.2, 0.2, 0.6, 0.6] }];

// ───────────────────────── İlanlar ─────────────────────────

/** Girilebilen iki hesabın vitrindeki ürünleri; gerisi satıcılara kategorisine göre dağılır */
const AYSE = new Set([
  'kazak-triko',
  'vazo-krem',
  'canta-deri',
  'oyuncak-gokkusagi',
  'gozluk-yuvarlak',
  'bisiklet-sepetli',
  'kaban-tuvit',
  'kitap-desenli',
]);
const MEHMET = new Set(['saat-spor', 'kettlebell', 'vazo-halka', 'bot-kahve', 'laptop-ahsap', 'cadir-yesil', 'sallanan-koltuk']);
const SELLER_OF: Record<string, number> = {
  Telefon: 0,
  Bilgisayar: 1,
  Tablet: 0,
  'Kulaklık ve Ses': 1,
  'Akıllı Saat': 7,
  Mobilya: 2,
  'Beyaz Eşya': 2,
  'Ev Dekorasyonu': 3,
  'Kadın Giyim': 4,
  'Erkek Giyim': 5,
  Ayakkabı: 5,
  'Çanta ve Aksesuar': 4,
  Bisiklet: 6,
  'Spor Ekipmanı': 6,
  Kamp: 9,
  Kitap: 8,
  'Bebek ve Çocuk': 8,
};
const CITIES = [
  'İstanbul',
  'Ankara',
  'İzmir',
  'Bursa',
  'Antalya',
  'Eskişehir',
  'Adana',
  'Gaziantep',
  'Konya',
  'Trabzon',
  'Muğla',
  'Kocaeli',
];
const ELECTRONIC = new Set(['Telefon', 'Bilgisayar', 'Tablet', 'Kulaklık ve Ses', 'Akıllı Saat']);
const BULKY = new Set(['Mobilya', 'Bisiklet']);

/** Yeni eklenmiş sıfır ürünler: demo-activity.ts bunlara sipariş yazmaz (sipariş yayından önceye düşerdi) */
const JUST_LISTED = new Set(['telefon-yesil', 'kulaklik-kirmizi', 'tablet-siyah', 'cadir-gece', 'kanepe-gri']);

function showcase(p: People): Demo[] {
  // Karışık sıra: "Yeni eklenenler" tek kategoriyle dolmasın. İkinci eller ve JUST_LISTED yeni; ötekiler değerlendirme alacak kadar eski
  let recent = 0;
  let older = 0;
  return shuffle(CATALOG.map((c, i) => ({ c, n: 101 + i }))).map(({ c, n }) => {
    const isNew = c.condition === 'NEW';
    const fresh = !isNew || JUST_LISTED.has(c.photo);
    const s = SELLER_OF[c.category];
    if (s === undefined) throw new Error(`"${c.category}" kategorisinin örnek satıcısı yok.`);
    const owner = AYSE.has(c.photo) ? p.uye : MEHMET.has(c.photo) ? p.uye2 : p.sellers[s]!;
    const paid = BULKY.has(c.category) ? whole(4, 9) * 100 : random() < 0.3 ? whole(4, 9) * 10 + 9 : undefined;
    return {
      n,
      owner,
      category: c.category,
      title: c.title,
      description: c.description,
      price: c.price,
      condition: c.condition,
      city: owner === p.uye ? 'İstanbul' : owner === p.uye2 ? 'Ankara' : CITIES[s]!,
      brand: c.brand,
      stock: isNew ? whole(3, 18) : 1,
      shippingFee: paid,
      invoice: isNew || ELECTRONIC.has(c.category) ? true : undefined,
      warranty:
        ELECTRONIC.has(c.category) || c.category === 'Beyaz Eşya' ? (isNew ? 'ACTIVE' : random() < 0.5 ? 'ACTIVE' : 'EXPIRED') : undefined,
      attributes: c.attributes,
      photos: withDetail(c.photo),
      status: 'PUBLISHED' as const,
      hoursAgo: fresh ? 2 + recent++ * 8 + between(0, 5) : (34 + older++ * 1.4) * 24,
    };
  });
}

function special(p: People): Demo[] {
  const [s1, s2, s3, s4] = p.sellers as [Person, Person, Person, Person];
  const base = { condition: 'USED' as const, stock: 1 };
  return [
    // Ayşe: İlanlarım'ın her sekmesi
    {
      ...base,
      n: 1,
      owner: p.uye,
      category: 'Bebek ve Çocuk',
      title: 'Oyuncak sepeti',
      price: null,
      city: 'İstanbul',
      description: 'Hasır oyuncak sepeti, ölçülerini ekleyeceğim.',
      photos: ['ayicik-sepet'],
      status: 'DRAFT',
      hoursAgo: 2,
    },
    {
      ...base,
      n: 2,
      owner: p.uye,
      category: 'Ev Dekorasyonu',
      title: 'Seramik vazo, ikinci el',
      price: 280,
      city: 'İstanbul',
      description: 'Salonda duruyordu, çatlağı ve kırığı yok. Özenle paketlerim.',
      photos: withDetail('vazo-benekli'),
      status: 'PENDING_REVIEW',
      hoursAgo: 3,
    },
    {
      ...base,
      n: 3,
      owner: p.uye,
      category: 'Mobilya',
      title: 'Tekli koltuk',
      price: 4200,
      city: 'İstanbul',
      description: 'Temiz kullanılmış tekli koltuk, taşınma nedeniyle satılık.',
      photos: ['koltuk-buklet'],
      status: 'REJECTED',
      hoursAgo: 20,
      reason: 'Fotoğraf ürünü net göstermiyor; koltuğun önden ve yandan fotoğraflarını ekleyin.',
    },
    {
      ...base,
      n: 4,
      owner: p.uye,
      category: 'Kamp',
      title: 'Kamp feneri',
      price: 450,
      city: 'İstanbul',
      description: 'Camı ve fitili sağlam. Şimdilik satıştan çektim.',
      photos: ['fener'],
      status: 'INACTIVE',
      hoursAgo: 48,
    },
    {
      ...base,
      n: 5,
      owner: p.uye,
      category: 'Tablet',
      title: 'Az kullanılmış tablet, 64 GB',
      price: 5200,
      city: 'İstanbul',
      description: 'Kılıfıyla birlikte verildi. Satıldı, ilgilenenlere teşekkürler.',
      photos: withDetail('tablet-siyah'),
      status: 'COMPLETED',
      hoursAgo: 96,
    },
    {
      ...base,
      n: 6,
      owner: p.uye,
      category: 'Çanta ve Aksesuar',
      title: 'Marka çanta, sertifikasız',
      price: 900,
      city: 'İstanbul',
      description: 'Hediye gelmişti, hiç kullanmadım.',
      photos: ['canta-gri'],
      status: 'REMOVED',
      hoursAgo: 70,
      reason: 'Ürünün orijinal olduğu doğrulanamadı.',
    },
    // Onay kuyruğu: farklı satıcılar, farklı bekleme süreleri
    {
      ...base,
      n: 7,
      owner: p.uye2,
      category: 'Telefon',
      title: 'Akıllı telefon, 64 GB, kutulu',
      brand: 'Sepotto Mobil',
      price: 8900,
      city: 'Ankara',
      invoice: true,
      warranty: 'EXPIRED',
      description: 'Pil sağlığı %89. Kutusu ve kablosu mevcut, ekranda çizik yok.',
      photos: withDetail('telefon-beyaz'),
      status: 'PENDING_REVIEW',
      hoursAgo: 27,
    },
    {
      ...base,
      n: 8,
      owner: s1,
      category: 'Tablet',
      title: 'Kalemli tablet, 128 GB',
      price: 9750,
      city: 'İstanbul',
      description: 'Üniversitede not almak için kullandım. Kalemi ve kılıfı yanında.',
      photos: withDetail('tablet-kalem'),
      status: 'PENDING_REVIEW',
      hoursAgo: 9,
    },
    {
      ...base,
      n: 9,
      owner: s2,
      category: 'Kulaklık ve Ses',
      title: 'Kablolu kulaklık, az kullanılmış',
      price: 300,
      city: 'Ankara',
      description: 'Birkaç kez kullanıldı, süngerleri temiz.',
      photos: ['kulaklik-kirmizi'],
      status: 'PENDING_REVIEW',
      hoursAgo: 5,
    },
    {
      ...base,
      n: 10,
      owner: s3,
      category: 'Mobilya',
      title: 'Gri kanepe, üç kişilik',
      price: 7600,
      city: 'İzmir',
      shippingFee: 900,
      description: 'İki yıllık, kılıfları yeni yıkandı. Üçüncü kat, asansör var.',
      photos: withDetail('kanepe-gri'),
      status: 'PENDING_REVIEW',
      hoursAgo: 14,
    },
    {
      ...base,
      n: 11,
      owner: s4,
      category: 'Ev Dekorasyonu',
      title: 'Üçlü vazo takımı',
      price: 800,
      city: 'Bursa',
      description: 'Hediye geldi, evime uymadı. Kutusunda duruyor.',
      photos: withDetail('vazo-uclu'),
      status: 'PENDING_REVIEW',
      hoursAgo: 1,
    },
    {
      ...base,
      n: 12,
      owner: p.uye2,
      category: 'Bisiklet',
      title: 'Şehir bisikleti, 28 jant',
      price: 5100,
      city: 'Ankara',
      description: 'Kışın kapalı alanda durdu. Zinciri bu ay değişti.',
      photos: ['bisiklet-turuncu'],
      status: 'REJECTED',
      hoursAgo: 60,
      reason: 'Açıklamada telefon numarası var; iletişim için mesaj bölümünü kullanın.',
    },
    // Satıcısı askıya alınır (demo-activity.ts): vitrinde görünmez
    {
      ...base,
      n: 13,
      owner: p.sellers[10]!,
      category: 'Kamp',
      title: 'Kamp feneri, iki adet',
      price: 640,
      city: 'Adana',
      description: 'İki fener birlikte satılıyor. İkisi de çalışıyor.',
      photos: ['fener'],
      status: 'PUBLISHED',
      hoursAgo: 480,
    },
  ];
}

/** Durumun yolculuğu: hangi adımlardan geçti, kimin işlemiyle (gerçek akıştaki sırayla). */
function journey(status: ListingStatus): { to: ListingStatus; by: 'owner' | 'staff' }[] {
  const draft = { to: 'DRAFT' as const, by: 'owner' as const };
  const submit = { to: 'PENDING_REVIEW' as const, by: 'owner' as const };
  const approve = { to: 'PUBLISHED' as const, by: 'staff' as const };
  switch (status) {
    case 'DRAFT':
      return [draft];
    case 'PENDING_REVIEW':
      return [draft, submit];
    case 'PUBLISHED':
      return [draft, submit, approve];
    case 'REJECTED':
      return [draft, submit, { to: 'REJECTED', by: 'staff' }];
    case 'INACTIVE':
      return [draft, submit, approve, { to: 'INACTIVE', by: 'owner' }];
    case 'COMPLETED':
      return [draft, submit, approve, { to: 'COMPLETED', by: 'owner' }];
    case 'REMOVED':
      return [draft, submit, approve, { to: 'REMOVED', by: 'staff' }];
    default:
      throw new Error(`Deneme verisinde desteklenmeyen durum: ${status}`);
  }
}

const AUDIT_ACTIONS: Partial<Record<ListingStatus, string>> = {
  PUBLISHED: 'listing.approve',
  REJECTED: 'listing.reject',
  REMOVED: 'listing.remove',
};

// ───────────────────────── Fotoğraf ─────────────────────────

/** Aynı fotoğraf bir kez işlenir, her ilana kendi dosyası yazılır */
const processed = new Map<string, Promise<ProcessedPhoto>>();
function photoOf(f: string | Cut): Promise<ProcessedPhoto> {
  const key = JSON.stringify(f);
  let photo = processed.get(key);
  if (!photo) processed.set(key, (photo = readPhoto(f)));
  return photo;
}

async function readPhoto(f: string | Cut): Promise<ProcessedPhoto> {
  const file = await readFile(new URL(`./demo-photos/${typeof f === 'string' ? f : f.from}.jpg`, import.meta.url));
  if (typeof f === 'string') return storage.process(file, ['image/jpeg']);
  const { width = 0, height = 0 } = await sharp(file).metadata();
  const [x, y, w, h] = f.area;
  const area = { left: Math.floor(x * width), top: Math.floor(y * height), width: Math.floor(w * width), height: Math.floor(h * height) };
  return storage.process(await sharp(file).extract(area).jpeg({ quality: 90 }).toBuffer(), ['image/jpeg']);
}

// ───────────────────────── Silme ─────────────────────────

/** Örnek ilanları siler; elle verilmiş siparişi ya da yazılmış mesajı olanlar "Satıldı" yapılıp örnek veriden çıkarılır */
async function removeListings(): Promise<void> {
  const old = await prisma.listing.findMany({
    where: { createKey: demoRange('listing') },
    select: {
      id: true,
      status: true,
      updatedAt: true,
      ownerId: true,
      orderItems: { select: { id: true }, take: 1 },
      conversations: { select: { id: true }, take: 1 },
    },
  });
  const isKept = (l: (typeof old)[number]) => l.orderItems.length > 0 || l.conversations.length > 0;
  const kept = old.filter(isKept);
  const gone = old.filter((l) => !isKept(l)).map((l) => l.id);
  await prisma.$transaction(async (tx) => {
    // İşlem geçmişi değişmez (karar #94): örnek kayıtlar yalnız bu işlemde açılan bakım izniyle silinir
    await tx.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'on', true)`;
    await tx.auditLog.deleteMany({ where: { targetType: 'listing', targetId: { in: gone } } });
    await tx.report.deleteMany({ where: { listingId: { in: gone } } });
    await tx.listing.deleteMany({ where: { id: { in: gone } } }); // fotoğraf, soru, favori ve geçmiş birlikte silinir
    for (const l of kept) {
      const closes = l.status === 'PUBLISHED' || l.status === 'PENDING_REVIEW' || l.status === 'INACTIVE';
      await tx.listing.update({
        where: { id: l.id },
        data: { createKey: null, updatedAt: l.updatedAt, ...(closes && { status: 'COMPLETED' }) },
      });
      if (closes)
        await tx.listingStatusHistory.create({
          data: { listingId: l.id, fromStatus: l.status, toStatus: 'COMPLETED', actorId: l.ownerId, createdAt: l.updatedAt },
        });
    }
  });
  for (const id of gone) await rm(path.join(storage.root, 'listings', id), { recursive: true, force: true });
  console.log(`Eski örnek ilanlar: ${gone.length} silindi, ${kept.length} siparişi ya da mesajı olduğu için korundu.`);
}

// ───────────────────────── Yazma ─────────────────────────

async function createListing(d: Demo, categoryId: string, staff: Person): Promise<void> {
  const steps = journey(d.status);
  // Son adım `hoursAgo` önce; inceleme birkaç saat, taslak yarım saat sürmüş; yayından sonraki adım günler sonra
  const gapBefore = steps.map((s, i) =>
    i === 0
      ? 0
      : s.by === 'staff' && s.to !== 'REMOVED'
        ? between(1, 9) * HOUR
        : steps[i - 1]!.to === 'PUBLISHED'
          ? between(4, 12) * DAY
          : HOUR / 2,
  );
  const times: number[] = [];
  let at = NOW - d.hoursAgo * HOUR;
  for (let i = steps.length - 1; i >= 0; i--) {
    times[i] = at;
    at -= gapBefore[i]!;
  }
  const published = steps.findIndex((s) => s.to === 'PUBLISHED');
  const id = randomUUID();
  const photoRows = await Promise.all(
    d.photos.map(async (f, i) => {
      const p = await photoOf(f);
      const photoId = randomUUID();
      const keys = { lg: storage.key(id, photoId, 'lg'), sm: storage.key(id, photoId, 'sm') };
      await storage.savePhoto(keys, p);
      return { id: photoId, storageKey: keys.lg, thumbKey: keys.sm, width: p.width, height: p.height, sortOrder: i, isCover: i === 0 };
    }),
  );
  const money = (n: number) => new Prisma.Decimal(n.toFixed(2));
  await prisma.$transaction(async (tx) => {
    const { number } = await tx.listing.create({
      data: {
        id,
        ownerId: d.owner.id,
        createKey: demoId('listing', d.n),
        categoryId,
        title: d.title,
        description: d.description,
        price: d.price === null ? null : money(d.price),
        publishedPrice: published < 0 || d.price === null ? null : money(d.price),
        condition: d.condition,
        brand: d.brand ?? null,
        brandKey: d.brand ? brandKeyOf(d.brand) : null,
        city: d.city,
        stock: d.stock,
        shippingPayer: d.shippingFee === undefined ? 'SELLER' : 'BUYER',
        shippingFee: d.shippingFee === undefined ? null : money(d.shippingFee),
        hasInvoice: d.invoice ?? null,
        warranty: d.warranty ?? null,
        attributes: d.attributes ?? {},
        status: d.status,
        statusReason: d.reason ?? null,
        searchText: listingSearchText({ title: d.title, brand: d.brand ?? null, description: d.description }),
        publishedAt: published < 0 ? null : date(times[published]!),
        createdAt: date(times[0]!),
        updatedAt: date(times.at(-1)!),
        photos: { createMany: { data: photoRows } },
        statusHistory: {
          createMany: {
            data: steps.map((s, i) => ({
              fromStatus: i === 0 ? null : steps[i - 1]!.to,
              toStatus: s.to,
              actorId: s.by === 'owner' ? d.owner.id : staff.id,
              reason: i === steps.length - 1 ? (d.reason ?? null) : null,
              createdAt: date(times[i]!),
            })),
          },
        },
      },
      select: { number: true },
    });
    // Yönetim kararlarının işlem kaydı (gerçek akıştaki ListingAuditMetadata ile aynı biçim)
    for (const [i, s] of steps.entries()) {
      const action = s.by === 'staff' ? AUDIT_ACTIONS[s.to] : undefined;
      if (!action) continue;
      await tx.auditLog.create({
        data: {
          actorId: staff.id,
          action,
          targetType: 'listing',
          targetId: id,
          reason: i === steps.length - 1 ? (d.reason ?? null) : null,
          createdAt: date(times[i]!),
          metadata: {
            demo: true,
            fromStatus: steps[i - 1]!.to,
            toStatus: s.to,
            actor: actorView(staff),
            listing: { number, title: d.title },
            owner: personView(d.owner),
          },
        },
      });
    }
  });
}

async function main() {
  await assertNotLive(prisma, 'db:demo');
  const people = await ensurePeople(prisma);
  if (RESET) {
    await removeActivity(prisma, storage);
    await removeListings();
  } else if ((await prisma.listing.count({ where: { createKey: demoRange('listing') } })) > 0) {
    console.log('Örnek site zaten kurulu (baştan kurmak için: pnpm db:demo --sifirla).');
    return;
  }

  const categories = new Map(
    (await prisma.category.findMany({ where: { parentId: { not: null } }, select: { id: true, name: true } })).map((c) => [c.name, c.id]),
  );
  const demos = [...special(people), ...showcase(people)].sort((a, b) => b.hoursAgo - a.hoursAgo);
  for (const d of demos) {
    const categoryId = categories.get(d.category);
    if (!categoryId) throw new Error(`"${d.category}" alt kategorisi bulunamadı. Önce "pnpm db:seed" çalıştırın.`);
    if (!cityByName(d.city)) throw new Error(`"${d.city}" 81 il listesinde yok.`);
    await createListing(d, categoryId, people.moderator);
  }
  console.log(`Örnek ilan kuruldu: ${demos.length} (${demos.filter((d) => d.status === 'PUBLISHED').length} yayında)`);
  console.log(await buildActivity(prisma, storage, people));
}

await main().finally(() => prisma.$disconnect());
