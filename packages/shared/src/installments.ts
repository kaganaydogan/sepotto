import type { ItemCondition } from './schemas/listings.js';

/*
 * Karar #81 · Taksit ve kargo süresi. Kuralın TEK YERİ: İlan Detay gösterir, ödeme adımı aynısını kullanır.
 * Gerçek ödeme yoktur, kart bilgisi hiçbir yerde istenmez (karar #64): taksit yalnız gösterimdir.
 *
 *   - Kategoride taksit yasaksa (BDDK; ör. cep telefonu, sıfır ya da ikinci el): taksit yok. Sitedeki ikinci el telefon bireyden
 *     satılır; yenilenmiş telefona tanınan istisna yalnız yetkili satıcı içindir.
 *   - İkinci el: yalnız "Peşin fiyatına 3 taksit · Sepotto kampanyası" (taksit farkını site karşılar; alıcıya komisyon yazılmaz).
 *   - Sıfır: tablo. 2 ve 3 taksit peşin fiyatına, 6–12 taksit vade farklı. En fazla 12 taksit (BDDK'nın genel sınırı).
 *
 * "Kampanya" ifadesi kurallar belgesindeki "kupon/kampanya kapsam dışı" maddesinin bilinçli istisnasıdır (karar #81): kupon
 * kodu ya da indirim yoktur, yalnız sitenin taksit farkını karşıladığı söylenir.
 */

/** Taksit sayısı → vade farkı oranı (toplam üzerine). Bankalar arası ortalamaya yakın, yalnız gösterim içindir. */
export const INSTALLMENT_RATES = { 1: 0, 2: 0, 3: 0, 6: 0.06, 9: 0.09, 12: 0.125 } as const;
export type InstallmentCount = keyof typeof INSTALLMENT_RATES;
/** İkinci el kampanyası: peşin fiyatına bu kadar taksit */
export const USED_CAMPAIGN_INSTALLMENTS = 3;

export interface InstallmentRow {
  count: InstallmentCount;
  /**
   * Aylık taksit, kuruşa AŞAĞI yuvarlı; artan kuruş son taksite eklenir (bankaların uygulaması). Böylece "peşin fiyatına"
   * taksitlerin toplamı fiyatı aşmaz. Tek çekimde toplamla aynı.
   */
  monthly: number;
  total: number;
}

export type InstallmentOffer =
  /** Kategoride kredi kartına taksit yasak */
  | { kind: 'none' }
  /** İkinci el: yalnız peşin fiyatına 3 taksit */
  | { kind: 'campaign'; count: typeof USED_CAMPAIGN_INSTALLMENTS; monthly: number }
  /** Sıfır: taksit tablosu (ilk satır tek çekim) */
  | { kind: 'table'; rows: InstallmentRow[] };

const kurus = (n: number) => Math.round(n * 100) / 100;
/** Toplamın taksit sayısına bölümü, kuruşa aşağı yuvarlı (kayan nokta için tam sayı kuruşla hesaplanır) */
const monthlyOf = (total: number, count: number) => Math.floor(Math.round(total * 100) / count) / 100;

/**
 * İlanın taksit seçeneği. `condition` boşsa (karar #69 öncesi ilan) ikinci el sayılır: sıfır ürüne tanınan vade farklı tablo, durumu
 * bilinmeyen ürüne verilmez. `noInstallments`: ilanın alt kategorisi ya da ana kategorisi taksitsiz işaretli.
 */
export function installmentOffer(l: { price: number; condition: ItemCondition | null; noInstallments: boolean }): InstallmentOffer {
  if (l.noInstallments) return { kind: 'none' };
  if (l.condition !== 'NEW') {
    return { kind: 'campaign', count: USED_CAMPAIGN_INSTALLMENTS, monthly: monthlyOf(l.price, USED_CAMPAIGN_INSTALLMENTS) };
  }
  const rows = (Object.keys(INSTALLMENT_RATES).map(Number) as InstallmentCount[]).map((count) => {
    const total = kurus(l.price * (1 + INSTALLMENT_RATES[count]));
    return { count, total, monthly: monthlyOf(total, count) };
  });
  return { kind: 'table', rows };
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
