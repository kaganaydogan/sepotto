/**
 * Örnek hesaplar ve kategoriler.
 * Çalıştır: pnpm db:seed   — tekrar çalıştırmak güvenlidir (upsert). Canlı veritabanında çalışmaz (karar #106); canlının ilk
 * kurulumu ayrı komuttur: `src/live/setup-live.ts`.
 */
import { randomBytes } from 'node:crypto';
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

/** Örnek hesapların ortak şifresi: `.env` › SEED_PASSWORD; boşsa rastgele üretilir ve yalnız hesaplar açılırken yazdırılır (karar #118) */
const chosenPassword = process.env.SEED_PASSWORD?.trim();
const password = chosenPassword || randomBytes(12).toString('base64url');

const users = [
  { email: 'uye@sepotto.test', firstName: 'Ayşe', lastName: 'Yılmaz', role: 'MEMBER' as const },
  { email: 'uye2@sepotto.test', firstName: 'Mehmet', lastName: 'Özkan', role: 'MEMBER' as const },
  { email: 'moderator@sepotto.test', firstName: 'Zeynep', lastName: 'Kurt', role: 'MODERATOR' as const },
  { email: 'yonetici@sepotto.test', firstName: 'Ali', lastName: 'Yavuz', role: 'ADMIN' as const },
];

/** E-postası doğrulanmamış hesaplar (giriş yapamazlar; karar #62). Yönetim › Kullanıcılar'ı denemek için de kullanılır. */
const pendingUsers = [
  { email: 'bekleyen@sepotto.test', firstName: 'Can', lastName: 'Öztürk' },
  { email: 'bekleyen2@sepotto.test', firstName: 'Elif', lastName: 'Çakır' },
];

/** Örnek siparişler ve geçmiş 200 gün öncesine uzanır (`db:demo`, `db:demo:history`): ana hesaplar onlardan eski olmalı */
const MEMBER_SINCE = new Date(Date.now() - 260 * 24 * 60 * 60 * 1000);

async function main() {
  await assertExpectedDatabase();
  await assertNotLive(prisma, 'db:seed');
  const emails = [...users, ...pendingUsers].map((u) => u.email);
  const existing = await prisma.user.count({ where: { email: { in: emails } } });
  const passwordHash = await argon2.hash(password);
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      // Aktif deneme hesapları e-postasını doğrulamış üyeleri temsil eder (satıcı rozeti buna bakar, karar #81)
      create: { ...u, passwordHash, status: 'ACTIVE', emailVerifiedAt: MEMBER_SINCE, createdAt: MEMBER_SINCE },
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

  // Var olan hesabın şifresi değişmez: yeni üretilen şifre yalnız işe yarayacaksa yazılır
  const note =
    existing === emails.length
      ? 'hesaplar zaten vardı, şifreleri değişmedi'
      : `${existing > 0 ? 'yeni açılanların şifresi' : 'şifre'}: ${chosenPassword ? '.env › SEED_PASSWORD' : password}`;
  console.log(`Seed tamam. Örnek hesaplar (${note}):`);
  for (const u of users) console.log(`  ${u.role.padEnd(9)} ${u.email}`);
  for (const u of pendingUsers) console.log(`  BEKLEYEN  ${u.email}`);
}

await main().finally(() => prisma.$disconnect());
