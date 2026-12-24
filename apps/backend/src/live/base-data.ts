import type { FieldType, Prisma } from '../generated/prisma/client.js';

/**
 * Her kurulumun başlangıç verisi: kategori ağacı ve sistem ayarları. Geliştirme (`prisma/seed.ts`) ve canlı ilk kurulum
 * (`setup-live.ts`) aynı veriyi kurar. Hesap içermez.
 */
type FieldSeed = { key: string; label: string; type: FieldType; required?: boolean; options?: string[] };

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

/**
 * Pazaryeri kategori ağacı (karar #69). Ürün durumu (Sıfır / İkinci el), marka, şehir ve stok her ilanda ortak
 * alandır: kategoriye özel alan olarak tanımlanmaz. Vasıta ve Emlak sepetli satışa uymadığı için yoktur (karar #64);
 * eski kurulumlarda pasife alınmış olarak durur (silinmez, karar #32).
 */
const CATEGORIES: { name: string; children: { name: string; maxInstallments?: number; fields?: FieldSeed[] }[] }[] = [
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

const SETTINGS: Record<string, Prisma.InputJsonValue> = {
  maxPhotos: 8,
  maxPhotoSizeMb: 5,
  allowedPhotoTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxDescriptionLength: 3000,
  listingDurationDays: 0, // 0 = süresiz
};

/** Boş veritabanına kategorileri, eksik ayarları yazar. Var olan kategoriye ve ayara dokunmaz. */
export async function installBaseData(db: Pick<Prisma.TransactionClient, 'category' | 'systemSetting'>): Promise<void> {
  if ((await db.category.count()) === 0) {
    for (const [i, c] of CATEGORIES.entries()) {
      const parent = await db.category.create({ data: { name: c.name, sortOrder: i } });
      for (const [j, child] of c.children.entries()) {
        await db.category.create({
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
  for (const [key, value] of Object.entries(SETTINGS)) {
    await db.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });
  }
}
