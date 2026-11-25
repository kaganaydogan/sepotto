import { z } from 'zod';
import type { Paginated } from '../api.js';
import { CURRENCIES, LISTING_PRICE_MAX, type Currency } from './listings.js';

/*
 * İlan Ara (karar #52). Yalnız Yayında ve sahibi aktif ilanlar aranır (karar #23); bu kural sunucudadır.
 * Arama sayfası filtreleri adreste Türkçe adlarla tutar (`/ilanlar?q=&kategori=&min=&max=&para=&tarih=&sirala=&sayfa=`)
 * ve API'ye buradaki adlarla gönderir.
 */

export const SEARCH_PAGE_SIZE = 24;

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

const priceBound = (label: string) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ error: `${label} sayı olmalı` })
      .min(0, `${label} eksi olamaz`)
      .max(LISTING_PRICE_MAX, `${label} çok yüksek`)
      .optional(),
  );

/**
 * Fiyat aralığı: `currency` biriminde (varsayılan TL); aralık verilince yalnız o birimdeki ilanlar gelir
 * (kur çevrimi yapılmaz: 100 $ ile 200 TL karşılaştırılamaz). Arama sayfasındaki fiyat formu da bunu kullanır.
 */
const priceRangeFields = {
  minPrice: priceBound('En düşük fiyat'),
  maxPrice: priceBound('En yüksek fiyat'),
  currency: z.enum(CURRENCIES, { error: 'Geçersiz para birimi' }).default('TRY'),
};
const minNotAboveMax = (v: { minPrice?: number; maxPrice?: number }) =>
  v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice;
const MIN_ABOVE_MAX = { path: ['maxPrice'], message: 'En yüksek fiyat, en düşük fiyattan küçük olamaz' };

export const priceRangeSchema = z.object(priceRangeFields).refine(minNotAboveMax, MIN_ABOVE_MAX);
export type PriceRangeInput = z.input<typeof priceRangeSchema>;
export type PriceRange = z.output<typeof priceRangeSchema>;

/**
 * GET /listings?q=&categoryId=&minPrice=&maxPrice=&currency=&days=&sort=&page=
 * - q: her kelime başlıkta veya açıklamada geçmeli; yalnız rakamsa ilan numarasıyla da eşleşir
 * - categoryId: ana kategori seçilirse bütün alt kategorileri de gelir
 * - minPrice/maxPrice/currency: fiyat aralığı (yukarıda)
 */
export const listingSearchQuerySchema = z
  .object({
    q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
    categoryId: z.preprocess(emptyToUndefined, z.uuid({ error: 'Geçersiz kategori' }).optional()),
    ...priceRangeFields,
    days: z.preprocess(
      emptyToUndefined,
      z.coerce
        .number({ error: 'Geçersiz tarih aralığı' })
        .refine((n): n is SearchDays => (SEARCH_DAYS as readonly number[]).includes(n), 'Geçersiz tarih aralığı')
        .optional(),
    ),
    sort: z.enum(SEARCH_SORTS, { error: 'Geçersiz sıralama' }).default('newest'),
    // Çok derin sayfa veritabanını yorar; 1000 sayfa × 24 ilan fazlasıyla yeter
    page: z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1, 'Geçersiz sayfa').max(1000, 'Geçersiz sayfa').default(1),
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
  /** "Elektronik › Telefon" */
  categoryPath: string | null;
  coverThumbUrl: string | null;
  photoCount: number;
  /** İlk yayın tarihi */
  publishedAt: string;
  /** Aramayı yapanın kendi ilanı ("Sizin ilanınız" etiketi) */
  isOwn: boolean;
}

export type ListingSearchResponse = Paginated<SearchListingItem>;

/** Ana sayfada bir kategoriden gösterilen ilan sayısı: geniş ekranda tek dolu satır (karar #67) */
export const HOME_SHELF_SIZE = 5;

/** GET /listings/home — ana sayfanın kategori rafları ve "ilanı olmayan bölümü gösterme" bilgisi (karar #67) */
export interface HomeShelvesResponse {
  /** Aktif ana kategoriler, menüdeki sırayla; yalnız yayında ilanı olanlar */
  shelves: { categoryId: string; total: number; items: SearchListingItem[] }[];
  /** Yayında ilanı olan ana ve alt kategoriler: kimlik → ilan sayısı */
  counts: Record<string, number>;
}
