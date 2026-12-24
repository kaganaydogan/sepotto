import { z } from 'zod';
import { hasAtMostTwoDecimals } from '../locale-number.js';
import { canTransition, type ListingStatus } from '../listing-status.js';
import { CITY_NAMES, cityByName } from '../cities.js';
import { foldForSearch } from '../search-text.js';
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
/** Bir ilandaki fotoğrafın mutlak üst sınırı (ayarın en büyük değeri, karar #94) */
export const LISTING_PHOTOS_HARD_MAX = 30;
/** Fiyat en az 1 TL (karar #69: sepetli satışta "Ücretsiz" yok) */
export const LISTING_PRICE_MIN = 1;
export const LISTING_PRICE_MAX = 99_999_999;
/** Özel alanlar: metin en fazla 200 karakter, sayı 0 – 999.999.999 */
export const LISTING_TEXT_FIELD_MAX = 200;
export const LISTING_NUMBER_FIELD_MAX = 999_999_999;

/**
 * Para birimi. Karar #69'dan beri yeni ilan ve düzenleme yalnız Türk lirasıyla kaydedilir (karar #69): sepetin toplamı
 * tek birimde hesaplanır, kur çevrimi yoktur. `Currency` eski kayıtlar okunurken gösterim için durur.
 */
export const CURRENCIES = ['TRY', 'USD', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const LISTING_CURRENCY = 'TRY' satisfies Currency;

// ───────────────────────── Ürün bilgisi (karar #69) ─────────────────────────

/** Ürün durumu */
export const ITEM_CONDITIONS = ['NEW', 'USED'] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];
export const ITEM_CONDITION_LABELS: Record<ItemCondition, string> = { NEW: 'Sıfır', USED: 'İkinci el' };

/** Stok: satılabilir adet. 0 = tükendi (yalnız stok güncellemesiyle; onaya giden ilanda en az 1). */
export const STOCK_MAX = 999;

/** Marka: isteğe bağlı (kitap, el yapımı ürün gibi markasız şeyler var) */
export const BRAND_MIN = 2;
export const BRAND_MAX = 40;
/** Harf veya rakamla başlar; içinde boşluk ve & ' . + - olabilir ("Black & Decker", "Dr. Oetker", "B&O") */
const BRAND_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} &'.+-]*$/u;

/** Baştaki/sondaki boşluk atılır, aradaki birden fazla boşluk teke iner: "  Black   Decker " → "Black Decker" */
export const normalizeBrand = (brand: string) => brand.trim().replace(/\s+/g, ' ');
/**
 * Marka süzgecinin gruplama anahtarı: "APPLE", "Apple", " apple " aynı markadır. Aramadaki katlamayla aynı
 * (`foldForSearch`): yoksa Türkçe "I" yüzünden "NIKE" ("nıke") ile "Nike" ("nike") iki ayrı marka olurdu.
 * Veritabanında `brandKey` sütununda durur; adreste de bu yazılır (`/ilanlar?marka=nike`).
 */
export const brandKeyOf = (brand: string) => foldForSearch(normalizeBrand(brand));

const brandField = z.preprocess(
  // Boş yazı "marka yok" demektir
  (v) => (typeof v === 'string' ? normalizeBrand(v) || null : v),
  z
    .string({ error: 'Marka yazı olmalı' })
    .min(BRAND_MIN, `Marka en az ${BRAND_MIN} karakter olmalı`)
    .max(BRAND_MAX, `Marka en fazla ${BRAND_MAX} karakter olabilir`)
    .regex(BRAND_PATTERN, "Markada yalnız harf, rakam, boşluk ve & ' . + - kullanılabilir")
    .nullable(),
);

// ───────────────────────── Kargo, fatura, garanti (karar #81) ─────────────────────────

/**
 * Kargoyu kim öder: satıcı ("Ücretsiz kargo") ya da alıcı (ilanda yazan sabit ücret). Gerçek kargo entegrasyonu yoktur (karar #64);
 * ücret sipariş özetine eklenir. Yayındaki ilanda kargo değişirse fiyat gibi yeniden onaya gider: düşük fiyat + yüksek
 * kargo ile aldatma moderatörden kaçmasın.
 */
export const SHIPPING_PAYERS = ['SELLER', 'BUYER'] as const;
export type ShippingPayer = (typeof SHIPPING_PAYERS)[number];
export const SHIPPING_PAYER_LABELS: Record<ShippingPayer, string> = { SELLER: 'Ücretsiz kargo', BUYER: 'Alıcı öder' };
/** Alıcının ödediği kargo ücreti (TL). Veritabanında da aynı sınır var (migration'daki CHECK). */
export const SHIPPING_FEE_MIN = 1;
export const SHIPPING_FEE_MAX = 2_000;

/** Ücret yalnız alıcı öderken anlamlıdır: satıcı öderse yazılmış ücret atılır (form iki seçenek arasında gidip gelebilir). */
export const shippingFeeFor = (payer: ShippingPayer, fee: number | null): number | null => (payer === 'BUYER' ? fee : null);

/** Ürünün garantisi (isteğe bağlı; boşsa ilanda görünmez). Bitiş tarihi sorulmaz: satıcının formu kısa kalsın. */
export const WARRANTY_STATUSES = ['NONE', 'ACTIVE', 'EXPIRED'] as const;
export type WarrantyStatus = (typeof WARRANTY_STATUSES)[number];
export const WARRANTY_LABELS: Record<WarrantyStatus, string> = { NONE: 'Yok', ACTIVE: 'Devam ediyor', EXPIRED: 'Bitti' };
/** Fatura: var / yok; boş (`null`) = satıcı belirtmedi, ilanda görünmez */
export const invoiceLabel = (hasInvoice: boolean) => (hasInvoice ? 'Var' : 'Yok');

/** "Ücretsiz kargo" ya da "Kargo 120 TL (alıcı öder)" */
export function formatShipping(payer: ShippingPayer, fee: number | null): string {
  if (payer === 'SELLER') return SHIPPING_PAYER_LABELS.SELLER;
  return fee === null ? 'Kargo ücreti alıcıya ait' : `Kargo ${formatPrice(fee, 'TRY')} (alıcı öder)`;
}

const stockField = z
  .number({ error: 'Stok sayı olmalı' })
  .int('Stok tam sayı olmalı')
  .min(0, 'Stok eksi olamaz')
  .max(STOCK_MAX, `Stok en fazla ${STOCK_MAX} olabilir`);

/**
 * Sahibinin formda serbestçe kaydedebildiği durumlar (taslak gibi: eksik alan olabilir, fotoğraflar hemen değişir).
 * Bu durumlardaki ilan herkese kapalıdır. Pasif ilan da düzenlenebilir: kategorisi kapatıldıysa
 * düzeltip yeniden yayına gönderebilsin. Onay bekleyen ilan moderatör incelerken değiştirilemez (karar #38).
 * Yayındaki ilan ayrı akışla düzenlenir (`publishedEditSchema`, karar #6 ve #49).
 */
export const OWNER_EDITABLE_STATUSES: readonly ListingStatus[] = ['DRAFT', 'REJECTED', 'INACTIVE'];

/** İlan sahibinin "Düzenle" diyebileceği durumlar: serbest düzenleme + yayındaki ilan (yeniden onaya gider). */
export function canOwnerEdit(status: ListingStatus): boolean {
  return OWNER_EDITABLE_STATUSES.includes(status) || canTransition('EDIT_PUBLISHED', status);
}

export const listingIdSchema = z.uuid({ error: 'Geçersiz ilan' });
export const photoIdSchema = z.uuid({ error: 'Geçersiz fotoğraf' });
/**
 * Yayındaki ilanın düzenleme ekranı (sekme) açılınca üretilen kimlik. Bekleyen fotoğraflar
 * buna bağlıdır: iki sekmede aynı ilan düzenlenirse biri öbürünün fotoğrafını silemez.
 */
export const editSessionSchema = z.uuid({ error: 'Geçersiz düzenleme oturumu' });

/**
 * Bırakılmış düzenleme oturumu (karar #73): bu kadar saattir ekranından ses gelmeyen (yükleme ya da "buradayım" bildirimi yok)
 * oturumun bekleyen fotoğrafları silinir. Ürün kararı; açık ve çalışan ekran `EDIT_SESSION_KEEPALIVE_MINUTES`'ta bir bildirir,
 * bu yüzden ne kadar uzun açık kalırsa kalsın fotoğrafını kaybetmez. Silinirse ekran kullanıcıya söyler.
 */
export const STAGED_PHOTO_ABANDONED_HOURS = 24;
/** Açık düzenleme ekranının "buradayım" bildirim aralığı (dakika; sekme yeniden görünür olunca da bildirir) */
export const EDIT_SESSION_KEEPALIVE_MINUTES = 10;

/**
 * POST /my/listings/:id/edit-photos/:session/keepalive — açık düzenleme ekranının "buradayım" bildiriminin yanıtı (karar #73):
 * bu oturumun sunucuda HÂLÂ duran bekleyen fotoğrafları. Ekranda olup burada olmayan yeni fotoğraf, ekran uzun süre kapalı /
 * uykuda kaldığı için temizlenmiştir; ekran bunu kullanıcıya söyler ve fotoğrafı listeden çıkarır.
 */
export interface EditSessionStatus {
  photoIds: string[];
}

/** Özel alan değeri: metin, sayı veya evet/hayır. Boş değer `null`. Türün alana uygunluğu ayrıca kontrol edilir. */
const attributeValue = z.union([z.string().max(LISTING_TEXT_FIELD_MAX), z.number(), z.boolean(), z.null()], {
  error: 'Geçersiz değer',
});

/** İlanın içerik alanları: yalnız biçim kuralları, varsayılan yok */
const contentFields = {
  categoryId: z.uuid({ error: 'Geçersiz kategori' }).nullable(),
  title: z
    .string({ error: 'Başlık yazı olmalı' })
    .trim()
    .max(LISTING_TITLE_MAX, `Başlık en fazla ${LISTING_TITLE_MAX} karakter olabilir`),
  description: z
    .string({ error: 'Açıklama yazı olmalı' })
    .trim()
    .max(LISTING_DESCRIPTION_HARD_MAX, `Açıklama en fazla ${LISTING_DESCRIPTION_HARD_MAX} karakter olabilir`),
  price: z
    .number({ error: 'Fiyat sayı olmalı' })
    // Taslakta 0 kalabilir (karar #69 öncesinin "Ücretsiz" taslakları kaydedilebilsin); en az 1 TL onaya gönderirken aranır
    .min(0, 'Fiyat eksi olamaz')
    .max(LISTING_PRICE_MAX, 'Fiyat çok yüksek')
    .refine(hasAtMostTwoDecimals, 'Fiyatta en fazla iki ondalık hane olabilir')
    .nullable(),
  currency: z.literal(LISTING_CURRENCY, { error: 'Fiyat yalnız Türk lirası olarak girilir' }),
  condition: z.enum(ITEM_CONDITIONS, { error: 'Ürün durumunu seçin' }).nullable(),
  brand: brandField,
  city: z.enum(CITY_NAMES, { error: 'Listeden bir şehir seçin' }).nullable(),
  shippingPayer: z.enum(SHIPPING_PAYERS, { error: 'Kargoyu kimin ödeyeceğini seçin' }),
  /** Yalnız alıcı öderken saklanır (`shippingFeeFor`); onaya gönderirken alıcı öderse zorunlu */
  shippingFee: z
    .number({ error: 'Kargo ücreti sayı olmalı' })
    .min(SHIPPING_FEE_MIN, `Kargo ücreti en az ${SHIPPING_FEE_MIN} TL olmalı`)
    .max(SHIPPING_FEE_MAX, `Kargo ücreti en fazla ${SHIPPING_FEE_MAX.toLocaleString('tr-TR')} TL olabilir`)
    .refine(hasAtMostTwoDecimals, 'Kargo ücretinde en fazla iki ondalık hane olabilir')
    .nullable(),
  hasInvoice: z.boolean({ error: 'Fatura var ya da yok olmalı' }).nullable(),
  warranty: z.enum(WARRANTY_STATUSES, { error: 'Garanti durumunu listeden seçin' }).nullable(),
  attributes: z.record(z.string().max(60), attributeValue, { error: 'Özel alanlar geçersiz' }),
};

/** Yeni taslak: eksik alan serbest (varsayılanı yazılır); yazılanın biçimi doğru olmalı. */
export const listingDraftSchema = z.object({
  categoryId: contentFields.categoryId.default(null),
  title: contentFields.title.default(''),
  description: contentFields.description.default(''),
  price: contentFields.price.default(null),
  currency: contentFields.currency.default(LISTING_CURRENCY),
  condition: contentFields.condition.default(null),
  brand: contentFields.brand.default(null),
  city: contentFields.city.default(null),
  shippingPayer: contentFields.shippingPayer.default('SELLER'),
  shippingFee: contentFields.shippingFee.default(null),
  hasInvoice: contentFields.hasInvoice.default(null),
  warranty: contentFields.warranty.default(null),
  /** Taslakta da yazılır. Yayındaki ilanın stoğu formdan değil, ayrı uçtan değişir (`updateStockSchema`). */
  stock: stockField.default(1),
  attributes: contentFields.attributes.default({}),
});
export type ListingDraftData = z.output<typeof listingDraftSchema>;

/**
 * Var olan ilanın kaydı (karar #108): her alan isteğe bağlıdır ve varsayılanı YOKTUR. Gönderilmeyen alan kayıtlı hâliyle kalır
 * (sunucuda `completeContent`); boşaltmak için açıkça boş değer gönderilir.
 */
const contentPatchSchema = z.object(contentFields).partial();
export type ListingContentPatch = z.output<typeof contentPatchSchema>;

/**
 * POST /my/listings — yeni taslak. `createKey` formun açılışında üretilen tek seferlik anahtardır:
 * aynı anahtarla gelen ikinci istek yeni ilan açmaz, ilkini döndürür (çift tıklama, yeniden deneme).
 */
export const createListingSchema = listingDraftSchema.extend({
  createKey: z.uuid({ error: 'Geçersiz istek anahtarı' }),
});
export type CreateListingInput = z.input<typeof createListingSchema>;

/**
 * PATCH /my/listings/:id — taslak kaydı. Stok İSTEĞE BAĞLIDIR ve varsayılanı yoktur: gönderilmezse sunucu stoğa dokunmaz.
 * Form stoğu yalnız kullanıcı değiştirdiyse gönderir; açık formun kendiliğinden kaydı, bu arada İlanlarım'dan
 * (`PATCH /my/listings/:id/stock`) değiştirilmiş stoğu eski değerle ezmesin (ör. "tükendi" yapılan ilan geri satışa çıkmasın).
 *
 * `contentVersion` ZORUNLU (iyimser eşzamanlılık denetimi, karar #73): formun bildiği içerik sürümü (`MyListing.contentVersion`).
 * Sürümsüz kayıt kabul edilmez: ilan bu arada başka sekmede / cihazda kaydedildiyse hiçbir alan
 * yazılmaz, 409 `LISTING_CHANGED`. Sürüm yalnız içerik yazımında artar; fotoğraf ekleme/kaldırma/sıralama ve stok değişikliği
 * artırmaz. Bu yüzden fotoğraf işleminin yanıtı eski bir forma "güncel" sürüm veremez, fotoğraf işlemi de açık formun kaydını düşürmez.
 */
export const updateListingSchema = contentPatchSchema.extend({
  stock: stockField.optional(),
  contentVersion: z.int({ error: 'İçerik sürümü gerekli' }).min(0, 'Geçersiz içerik sürümü'),
});
export type UpdateListingInput = z.input<typeof updateListingSchema>;
export type UpdateListingData = z.output<typeof updateListingSchema>;

/**
 * PUT /my/listings/:id/photos/order — fotoğrafların yeni sırası. İlk sıradaki fotoğraf KAPAKTIR (karar #39):
 * kapak ayrıca seçilmez, "Kapak yap" fotoğrafı başa taşır.
 */
export const reorderPhotosSchema = z.object({
  order: z.array(photoIdSchema).min(1, 'Sıra boş olamaz').max(50),
});
export type ReorderPhotosInput = z.infer<typeof reorderPhotosSchema>;

// ───────────────────────── Yayındaki ilanı düzenleme ─────────────────────────

/**
 * POST /my/listings/:id/edit — yayındaki ilanın yeni hâli TEK İSTEKTE kaydedilir ve ilan yeniden onaya gider
 * (karar #6, #49). Kaydedilene kadar yayındaki ilan hiç değişmez; vazgeçen kullanıcı ilanı olduğu gibi bırakır.
 * - `version`: formun açıldığı andaki "son değişiklik" zamanı. İlan bu arada değiştiyse 409 (eski hâlin üstüne yazılmaz).
 * - `photoOrder`: ilanın son fotoğrafları, sırayla (ilk = kapak). Mevcut fotoğraflardan listede olmayan kaldırılır;
 *   düzenlemede yüklenen bekleyen fotoğraflar (`/edit-photos`) listedeyse ilana eklenir.
 * - Stok burada YOK: stok içerik değildir, değişince ilan yeniden onaya düşmez (`updateStockSchema`, karar #69).
 */
export const publishedEditSchema = contentPatchSchema.extend({
  version: z.iso.datetime({ error: 'Geçersiz sürüm' }),
  photoOrder: z.array(photoIdSchema).min(1, 'En az bir fotoğraf ekleyin').max(50),
  /** Düzenleme ekranının oturumu: yalnız bu oturumda yüklenen bekleyen fotoğraflar ilana girer (`editSessionSchema`) */
  editSession: editSessionSchema,
});
export type PublishedEditInput = z.input<typeof publishedEditSchema>;
export type PublishedEditData = z.output<typeof publishedEditSchema>;

/**
 * PATCH /my/listings/:id/stock — satılabilir adet (karar #69). Stok içerik değildir: yayındaki ilan yeniden
 * onaya düşmez, ilanın sürümü (moderatörün ve açık düzenleme formunun baktığı "son değişiklik") değişmez.
 * 0 = tükendi: ilan arama ve ana sayfada çıkmaz, ilan sayfasında "Tükendi" yazar.
 */
export const updateStockSchema = z.strictObject({ stock: stockField });
export type UpdateStockInput = z.infer<typeof updateStockSchema>;

/** Yayındaki ilanın düzenlemesinde neyin değiştiği: moderatör inceleme ekranında ve durum geçmişinde görür. */
export const LISTING_CHANGES = [
  'category',
  'title',
  'description',
  'price',
  'condition',
  'brand',
  'city',
  'shipping',
  'invoice',
  'warranty',
  'attributes',
  'cover',
  'photos',
] as const;
export type ListingChange = (typeof LISTING_CHANGES)[number];
export const LISTING_CHANGE_LABELS: Record<ListingChange, string> = {
  category: 'Kategori',
  title: 'Başlık',
  description: 'Açıklama',
  price: 'Fiyat',
  condition: 'Ürün durumu',
  brand: 'Marka',
  city: 'Şehir',
  shipping: 'Kargo',
  invoice: 'Fatura',
  warranty: 'Garanti',
  attributes: 'Özellikler',
  cover: 'Kapak fotoğrafı',
  photos: 'Fotoğraflar',
};

/** Karşılaştırılan içerik: yayındaki hâl veya formdaki yeni hâl. `photoIds` sıralıdır (ilk = kapak). */
export interface ListingContent {
  categoryId: string | null;
  title: string;
  description: string;
  price: number | null;
  currency: string;
  condition: ItemCondition | null;
  brand: string | null;
  city: string | null;
  shippingPayer: ShippingPayer;
  /** Satıcı öderken `null` (`shippingFeeFor` ile sadeleşmiş olmalı) */
  shippingFee: number | null;
  hasInvoice: boolean | null;
  warranty: WarrantyStatus | null;
  attributes: Record<string, unknown>;
  photoIds: readonly string[];
}

/**
 * Yayındaki ilanın düzenlemesinde neler değişti? Sunucu bunu durum geçmişine yazar (moderatör görür); form aynı
 * fonksiyonla onay penceresinde gösterir. Boş dizi = değişiklik yok (ilan yayından çekilmez).
 * `fieldKeys`: seçili kategorinin AKTİF özel alanları. Yönetici bir alanı pasife aldıysa kayıtlı ilandaki eski
 * değeri karşılaştırmaya girmez; yoksa kullanıcı hiçbir şeye dokunmadan "Özellikler değişti" görürdü.
 */
export function listingChanges(
  before: ListingContent,
  after: ListingContent,
  fieldKeys: readonly string[],
): ListingChange[] {
  const changes: ListingChange[] = [];
  const money = (n: number | null) => (n === null ? null : n.toFixed(2));
  if (before.categoryId !== after.categoryId) changes.push('category');
  if (before.title.trim() !== after.title.trim()) changes.push('title');
  if (before.description.trim() !== after.description.trim()) changes.push('description');
  if (money(before.price) !== money(after.price) || before.currency !== after.currency) changes.push('price');
  if (before.condition !== after.condition) changes.push('condition');
  // Marka yazımı ("apple" → "Apple") da değişikliktir: ilanda görünen yazı değişir
  if ((before.brand ?? '') !== (after.brand ?? '')) changes.push('brand');
  if (before.city !== after.city) changes.push('city');
  if (before.shippingPayer !== after.shippingPayer || money(before.shippingFee) !== money(after.shippingFee)) changes.push('shipping');
  if (before.hasInvoice !== after.hasInvoice) changes.push('invoice');
  if (before.warranty !== after.warranty) changes.push('warranty');
  const active = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([k]) => fieldKeys.includes(k)));
  if (stableAttributes(active(before.attributes)) !== stableAttributes(active(after.attributes))) changes.push('attributes');

  const [was, now] = [before.photoIds, after.photoIds];
  if (was[0] !== now[0]) changes.push('cover');
  // Kapak dışındaki fotoğraflar: eklenen/kaldırılan var mı ya da sıraları değişti mi?
  const sameSet = was.length === now.length && was.every((p) => now.includes(p));
  const rest = (ids: readonly string[]) => ids.filter((p) => p !== now[0]).join(',');
  if (!sameSet || rest(was) !== rest(now)) changes.push('photos');
  return changes;
}

/**
 * Değişikliklerin okunur özeti: fiyat değiştiyse eski ve yeni değeriyle ("Fiyat (18.000 TL → 17.500 TL)"),
 * diğerleri adıyla. Durum geçmişine bu yazılır (moderatör görür); form onay penceresinde aynısını gösterir.
 */
export function describeListingChanges(
  before: ListingContent,
  after: ListingContent,
  fieldKeys: readonly string[],
): string[] {
  return listingChanges(before, after, fieldKeys).map((c) => {
    if (c === 'price')
      return `Fiyat (${formatPrice(before.price, before.currency as Currency)} → ${formatPrice(after.price, after.currency as Currency)})`;
    // Kargo da para: moderatör eski ve yeni tutarı görsün (düşük fiyat + yüksek kargo)
    if (c === 'shipping')
      return `Kargo (${formatShipping(before.shippingPayer, before.shippingFee)} → ${formatShipping(after.shippingPayer, after.shippingFee)})`;
    return LISTING_CHANGE_LABELS[c];
  });
}

/** Boş değerler atılır, anahtar sırası önemsizdir: {b:1,a:2,c:null} ile {a:2,b:1} aynı. */
function stableAttributes(o: Record<string, unknown>): string {
  return JSON.stringify(
    Object.keys(o)
      .filter((k) => !isEmpty(o[k]))
      .sort()
      .map((k) => [k, o[k]]),
  );
}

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
  /**
   * Kayıtlı ilanın para birimi (veritabanından gönderimde). Karar #69'dan beri yalnız TRY yazılır; karar #69 öncesinde dövizle kaydedilmiş taslak
   * yeniden yazılmadan onaya giderse fiyat TL olarak yeniden istenir (karar #69). Formdan gelen içerikte verilmez (form hep TL'dir).
   */
  currency?: string;
  condition: string | null;
  city: string | null;
  shippingPayer: ShippingPayer;
  shippingFee: number | null;
  /** Yayındaki ilanın düzenlemesinde verilmez: stok ayrı uçtan değişir ve yeniden onaya bağlı değildir */
  stock?: number;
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

  if (l.price === null) errors.price = ['Fiyat girin'];
  // Karar #69 öncesinin dövizli taslağı: tutar TL değildir, olduğu gibi onaya gidemez
  else if (l.currency !== undefined && l.currency !== 'TRY') errors.price = ['Fiyatı TL olarak yeniden girin'];
  // Eski "Ücretsiz" (0) ilan yeniden onaya giderken fiyat istenir (karar #69)
  else if (l.price < LISTING_PRICE_MIN) errors.price = [`Fiyat en az ${LISTING_PRICE_MIN} TL olmalı`];

  if (!l.condition) errors.condition = ['Ürün durumunu seçin'];
  if (!l.city) errors.city = ['Şehir seçin'];
  // Kayıtlı değer de 81 il listesinden olmalı (form ve şema zaten listeden yazar; eski ya da elle bozulmuş kayıt geçmesin)
  else if (!cityByName(l.city)) errors.city = ['Şehri listeden seçin'];
  if (l.shippingPayer === 'BUYER' && l.shippingFee === null) errors.shippingFee = ['Kargo ücretini girin'];
  if (l.stock !== undefined && l.stock < 1) errors.stock = ['Satışa çıkacak ilanda stok en az 1 olmalı'];

  // Fotoğraf sınırı yeni fotoğraf eklerken uygulanır (yükleme ucu). Sınır sonradan düşürülürse eski ilan, eski sınırla eklenmiş
  // fotoğraflarıyla yeniden gönderilebilir (karar #94); yalnız mutlak üst sınır aşılamaz.
  if (l.photoCount < 1) errors.photos = ['En az bir fotoğraf ekleyin'];
  else if (l.photoCount > LISTING_PHOTOS_HARD_MAX) errors.photos = [`En fazla ${LISTING_PHOTOS_HARD_MAX} fotoğraf olabilir`];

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
  condition: ItemCondition | null;
  brand: string | null;
  city: string | null;
  shippingPayer: ShippingPayer;
  shippingFee: number | null;
  hasInvoice: boolean | null;
  warranty: WarrantyStatus | null;
  stock: number;
  attributes: Record<string, AttributeValue>;
  /** Sıralı; ilk eleman 1. fotoğraf ve aynı zamanda kapaktır (`isCover`). */
  photos: ListingPhotoView[];
  createdAt: string;
  /** Son değişiklik (içerik, fotoğraf, durum). Yayındaki ilanın düzenlemesi ve moderatör kararı bunu sürüm olarak kullanır. */
  updatedAt: string;
  /** İçeriğin sürümü: yalnız içerik yazımında artar (taslak kaydı bunu gönderir; `updateListingSchema`) */
  contentVersion: number;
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
