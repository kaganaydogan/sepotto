import { z } from 'zod';
import { REPORT_PRESETS, type DayRange, type ReportPreset } from '../report-range.js';
import type { AdminOrderStage } from './admin-orders.js';
import type { ModerationStatus } from './admin-listings.js';
import type { ReportReason, ReportStatus } from './reports.js';
import { DAY_ORDER_ERROR, dayOrder, isoDayField } from './day.js';

/**
 * Karar #94 · Yönetim › Raporlar (yalnız Sistem Yöneticisi). Yalnız sayı ve tutar döner; ad, e-posta, sipariş no yok.
 * Her sayı, açtığı listedeki kayıt sayısıyla aynı kurala göre hesaplanır.
 */

/**
 * GET /admin/statistics?aralik=30 ya da ?from=&to= (CSV: /admin/statistics/export aynı sorguyla). İki tarih de verilirse aralık odur;
 * hiçbiri verilmezse son 30 gün. En çok 366 gün; ilerideki günler bugüne çekilir (servis).
 */
export const statisticsQuerySchema = z
  .object({
    aralik: z.enum(REPORT_PRESETS, { error: 'Geçersiz aralık' }).optional(),
    from: isoDayField,
    to: isoDayField,
  })
  .refine((v) => !v.from === !v.to, { path: ['to'], message: 'Başlangıç ve bitiş birlikte verilir' })
  .refine(dayOrder, DAY_ORDER_ERROR);
export type StatisticsQuery = z.infer<typeof statisticsQuerySchema>;

/** Bir günün sayıları */
export interface StatisticsDay {
  day: string;
  /** Kayıt olan üye */
  members: number;
  /** İlk kez onaya gelen ilan (taslak ve silinen sayılmaz: İlanlar listesiyle aynı) */
  listings: number;
  orders: number;
  /** Ödenen toplam, TL (kargo ve vade farkı dahil; iptal ve iade düşülmez) */
  revenue: number;
  reports: number;
}
export const STATISTICS_METRICS = ['members', 'listings', 'orders', 'revenue', 'reports'] as const;
export type StatisticsMetric = (typeof STATISTICS_METRICS)[number];
export const STATISTICS_METRIC_LABELS: Record<StatisticsMetric, string> = {
  members: 'Yeni üye',
  listings: 'Yeni ilan',
  orders: 'Sipariş',
  revenue: 'Sipariş tutarı',
  reports: 'Şikâyet',
};

/** Onaya geliş ile karar arasındaki süre dilimleri (hafta sonu iş günü sayılmaz) */
export const REVIEW_SPEEDS = ['sameDay', 'oneDay', 'twoDays', 'longer'] as const;
export type ReviewSpeed = (typeof REVIEW_SPEEDS)[number];

export interface Statistics {
  /** Bugün (Türkiye günü, sunucunun saatiyle) */
  today: string;
  range: DayRange & { preset: ReportPreset | null };
  /** `complete: false` → önceki dönem sitenin ilk kaydından öncesine taşıyor, yüzde yazılmaz */
  previous: DayRange & { complete: boolean };
  /** Aralığın her günü (kaydı olmayan gün 0) */
  days: StatisticsDay[];
  /** Önceki dönemin günleri; `days` ile aynı sırada, kısa aya denk gelirse daha az */
  previousDays: StatisticsDay[];
  /** Aralıktaki yeni ilanların bugünkü durumu */
  listings: Record<ModerationStatus, number>;
  /** Aralıktaki yeni ilanlar ana kategoriye göre, çoktan aza */
  categories: { id: string; name: string; count: number }[];
  /** Aralıktaki siparişlerin paketleri aşamaya göre (Siparişler listesi paket paketidir) */
  packages: Record<AdminOrderStage, number>;
  /** Aralıkta şikâyet gelen vakalar duruma göre (Şikâyetler listesi vaka vakadır) */
  cases: Record<ReportStatus, number>;
  /** Aralıktaki şikâyetlerin nedenleri, çoktan aza */
  reasons: { reason: ReportReason; count: number }[];
  /** Aralıkta verilen ilan kararları */
  review: { decisions: number; medianMinutes: number | null; speeds: Record<ReviewSpeed, number> };
  /** Aralıkta kaydolan üyelerin bugüne kadar yaptıkları */
  memberSteps: { registered: number; verified: number; ordered: number; listed: number };
}

/** GET /admin/statistics/recent: Genel bakış › Son 14 gün */
export const RECENT_DAYS = 14;
export interface RecentStatistics {
  days: StatisticsDay[];
}
