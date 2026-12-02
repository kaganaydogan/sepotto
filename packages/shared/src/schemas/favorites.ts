import { z } from 'zod';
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

/**
 * POST /my/favorites/remove: Favorilerim'deki geri alınabilir çıkarma (karar #79). Süre dolunca, sayfadan çıkınca ya da çıkıştan
 * önce TEK istekle gider ("Hepsini çıkar" istek sınırına takılmaz). `userId`, çıkarmanın başlatıldığı hesaptır: o arada aynı
 * tarayıcıda başka hesaba geçildiyse sunucu 409 `SESSION_CHANGED` döner ve hiçbir kaydı silmez (eski sekmenin bekleyen işlemi
 * yeni hesabın favorisini silemez).
 */
export const removeFavoritesSchema = z.strictObject({
  numbers: z.array(z.number().int().min(1).max(2_147_483_647)).min(1).max(FAVORITES_LIMIT),
  userId: z.uuid(),
});
export type RemoveFavoritesInput = z.infer<typeof removeFavoritesSchema>;

export interface FavoriteNumbersResponse {
  numbers: number[];
}
