import { z } from 'zod';
import type { AttributeValue, Currency, ItemCondition, ListingPhotoView, ShippingPayer, WarrantyStatus } from './listings.js';
import { SEARCH_PAGE_MAX, type SearchListingItem } from './search.js';
import type { Paginated } from '../api.js';
import type { RatingSummary } from './reviews.js';

/*
 * İlan Detay (karar #53). Adres `/ilan/<ilan no>`; API `GET /listings/<ilan no>`.
 * Yalnız Yayında, sahibi aktif ve kategorisi açık ilan açılır (karar #23, #52, #69: `PUBLIC_LISTING_WHERE`); diğer her
 * durumda 404. Stoğu biten ilan açılır ("Tükendi"): paylaşılmış bağlantı ölmesin.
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
/** "Satıcının diğer ilanları" rafı: satıcının en yeni listelenen ilanları (bu ilan hariç, karar #81) */
export const SELLER_SHELF_LIMIT = 4;

/**
 * Satıcı sayfasının adresi (karar #81): `/satici/<12 onaltılık hane>`. Veritabanı rastgele üretir (`User.sellerHandle`);
 * kullanıcı kimliği ve e-posta dışarı çıkmaz. Biçime uymayan adres sunucuya sorulmadan "bulunamadı" olur.
 */
export const sellerHandleSchema = z.string().regex(/^[0-9a-f]{12}$/, 'Geçersiz satıcı');
export const isSellerHandle = (value: string | undefined): value is string =>
  value !== undefined && sellerHandleSchema.safeParse(value).success;

/**
 * Satıcı özeti (karar #12): ad + soyadın baş harfi, üyelik tarihi; telefon yalnız sahibi izin verdiyse ve yalnız
 * giriş yapmış kullanıcıya (karar #63).
 * E-posta, kullanıcı kimliği, rol ve hesap durumu yer almaz.
 */
export interface ListingSeller {
  /** Satıcı sayfasının adresi (`/satici/<handle>`, karar #81) */
  handle: string;
  /** "Ayşe K." */
  displayName: string;
  /** Avatar için baş harfler: "AK" */
  initials: string;
  memberSince: string;
  /** Satıcının listelenen ilan sayısı (yayında ve stoğu olan; bu ilan dahil) */
  listingCount: number;
  /**
   * E-postası doğrulanmış mı (doğrulama bağlantısı ya da şifre yenileme ile kanıtlandı). Aktif hesap her zaman doğrulanmış
   * DEĞİLDİR: yönetici doğrulama bekleyen hesabı onaylayabilir. "E-postası doğrulanmış" satırı yalnız bununla gösterilir.
   */
  emailVerified: boolean;
  /** Satıcının bütün ürünlerindeki değerlendirmelerin ortalaması (karar #87); hiç yoksa `null` */
  rating: RatingSummary | null;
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
  /** Ürün bilgisi (karar #69). Karar #69'dan önce yayımlanan ilanda durum ve şehir boş olabilir. */
  condition: ItemCondition | null;
  brand: string | null;
  city: string | null;
  /** Satılabilir adet; 0 = tükendi (ilan sayfası açılır, listelerde çıkmaz) */
  stock: number;
  /** Kargo, fatura, garanti (karar #81). Fatura ve garanti boşsa ilanda görünmez. */
  shippingPayer: ShippingPayer;
  shippingFee: number | null;
  hasInvoice: boolean | null;
  warranty: WarrantyStatus | null;
  /**
   * Kredi kartına en çok kaç taksit (BDDK; 0 = taksit yapılamaz): alt kategori ve ana kategori sınırının düşüğü, ikisi de boşsa 12
   * (`effectiveMaxInstallments`). Taksit kuralı: `installmentOffer`.
   */
  maxInstallments: number;
  /**
   * Alt kategori ve ana kategorisi (arama bağlantıları için kimlikleriyle). İkisi de her zaman aktiftir: kategorisi
   * kapatılan ilan herkese kapanır (karar #69), bu sayfa açılmaz.
   */
  category: { id: string; name: string; parent: { id: string; name: string } | null } | null;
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
  /** "Satıcının diğer ilanları" (karar #81): en yeni listelenenler, bu ilan hariç, en fazla `SELLER_SHELF_LIMIT` */
  sellerListings: SearchListingItem[];
  /** Herkese açık (cevaplanmış) soru sayısı: bölüm çubuğunda "Soru ve cevap (N)" (karar #82) */
  questionCount: number;
  /**
   * Bu ilanın (ürünün) değerlendirmeleri (karar #87); hiç yoksa `null`. Sıfır üründe başlığın altında ve Değerlendirmeler bölümünde
   * gösterilir; ikinci elde yerine satıcının puanı (`seller.rating`).
   */
  rating: RatingSummary | null;
}

/**
 * GET /sellers/:handle — herkese açık satıcı sayfası (karar #81). Yalnız aktif hesabın sayfası açılır; askıdaki, doğrulama
 * bekleyen ya da hiç olmayan satıcı aynı 404'ü alır (varlığı ele verilmez). Telefon, e-posta, kimlik ve rol yer almaz.
 * İlanlar listelerle aynı kural (`LISTED_WHERE`), en yeni önce, `SEARCH_PAGE_SIZE`'lık sayfalar.
 */
export interface SellerPage {
  seller: Omit<ListingSeller, 'phone' | 'phoneForMembers'>;
  listings: Paginated<SearchListingItem>;
}

export const sellerPageQuerySchema = z.object({
  page: z.coerce
    .number({ error: 'Geçersiz sayfa' })
    .int('Geçersiz sayfa')
    .min(1, 'Geçersiz sayfa')
    .max(SEARCH_PAGE_MAX, 'Geçersiz sayfa')
    .default(1),
});
export type SellerPageQuery = z.output<typeof sellerPageQuerySchema>;
