/**
 * Türkçe yazılmış sayıyı çevirir (ilan fiyatı, özel sayı alanları, arama fiyat süzgeci). Boş → null, okunamayan → 'invalid'.
 *   "12500" · "12.500" (binlik) · "1.250,50" · "1250,5" · "12.5" (virgül yoksa nokta ondalık da olabilir)
 * Karışık ya da bozuk yazım tahminle çevrilmez, 'invalid' olur: "1,250.50" (İngilizce yazım)
 * 1,25'e, "12.34,56" (yanlış binlik) 1.234,56'ya sessizce dönüşmesin. Virgüllü yazımda nokta yalnız üçlü binlik ayırıcıdır.
 */
export function parseLocaleNumber(text: string): number | null | 'invalid' {
  const t = text.trim().replace(/\s/g, '');
  if (!t) return null;
  let normalized = t;
  const parts = t.split(',');
  if (parts.length > 2) return 'invalid';
  if (parts.length === 2) {
    const [whole, fraction] = parts as [string, string];
    if (!/^\d+$/.test(fraction) || !/^(\d+|\d{1,3}(\.\d{3})+)$/.test(whole)) return 'invalid';
    normalized = `${whole.replace(/\./g, '')}.${fraction}`;
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    normalized = t.replace(/\./g, '');
  }
  if (!/^\d+(\.\d+)?$/.test(normalized)) return 'invalid';
  return Number(normalized);
}

/** En fazla iki ondalık hane mi (kuruş)? 10.5 ve 10.55 geçerli, 10.555 değil. Fiyat şeması ve ilan formu aynı kuralı kullanır. */
export const hasAtMostTwoDecimals = (n: number) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
