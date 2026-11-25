import { z } from 'zod';
import type { AttributeValue, Currency, ListingPhotoView } from './listings.js';
import type { SearchListingItem } from './search.js';

/*
 * İlan Detay (karar #53). Adres `/ilan/<ilan no>`; API `GET /listings/<ilan no>`.
 * Yalnız Yayında ve sahibi aktif ilan açılır (karar #23, #52: `PUBLIC_LISTING_WHERE`); diğer her durumda 404.
 */

/**
 * İlan numarası: başında sıfır olmayan pozitif tam sayı (veritabanındaki `Int` sınırı içinde).
 * "012", "1e3", "-5", "abc" geçersizdir: tek ilanın tek adresi olsun.
 */
export const listingNumberSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/, 'Geçersiz ilan numarası')
  .transform(Number)
  .refine((n) => n <= 2_147_483_647, 'Geçersiz ilan numarası');

/** Arayüz adresteki numarayı API'ye sormadan önce denetler (bozuk adres → doğrudan "ilan bulunamadı"). */
export const isListingNumber = (value: string | undefined): value is string =>
  value !== undefined && listingNumberSchema.safeParse(value).success;

/** Benzer ilanlar: aynı alt kategoriden en yeni yayımlananlar (bu ilan hariç) */
export const SIMILAR_LISTINGS_LIMIT = 4;

/**
 * Satıcı özeti (karar #12): ad + soyadın baş harfi, üyelik tarihi; telefon yalnız sahibi izin verdiyse ve yalnız
 * giriş yapmış kullanıcıya (karar #63).
 * E-posta, kullanıcı kimliği, rol ve hesap durumu yer almaz.
 */
export interface ListingSeller {
  /** "Ayşe K." */
  displayName: string;
  /** Avatar için baş harfler: "AK" */
  initials: string;
  memberSince: string;
  phone: string | null;
  /** Misafir için: satıcı numarasını paylaşıyor ama görmek için giriş gerekiyor */
  phoneForMembers: boolean;
}

export interface ListingDetail {
  id: string;
  number: number;
  title: string;
  description: string;
  price: number | null;
  currency: Currency;
  /**
   * Alt kategori ve ana kategorisi (arama bağlantıları için kimlikleriyle). `searchable`: kategori ve ana kategorisi
   * aktif; pasife alınan kategoride ilan yayında kalır (karar #32) ama aramaya bağlantı verilmez.
   */
  category: { id: string; name: string; parent: { id: string; name: string } | null; searchable: boolean } | null;
  /** Özel alanlar etiketleriyle, kategorideki sırayla; yalnız aktif alanlar ve dolu değerler */
  attributes: { key: string; label: string; value: AttributeValue }[];
  /** İlk fotoğraf kapaktır (karar #39) */
  photos: ListingPhotoView[];
  /** İlk yayın tarihi (karar #43) */
  publishedAt: string;
  seller: ListingSeller;
  /** Görüntüleyenin kendi ilanı: mesaj/favori/şikâyet yerine düzenleme bağlantısı gösterilir */
  isOwn: boolean;
  similar: SearchListingItem[];
}
