import { z } from 'zod';

/**
 * Yönetim › Kategoriler. Kurallar: karar tablosu #30–35.
 * Yapı iki seviyedir: ana kategori → alt kategori. İlan ve özel alanlar alt kategoriye bağlanır.
 */

export const CATEGORY_NAME_MIN = 2;
export const CATEGORY_NAME_MAX = 50;
export const FIELD_LABEL_MIN = 2;
export const FIELD_LABEL_MAX = 40;
export const FIELD_OPTION_MAX = 50;
export const FIELD_OPTIONS_MIN_COUNT = 2;
export const FIELD_OPTIONS_MAX_COUNT = 30;
/** Bir alt kategoride en fazla bu kadar özel alan (pasifler dahil). */
export const CATEGORY_FIELDS_MAX = 20;

export const FIELD_TYPES = ['TEXT', 'NUMBER', 'SELECT', 'BOOLEAN'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  TEXT: 'Metin',
  NUMBER: 'Sayı',
  SELECT: 'Seçenek listesi',
  BOOLEAN: 'Evet / Hayır',
};

/** İlan verirken alanın nasıl görüneceği (yönetim ekranında açıklama olarak). */
export const FIELD_TYPE_HINTS: Record<FieldType, string> = {
  TEXT: 'Kısa yazı. Ör. Marka',
  NUMBER: 'Yalnız sayı. Ör. Kilometre, Model yılı',
  SELECT: 'Listeden tek seçim. Ör. Yakıt: Benzin, Dizel',
  BOOLEAN: 'Evet veya hayır. Ör. Eşyalı',
};

/** Ad ve seçeneklerde izin verilen karakterler: harf veya rakamla başlar; harf, rakam, boşluk ve . , ' ’ ( ) / & + - */
const TEXT_PATTERN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'’()/&+-]*$/u;
const TEXT_PATTERN_MESSAGE = "yalnız harf, rakam, boşluk ve . , ' ( ) / & + - içerebilir";

/** Baştaki/sondaki boşluk atılır, aradaki çoklu boşluk teke iner: "  Beyaz   Eşya " → "Beyaz Eşya" */
const normalized = (requiredMessage: string) =>
  z
    .string({ error: requiredMessage })
    .transform((s) => s.trim().replace(/\s+/g, ' '))
    .pipe(z.string().min(1, requiredMessage));

const categoryName = normalized('Kategori adı zorunlu').pipe(
  z
    .string()
    .min(CATEGORY_NAME_MIN, `Kategori adı en az ${CATEGORY_NAME_MIN} karakter olmalı`)
    .max(CATEGORY_NAME_MAX, `Kategori adı en fazla ${CATEGORY_NAME_MAX} karakter olabilir`)
    .regex(TEXT_PATTERN, `Kategori adı ${TEXT_PATTERN_MESSAGE}`),
);

const fieldLabel = normalized('Alan adı zorunlu').pipe(
  z
    .string()
    .min(FIELD_LABEL_MIN, `Alan adı en az ${FIELD_LABEL_MIN} karakter olmalı`)
    .max(FIELD_LABEL_MAX, `Alan adı en fazla ${FIELD_LABEL_MAX} karakter olabilir`)
    .regex(TEXT_PATTERN, `Alan adı ${TEXT_PATTERN_MESSAGE}`),
);

const fieldOption = normalized('Boş seçenek olamaz').pipe(
  z
    .string()
    .max(FIELD_OPTION_MAX, `Her seçenek en fazla ${FIELD_OPTION_MAX} karakter olabilir`)
    .regex(TEXT_PATTERN, `Seçenekler ${TEXT_PATTERN_MESSAGE}`),
);

/** Karşılaştırma anahtarı: "Beyaz Eşya" ile "beyaz eşya" aynı addır (Türkçe küçük harf kuralıyla). */
export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');

/** Seçenek listesi: 2–30 seçenek, aynı seçenek iki kez olamaz. */
const optionList = z
  .array(fieldOption, { error: 'Seçenekler liste olmalı' })
  .max(FIELD_OPTIONS_MAX_COUNT, `En fazla ${FIELD_OPTIONS_MAX_COUNT} seçenek olabilir`)
  .superRefine((options, ctx) => {
    const seen = new Set<string>();
    for (const o of options) {
      const key = nameKey(o);
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', message: `"${o}" seçeneği birden fazla kez yazılmış` });
        return;
      }
      seen.add(key);
    }
  });

export const categoryIdSchema = z.uuid({ error: 'Geçersiz kategori' });
export const fieldIdSchema = z.uuid({ error: 'Geçersiz alan' });

/** POST /admin/categories — parentId yoksa ana kategori, varsa o ana kategorinin alt kategorisi. */
export const createCategorySchema = z.object({
  name: categoryName,
  parentId: categoryIdSchema.nullish(),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

/** PATCH /admin/categories/:id — yeniden adlandır */
export const renameCategorySchema = z.object({ name: categoryName });
export type RenameCategoryInput = z.infer<typeof renameCategorySchema>;

/**
 * Karar #94 · PATCH /admin/categories/:id/installments — taksit sınırı: 0 (taksit yok) – 12; null = sınır yok (ana kategorininki ya da
 * genel sınır 12 geçerli). Geçerli sınır alt ve ana kategorinin düşük olanıdır (`effectiveMaxInstallments`).
 */
export const categoryInstallmentsSchema = z.strictObject({
  maxInstallments: z
    .number({ error: 'Taksit sayısı girin' })
    .int('Taksit sayısı tam sayı olmalı')
    .min(0, 'Taksit sayısı en az 0 olabilir')
    .max(12, 'Taksit sayısı en fazla 12 olabilir')
    .nullable(),
});
export type CategoryInstallmentsInput = z.infer<typeof categoryInstallmentsSchema>;

/** BDDK'nın bireysel kredi kartı taksit sınırları: kategori ekranında hazır seçenek */
export const BDDK_INSTALLMENT_PRESETS: { label: string; value: number }[] = [
  { label: 'Cep telefonu', value: 0 },
  { label: 'Elektronik eşya', value: 4 },
  { label: 'Tablet', value: 6 },
  { label: 'Mobilya, elektrikli eşya', value: 9 },
];

/** POST /admin/categories/:id/move — alt kategoriyi başka bir ana kategoriye bağla */
export const moveCategorySchema = z.object({ parentId: categoryIdSchema });
export type MoveCategoryInput = z.infer<typeof moveCategorySchema>;

/** POST .../reorder — kardeşler arasında bir sıra yukarı veya aşağı */
export const reorderSchema = z.object({
  direction: z.enum(['up', 'down'], { error: 'Yön "up" veya "down" olmalı' }),
});
export type ReorderInput = z.infer<typeof reorderSchema>;

/** Seçenek listesi türünde en az 2 seçenek şart; diğer türlerde seçenek yok sayılır (boş liste saklanır). */
function withOptionRule<T extends { type: FieldType; options: string[] }>(d: T, ctx: z.RefinementCtx) {
  if (d.type === 'SELECT' && d.options.length < FIELD_OPTIONS_MIN_COUNT) {
    ctx.addIssue({
      code: 'custom',
      path: ['options'],
      message: `Seçenek listesinde en az ${FIELD_OPTIONS_MIN_COUNT} seçenek olmalı`,
    });
  }
}

/** POST /admin/categories/:id/fields — yeni özel alan. Sistem anahtarı sunucuda alan adından üretilir. */
export const createFieldSchema = z
  .object({
    label: fieldLabel,
    type: z.enum(FIELD_TYPES, { error: 'Alan türünü seçin' }),
    required: z.boolean({ error: 'Zorunluluk evet/hayır olmalı' }).default(false),
    options: optionList.default([]),
  })
  .superRefine(withOptionRule)
  .transform((d) => ({ ...d, options: d.type === 'SELECT' ? d.options : [] }));
export type CreateFieldInput = z.input<typeof createFieldSchema>;
export type CreateFieldData = z.output<typeof createFieldSchema>;

/**
 * PATCH /admin/categories/:id/fields/:fieldId — alan adı, zorunluluk, seçenekler.
 * TÜR bilerek yok: oluşturulduktan sonra değişmez (karar #33). Seçenek kuralı sunucuda alanın
 * kayıtlı türüne göre kontrol edilir.
 */
export const updateFieldSchema = z.object({
  label: fieldLabel,
  required: z.boolean({ error: 'Zorunluluk evet/hayır olmalı' }),
  options: optionList.default([]),
});
export type UpdateFieldInput = z.input<typeof updateFieldSchema>;
export type UpdateFieldData = z.output<typeof updateFieldSchema>;

// ───────────── Yanıt tipleri ─────────────

export interface AdminCategoryField {
  id: string;
  /** İlanda değerin saklandığı ad (ör. "kilometre"); alan adından üretilir, değişmez */
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
  sortOrder: number;
  isActive: boolean;
}

/** Yönetim listesindeki kategori satırı. */
export interface AdminCategoryNode {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  /** Bu kategoriye bağlı ilan sayısı (ana kategoride alt kategorilerinkinin toplamı) */
  listingCount: number;
  /**
   * Bunlardan yayındakiler (karar #69). Kategori pasife alınınca bu ilanlar herkese kapanır, aktifleşince geri gelir;
   * pasife alma penceresi sayıyı gösterir.
   */
  publishedCount: number;
  /** Aktif özel alan sayısı (yalnız alt kategoride anlamlı) */
  activeFieldCount: number;
  /** Aktif özel alanların adları, sırayla (listede "Kilometre · Model yılı" diye gösterilir) */
  fieldLabels: string[];
  /** Ana kategoride alt kategoriler (sıralı); alt kategoride boş */
  children: AdminCategoryNode[];
  /** Karar #81, #94 · kategorinin taksit sınırı (BDDK); null = sınır girilmemiş (ana kategorininki ya da genel sınır) */
  maxInstallments: number | null;
}

/** GET /admin/categories — bütün ağaç (pasifler dahil), sıralı. */
export interface AdminCategoryTree {
  items: AdminCategoryNode[];
}

/** GET /admin/categories/:id — ana kategoride `children` alt kategorileri, alt kategoride `fields` alanları içerir. */
export interface AdminCategoryDetail extends AdminCategoryNode {
  parent: { id: string; name: string; isActive: boolean; maxInstallments: number | null } | null;
  fields: AdminCategoryField[];
  createdAt: string;
  updatedAt: string;
}

/** İlan verirken seçilebilen alan (yalnız aktif olanlar). */
export interface CategoryFieldOption {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
}

/** GET /categories — ilan verirken seçilebilen aktif kategoriler (pasifler hiç gelmez). */
export interface CategoryOption {
  id: string;
  name: string;
  children: { id: string; name: string; fields: CategoryFieldOption[] }[];
}
