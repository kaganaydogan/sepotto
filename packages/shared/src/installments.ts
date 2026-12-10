import type { ItemCondition } from './schemas/listings.js';

/*
 * Karar #81 · Taksit ve kargo süresi. Kuralın TEK YERİ: İlan Detay gösterir, ödeme adımı aynısını kullanır.
 * Gerçek ödeme yoktur (karar #64; #84: yalnız test kartı, kart bilgisi sunucuya gitmez): taksit gösterimdir, sepetin seçenekleri `cartInstallments`.
 *
 *   - Kategorinin taksit sınırı (BDDK, bireysel kredi kartı): cep telefonu 0 (sıfır ya da ikinci el; sitedeki ikinci el telefon
 *     bireyden satılır, yenilenmiş telefona tanınan istisna yalnız yetkili satıcı içindir), elektronik eşya 4, tablet 6, mobilya
 *     ve elektrikli eşya 9; sınırı girilmemiş kategoride genel sınır 12. Sınırı aşan seçenek hiçbir yerde gösterilmez.
 *   - İkinci el: yalnız "Peşin fiyatına 3 taksit · Sepotto kampanyası" (taksit farkını site karşılar; alıcıya komisyon yazılmaz).
 *   - Sıfır: tablo. 2 ve 3 taksit peşin fiyatına, 6–12 taksit vade farklı.
 *
 * "Kampanya" ifadesi kurallar belgesindeki "kupon/kampanya kapsam dışı" maddesinin bilinçli istisnasıdır (karar #81): kupon
 * kodu ya da indirim yoktur, yalnız sitenin taksit farkını karşıladığı söylenir.
 */

/** Taksit sayısı → vade farkı oranı (toplam üzerine). Bankalar arası ortalamaya yakın, yalnız gösterim içindir. */
export const INSTALLMENT_RATES = { 1: 0, 2: 0, 3: 0, 6: 0.06, 9: 0.09, 12: 0.125 } as const;
export type InstallmentCount = keyof typeof INSTALLMENT_RATES;
/** Bireysel kredi kartında genel taksit sınırı (BDDK); kategoride sınır girilmemişse geçerli */
export const MAX_INSTALLMENTS = 12;
/** İkinci el kampanyası: peşin fiyatına en çok bu kadar taksit (kategori sınırı daha düşükse o) */
export const USED_CAMPAIGN_INSTALLMENTS = 3;

/**
 * Tutarlar kuruşa yuvarlıdır. Aylık taksit kuruşa AŞAĞI yuvarlanır, artan kuruş son taksite eklenir (bankaların uygulaması):
 * taksitlerin toplamı her zaman `total`e eşittir, "peşin fiyatına" taksitlerde fiyatı aşmaz.
 */
export interface InstallmentPlan {
  count: number;
  monthly: number;
  /** Son taksit: artan kuruşlarla `monthly`den en çok `count - 1` kuruş fazla */
  last: number;
  total: number;
}
export interface InstallmentRow extends InstallmentPlan {
  count: InstallmentCount;
}

export type InstallmentOffer =
  /** Kategoride kredi kartına taksit yapılamaz (sınır 0 ya da 1) */
  | { kind: 'none' }
  /** İkinci el: yalnız peşin fiyatına 3 taksit (kategori sınırı 2 ise 2) */
  | ({ kind: 'campaign' } & InstallmentPlan)
  /** Sıfır: taksit tablosu (ilk satır tek çekim), kategori sınırına kadar */
  | { kind: 'table'; rows: InstallmentRow[] };

/** Kuruş cinsinden taksit planı: kayan nokta hatası olmasın diye hesap tam sayı kuruşla yapılır */
function plan(totalKurus: number, count: number): InstallmentPlan {
  const monthly = Math.floor(totalKurus / count);
  return { count, monthly: monthly / 100, last: (totalKurus - monthly * (count - 1)) / 100, total: totalKurus / 100 };
}

/**
 * Alt kategori ve ana kategori sınırlarından geçerli olanı: düşük olan; ikisi de boşsa genel sınır. 0–12 aralığına sıkıştırılır
 * (veritabanında CHECK de var).
 */
export function effectiveMaxInstallments(...limits: (number | null | undefined)[]): number {
  const set = limits.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  return Math.max(0, Math.min(MAX_INSTALLMENTS, ...set));
}

/**
 * İlanın taksit seçeneği. `condition` boşsa (karar #69 öncesi ilan) ikinci el sayılır: sıfır ürüne tanınan vade farklı tablo, durumu
 * bilinmeyen ürüne verilmez. `maxInstallments`: `effectiveMaxInstallments` ile bulunan kategori sınırı.
 */
export function installmentOffer(l: { price: number; condition: ItemCondition | null; maxInstallments: number }): InstallmentOffer {
  // Sınır gelmediyse (ör. eski sunucu yanıtı) genel sınır: "taksit yasak" diye yanlış yasal gerekçe yazılmasın
  const max = Math.min(Number.isFinite(l.maxInstallments) ? l.maxInstallments : MAX_INSTALLMENTS, MAX_INSTALLMENTS);
  if (!(max >= 2)) return { kind: 'none' };
  const priceKurus = Math.round(l.price * 100);
  if (l.condition !== 'NEW') return { kind: 'campaign', ...plan(priceKurus, Math.min(USED_CAMPAIGN_INSTALLMENTS, max)) };
  const counts = (Object.keys(INSTALLMENT_RATES).map(Number) as InstallmentCount[]).filter((c) => c <= max);
  const rows = counts.map((count) => {
    // Oran binde tam sayıya çevrilir (0,125 → 125): 1,88 TL × 1,125 = 2,115 → 2,12 TL (kayan noktada 2,11 çıkıyordu)
    const perMille = Math.round(INSTALLMENT_RATES[count] * 1000);
    const totalKurus = Math.round((priceKurus * (1000 + perMille)) / 1000);
    return { ...plan(totalKurus, count), count };
  });
  return { kind: 'table', rows };
}

/** Peşin fiyatına (vade farksız) en çok taksit sayısı; tabloda yalnız tek çekim varsa null */
export function interestFreeRow(rows: InstallmentRow[]): InstallmentRow | null {
  return rows.filter((r) => r.count > 1 && INSTALLMENT_RATES[r.count] === 0).at(-1) ?? null;
}

// ───────────────────────── Kargoya verme süresi ─────────────────────────

/** Satıcı siparişi en geç bu kadar iş günü içinde kargoya verir (Satış ve İade Koşulları, karar #77) */
export const SHIP_WITHIN_BUSINESS_DAYS = 3;
/** Kargoya verildikten sonra tahmini teslim aralığı (iş günü). Kargo entegrasyonu yok: "tahmini" diye yazılır. */
export const DELIVERY_BUSINESS_DAYS = { min: 1, max: 3 } as const;

/** Takvim günü (Türkiye saatiyle): yıl, ay (1–12), gün */
export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

/** Verilen anın Türkiye'deki takvim günü (sunucu ya da tarayıcının saat diliminden bağımsız) */
export function istanbulDay(at: Date): CalendarDay {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(at)
    .reduce<Record<string, string>>((a, p) => ((a[p.type] = p.value), a), {});
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

/**
 * Takvim gününe iş günü ekler (cumartesi ve pazar sayılmaz). Resmî tatiller hesaba katılmaz: yalnız gösterimdir, sipariş
 * süresi sunucuda tutulur.
 */
export function addBusinessDays(from: CalendarDay, days: number): CalendarDay {
  const d = new Date(Date.UTC(from.year, from.month - 1, from.day));
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Bugün verilen siparişin en geç kargoya verileceği gün ve tahmini teslim aralığı */
export function shippingSchedule(now: Date): { shipBy: CalendarDay; deliveryFrom: CalendarDay; deliveryTo: CalendarDay } {
  const shipBy = addBusinessDays(istanbulDay(now), SHIP_WITHIN_BUSINESS_DAYS);
  return {
    shipBy,
    deliveryFrom: addBusinessDays(shipBy, DELIVERY_BUSINESS_DAYS.min),
    deliveryTo: addBusinessDays(shipBy, DELIVERY_BUSINESS_DAYS.max),
  };
}
