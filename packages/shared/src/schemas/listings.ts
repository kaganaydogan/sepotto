import { z } from 'zod';
import type { ListingStatus } from '../listing-status.js';
import type { CategoryFieldOption } from './categories.js';

/*
 * İlan Ver — ilan formunun kuralları. Web formu ve sunucu AYNI kuralları kullanır.
 *
 * İki aşama var (karar #37):
 *   - Taslak kaydet: eksik form kaydedilebilir; yalnız yazılanların biçimi doğrulanır (`listingDraftSchema`).
 *   - Onaya gönder: bütün zorunlu alanlar tamam olmalı (`checkListingForSubmit`).
 * Fotoğraf adedi/boyutu ve açıklama üst sınırı koda gömülü DEĞİL: sistem ayarından gelir (`ListingLimits`).
 */

export const LISTING_TITLE_MIN = 5;
export const LISTING_TITLE_MAX = 100;
export const LISTING_DESCRIPTION_MIN = 20;
/** Açıklamanın mutlak üst sınırı. Asıl sınır sistem ayarıdır (`maxDescriptionLength`); ayar bunu aşamaz. */
export const LISTING_DESCRIPTION_HARD_MAX = 10_000;
export const LISTING_PRICE_MAX = 99_999_999;
/** Özel alanlar: metin en fazla 200 karakter, sayı 0 – 999.999.999 */
export const LISTING_TEXT_FIELD_MAX = 200;
export const LISTING_NUMBER_FIELD_MAX = 999_999_999;

export const CURRENCIES = ['TRY', 'USD', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_LABELS: Record<Currency, string> = {
  TRY: 'Türk lirası (₺)',
  USD: 'ABD doları ($)',
  EUR: 'Euro (€)',
};

/** Sahibinin düzenleyebildiği durumlar. Onay bekleyen ilan moderatör incelerken değiştirilemez. */
export const OWNER_EDITABLE_STATUSES: readonly ListingStatus[] = ['DRAFT', 'REJECTED'];

export const listingIdSchema = z.uuid({ error: 'Geçersiz ilan' });
export const photoIdSchema = z.uuid({ error: 'Geçersiz fotoğraf' });

/** En fazla iki ondalık hane (kuruş). 10.5 ve 10.55 geçerli, 10.555 değil. */
const hasAtMostTwoDecimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;

/** Özel alan değeri: metin, sayı veya evet/hayır. Boş değer `null`. Türün alana uygunluğu ayrıca kontrol edilir. */
const attributeValue = z.union([z.string().max(LISTING_TEXT_FIELD_MAX), z.number(), z.boolean(), z.null()], {
  error: 'Geçersiz değer',
});

/** PATCH /my/listings/:id — taslak kaydet. Eksik alan serbest; yazılanın biçimi doğru olmalı. */
export const listingDraftSchema = z.object({
  categoryId: z.uuid({ error: 'Geçersiz kategori' }).nullable().default(null),
  title: z
    .string({ error: 'Başlık yazı olmalı' })
    .trim()
    .max(LISTING_TITLE_MAX, `Başlık en fazla ${LISTING_TITLE_MAX} karakter olabilir`)
    .default(''),
  description: z
    .string({ error: 'Açıklama yazı olmalı' })
    .trim()
    .max(LISTING_DESCRIPTION_HARD_MAX, `Açıklama en fazla ${LISTING_DESCRIPTION_HARD_MAX} karakter olabilir`)
    .default(''),
  price: z
    .number({ error: 'Fiyat sayı olmalı' })
    .min(0, 'Fiyat eksi olamaz')
    .max(LISTING_PRICE_MAX, 'Fiyat çok yüksek')
    .refine(hasAtMostTwoDecimals, 'Fiyatta en fazla iki ondalık hane olabilir')
    .nullable()
    .default(null),
  currency: z.enum(CURRENCIES, { error: 'Para birimini seçin' }).default('TRY'),
  attributes: z.record(z.string().max(60), attributeValue, { error: 'Özel alanlar geçersiz' }).default({}),
});
export type ListingDraftInput = z.input<typeof listingDraftSchema>;
export type ListingDraftData = z.output<typeof listingDraftSchema>;

/**
 * POST /my/listings — yeni taslak. `createKey` formun açılışında üretilen tek seferlik anahtardır:
 * aynı anahtarla gelen ikinci istek yeni ilan açmaz, ilkini döndürür (çift tıklama, yeniden deneme).
 */
export const createListingSchema = listingDraftSchema.extend({
  createKey: z.uuid({ error: 'Geçersiz istek anahtarı' }),
});
export type CreateListingInput = z.input<typeof createListingSchema>;

/**
 * PUT /my/listings/:id/photos/order — fotoğrafların yeni sırası. İlk sıradaki fotoğraf KAPAKTIR (karar #39):
 * kapak ayrıca seçilmez, "Kapak yap" fotoğrafı başa taşır.
 */
export const reorderPhotosSchema = z.object({
  order: z.array(photoIdSchema).min(1, 'Sıra boş olamaz').max(50),
});
export type ReorderPhotosInput = z.infer<typeof reorderPhotosSchema>;

// ───────────────────────── Özel alanlar ve onaya gönderme ─────────────────────────

export type AttributeValue = string | number | boolean;
export type FieldErrors = Record<string, string[]>;

const isEmpty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/**
 * Özel alan değerlerini alt kategorinin AKTİF alanlarına göre denetler (karar #33).
 * - Kategoride olmayan anahtarlar atılır (ör. önce başka kategori seçilmişse onun değerleri).
 * - Tür kontrolü: Sayı → sayı, Seçenek → listedekilerden biri, Evet/Hayır → true/false, Metin → yazı.
 * - `requireAll`: onaya gönderirken zorunlu alanlar boş olamaz; taslakta olabilir.
 * Hatalar `attributes.<anahtar>` adıyla döner (form alanın altına yazar).
 */
export function checkAttributes(
  fields: readonly CategoryFieldOption[],
  input: Record<string, unknown>,
  { requireAll }: { requireAll: boolean },
): { values: Record<string, AttributeValue>; errors: FieldErrors } {
  const values: Record<string, AttributeValue> = {};
  const errors: FieldErrors = {};
  const fail = (key: string, message: string) => (errors[`attributes.${key}`] = [message]);

  for (const f of fields) {
    const raw = input[f.key];
    if (isEmpty(raw)) {
      if (requireAll && f.required) fail(f.key, `${f.label} zorunlu`);
      continue;
    }
    switch (f.type) {
      case 'TEXT':
        if (typeof raw !== 'string') fail(f.key, `${f.label} yazı olmalı`);
        else if (raw.trim().length > LISTING_TEXT_FIELD_MAX)
          fail(f.key, `${f.label} en fazla ${LISTING_TEXT_FIELD_MAX} karakter olabilir`);
        else values[f.key] = raw.trim();
        break;
      case 'NUMBER':
        if (typeof raw !== 'number' || !Number.isFinite(raw)) fail(f.key, `${f.label} sayı olmalı`);
        else if (raw < 0 || raw > LISTING_NUMBER_FIELD_MAX) fail(f.key, `${f.label} 0 ile 999.999.999 arasında olmalı`);
        else if (!hasAtMostTwoDecimals(raw)) fail(f.key, `${f.label} en fazla iki ondalık hane içerebilir`);
        else values[f.key] = raw;
        break;
      case 'SELECT':
        if (typeof raw !== 'string' || !f.options.includes(raw)) fail(f.key, `${f.label} için listeden bir seçenek seçin`);
        else values[f.key] = raw;
        break;
      case 'BOOLEAN':
        if (typeof raw !== 'boolean') fail(f.key, `${f.label} evet veya hayır olmalı`);
        else values[f.key] = raw;
        break;
    }
  }
  return { values, errors };
}

/** Onaya gönderilecek ilanın içeriği (formdaki veya veritabanındaki hâli). */
export interface ListingForSubmit {
  categoryId: string | null;
  title: string;
  description: string;
  price: number | null;
  attributes: Record<string, unknown>;
  photoCount: number;
}

/**
 * Onaya göndermeden önceki tam kontrol. Boş nesne dönerse ilan gönderilebilir.
 * `fields`: seçili alt kategorinin aktif alanları; kategori seçilemez durumdaysa (pasif, silinmiş) `null`.
 */
export function checkListingForSubmit(
  l: ListingForSubmit,
  fields: readonly CategoryFieldOption[] | null,
  limits: Pick<ListingLimits, 'maxDescriptionLength' | 'maxPhotos'>,
): FieldErrors {
  const errors: FieldErrors = {};
  if (!l.categoryId) errors.categoryId = ['Kategori seçin'];
  else if (!fields) errors.categoryId = ['Seçilen kategori artık kullanılmıyor, başka bir kategori seçin'];

  const title = l.title.trim();
  if (title.length < LISTING_TITLE_MIN) errors.title = [`Başlık en az ${LISTING_TITLE_MIN} karakter olmalı`];

  const description = l.description.trim();
  if (description.length < LISTING_DESCRIPTION_MIN)
    errors.description = [`Açıklama en az ${LISTING_DESCRIPTION_MIN} karakter olmalı`];
  else if (description.length > limits.maxDescriptionLength)
    errors.description = [`Açıklama en fazla ${limits.maxDescriptionLength} karakter olabilir`];

  if (l.price === null) errors.price = ['Fiyat girin (ücretsiz ise 0 yazın)'];

  if (l.photoCount < 1) errors.photos = ['En az bir fotoğraf ekleyin'];
  else if (l.photoCount > limits.maxPhotos) errors.photos = [`En fazla ${limits.maxPhotos} fotoğraf eklenebilir`];

  if (fields) Object.assign(errors, checkAttributes(fields, l.attributes, { requireAll: true }).errors);
  return errors;
}

// ───────────────────────── Yanıt tipleri ─────────────────────────

/** Sistem ayarlarından gelen sınırlar (karar #14; sonra yönetici ekrandan değiştirir). */
export interface ListingLimits {
  maxPhotos: number;
  maxPhotoSizeMb: number;
  /** ör. ["image/jpeg", "image/png", "image/webp"] */
  allowedPhotoTypes: string[];
  maxDescriptionLength: number;
}

export interface ListingPhotoView {
  id: string;
  /** Büyük boy (en fazla 1600 px) */
  url: string;
  /** Küçük boy (en fazla 480 px) */
  thumbUrl: string;
  width: number;
  height: number;
  isCover: boolean;
}

/** GET /my/listings/:id — sahibinin gördüğü ilan (taslak dahil). */
export interface MyListing {
  id: string;
  number: number;
  status: ListingStatus;
  /** Son ret/kaldırma gerekçesi */
  statusReason: string | null;
  category: { id: string; name: string; parentId: string | null; parentName: string | null } | null;
  title: string;
  description: string;
  price: number | null;
  currency: Currency;
  attributes: Record<string, AttributeValue>;
  /** Sıralı; ilk eleman 1. fotoğraf ve aynı zamanda kapaktır (`isCover`). */
  photos: ListingPhotoView[];
  createdAt: string;
  updatedAt: string;
}

/** Fiyattaki para birimi kısaltması (Türkiye'deki ilan sitelerindeki alışkanlık: "12.500 TL"). */
export const CURRENCY_SHORT: Record<Currency, string> = { TRY: 'TL', USD: '$', EUR: '€' };

/** Fiyat gösterimi: 0 → "Ücretsiz", diğerleri "12.500 TL", "1.250,50 €" gibi (kuruş varsa iki hane). */
export function formatPrice(price: number | null, currency: Currency): string {
  if (price === null) return 'Fiyat belirtilmedi';
  if (price === 0) return 'Ücretsiz';
  const amount = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(price);
  return `${amount} ${CURRENCY_SHORT[currency]}`;
}
