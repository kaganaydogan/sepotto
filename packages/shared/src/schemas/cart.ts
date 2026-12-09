import { z } from 'zod';
import type { ItemCondition, ShippingPayer } from './listings.js';

/*
 * Sepet (karar #83). Sepet hesaba bağlıdır ve sunucuda durur (telefonda eklenen bilgisayarda görünür). Uçlar oturumdaki
 * kullanıcının KENDİ sepetidir; adreste kullanıcı kimliği yoktur.
 *   GET    /my/cart                              → CartResponse (fiyat, kargo ve toplam SUNUCUDA hesaplanır)
 *   GET    /my/cart/count                        → CartCountResponse (üst menüdeki rozet: satın alınabilir ürün adedi)
 *   POST   /my/cart/items/:ilanNo                { quantity } → CartChangeResponse (sepettekine EKLER)
 *   PATCH  /my/cart/items/:ilanNo                { quantity } → CartChangeResponse (adedi bu sayı YAPAR)
 *   DELETE /my/cart/items/:ilanNo                → 204 (sepette değilse de 204)
 *   POST   /my/cart/items/:ilanNo/save-for-later → 204 (favorilere ekler, sepetten çıkarır)
 *   DELETE /my/cart/unavailable                  → 204 (satın alınamayanların hepsini çıkarır)
 * Kurallar: yalnız herkese açık ve TL fiyatlı ilan; kendi ilanı eklenemez; adet 1 ile stok arası; en çok `CART_LIMIT` farklı ürün.
 * İstekte fiyat yoktur: hiçbir tutar istemciden alınmaz.
 */

/** Sepetteki en çok farklı ürün (satır) */
export const CART_LIMIT = 50;
/** Bir satırın en çok adedi (stokun üst sınırıyla aynı, karar #69) */
export const CART_QUANTITY_MAX = 999;

// Sıkı: fiyat ya da başka alan gönderilirse reddedilir (tutar hep sunucuda hesaplanır)
export const cartQuantitySchema = z.strictObject({
  quantity: z
    .number({ error: 'Adet bir sayı olmalı' })
    .int('Adet tam sayı olmalı')
    .min(1, 'Adet en az 1 olmalı')
    .max(CART_QUANTITY_MAX, `Adet en fazla ${CART_QUANTITY_MAX} olabilir`),
});
export type CartQuantityInput = z.infer<typeof cartQuantitySchema>;

export interface CartSeller {
  /** Satıcı sayfasının adresi (`/satici/<handle>`) */
  handle: string;
  /** "Ayşe Y." (karar #12) */
  displayName: string;
  /** Satıcının sepette OLMAYAN, listelenen diğer ilanlarının sayısı ("Diğer ilanları (9)") */
  otherListings: number;
}

/** Satın alınabilir satır: ilanın bugünkü hâli */
export interface CartLine {
  number: number;
  title: string;
  coverThumbUrl: string | null;
  condition: ItemCondition | null;
  city: string | null;
  /** Bugünkü birim fiyat (TL) */
  price: number;
  /** Eklendiği andaki birim fiyat (TL); bugünkünden farklıysa sepette "fiyatı düştü / arttı" yazılır. Null: bilinmiyor */
  priceAtAdd: number | null;
  /** Geçerli adet: kayıtlı adet stoktan fazlaysa stoğa indirilmiş hâli (toplam bununla hesaplanır) */
  quantity: number;
  /** Kayıtlı adet; `quantity`den büyükse stok azalmıştır ("adedini stoğa göre indirdik") */
  savedQuantity: number;
  stock: number;
  shippingPayer: ShippingPayer;
  /** Alıcı öderse ilan başına bir kez (adetten bağımsız); satıcı öderse null */
  shippingFee: number | null;
  categoryId: string | null;
  seller: CartSeller;
}

/**
 * Satın alınamayan satır: tükendi (ilan hâlâ açık) ya da artık herkese açık değil (kaldırıldı, pasif, satıcı askıda, kategori kapandı;
 * TL dışı eski fiyat). Açık olmayan ilanın bugünkü içeriği gönderilmez: başlık eklenme anındaki, fotoğraf yok.
 */
export interface UnavailableCartLine {
  number: number;
  title: string;
  coverThumbUrl: string | null;
  reason: 'SOLD_OUT' | 'NOT_AVAILABLE';
  /** "Benzerlerini gör": kategori hâlâ açıksa */
  categoryId: string | null;
}

export interface CartSummary {
  /** Satın alınabilir ürünlerin toplam adedi */
  itemCount: number;
  itemsTotal: number;
  shippingTotal: number;
  total: number;
  sellerCount: number;
}

export interface CartResponse {
  /** Eklenme sırasıyla; arayüz satıcıya göre gruplar */
  lines: CartLine[];
  unavailable: UnavailableCartLine[];
  summary: CartSummary;
  limit: number;
}

export interface CartCountResponse {
  count: number;
}

/** Ekleme / adet değiştirme sonucu: o ilanın sepetteki adedi ve rozetin yeni sayısı */
export interface CartChangeResponse {
  quantity: number;
  count: number;
}
