/**
 * Türkçe yazılmış sayıyı çevirir (ilan fiyatı, özel sayı alanları, arama fiyat süzgeci). Boş → null, okunamayan → 'invalid'.
 * Kabul edilenler:
 *   "12500" · "12.500" ve "12 500" (üçlü binlik: nokta ya da boşluk) · "1.250,50" · "1 250,50" · "1250,5"
 *   · "12.5" (virgül yoksa ve üçlü binlik değilse nokta ondalıktır)
 * Karışık ya da bozuk yazım tahminle çevrilmez, 'invalid' olur; yazılan sessizce başka bir tutara dönmez:
 *   "1,250.50" (İngilizce yazım) · "12.34,56" ve "12 34" (yanlış binlik) · "-50", "+50" (işaret) · "1e3", "0x10" · "1.250 000"
 *   (iki ayrı ayırıcı) · 15 haneden uzun (kayan noktada hane kaybolurdu). Binlik grubu 0 ile başlamaz: "0.500" binlik değil
 *   ondalıktır (0,5; fiyatta üç kuruş hanesi olduğu için hata).
 * `maxFractionDigits`: kuruş hanesi sınırı, METİNDEN sayılır ("12,000000001" 9 hanedir; sayıya çevrilip yuvarlanmaz).
 */
export function parseLocaleNumber(
  text: string,
  { maxFractionDigits = Number.POSITIVE_INFINITY }: { maxFractionDigits?: number } = {},
): number | null | 'invalid' {
  const t = text.trim();
  if (!t) return null;
  // Yalnız rakam, nokta, virgül ve boşluk (normal, bölünmez ve dar bölünmez boşluk: kopyalanan fiyatlarda gelir)
  if (!/^[\d.,   ]+$/.test(t)) return 'invalid';
  const parts = t.split(',');
  if (parts.length > 2) return 'invalid';
  const whole = parts[0] as string;
  let fraction = parts[1];
  if (fraction !== undefined && !/^\d+$/.test(fraction)) return 'invalid';

  let digits: string;
  if (/^\d+$/.test(whole)) digits = whole;
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(whole)) digits = whole.replace(/\./g, '');
  else if (/^[1-9]\d{0,2}([   ]\d{3})+$/.test(whole)) digits = whole.replace(/\D/g, '');
  else if (fraction === undefined && /^\d+\.\d+$/.test(whole)) [digits, fraction] = whole.split('.') as [string, string];
  else return 'invalid';

  if ((fraction?.length ?? 0) > maxFractionDigits) return 'invalid';
  if (digits.replace(/^0+(?=\d)/, '').length + (fraction?.length ?? 0) > 15) return 'invalid';
  return Number(fraction === undefined ? digits : `${digits}.${fraction}`);
}

/**
 * En fazla iki ondalık hane mi (kuruş)? JSON'dan gelen sayı için (fiyat şeması, sayı türündeki özel alanlar). 10.5 ve 10.55
 * geçerli; 10.555 ve 12.000000001 değil. Fark, sayının kendi kayan nokta duyarlığı (birkaç ULP) kadar olabilir: 0.1 + 0.2
 * (0.30000000000000004) 0,30'dur, ama 12.000000001'deki 0.000000001 gerçek bir hanedir, "yuvarlanır" diye geçirilip kayda
 * 12,00 yazılmaz. Formdan gelen metinde hane sayısı ayrıca metinden sayılır (`parseLocaleNumber`, `maxFractionDigits`).
 */
export function hasAtMostTwoDecimals(n: number): boolean {
  if (!Number.isFinite(n)) return false;
  const cents = n * 100;
  return Math.abs(cents - Math.round(cents)) <= Math.abs(cents) * Number.EPSILON * 4;
}
