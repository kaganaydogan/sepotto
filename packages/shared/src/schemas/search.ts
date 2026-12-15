import { z } from 'zod';
import type { Paginated } from '../api.js';
import {
  BRAND_MAX,
  ITEM_CONDITIONS,
  LISTING_PRICE_MAX,
  brandKeyOf,
  type Currency,
  type ItemCondition,
} from './listings.js';
import { parseLocaleNumber } from '../locale-number.js';
import type { RatingSummary } from './reviews.js';

/*
 * İlan Ara (karar #52), ürün bilgisi süzgeçleriyle (karar #69). Listelerde yalnız Yayında, sahibi aktif, kategorisi
 * açık ve stoğu olan ilan çıkar; bu kural sunucudadır. Arama sayfası süzgeçleri adreste Türkçe adlarla tutar
 * (`/ilanlar?q=&kategori=&min=&max=&durum=&sehir=&marka=&tarih=&sirala=&sayfa=`) ve API'ye buradaki adlarla gönderir.
 */

export const SEARCH_PAGE_SIZE = 24;
/** En derin sayfa (çok derin sayfa veritabanını yorar): 1000 × 24 = 24.000 sonuç gezilebilir. Sunucu da arayüz de buna uyar. */
export const SEARCH_PAGE_MAX = 1000;

/**
 * Sonraki sayfa numarası, yoksa undefined: sonuçlar bittiyse ya da sonraki sayfa ortak sınırın (`SEARCH_PAGE_MAX`) ötesindeyse.
 * Sınırın ötesine istek atılmaz (sunucu 400 verirdi): 24.000 sonuçta 1000. sayfa son sayfadır, 24.001'de de öyle.
 */
export function nextSearchPage(last: { page: number; pageSize: number; total: number }): number | undefined {
  const next = last.page + 1;
  return last.page * last.pageSize < last.total && next <= SEARCH_PAGE_MAX ? next : undefined;
}

/** Sıralama: yayın tarihi ilk onay anıdır (karar #43); düzenlenip yeniden onaylanan ilan öne çıkamaz. */
export const SEARCH_SORTS = ['newest', 'oldest', 'price_asc', 'price_desc'] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];
export const SEARCH_SORT_LABELS: Record<SearchSort, string> = {
  newest: 'En yeni',
  oldest: 'En eski',
  price_asc: 'Fiyat (artan)',
  price_desc: 'Fiyat (azalan)',
};

/** Yayın tarihi filtresi: son 1 / 7 / 30 gün */
export const SEARCH_DAYS = [1, 7, 30] as const;
export type SearchDays = (typeof SEARCH_DAYS)[number];
export const SEARCH_DAYS_LABELS: Record<SearchDays, string> = { 1: 'Son 24 saat', 7: 'Son 7 gün', 30: 'Son 30 gün' };

/** Adresteki boş değer ("?min=") yok sayılır; `z.coerce` onu 0 yapardı. */
const emptyToUndefined = (v: unknown) => (v === '' || v === null ? undefined : v);

/**
 * API sorgusundaki fiyat sınırı: tam TL, yalnız rakam ("1500"). `z.coerce.number` "1e3", "0x10", " 12 " ve "12.5"i de sayı
 * sayardı; arayüz yalnız rakam gönderir, adresi elle bozan da sessizce başka sınırla aranmaz (400, alan adıyla).
 */
const priceBound = (label: string) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string({ error: `${label} sayı olmalı` })
      .regex(/^\d+$/, `${label} eksi olamaz; tam TL olarak yalnız rakamla yazılmalı`)
      .transform(Number)
      .pipe(z.number().max(LISTING_PRICE_MAX, `${label} çok yüksek`))
      .optional(),
  );

/** Fiyat aralığı (TL, sınırlar dahil): API sorgusu. Arama sayfasındaki yazılı kutular `priceRangeTextSchema` ile okunur. */
const priceRangeFields = {
  minPrice: priceBound('En düşük fiyat'),
  maxPrice: priceBound('En yüksek fiyat'),
};
const minNotAboveMax = (v: { minPrice?: number; maxPrice?: number }) =>
  v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice;
const MIN_ABOVE_MAX = { path: ['maxPrice'], message: 'En yüksek fiyat, en düşük fiyattan küçük olamaz' };

export const priceRangeSchema = z.object(priceRangeFields).refine(minNotAboveMax, MIN_ABOVE_MAX);
export type PriceRangeInput = z.input<typeof priceRangeSchema>;
export type PriceRange = z.output<typeof priceRangeSchema>;

/**
 * Arama sayfasındaki fiyat kutuları (yazıldığı gibi metin). Türkçe yazımla okunur ("1.500" = 1500); süzgeç ve adres tam TL
 * ile çalıştığı için kuruşlu ("19,99") ya da bozuk yazım hata verir: yazılan sessizce başka sayıya dönmez. Sonrası arama
 * uç noktasıyla aynı kurallar (eksi olamaz, üst sınır, en yüksek ≥ en düşük).
 */
const priceTextBound = (label: string) =>
  z
    .string()
    .transform((text, ctx) => {
      // Kuruş hanesi yok: "19,99" ve "12.5" hata; "1.500" ve "1 500" = 1500. Eksi, üs ("1e3") ve harf okunmaz.
      const n = parseLocaleNumber(text, { maxFractionDigits: 0 });
      if (n === null) return undefined;
      if (n === 'invalid' || !Number.isInteger(n)) {
        ctx.addIssue({ code: 'custom', message: 'Fiyatı tam TL olarak yazın. Örn. 1.500 ya da 20 (kuruş yazılmaz)' });
        return z.NEVER;
      }
      return n;
    })
    .pipe(z.number().max(LISTING_PRICE_MAX, `${label} çok yüksek`).optional());

export const priceRangeTextSchema = z
  .object({ minPrice: priceTextBound('En düşük fiyat'), maxPrice: priceTextBound('En yüksek fiyat') })
  .refine(minNotAboveMax, MIN_ABOVE_MAX);

/** Marka süzgecinde aynı anda seçilebilecek en çok marka: uzun liste sorguyu ağırlaştırmasın */
export const SEARCH_BRANDS_MAX = 10;
/** Süzgeçte gösterilen marka sayısı (en çok ilanı olanlar; seçili markalar her zaman listede kalır) */
export const BRAND_FACET_LIMIT = 20;

/**
 * Markalar adreste ve API'de virgülle ayrılmış anahtarlar olarak gelir (`apple,samsung`). Her biri gruplama anahtarına
 * çevrilir (`brandKeyOf`: "Apple" = "apple"), tekrarlar atılır.
 */
const brandKeysField = z.preprocess(
  (v) => {
    if (typeof v !== 'string') return v;
    const keys = [...new Set(v.split(',').map(brandKeyOf).filter(Boolean))];
    return keys.length > 0 ? keys : undefined;
  },
  z
    .array(z.string())
    .max(SEARCH_BRANDS_MAX, `En fazla ${SEARCH_BRANDS_MAX} marka seçilebilir`)
    // Hata "brands" alanına yazılır (tek tek elemana değil): arayüz süzgecin altında gösterir
    .refine((keys) => keys.every((k) => k.length <= BRAND_MAX), 'Geçersiz marka')
    .optional(),
);

/**
 * GET /listings?q=&categoryId=&minPrice=&maxPrice=&condition=&city=&brands=&days=&sort=&page=&facets=1
 * - facets=1: seçenek sayıları (`facets`, `brands`) da hesaplanır, yalnız 1. sayfada. İSTEĞE BAĞLI: yalnız süzgeçleri gösteren
 *   İlan Ara ister; ana sayfa, üst menü önerileri ve kategori panelindeki kısa listeler istemez (her biri ~10 ek sorgu olurdu).
 * - q: her kelime başlıkta, markada veya açıklamada geçmeli; yalnız rakamsa ilan numarasıyla da eşleşir
 * - categoryId: ana kategori seçilirse bütün alt kategorileri de gelir
 * - minPrice/maxPrice: fiyat aralığı (TL)
 * - condition: Sıfır / İkinci el · city: ilin plaka kodu (1–81) · brands: marka anahtarları (karar #69)
 */
export const listingSearchQuerySchema = z
  .object({
    q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
    categoryId: z.preprocess(emptyToUndefined, z.uuid({ error: 'Geçersiz kategori' }).optional()),
    ...priceRangeFields,
    condition: z.preprocess(emptyToUndefined, z.enum(ITEM_CONDITIONS, { error: 'Geçersiz ürün durumu' }).optional()),
    city: z.preprocess(
      emptyToUndefined,
      z.coerce.number({ error: 'Geçersiz şehir' }).int('Geçersiz şehir').min(1, 'Geçersiz şehir').max(81, 'Geçersiz şehir').optional(),
    ),
    brands: brandKeysField,
    days: z.preprocess(
      emptyToUndefined,
      z.coerce
        .number({ error: 'Geçersiz tarih aralığı' })
        .refine((n): n is SearchDays => (SEARCH_DAYS as readonly number[]).includes(n), 'Geçersiz tarih aralığı')
        .optional(),
    ),
    sort: z.enum(SEARCH_SORTS, { error: 'Geçersiz sıralama' }).default('newest'),
    // Çok derin sayfa veritabanını yorar; 1000 sayfa × 24 ilan fazlasıyla yeter
    page: z.coerce
      .number({ error: 'Geçersiz sayfa' })
      .int('Geçersiz sayfa')
      .min(1, 'Geçersiz sayfa')
      .max(SEARCH_PAGE_MAX, 'Geçersiz sayfa')
      .default(1),
    facets: z.preprocess(emptyToUndefined, z.literal('1', { error: 'Geçersiz değer' }).optional()).transform((v) => v === '1'),
  })
  .refine(minNotAboveMax, MIN_ABOVE_MAX);
export type ListingSearchQuery = z.output<typeof listingSearchQuerySchema>;
export type ListingSearchInput = z.input<typeof listingSearchQuerySchema>;

/** Arama sonucundaki ilan kartı. İlan sahibinin bilgisi yer almaz (satıcı özeti İlan Detay'da). */
export interface SearchListingItem {
  id: string;
  /** İlan numarası: kart İlan Detay'ı `/ilan/<no>` adresinde açar */
  number: number;
  title: string;
  price: number | null;
  currency: Currency;
  condition: ItemCondition | null;
  city: string | null;
  /** "Elektronik › Telefon" */
  categoryPath: string | null;
  coverThumbUrl: string | null;
  /**
   * İkinci fotoğrafın küçük boyu (karar #79): kartta fotoğrafın altındaki noktaya basınca gösterilir. Adres aynı sorguyla
   * gelir (ek istek yok); resmin kendisi yalnız kullanıcı isteyince iner. Tek fotoğraflı ilanda null.
   */
  secondThumbUrl: string | null;
  photoCount: number;
  /** İlk yayın tarihi */
  publishedAt: string;
  /** Aramayı yapanın kendi ilanı ("Sizin ilanınız" etiketi) */
  isOwn: boolean;
  /** Sıfır ürünün puanı (karar #87); ikinci elde ve değerlendirmesi olmayan üründe `null` */
  rating: RatingSummary | null;
}

/** Marka süzgecindeki bir seçenek: anahtar (adreste), en sık yazılan hâli (ekranda) ve süzgeçlere uyan ilan sayısı */
export interface BrandFacet {
  key: string;
  label: string;
  count: number;
}

/** Şehir süzgecinde gösterilen il sayısı (en çok ilanı olanlar; seçili il her zaman listede kalır). Öbür iller aranarak seçilir. */
export const CITY_FACET_LIMIT = 6;

/**
 * Fiyat dağılımı dilimlerinin alt sınırları (TL, karar #71). Dilim `i` = [sınır[i], sınır[i+1]); son dilimin üstü açıktır.
 * Yuvarlak sayılar: arama sayfasındaki kaydırıcı bu değerlere oturur ("3.300 TL" gibi garip sınır çıkmaz).
 */
export const PRICE_BUCKET_EDGES = [0, 100, 250, 500, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 75000, 100000] as const;

/** Şehir süzgecindeki bir seçenek: plaka kodu (adreste), il adı ve süzgeçlere uyan ilan sayısı */
export interface CityFacet {
  code: number;
  name: string;
  count: number;
}

/**
 * İlan Ara'daki seçeneklerin yanındaki sayılar (karar #71). Her biri KENDİ süzgeci dışındaki süzgeçlere uyan ilanlardan
 * sayılır: "İstanbul 5" = öbür seçimler dururken İstanbul seçilirse 5 ilan. Yalnız listelenen ilanlar sayılır (`LISTED_WHERE`).
 */
export interface SearchFacets {
  /** `all`: durum seçilmeden (durumu yazılmamış eski ilanlar dahil); öbürleri Sıfır / İkinci el */
  conditions: Record<'all' | ItemCondition, number>;
  /** En çok ilanı olan `CITY_FACET_LIMIT` il (ilanı olmayan il yazılmaz); seçili il sayısı 0 da olsa listededir */
  cities: CityFacet[];
  /** Ana ve alt kategori kimliği → ilan sayısı (ana = kendisi + alt kategorileri); ilanı olmayan yazılmaz */
  categories: Record<string, number>;
  /** Yayın tarihi: `all` süresiz, öbürleri son 1 / 7 / 30 gün */
  days: Record<'all' | SearchDays, number>;
  /** `PRICE_BUCKET_EDGES` dilimlerindeki ilan sayıları (aynı uzunlukta) */
  prices: number[];
}

export interface ListingSearchResponse extends Paginated<SearchListingItem> {
  /**
   * Marka süzgecinin seçenekleri: marka DIŞINDAKİ süzgeçlere uyan ilanların markaları, en çok ilanı olan
   * `BRAND_FACET_LIMIT` tanesi. Seçili markalar sayısı ne olursa olsun listede kalır (kullanıcı kaldırabilsin).
   * `facets` gibi yalnız `facets=1` istenen 1. sayfada hesaplanır; başka her yanıtta boş liste.
   */
  brands: BrandFacet[];
  /**
   * Öbür seçeneklerin sayıları; YALNIZ `facets=1` istenen 1. sayfada hesaplanır (sonraki sayfalar arka arkaya yüklenir, süzgeç
   * aynıdır): başka her yanıtta `null`.
   */
  facets: SearchFacets | null;
}

/** Ana sayfada bir kategoriden gösterilen ilan sayısı: geniş ekranda tek dolu satır (karar #67) */
export const HOME_SHELF_SIZE = 5;

/** GET /listings/home — ana sayfanın kategori rafları ve "ilanı olmayan bölümü gösterme" bilgisi (karar #67) */
export interface HomeShelvesResponse {
  /** Aktif ana kategoriler, menüdeki sırayla; yalnız yayında ilanı olanlar */
  shelves: { categoryId: string; total: number; items: SearchListingItem[] }[];
  /** Yayında ilanı olan ana ve alt kategoriler: kimlik → ilan sayısı */
  counts: Record<string, number>;
  /**
   * Kategori görseli (üst menünün kategori paneli, karar #76): kimlik → o kategoride fotoğrafı olan en yeni listelenen ilanın kapağı
   * (küçük boy). Rafın beş ilanından bağımsızdır; fotoğraflı ilanı olmayan kategori yoktur (simge gösterilir).
   */
  covers: Record<string, string>;
}
