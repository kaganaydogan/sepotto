/**
 * Arayüz testlerinin (Playwright, `apps/frontend/e2e/`) veritabanı hazırlığı. Playwright bunu kendisi çalıştırır:
 *
 *   tsx test/ui/ui-test-data.ts setup <klasör>   → eski artıkları siler, bu tur için hesap + kategori kurar,
 *                                                  <klasör>/run.json (hesaplar, şifre, kategoriler) ve deneme
 *                                                  fotoğraflarını (foto.jpg, foto-2.jpg, sahte.jpg) yazar
 *   tsx test/ui/ui-test-data.ts cleanup          → arayüz testlerinin kurduğu her şeyi siler
 *
 * Neden ayrı betik: Hesap açmak gerçek akışta yönetici onayı ister ve parola özeti backend'in işidir; testler bu
 * yüzden hesaplarını doğrudan veritabanına yazar. İlanlar ise testlerin içinde gerçek API'den kurulur.
 *
 * Güvenlik:
 *  - Yalnız `ui-test-` ile başlayan e-postalara ve `UI Test ` ile başlayan kategorilere dokunur; seed hesapları ve
 *    deneme ilanları (pnpm db:demo) etkilenmez.
 *  - Veritabanı bu bilgisayarda değilse (localhost dışı) çalışmayı reddeder: yanlışlıkla sunucuda çalıştırılamaz.
 *  - Şifre her turda rastgele üretilir; run.json git'e girmez (.gitignore) ve hesaplar tur sonunda silinir.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { hashPassword } from '../../src/auth/password.js';
import { PhotoStorage } from '../../src/listings/photo-storage.js';

try {
  process.loadEnvFile(new URL('../../.env', import.meta.url));
} catch {
  // ortam değişkenleri kullanılır
}

const EMAIL_PREFIX = 'ui-test-';
const CATEGORY_PREFIX = 'UI Test ';

/** run.json biçimi: frontend tarafı (`e2e/support/run-data.ts`) aynı alanları okur. */
interface UiTestRun {
  runId: string;
  password: string;
  accounts: Record<
    'owner' | 'other' | 'moderator' | 'admin' | 'pending',
    { email: string; firstName: string; lastName: string }
  >;
  /** Ana kategori ve alt kategorileri; her alt kategorinin kendi özel alanları var (dinamik alanlar) */
  category: {
    parentName: string;
    children: Record<
      'kitap' | 'telefon' | 'daire',
      { id: string; name: string }
    >;
  };
  /** Kayıt testinin kullanacağı, henüz var olmayan e-posta */
  registerEmail: string;
}

assertLocalDatabase(process.env.DATABASE_URL);
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

const [command, outDir] = process.argv.slice(2);
try {
  if (command === 'setup' && outDir) await setup(path.resolve(outDir));
  else if (command === 'cleanup') await cleanup();
  else throw new Error('Kullanım: ui-test-data.ts setup <klasör> | cleanup');
} finally {
  await prisma.$disconnect();
}

async function setup(dir: string) {
  await cleanup(); // önceki tur yarıda kaldıysa artıkları

  const runId = randomUUID().slice(0, 8);
  const email = (name: string) =>
    `${EMAIL_PREFIX}${runId}-${name}@sepotto.test`;
  // En az 8 karakter, harf ve rakam (kayıt kuralı); her turda farklı
  const password = `Ui${randomBytes(9).toString('base64url')}7`;
  const passwordHash = await hashPassword(password);

  const accounts: UiTestRun['accounts'] = {
    owner: { email: email('sahip'), firstName: 'Ayla', lastName: 'Sınar' },
    other: { email: email('baska'), firstName: 'Kerem', lastName: 'Öztürk' },
    moderator: {
      email: email('moderator'),
      firstName: 'Deniz',
      lastName: 'Çelik',
    },
    admin: {
      email: email('yonetici'),
      firstName: 'Selim',
      lastName: 'Yıldırım',
    },
    pending: { email: email('bekleyen'), firstName: 'Ece', lastName: 'Güneş' },
  };
  const roles = {
    owner: 'MEMBER',
    other: 'MEMBER',
    moderator: 'MODERATOR',
    admin: 'ADMIN',
    pending: 'MEMBER',
  } as const;
  for (const [key, a] of Object.entries(accounts) as [
    keyof typeof accounts,
    (typeof accounts)['owner'],
  ][]) {
    await prisma.user.create({
      data: {
        ...a,
        passwordHash,
        role: roles[key],
        status: key === 'pending' ? 'PENDING' : 'ACTIVE',
      },
    });
  }

  // Kendi kategorisi: seed kategorileri yöneticinin elinde değişebilir, testler onlara bağlı kalmasın
  // Alanlar seed'deki gerçek kategorilere benzer: seçim (zorunlu), sayı (zorunlu), evet/hayır (isteğe bağlı)
  const parent = await prisma.category.create({
    data: { name: `${CATEGORY_PREFIX}${runId}`, sortOrder: 999 },
  });
  const child = (
    name: string,
    sortOrder: number,
    fields: Prisma.CategoryFieldCreateWithoutCategoryInput[] = [],
  ) =>
    prisma.category.create({
      data: {
        name,
        sortOrder,
        parentId: parent.id,
        fields: { create: fields },
      },
    });
  const kitap = await child('Kitap', 0);
  const telefon = await child('Telefon', 1, [
    {
      key: 'durum',
      label: 'Ürün durumu',
      type: 'SELECT',
      required: true,
      options: ['Sıfır', 'Az kullanılmış', 'Kullanılmış'],
      sortOrder: 0,
    },
    { key: 'garanti', label: 'Garantisi var', type: 'BOOLEAN', sortOrder: 1 },
  ]);
  const daire = await child('Kiralık Daire', 2, [
    {
      key: 'oda',
      label: 'Oda sayısı',
      type: 'NUMBER',
      required: true,
      sortOrder: 0,
    },
    { key: 'esyali', label: 'Eşyalı', type: 'BOOLEAN', sortOrder: 1 },
  ]);

  const run: UiTestRun = {
    runId,
    password,
    accounts,
    category: {
      parentName: parent.name,
      children: {
        kitap: { id: kitap.id, name: kitap.name },
        telefon: { id: telefon.id, name: telefon.name },
        daire: { id: daire.id, name: daire.name },
      },
    },
    registerEmail: email('kayit'),
  };
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'run.json'), JSON.stringify(run, null, 2));

  // İlan fotoğrafları: iki farklı gerçek JPEG (sıra/kapak testinde ayırt edilsin) ve içi fotoğraf olmayan bir
  // ".jpg" (yükleme hattı içeriğe bakar, uzantıya ve tarayıcının bildirdiği türe güvenmez)
  const photo = (from: string, to: string) =>
    sharp(
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
        <rect width="800" height="600" fill="url(#g)"/><circle cx="560" cy="220" r="120" fill="#fbbf24"/></svg>`),
    )
      .jpeg({ quality: 80 })
      .toBuffer();
  await writeFile(
    path.join(dir, 'foto.jpg'),
    await photo('#1e3a8a', '#60a5fa'),
  );
  await writeFile(
    path.join(dir, 'foto-2.jpg'),
    await photo('#065f46', '#34d399'),
  );
  await writeFile(
    path.join(dir, 'sahte.jpg'),
    'Bu bir fotoğraf değil, yalnız uzantısı .jpg olan bir metin dosyası.',
  );
  console.log(`Arayüz testi verisi hazır (tur ${runId}).`);
}

async function cleanup() {
  const users = await prisma.user.findMany({
    where: { email: { startsWith: EMAIL_PREFIX } },
    select: { id: true },
  });
  const userIds = users.map((u) => u.id);
  const listings = await prisma.listing.findMany({
    where: { ownerId: { in: userIds } },
    select: { id: true },
  });
  const listingIds = listings.map((l) => l.id);

  // Kendiliğinden silinmeyen bağlar önce (konuşma/şikâyet sonra dolacak; şimdiden temizlenir)
  await prisma.message.deleteMany({ where: { senderId: { in: userIds } } });
  await prisma.conversation.deleteMany({
    where: {
      OR: [
        { listingId: { in: listingIds } },
        { buyerId: { in: userIds } },
        { sellerId: { in: userIds } },
      ],
    },
  });
  await prisma.report.deleteMany({
    where: {
      OR: [{ listingId: { in: listingIds } }, { reporterId: { in: userIds } }],
    },
  });
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { actorId: { in: userIds } },
        { targetId: { in: [...listingIds, ...userIds] } },
      ],
    },
  });
  // Fotoğraf, bekleyen fotoğraf ve durum geçmişi kayıtları ilanla birlikte silinir (cascade); dosyaları ayrıca
  await prisma.listing.deleteMany({ where: { id: { in: listingIds } } });
  const storage = new PhotoStorage();
  for (const id of listingIds)
    await rm(path.join(storage.root, 'listings', id), {
      recursive: true,
      force: true,
    });
  // Oturum, hesap başvurusu ve bildirimler kullanıcıyla birlikte silinir (cascade)
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });

  const categories = await prisma.category.findMany({
    where: { parentId: null, name: { startsWith: CATEGORY_PREFIX } },
    select: { id: true },
  });
  const parentIds = categories.map((c) => c.id);
  await prisma.category.deleteMany({ where: { parentId: { in: parentIds } } });
  await prisma.category.deleteMany({ where: { id: { in: parentIds } } });

  if (userIds.length || parentIds.length) {
    console.log(
      `Arayüz testi verisi silindi: ${userIds.length} hesap, ${listingIds.length} ilan, ${parentIds.length} kategori (alt kategorileri ve özel alanlarıyla).`,
    );
  }
}

function assertLocalDatabase(url: string | undefined) {
  const host = url ? new URL(url).hostname : '';
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(
      `Arayüz testi verisi yalnız bu bilgisayardaki veritabanında kurulur (bulunan: "${host || 'yok'}").`,
    );
  }
}
