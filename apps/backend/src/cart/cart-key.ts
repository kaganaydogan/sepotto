import { createHash } from 'node:crypto';

/**
 * Sepetin içerik anahtarı: satın alınabilir satırların ilan numarası, adedi, birim fiyatı ve kargosu. Sepet yanıtı
 * bunu `summary.contentKey` olarak verir; ödeme sayfası siparişle geri yollar, sunucu kilitlenen sepetten yeniden hesaplar. Toplam aynı
 * kalsa bile içerik değiştiyse (başka sekmede ürün değişti, iki fiyat birbirini dengeledi) sipariş açılmaz. Sıra önemsiz.
 */
export interface ContentKeyLine {
  listingNo: number;
  quantity: number;
  unitKurus: number;
  shippingKurus: number;
}

export function cartContentKey(lines: ContentKeyLine[]): string {
  const canonical = lines
    .map((l) => `${l.listingNo}:${l.quantity}:${l.unitKurus}:${l.shippingKurus}`)
    .sort()
    .join('|');
  return createHash('sha256').update(canonical).digest('hex').slice(0, 32);
}
