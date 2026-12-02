import type { Currency, ItemCondition } from './listings.js';

/*
 * Favorilerim (karar #79). Uçlar oturumdaki kullanıcının KENDİ listesidir; adreste kullanıcı kimliği yoktur,
 * başka birinin listesine ulaşmanın yolu yoktur.
 *   GET    /my/favorites          → FavoriteListResponse (bütün liste, son eklenen önce)
 *   GET    /my/favorites/numbers  → FavoriteNumbersResponse (kalplerin dolu/boş durumu için yalnız ilan numaraları)
 *   PUT    /my/favorites/:ilanNo  → 204 (zaten favorideyse de 204; eklenme anı ve fiyatı değişmez)
 *   DELETE /my/favorites/:ilanNo  → 204 (favoride değilse de 204)
 */

/** Bir kullanıcının en çok favorisi. Liste tek seferde gelir; arama, süzme ve sıralama tarayıcıda yapılır. */
export const FAVORITES_LIMIT = 500;

/** Yayında olan (herkese açık) favori ilan: kartta gerekenler + eklenme anının fiyatı */
export interface AvailableFavorite {
  available: true;
  number: number;
  title: string;
  price: number | null;
  currency: Currency;
  /**
   * Favoriye eklendiği andaki fiyat (TL). Null: bu bilgi kaydedilmeden önce eklenmiş favori ya da ilan eklenirken veya bugün
   * TL dışında (farklı para birimleri karşılaştırılmaz)
   */
  priceAtAdd: number | null;
  condition: ItemCondition | null;
  city: string | null;
  brand: string | null;
  stock: number;
  coverThumbUrl: string | null;
  /** "Benzerlerini gör": ilanın (alt) kategorisi */
  categoryId: string | null;
  /** Kategorinin adı (alt kategori): Favorilerim'deki kategori süzgeci */
  categoryName: string | null;
  addedAt: string;
}

/**
 * Artık herkese açık olmayan favori ilan (satıcı kaldırdı, pasife aldı, sattı; moderatör kaldırdı; hesap askıda; kategori
 * kapandı). İlanın bugünkü içeriği gönderilmez: başlık eklenme anında kaydedilendir (kullanıcının o an gördüğü).
 */
export interface UnavailableFavorite {
  available: false;
  number: number;
  /** Eklenme anındaki başlık; bu bilgi kaydedilmeden önce eklenmiş favoride null (ekranda "İlan no" yazılır) */
  title: string | null;
  /** "Benzerlerini gör": kategori hâlâ açıksa; kapalıysa null (boş aramaya gönderilmez) */
  categoryId: string | null;
  addedAt: string;
}

export type FavoriteItem = AvailableFavorite | UnavailableFavorite;

export interface FavoriteListResponse {
  items: FavoriteItem[];
  limit: number;
}

export interface FavoriteNumbersResponse {
  numbers: number[];
}
