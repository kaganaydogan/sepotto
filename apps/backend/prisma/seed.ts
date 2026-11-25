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
const categories: { name: string; children: { name: string; fields?: FieldSeed[] }[] }[] = [
  {
    name: 'Vasıta',
    children: [
      {
        name: 'Otomobil',
        fields: [
          { key: 'kilometre', label: 'Kilometre', type: 'NUMBER', required: true },
          { key: 'yil', label: 'Model yılı', type: 'NUMBER', required: true },
          { key: 'yakit', label: 'Yakıt', type: 'SELECT', options: ['Benzin', 'Dizel', 'LPG', 'Hibrit', 'Elektrik'] },
        ],
      },
      { name: 'Motosiklet', fields: [{ key: 'kilometre', label: 'Kilometre', type: 'NUMBER', required: true }] },
      { name: 'Bisiklet' },
    ],
  },
  {
    name: 'Elektronik',
    children: [
      {
        name: 'Telefon',
        fields: [{ key: 'durum', label: 'Ürün durumu', type: 'SELECT', required: true, options: ['Sıfır', 'Az kullanılmış', 'Kullanılmış'] }],
      },
      {
        name: 'Bilgisayar',
        fields: [{ key: 'durum', label: 'Ürün durumu', type: 'SELECT', required: true, options: ['Sıfır', 'Az kullanılmış', 'Kullanılmış'] }],
      },
    ],
  },
  { name: 'Ev ve Yaşam', children: [{ name: 'Mobilya' }, { name: 'Beyaz Eşya' }] },
  {
    name: 'Emlak',
    children: [
      {
        name: 'Kiralık Daire',
        fields: [
          { key: 'odaSayisi', label: 'Oda sayısı', type: 'SELECT', required: true, options: ['1+0', '1+1', '2+1', '3+1', '4+1'] },
          { key: 'esyali', label: 'Eşyalı', type: 'BOOLEAN' },
        ],
      },
      { name: 'Ev Arkadaşı' },
    ],
  },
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
  const passwordHash = await argon2.hash(TEST_PASSWORD);
  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { ...u, passwordHash, status: 'ACTIVE' },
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
