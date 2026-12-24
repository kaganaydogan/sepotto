/**
 * Deneme verisi (deneme hesapları).
 * Çalıştır: pnpm db:seed   — tekrar çalıştırmak güvenlidir (upsert). Canlı veritabanında çalışmaz (karar #106); canlının ilk
 * kurulumu ayrı komuttur: `src/live/setup-live.ts`.
 */
import argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { installBaseData } from '../src/live/base-data.js';
import { assertNotLive } from './not-live.js';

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

async function main() {
  await assertExpectedDatabase();
  await assertNotLive(prisma, 'db:seed');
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

  await installBaseData(prisma);

  console.log(`Seed tamam. Deneme hesapları (şifre: ${TEST_PASSWORD}):`);
  for (const u of users) console.log(`  ${u.role.padEnd(9)} ${u.email}`);
  for (const u of pendingUsers) console.log(`  BEKLEYEN  ${u.email}`);
}

await main().finally(() => prisma.$disconnect());
