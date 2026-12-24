/**
 * Deneme ilanları (ekranları tarayıcıda denemek için). Seed hesaplarına her durumda ilan kurar:
 *   - uye@sepotto.test (Ayşe): İlanlarım'ın her sekmesi için bir ilan (taslak, onay bekliyor, yayında,
 *     reddedildi, pasif, tamamlandı, yayından kaldırıldı)
 *   - uye2@sepotto.test (Mehmet): onay kuyruğunda bekleyenler ve yayında ilanlar
 *   - ikisine: vitrini dolduran gerçek fotoğraflı 18 yayında ilan (karar #67); üçünde aynı fotoğraftan yakın plan kesitlerle
 *     2–5 fotoğraf (İlan Detay galerisi, kartın ikinci fotoğrafı; karar #79)
 *   - her ilanda ürün durumu, şehir, çoğunda marka (karar #69); birkaçında birden fazla stok, buzdolabında stok 0
 *     (ilan sayfasındaki "Tükendi" görünümü için)
 *
 * Çalıştır:  pnpm db:demo            → eksik deneme ilanlarını kurar (tekrar çalıştırmak güvenli, kopya oluşmaz)
 *            pnpm db:demo --sifirla  → deneme ilanlarını silip baştan kurar (tarihler yeniden "bugün"e göre ayarlanır)
 * Canlı veritabanında çalışmaz (karar #106).
 * Önce:      pnpm db:seed (hesaplar ve kategoriler; eski kurulumda ürün bilgisi kategori ağacı Yönetim › Kategoriler'den kurulur)
 *
 * Fotoğraflar gerçek yükleme hattından geçer (PhotoStorage: içerik doğrulama + WEBP'ye yeniden kodlama).
 * Durum geçmişi ve yönetim kararlarının işlem kaydı (AuditLog) gerçek akıştaki gibi yazılır; kayıtlar
 * `metadata.demo = true` ile işaretlidir. Deneme ilanları sabit `createKey` değerleriyle tanınır, başka ilana dokunulmaz.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { Prisma, PrismaClient, type ListingStatus } from '../src/generated/prisma/client.js';
import { PhotoStorage } from '../src/listings/photo-storage.js';
import { brandKeyOf, cityByName, listingSearchText } from '@sepotto/shared';
import { assertNotLive } from './not-live.js';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  // ortam değişkenleri kullanılır
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const storage = new PhotoStorage();
const RESET = process.argv.includes('--sifirla');

const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR);

interface Demo {
  /** Sabit tanıtıcı: deneme ilanının createKey'i bundan üretilir (tekrar çalıştırınca kopya oluşmaz) */
  n: number;
  owner: 'uye' | 'uye2';
  category: string;
  title: string;
  description: string;
  price: number | null;
  /** Ürün bilgisi (karar #69). Stok verilmezse 1; 0 = tükendi (ilan sayfasında "Tükendi") */
  condition: 'NEW' | 'USED';
  city: string;
  brand?: string;
  stock?: number;
  /** Karar #81: alıcının ödediği kargo ücreti (verilmezse ücretsiz kargo); fatura ve garanti verilmezse ilanda görünmez */
  shippingFee?: number;
  invoice?: boolean;
  warranty?: 'NONE' | 'ACTIVE' | 'EXPIRED';
  attributes?: Record<string, string | number | boolean>;
  /** Çizilen deneme fotoğrafının renkleri ve adedi */
  colors?: [string, string];
  photos?: number;
  /** Gerçek fotoğraf: prisma/demo-photos/<ad>.jpg (Unsplash Lisansı: ücretsiz); kesit = aynı fotoğrafın yakın planı */
  files?: (string | Cut)[];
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

const DEMOS: Demo[] = [
  // ── Ayşe: İlanlarım'ın her sekmesi ──
  {
    n: 1, owner: 'uye', category: 'Bebek ve Çocuk', title: 'Bebek arabası', price: null,
    condition: 'NEW', city: 'İstanbul',
    description: 'Taslak: fiyat ve açıklama henüz tamamlanmadı.',
    colors: ['#0e7490', '#67e8f9'], photos: 1, status: 'DRAFT', hoursAgo: 2,
  },
  {
    n: 2, owner: 'uye', category: 'Beyaz Eşya', title: 'Philips buharlı ütü, kutusunda', price: 1450,
    invoice: true, warranty: 'ACTIVE',
    condition: 'USED', city: 'İstanbul', brand: 'Philips',
    description: 'Bir kez kullanıldı, kutusu ve garanti belgesi duruyor. Elden teslim edilir.',
    colors: ['#7c3aed', '#c4b5fd'], photos: 2, status: 'PENDING_REVIEW', hoursAgo: 5,
  },
  {
    n: 3, owner: 'uye', category: 'Bisiklet', title: 'Az kullanılmış 26 jant dağ bisikleti', price: 6500,
    condition: 'USED', city: 'Bursa', brand: 'Bisan',
    description: 'Shimano vites, ön amortisörlü. Kışın kapalı alanda durdu, bakımı yeni yapıldı.',
    colors: ['#0f766e', '#2dd4bf'], photos: 3, status: 'PUBLISHED', hoursAgo: 72,
  },
  {
    n: 4, owner: 'uye', category: 'Kamp', title: '4 kişilik kamp çadırı, çift katmanlı', price: 3400,
    condition: 'USED', city: 'Antalya', brand: 'Quechua',
    description: 'İki sezon kullanıldı, yırtık ve leke yok. Kazıkları ve taşıma çantası tam. Kurulumu 10 dakika.',
    colors: ['#9a3412', '#fbbf24'], photos: 3, status: 'PUBLISHED', hoursAgo: 26,
  },
  {
    n: 5, owner: 'uye', category: 'Mobilya', title: 'Üçlü koltuk takımı', price: 7500,
    condition: 'USED', city: 'İstanbul',
    description: 'Temiz kullanılmış koltuk takımı, taşınma nedeniyle satılık.',
    colors: ['#3f6212', '#a3e635'], photos: 1, status: 'REJECTED', hoursAgo: 20,
    reason: 'Fotoğraf ürünü net göstermiyor; koltuğun kendi fotoğraflarını ekleyin.',
  },
  {
    n: 6, owner: 'uye', category: 'Mobilya', title: 'Ahşap çalışma masası ve sandalye', price: 3200,
    condition: 'USED', city: 'İzmir',
    description: 'Masif ahşap masa (120×60) ve uyumlu sandalye. Şimdilik satıştan çektim.',
    colors: ['#713f12', '#facc15'], photos: 2, status: 'INACTIVE', hoursAgo: 48,
  },
  {
    n: 7, owner: 'uye', category: 'Telefon', title: 'Samsung Galaxy A54, ekran koruyuculu', price: 9800,
    condition: 'USED', city: 'İstanbul', brand: 'Samsung',
    description: 'Ekran koruyucu ve kılıf ile. Satıldı, ilgilenenlere teşekkürler.',
    colors: ['#155e75', '#22d3ee'], photos: 2, status: 'COMPLETED', hoursAgo: 96,
  },
  {
    n: 8, owner: 'uye', category: 'Bilgisayar', title: 'Etiketli 24 inç monitör', price: 1200,
    condition: 'USED', city: 'Ankara',
    description: 'Ofisten çıkan monitör, sorunsuz çalışıyor.',
    colors: ['#4c1d95', '#a78bfa'], photos: 1, status: 'REMOVED', hoursAgo: 30,
    reason: 'Yasaklı ilan: size ait olmayan ürün satılamaz (karar tablosu #4).',
  },
  // ── Mehmet: onay kuyruğu ve yayındakiler ──
  {
    n: 9, owner: 'uye2', category: 'Telefon', title: 'iPhone 13 128 GB, kutulu ve faturalı', price: 24500,
    invoice: true, warranty: 'EXPIRED',
    condition: 'USED', city: 'Ankara', brand: 'Apple',
    description: 'Pil sağlığı %89. Kutusu, faturası ve orijinal kablosu mevcut. Ekranda çizik yok.',
    colors: ['#1e3a8a', '#818cf8'], photos: 2, status: 'PENDING_REVIEW', hoursAgo: 27,
  },
  {
    n: 10, owner: 'uye2', category: 'Bilgisayar', title: 'Lenovo ThinkPad, i5, 16 GB RAM', price: 8750,
    shippingFee: 120, invoice: false,
    condition: 'USED', city: 'Ankara', brand: 'Lenovo',
    description: 'Eski ama sorunsuz çalışan dizüstü. Öğrenci için ideal; şarj aleti orijinal.',
    colors: ['#334155', '#94a3b8'], photos: 2, status: 'PENDING_REVIEW', hoursAgo: 53,
  },
  {
    n: 11, owner: 'uye2', category: 'Kitap', title: 'Çocuk kitapları seti (30 kitap)', price: 600,
    condition: 'USED', city: 'Eskişehir', stock: 2,
    description: '7–10 yaş için hikâye kitapları, hepsi temiz. Toplu verilecektir.',
    colors: ['#be123c', '#fda4af'], photos: 1, status: 'PUBLISHED', hoursAgo: 10,
  },
  {
    n: 12, owner: 'uye2', category: 'Beyaz Eşya', title: 'Arçelik no-frost buzdolabı', price: 8500,
    shippingFee: 950, invoice: true, warranty: 'ACTIVE',
    condition: 'USED', city: 'Ankara', brand: 'Arçelik', stock: 0,
    description: 'A+ enerji sınıfı, 4 yıllık. Taşınma nedeniyle satılık; nakliye alıcıya aittir.',
    colors: ['#0369a1', '#7dd3fc'], photos: 2, status: 'PUBLISHED', hoursAgo: 120,
  },
  // ── Dolu bir vitrin için yayındakiler (gerçek fotoğraflı, karar #67) ──
  {
    n: 13, owner: 'uye2', category: 'Mobilya', title: 'Üçlü kadife koltuk, zümrüt yeşili', price: 12400,
    shippingFee: 1450,
    condition: 'USED', city: 'İstanbul',
    description: 'Az kullanıldı, kumaşında leke ve yırtık yok. Ahşap ayakları sökülebiliyor.',
    files: ['koltuk', { from: 'koltuk', area: [0.05, 0.3, 0.4, 0.62] }, { from: 'koltuk', area: [0.38, 0.3, 0.45, 0.4] }], status: 'PUBLISHED', hoursAgo: 3,
  },
  {
    n: 14, owner: 'uye', category: 'Akıllı Saat', title: 'Akıllı saat, iki kayışlı', price: 1850,
    condition: 'USED', city: 'İzmir', brand: 'Xiaomi',
    description: 'Kutusunda duruyor, yedek kayışı ve şarj aparatı var. Ekranında çizik yok.',
    files: ['kol'], status: 'PUBLISHED', hoursAgo: 4,
  },
  {
    n: 15, owner: 'uye2', category: 'Mobilya', title: 'Ahşap bar taburesi', price: 420,
    condition: 'NEW', city: 'Antalya', stock: 4,
    description: 'Masif ahşap, 75 cm. Kutusunda, hiç kullanılmadı; 4 adet var.',
    files: ['tabure'], status: 'PUBLISHED', hoursAgo: 6,
  },
  {
    n: 16, owner: 'uye', category: 'Kulaklık ve Ses', title: 'Kulak üstü kablosuz kulaklık', price: 2100,
    condition: 'USED', city: 'İstanbul', brand: 'Sony',
    description: 'Gürültü engelleme çalışıyor, pil ömrü yaklaşık 25 saat. Kutusu var.',
    files: ['kulaklik2'], status: 'PUBLISHED', hoursAgo: 8,
  },
  {
    n: 17, owner: 'uye2', category: 'Ev Dekorasyonu', title: 'Metal masa lambası, mat gri', price: 680,
    condition: 'NEW', city: 'Bursa', brand: 'IKEA', stock: 3,
    description: 'Ayarlanabilir başlıklı masa lambası, kutusu açılmadı. Ampulüyle birlikte gönderilir.',
    files: ['lamba'], status: 'PUBLISHED', hoursAgo: 11,
  },
  {
    n: 18, owner: 'uye', category: 'Bisiklet', title: 'Yol bisikleti, 54 kadro', price: 14900,
    invoice: true, warranty: 'EXPIRED',
    condition: 'USED', city: 'İzmir', brand: 'Bianchi',
    description: 'Bakımı yeni yapıldı, lastikleri değişti. Boy 175–182 cm için uygun.',
    files: [
      'bisiklet',
      { from: 'bisiklet', area: [0.3, 0.15, 0.5, 0.4] },
      { from: 'bisiklet', area: [0.15, 0.35, 0.42, 0.63] },
      { from: 'bisiklet', area: [0.5, 0.35, 0.42, 0.63] },
      { from: 'bisiklet', area: [0.35, 0.3, 0.4, 0.5] },
    ],
    status: 'PUBLISHED', hoursAgo: 14,
  },
  {
    n: 19, owner: 'uye2', category: 'Bilgisayar', title: 'Dizüstü bilgisayar, 16 GB RAM', price: 27500,
    invoice: true, warranty: 'ACTIVE',
    condition: 'USED', city: 'Ankara', brand: 'Asus',
    description: '512 GB SSD, pil sağlığı iyi. Faturası ve kutusu duruyor.',
    files: ['laptop', { from: 'laptop', area: [0.5, 0.25, 0.5, 0.5] }], status: 'PUBLISHED', hoursAgo: 18,
  },
  {
    n: 20, owner: 'uye', category: 'Kitap', title: 'Şiir kitabı, İngilizce', price: 140,
    shippingFee: 45,
    condition: 'USED', city: 'Eskişehir',
    description: 'Sayfaları temiz, altı çizili yer yok.',
    files: ['kitap2'], status: 'PUBLISHED', hoursAgo: 22,
  },
  {
    n: 21, owner: 'uye2', category: 'Ev Dekorasyonu', title: 'Duvar saati, ceviz kaplama', price: 390,
    condition: 'NEW', city: 'Antalya', stock: 2,
    description: 'Sessiz mekanizmalı, 30 cm çap. Kutusunda, hiç kullanılmadı. Pille çalışır.',
    files: ['saat'], status: 'PUBLISHED', hoursAgo: 28,
  },
  {
    n: 22, owner: 'uye', category: 'Mobilya', title: 'Sarı berjer, tekli', price: 4600,
    condition: 'USED', city: 'İstanbul',
    description: 'Okuma köşesi için ideal, kumaşı silinebilir. Taşınma nedeniyle satılık.',
    files: ['berjer'], status: 'PUBLISHED', hoursAgo: 33,
  },
  {
    n: 23, owner: 'uye2', category: 'Telefon', title: 'Akıllı telefon, 128 GB, kutulu', price: 21500,
    invoice: true, warranty: 'ACTIVE',
    condition: 'USED', city: 'Ankara', brand: 'Samsung',
    description: 'Pil sağlığı %91. Kılıfı ve ekran koruyucusuyla birlikte.',
    files: ['tel'], status: 'PUBLISHED', hoursAgo: 40,
  },
  {
    n: 24, owner: 'uye', category: 'Bilgisayar', title: 'İnce dizüstü, 512 GB', price: 34000,
    invoice: true, warranty: 'ACTIVE',
    condition: 'USED', city: 'İstanbul', brand: 'Apple',
    description: 'Hafif ve sessiz, günlük iş için kullanıldı. Şarj aleti orijinal.',
    files: ['mac'], status: 'PUBLISHED', hoursAgo: 46,
  },
  {
    n: 25, owner: 'uye2', category: 'Mobilya', title: 'İkili koltuk, kiremit kumaş', price: 8600,
    shippingFee: 1200,
    condition: 'USED', city: 'İzmir',
    description: 'Minderleri yıkanabilir, iki yastığıyla verilir.',
    files: ['kirmizi'], status: 'PUBLISHED', hoursAgo: 52,
  },
  {
    n: 26, owner: 'uye', category: 'Bisiklet', title: 'Şehir bisikleti, deri sele', price: 11200,
    condition: 'USED', city: 'Bursa',
    description: 'Tek vites, hafif kadro. Işığı ve kilidi hediye.',
    files: ['bisiklet2'], status: 'PUBLISHED', hoursAgo: 60,
  },
  {
    n: 27, owner: 'uye2', category: 'Bebek ve Çocuk', title: 'Ahşap oyuncak ve peluş seti', price: 750,
    condition: 'USED', city: 'Antalya',
    description: 'Temizlendi, eksiği yok. 1–4 yaş için uygun.',
    files: ['bebek'], status: 'PUBLISHED', hoursAgo: 70,
  },
  {
    n: 28, owner: 'uye', category: 'Kulaklık ve Ses', title: 'Siyah kablolu kulaklık', price: 650,
    condition: 'NEW', city: 'İstanbul', brand: 'JBL', stock: 5,
    description: 'Katlanabilir, mikrofonlu. Kutusu açılmamış, faturalı; 5 adet var.',
    files: ['kulaklik'], status: 'PUBLISHED', hoursAgo: 80,
  },
  {
    n: 29, owner: 'uye2', category: 'Kitap', title: 'Klasik roman seti, 8 kitap', price: 260,
    shippingFee: 60,
    condition: 'USED', city: 'Eskişehir', stock: 2,
    description: 'Ciltleri sağlam, sayfaları temiz.',
    files: ['kitap'], status: 'PUBLISHED', hoursAgo: 90,
  },
  {
    n: 30, owner: 'uye', category: 'Beyaz Eşya', title: 'Retro mini buzdolabı, turkuaz', price: 6900,
    shippingFee: 450, warranty: 'NONE',
    condition: 'USED', city: 'İzmir', brand: 'Smeg',
    description: 'Sessiz çalışıyor, iki yıllık. Nakliye alıcıya aittir.',
    files: ['dolap'], status: 'PUBLISHED', hoursAgo: 100,
  },
];

const createKey = (n: number) => `dddddddd-0000-4000-8000-${String(n).padStart(12, '0')}`;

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

/** Deneme fotoğrafı: renk geçişli zemin + ilan adı (gerçek fotoğraf yerine, telif sorunu olmasın). */
async function photo(label: string, [c1, c2]: [string, string], i: number): Promise<Buffer> {
  const safe = label.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
    <rect width="1200" height="900" fill="url(#g)"/>
    <circle cx="${930 - i * 220}" cy="${230 + i * 70}" r="190" fill="#fff" fill-opacity="0.16"/>
    <circle cx="${220 + i * 160}" cy="${700 - i * 50}" r="120" fill="#fff" fill-opacity="0.10"/>
    <text x="80" y="790" font-family="Segoe UI, Arial, sans-serif" font-size="64" font-weight="700" fill="#fff">${safe}</text>
    <text x="80" y="850" font-family="Segoe UI, Arial, sans-serif" font-size="36" fill="#fff" fill-opacity="0.8">Deneme fotoğrafı ${i + 1}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

async function demoFile(f: string | Cut): Promise<Buffer> {
  const file = await readFile(new URL(`./demo-photos/${typeof f === 'string' ? f : f.from}.jpg`, import.meta.url));
  if (typeof f === 'string') return file;
  const { width = 0, height = 0 } = await sharp(file).metadata();
  const [x, y, w, h] = f.area;
  // Kenarlar ayrı ayrı yuvarlanır ve resmin içinde tutulur (tek sayılı boyda 1 px taşıp sharp'ı düşürmesin)
  const left = Math.round(x * width);
  const top = Math.round(y * height);
  const area = { left, top, width: Math.min(width, Math.round((x + w) * width)) - left, height: Math.min(height, Math.round((y + h) * height)) - top };
  return sharp(file).extract(area).jpeg({ quality: 90 }).toBuffer();
}

async function photosOf(d: Demo): Promise<Buffer[]> {
  if (d.files) return Promise.all(d.files.map(demoFile));
  return Promise.all(Array.from({ length: d.photos ?? 0 }, (_, i) => photo(d.title.split(',')[0], d.colors ?? ['#0B7271', '#FFC94D'], i)));
}

async function main() {
  await assertNotLive(prisma, 'db:demo');
  const people = await prisma.user.findMany({
    where: { email: { in: ['uye@sepotto.test', 'uye2@sepotto.test', 'moderator@sepotto.test'] } },
    select: { id: true, email: true, firstName: true, lastName: true },
  });
  const person = (email: string) => {
    const p = people.find((x) => x.email === email);
    if (!p) throw new Error(`${email} bulunamadı. Önce "pnpm db:seed" çalıştırın.`);
    return p;
  };
  const owners = { uye: person('uye@sepotto.test'), uye2: person('uye2@sepotto.test') };
  const moderator = person('moderator@sepotto.test');

  const subs = await prisma.category.findMany({
    where: { parentId: { not: null } },
    select: { id: true, name: true, parent: { select: { name: true } } },
  });
  const keys = DEMOS.map((d) => createKey(d.n));

  if (RESET) {
    const old = await prisma.listing.findMany({ where: { createKey: { in: keys } }, select: { id: true } });
    // İşlem geçmişi değişmez (karar #94): deneme verisinin kayıtları yalnız bu işlemde açılan bakım izniyle silinir
    await prisma.$transaction([
      prisma.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'on', true)`,
      prisma.auditLog.deleteMany({ where: { targetType: 'listing', targetId: { in: old.map((l) => l.id) } } }),
    ]);
    await prisma.listing.deleteMany({ where: { id: { in: old.map((l) => l.id) } } }); // fotoğraf ve geçmiş cascade
    for (const l of old) await rm(path.join(storage.root, 'listings', l.id), { recursive: true, force: true });
    console.log(`Eski deneme ilanları silindi: ${old.length}`);
  }

  let created = 0;
  for (const d of DEMOS) {
    const owner = owners[d.owner];
    const exists = await prisma.listing.findUnique({
      where: { ownerId_createKey: { ownerId: owner.id, createKey: createKey(d.n) } },
      select: { id: true },
    });
    if (exists) continue;
    const category = subs.find((c) => c.name === d.category);
    if (!category) throw new Error(`"${d.category}" alt kategorisi bulunamadı. Önce "pnpm db:seed" çalıştırın.`);
    if (!cityByName(d.city)) throw new Error(`"${d.city}" 81 il listesinde yok.`);

    // Adımların zamanları: son adım `hoursAgo` önce, öncekiler birer saat arayla daha eski
    const steps = journey(d.status);
    const times = steps.map((_, i) => ago(d.hoursAgo + (steps.length - 1 - i) * 1.5));
    const publishedAt = steps.find((s) => s.to === 'PUBLISHED') ? times[steps.findIndex((s) => s.to === 'PUBLISHED')] : null;
    const id = randomUUID();

    // Fotoğraflar: önce diske (gerçek işleme hattı), sonra veritabanına
    const photoRows: Prisma.ListingPhotoCreateManyListingInput[] = [];
    for (const [i, buffer] of (await photosOf(d)).entries()) {
      const p = await storage.process(buffer, ['image/jpeg']);
      const photoId = randomUUID();
      const lg = storage.key(id, photoId, 'lg');
      const sm = storage.key(id, photoId, 'sm');
      await Promise.all([storage.save(lg, p.lg), storage.save(sm, p.sm)]);
      photoRows.push({ id: photoId, storageKey: lg, thumbKey: sm, width: p.width, height: p.height, sortOrder: i, isCover: i === 0 });
    }

    const actorOf = (by: 'owner' | 'staff') => (by === 'owner' ? owner : moderator);
    await prisma.$transaction(async (tx) => {
      await tx.listing.create({
        data: {
          id,
          ownerId: owner.id,
          createKey: createKey(d.n),
          categoryId: category.id,
          title: d.title,
          description: d.description,
          price: d.price === null ? null : new Prisma.Decimal(d.price.toFixed(2)),
          currency: 'TRY',
          condition: d.condition,
          brand: d.brand ?? null,
          brandKey: d.brand ? brandKeyOf(d.brand) : null,
          city: d.city,
          stock: d.stock ?? 1,
          shippingPayer: d.shippingFee === undefined ? 'SELLER' : 'BUYER',
          shippingFee: d.shippingFee === undefined ? null : new Prisma.Decimal(d.shippingFee.toFixed(2)),
          hasInvoice: d.invoice ?? null,
          warranty: d.warranty ?? null,
          attributes: d.attributes ?? {},
          status: d.status,
          statusReason: d.reason ?? null,
          searchText: listingSearchText({ title: d.title, brand: d.brand ?? null, description: d.description }),
          publishedAt,
          createdAt: times[0],
          updatedAt: times[times.length - 1],
          photos: { createMany: { data: photoRows } },
          statusHistory: {
            createMany: {
              data: steps.map((s, i) => ({
                fromStatus: i === 0 ? null : steps[i - 1].to,
                toStatus: s.to,
                actorId: actorOf(s.by).id,
                reason: i === steps.length - 1 ? (d.reason ?? null) : null,
                createdAt: times[i],
              })),
            },
          },
        },
      });
      // Yönetim kararlarının işlem kaydı (gerçek akıştaki ListingAuditMetadata ile aynı biçim)
      for (const [i, s] of steps.entries()) {
        const action = s.by === 'staff' ? AUDIT_ACTIONS[s.to] : undefined;
        if (!action) continue;
        await tx.auditLog.create({
          data: {
            actorId: moderator.id,
            action,
            targetType: 'listing',
            targetId: id,
            reason: i === steps.length - 1 ? (d.reason ?? null) : null,
            createdAt: times[i],
            metadata: {
              demo: true,
              fromStatus: steps[i - 1].to,
              toStatus: s.to,
              actor: { name: `${moderator.firstName} ${moderator.lastName}`, email: moderator.email },
              listing: { number: 0, title: d.title },
              owner: { id: owner.id, name: `${owner.firstName} ${owner.lastName}`, email: owner.email },
            },
          },
        });
      }
    });
    created++;
  }

  // İşlem kaydındaki ilan numarası (veritabanı numarayı oluştururken verir)
  const demoListings = await prisma.listing.findMany({
    where: { createKey: { in: keys } },
    select: { id: true, number: true, title: true, status: true, owner: { select: { email: true } } },
    orderBy: { number: 'asc' },
  });
  for (const l of demoListings) {
    await prisma.$transaction([
      prisma.$executeRaw`SELECT set_config('sepotto.audit_maintenance', 'on', true)`,
      prisma.$executeRaw`
        UPDATE "AuditLog" SET metadata = jsonb_set(metadata, '{listing,number}', to_jsonb(${l.number}::int))
        WHERE "targetId" = ${l.id} AND metadata->>'demo' = 'true'`,
    ]);
  }

  console.log(created > 0 ? `Deneme ilanı kuruldu: ${created}` : 'Deneme ilanları zaten kurulu (baştan kurmak için: pnpm db:demo --sifirla)');
  for (const l of demoListings) {
    console.log(`  #${String(l.number).padEnd(4)} ${l.status.padEnd(15)} ${l.owner.email.padEnd(24)} ${l.title}`);
  }
}

await main().finally(() => prisma.$disconnect());
