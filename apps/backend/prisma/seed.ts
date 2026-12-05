/**
 * Deneme verisi (deneme hesapları).
 * Çalıştır: pnpm db:seed   — tekrar çalıştırmak güvenlidir (upsert).
 */
import argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type FieldType } from '../src/generated/prisma/client.js';

try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  // ortam değişkenleri kullanılır
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

/**
 * Test veritabanı hazırlanırken (`test/test-target.ts`) beklenen veritabanının adı verilir: seed yazmaya başlamadan bağlandığı
 * veritabanını sunucuya sorar, başka bir veritabanıysa hiçbir şey yazmadan durur.
 */
async function assertExpectedDatabase() {
  const expected = process.env.SEED_EXPECT_DATABASE;
  if (!expected) return;
  const [row] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (row?.name !== expected) throw new Error(`Seed durduruldu: bağlanılan veritabanı "${row?.name}", beklenen "${expected}".`);
}

const TEST_PASSWORD = 'OrnekSifre1';

const users = [
  { email: 'uye@sepotto.test', firstName: 'Ayşe', lastName: 'Yılmaz', role: 'MEMBER' as const },
  { email: 'uye2@sepotto.test', firstName: 'Mehmet', lastName: 'Deneme', role: 'MEMBER' as const },
  { email: 'moderator@sepotto.test', firstName: 'Zeynep', lastName: 'Moderatör', role: 'MODERATOR' as const },
  { email: 'yonetici@sepotto.test', firstName: 'Ali', lastName: 'Yönetici', role: 'ADMIN' as const },
];

/** E-postası doğrulanmamış hesaplar (giriş yapamazlar; karar #62). Yönetim › Kullanıcılar'ı denemek için de kullanılır. */
const pendingUsers = [
  { email: 'bekleyen@sepotto.test', firstName: 'Can', lastName: 'Bekleyen' },
  { email: 'bekleyen2@sepotto.test', firstName: 'Elif', lastName: 'Başvuru' },
];

type FieldSeed = { key: string; label: string; type: FieldType; required?: boolean; options?: string[] };

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

/**
 * Pazaryeri kategori ağacı (karar #69). Ürün durumu (Sıfır / İkinci el), marka, şehir ve stok her ilanda ortak
 * alandır: kategoriye özel alan olarak tanımlanmaz. Vasıta ve Emlak sepetli satışa uymadığı için yoktur (karar #64);
 * eski kurulumlarda pasife alınmış olarak durur (silinmez, karar #32).
 */
const categories: { name: string; children: { name: string; maxInstallments?: number; fields?: FieldSeed[] }[] }[] = [
  {
    name: 'Elektronik',
    // Kredi kartına taksit sınırı (BDDK, karar #81): cep telefonu yok, elektronik eşya 4, tablet 6; bilgisayar genel sınır (12)
    children: [
      { name: 'Telefon', maxInstallments: 0 },
      { name: 'Bilgisayar' },
      { name: 'Tablet', maxInstallments: 6 },
      { name: 'Kulaklık ve Ses', maxInstallments: 4 },
      { name: 'Akıllı Saat', maxInstallments: 4 },
    ],
  },
  // Mobilya ve elektrikli eşyada en çok 9 taksit (BDDK)
  { name: 'Ev ve Yaşam', children: [{ name: 'Mobilya', maxInstallments: 9 }, { name: 'Beyaz Eşya', maxInstallments: 9 }, { name: 'Ev Dekorasyonu' }] },
  {
    name: 'Moda',
    children: [
      { name: 'Kadın Giyim', fields: [{ key: 'beden', label: 'Beden', type: 'SELECT', required: true, options: SIZES }] },
      { name: 'Erkek Giyim', fields: [{ key: 'beden', label: 'Beden', type: 'SELECT', required: true, options: SIZES }] },
      { name: 'Ayakkabı', fields: [{ key: 'numara', label: 'Numara', type: 'NUMBER', required: true }] },
      { name: 'Çanta ve Aksesuar' },
    ],
  },
  { name: 'Spor ve Outdoor', children: [{ name: 'Bisiklet' }, { name: 'Spor Ekipmanı' }, { name: 'Kamp' }] },
  { name: 'Diğer', children: [{ name: 'Kitap' }, { name: 'Bebek ve Çocuk' }] },
];

const settings: Record<string, unknown> = {
  maxPhotos: 8,
  maxPhotoSizeMb: 5,
  allowedPhotoTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxDescriptionLength: 3000,
  listingDurationDays: 0, // 0 = süresiz
};

async function main() {
  await assertExpectedDatabase();
  const passwordHash = await argon2.hash(TEST_PASSWORD);
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      // Aktif deneme hesapları e-postasını doğrulamış üyeleri temsil eder (satıcı rozeti buna bakar, karar #81)
      create: { ...u, passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date() },
    });
  }
  for (const u of pendingUsers) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { ...u, passwordHash, role: 'MEMBER', status: 'PENDING' },
    });
  }

  if ((await prisma.category.count()) === 0) {
    for (const [i, c] of categories.entries()) {
      const parent = await prisma.category.create({ data: { name: c.name, sortOrder: i } });
      for (const [j, child] of c.children.entries()) {
        await prisma.category.create({
          data: {
            name: child.name,
            sortOrder: j,
            parentId: parent.id,
            maxInstallments: child.maxInstallments ?? null,
            fields: { create: (child.fields ?? []).map((f, k) => ({ ...f, sortOrder: k })) },
          },
        });
      }
    }
  }

  for (const [key, value] of Object.entries(settings)) {
    await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value: value as never } });
  }

  console.log(`Seed tamam. Deneme hesapları (şifre: ${TEST_PASSWORD}):`);
  for (const u of users) console.log(`  ${u.role.padEnd(9)} ${u.email}`);
  for (const u of pendingUsers) console.log(`  BEKLEYEN  ${u.email}`);
}

await main().finally(() => prisma.$disconnect());
