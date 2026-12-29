import { z } from 'zod';
import type { ItemCondition, ShippingPayer } from './listings.js';
import type { CartInstallments } from './orders.js';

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
 *   POST   /my/cart/merge                        { items } → CartCountResponse (misafir sepetini girişte hesaba aktarır)
 *   POST   /cart/preview (oturumsuz)             { items } → CartResponse (misafir sepeti: tarayıcıda tutulan numara + adet)
 * Kurallar: yalnız herkese açık ve TL fiyatlı ilan; kendi ilanı eklenemez; adet 1 ile stok arası; en çok `CART_LIMIT` farklı ürün.
 * İstekte fiyat yoktur: hiçbir tutar istemciden alınmaz.
 *
 * Misafir sepeti (karar #83 değişikliği, 2026-12-09): giriş yapmamış kullanıcı da sepete ekler. Sepet tarayıcıda yalnız ilan
 * numarası, adet ve eklendiği andaki başlık olarak durur; fiyat ve toplamı yine sunucu hesaplar (`/cart/preview`). Girişte
 * `/my/cart/merge` ile hesaptaki sepete aktarılır (aynı ürün varsa büyük adet, stokla sınırlı). Ödemeye geçmek oturum ister.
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
  /** İlanın kargo ücreti (adetten bağımsız); satıcı öderse null. Sepette satıcı başına tek ücret alınır (`shippingBySeller`) */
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

/**
 * Karar #126 · bir satıcının ürünleri tek pakette gider, kargo bir kez ödenir: ürünlerin en yüksek kargo ücreti. Ücreti satıcının ödediği ürün 0
 * sayılır. Sepet, ödeme ve sipariş aynı kuralı kullanır (kuruş ya da TL).
 */
export const packageShipping = (fees: readonly number[]): number => fees.reduce((max, f) => Math.max(max, f), 0);

export interface CartSummary {
  /** Satın alınabilir ürünlerin toplam adedi */
  itemCount: number;
  itemsTotal: number;
  shippingTotal: number;
  /** Satıcının (adres adıyla) paketinin kargo ücreti; 0: ücretsiz */
  shippingBySeller: Record<string, number>;
  total: number;
  sellerCount: number;
  /** Satın alınabilir satırların içerik anahtarı: ödeme isteği bunu geri yollar, sepet içeriği değiştiyse sipariş açılmaz (toplam aynı olsa da) */
  contentKey: string;
  /** Ödeme sayfasının taksit seçenekleri: sepetteki kuralların en darı (karar #84), toplam üzerinden */
  installments: CartInstallments;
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

/** Misafir sepetinin bir satırı: numara, adet ve (kapanan ilanda gösterilmek üzere) eklendiği andaki başlık. Fiyat YOK. */
export const guestCartItemSchema = z.strictObject({
  number: z.number().int().min(1).max(2_147_483_647),
  quantity: z.number().int().min(1).max(CART_QUANTITY_MAX),
  title: z.string().trim().max(200).optional(),
});
export type GuestCartItem = z.infer<typeof guestCartItemSchema>;

export const guestCartSchema = z.strictObject({
  items: z
    .array(guestCartItemSchema)
    .max(CART_LIMIT)
    .refine((a) => new Set(a.map((i) => i.number)).size === a.length, 'Aynı ilan iki kez gönderilemez'),
});
export type GuestCartInput = z.infer<typeof guestCartSchema>;
