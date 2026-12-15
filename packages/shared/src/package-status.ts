/**
 * Sipariş paketi durum makinesi (karar #86) — tek doğruluk kaynağı.
 * Sipariş satıcı başına paketlere bölünür; her paketin durumu ayrı ilerler. Sunucu her geçişi `canPackageTransition` ile
 * denetler, arayüz aynı fonksiyonla hangi düğmenin görüneceğine karar verir.
 *
 *   PLACED ──PREPARE──▶ PREPARING ──SHIP──▶ SHIPPED ──DELIVER──▶ DELIVERED ──REQUEST_RETURN──▶ RETURN_REQUESTED ──APPROVE_RETURN──▶ RETURNED
 *     │  └──────────────SHIP───────────────▲                          ▲                                │
 *     └──CANCEL──▶ CANCELLED ◀──CANCEL── PREPARING                     └──────────REJECT_RETURN─────────┘
 *
 * Kendiliğinden geçişler (sistem): kargoya verildikten `AUTO_DELIVER_DAYS` gün sonra Teslim edildi; iade isteğine satıcı
 * `AUTO_RETURN_APPROVE_BUSINESS_DAYS` iş günü içinde yanıt vermezse İade edildi.
 */
import { addBusinessDays, istanbulDay, type CalendarDay } from './installments.js';

export const PACKAGE_STATUSES = ['PLACED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED'] as const;
export type PackageStatus = (typeof PACKAGE_STATUSES)[number];

/** Alıcının gördüğü ad */
export const PACKAGE_STATUS_LABELS: Record<PackageStatus, string> = {
  PLACED: 'Sipariş alındı',
  PREPARING: 'Hazırlanıyor',
  SHIPPED: 'Kargoda',
  DELIVERED: 'Teslim edildi',
  CANCELLED: 'İptal edildi',
  RETURN_REQUESTED: 'İade istendi',
  RETURNED: 'İade edildi',
};

export type PackageAction =
  | 'PREPARE' // satıcı: hazırlamaya başla
  | 'SHIP' // satıcı: kargoya verdim (firma + takip no); kargodayken takip no düzeltme de bu işlemdir
  | 'CANCEL' // alıcı ya da satıcı: kargoya verilmeden iptal (gerekçeli), stok geri gelir
  | 'DELIVER' // alıcı: teslim aldım (ya da sistem, AUTO_DELIVER_DAYS sonra)
  | 'REQUEST_RETURN' // alıcı: iade süresi içinde, gerekçeli
  | 'APPROVE_RETURN' // satıcı (ya da sistem, AUTO_RETURN_APPROVE_BUSINESS_DAYS sonra): stok geri gelir, tutar iade edilir
  | 'REJECT_RETURN'; // satıcı: gerekçeli; paket Teslim edildi'ye döner, aynı paket için yeniden iade istenemez

export type PackageActor = 'BUYER' | 'SELLER' | 'SYSTEM';

const TRANSITIONS: Record<PackageAction, { from: readonly PackageStatus[]; to: PackageStatus; by: readonly PackageActor[] }> = {
  PREPARE: { from: ['PLACED'], to: 'PREPARING', by: ['SELLER'] },
  SHIP: { from: ['PLACED', 'PREPARING', 'SHIPPED'], to: 'SHIPPED', by: ['SELLER'] },
  CANCEL: { from: ['PLACED', 'PREPARING'], to: 'CANCELLED', by: ['BUYER', 'SELLER'] },
  DELIVER: { from: ['SHIPPED'], to: 'DELIVERED', by: ['BUYER', 'SYSTEM'] },
  REQUEST_RETURN: { from: ['DELIVERED'], to: 'RETURN_REQUESTED', by: ['BUYER'] },
  APPROVE_RETURN: { from: ['RETURN_REQUESTED'], to: 'RETURNED', by: ['SELLER', 'SYSTEM'] },
  REJECT_RETURN: { from: ['RETURN_REQUESTED'], to: 'DELIVERED', by: ['SELLER'] },
};

export function canPackageTransition(action: PackageAction, from: PackageStatus, actor: PackageActor): boolean {
  const t = TRANSITIONS[action];
  return t.from.includes(from) && t.by.includes(actor);
}

export const packageTargetStatus = (action: PackageAction): PackageStatus => TRANSITIONS[action].to;
export const packageSourceStatuses = (action: PackageAction): readonly PackageStatus[] => TRANSITIONS[action].from;

/** Stoğun ilana geri döndüğü durumlar (iptal, onaylanan iade) */
export const STOCK_RETURNING_STATUSES: readonly PackageStatus[] = ['CANCELLED', 'RETURNED'];

// ───────────────────────── Süreler ─────────────────────────

/** Kargoya verilen paket bu kadar gün sonra kendiliğinden Teslim edildi sayılır (gerçek kargo bağlantısı yok) */
export const AUTO_DELIVER_DAYS = 14;
/** İade isteğine satıcı bu kadar iş günü içinde yanıt vermezse iade kendiliğinden onaylanır */
export const AUTO_RETURN_APPROVE_BUSINESS_DAYS = 3;

/**
 * İade süresi teslimden başlar (ürün kararı 2026-12-10, Satış ve İade Koşulları):
 *   - Pakette sıfır ürün varsa 14 gün (cayma hakkı).
 *   - Yalnız ikinci el ürün varsa 3 gün.
 * "Vazgeçtim" (gerekçesiz cayma) yalnız paketteki BÜTÜN ürünler sıfırsa seçilebilir; ikinci elde yalnız kusur, açıklamaya
 * uymama ya da yanlış ürün. İade paket bütünüyle yapılır (tek ürün seçilmez).
 */
export const RETURN_DAYS = { NEW: 14, USED: 3 } as const;

export interface ReturnPolicy {
  days: number;
  allowChangeOfMind: boolean;
}

export function returnPolicyOf(conditions: readonly ('NEW' | 'USED' | null)[]): ReturnPolicy {
  const anyNew = conditions.some((c) => c === 'NEW');
  const allNew = conditions.length > 0 && conditions.every((c) => c === 'NEW');
  return { days: anyNew ? RETURN_DAYS.NEW : RETURN_DAYS.USED, allowChangeOfMind: allNew };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** İade isteğinin son anı: teslimden tam `days` gün sonra */
export const returnDeadline = (deliveredAt: Date, days: number): Date => new Date(deliveredAt.getTime() + days * DAY_MS);

/** Kendiliğinden teslim anı */
export const autoDeliverAt = (shippedAt: Date): Date => new Date(shippedAt.getTime() + AUTO_DELIVER_DAYS * DAY_MS);

/** Kendiliğinden iade onayı günü: isteğin Türkiye'deki gününden 3 iş günü sonra; o gün bitince (ertesi gün) onaylanır */
export const autoReturnApproveDay = (requestedAt: Date): CalendarDay =>
  addBusinessDays(istanbulDay(requestedAt), AUTO_RETURN_APPROVE_BUSINESS_DAYS);

/** a, b'den sonraki bir takvim günü mü */
export const dayAfter = (a: CalendarDay, b: CalendarDay): boolean =>
  a.year * 10_000 + a.month * 100 + a.day > b.year * 10_000 + b.month * 100 + b.day;

/** "2026-12-14" → takvim günü */
export const parseIsoDay = (s: string): CalendarDay => {
  const [year, month, day] = s.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
};

/** Satıcı kargoya son günü kaçırdı mı (Türkiye günüyle; son gün bitmeden geç sayılmaz) */
export const isShipLate = (status: PackageStatus, shipBy: string, now: Date): boolean =>
  (status === 'PLACED' || status === 'PREPARING') && dayAfter(istanbulDay(now), parseIsoDay(shipBy));
