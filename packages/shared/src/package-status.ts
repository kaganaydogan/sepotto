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
 * `AUTO_RETURN_APPROVE_BUSINESS_DAYS` iş günü içinde yanıt vermezse İade edildi; karar #92: kargolama son gününden sonra
 * `AUTO_CANCEL_LATE_BUSINESS_DAYS` iş günü daha kargoya verilmeyen paket İptal; yönetimin `DISPUTE_DECIDE_BUSINESS_DAYS` iş günü
 * içinde karara bağlamadığı itiraz alıcı lehine kapanır (REFUND).
 *
 * Karar #92 · Sepotto (PLATFORM, yalnız yönetici): kargoya verilmemiş paketi iptal eder, takılı kalan kargoyu Teslim edildi sayar,
 * iade itirazında alıcıyı haklı bulursa reddedilmiş iadeyi İade edildi yapar (REFUND, Teslim edildi → İade edildi).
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
  | 'CANCEL' // alıcı ya da satıcı: kargoya verilmeden iptal (gerekçeli); stok `restocksOnCancel` ise geri gelir
  | 'DELIVER' // alıcı: teslim aldım (ya da sistem, AUTO_DELIVER_DAYS sonra)
  | 'REQUEST_RETURN' // alıcı: iade süresi içinde, gerekçeli
  | 'APPROVE_RETURN' // satıcı (ya da sistem, AUTO_RETURN_APPROVE_BUSINESS_DAYS sonra): tutar iade edilir, stok kendiliğinden artmaz
  | 'REJECT_RETURN' // satıcı: gerekçeli; paket Teslim edildi'ye döner, aynı paket için yeniden iade istenemez
  | 'REFUND'; // Sepotto ya da sistem: açık itirazda alıcı haklı, reddedilen iade kabul edilir (tutar iade edilir)

export type PackageActor = 'BUYER' | 'SELLER' | 'SYSTEM' | 'PLATFORM';

/** Geçmişte ve ekranlarda işlemi yapanın adı */
export const PACKAGE_ACTOR_LABELS: Record<PackageActor, string> = {
  BUYER: 'Alıcı',
  SELLER: 'Satıcı',
  SYSTEM: 'Sistem',
  PLATFORM: 'Sepotto',
};

const TRANSITIONS: Record<PackageAction, { from: readonly PackageStatus[]; to: PackageStatus; by: readonly PackageActor[] }> = {
  PREPARE: { from: ['PLACED'], to: 'PREPARING', by: ['SELLER'] },
  SHIP: { from: ['PLACED', 'PREPARING', 'SHIPPED'], to: 'SHIPPED', by: ['SELLER'] },
  CANCEL: { from: ['PLACED', 'PREPARING'], to: 'CANCELLED', by: ['BUYER', 'SELLER', 'PLATFORM', 'SYSTEM'] },
  DELIVER: { from: ['SHIPPED'], to: 'DELIVERED', by: ['BUYER', 'SYSTEM', 'PLATFORM'] },
  REQUEST_RETURN: { from: ['DELIVERED'], to: 'RETURN_REQUESTED', by: ['BUYER'] },
  APPROVE_RETURN: { from: ['RETURN_REQUESTED'], to: 'RETURNED', by: ['SELLER', 'SYSTEM'] },
  REJECT_RETURN: { from: ['RETURN_REQUESTED'], to: 'DELIVERED', by: ['SELLER'] },
  REFUND: { from: ['DELIVERED'], to: 'RETURNED', by: ['PLATFORM', 'SYSTEM'] },
};

export function canPackageTransition(action: PackageAction, from: PackageStatus, actor: PackageActor): boolean {
  const t = TRANSITIONS[action];
  return t.from.includes(from) && t.by.includes(actor);
}

export const packageTargetStatus = (action: PackageAction): PackageStatus => TRANSITIONS[action].to;

/** Ürünün satıcının elinde satılabilir hâlde kalmadığını söyleyen iptal gerekçeleri */
const NO_RESTOCK_REASONS: readonly string[] = ['OUT_OF_STOCK', 'DAMAGED'];

/**
 * İptal edilen adet ilana geri döner mi? "Stokta kalmadı" ve "Ürün hasar gördü" iptalinde dönmez: olmayan ürün yeniden satılmasın.
 * İadede stok hiç kendiliğinden artmaz: ürün henüz satıcıya ulaşmamıştır, kusurlu da olabilir; satıcı ilanın stoğunu kendisi artırır.
 */
export const restocksOnCancel = (reason: string | null | undefined): boolean => !reason || !NO_RESTOCK_REASONS.includes(reason);

/** Satıcının alıcı telefonunu gördüğü durumlar: gönderi hazırlanırken ve yoldayken (kargo etiketi, teslimat) */
export const BUYER_PHONE_STATUSES: readonly PackageStatus[] = ['PLACED', 'PREPARING', 'SHIPPED'];

// ───────────────────────── Süreler ─────────────────────────

/** Kargoya verilen paket bu kadar gün sonra kendiliğinden Teslim edildi sayılır (gerçek kargo bağlantısı yok) */
export const AUTO_DELIVER_DAYS = 14;
/** İade isteğine satıcı bu kadar iş günü içinde yanıt vermezse iade kendiliğinden onaylanır */
export const AUTO_RETURN_APPROVE_BUSINESS_DAYS = 3;
/** Karar #92: kargolama son gününden sonra bu kadar iş günü daha kargoya verilmeyen paket kendiliğinden iptal edilir */
export const AUTO_CANCEL_LATE_BUSINESS_DAYS = 3;
/** Karar #92: iadesi reddedilen alıcı, redden sonra bu kadar gün içinde bir kez Sepotto'ya itiraz edebilir */
export const DISPUTE_DAYS = 7;
/** Karar #92: yönetim itirazı bu kadar iş günü içinde karara bağlamazsa itiraz alıcı lehine kapanır */
export const DISPUTE_DECIDE_BUSINESS_DAYS = 5;

/**
 * İade süresi teslimden başlar (2026-12-10, Satış ve İade Koşulları):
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

/** Kendiliğinden iptal günü: kargolama son gününden 3 iş günü sonra; o gün de geçince (ertesi gün) iptal edilir */
export const autoCancelDay = (shipBy: CalendarDay): CalendarDay => addBusinessDays(shipBy, AUTO_CANCEL_LATE_BUSINESS_DAYS);

/** İtirazın son anı: redden tam `DISPUTE_DAYS` gün sonra */
export const disputeDeadline = (rejectedAt: Date): Date => new Date(rejectedAt.getTime() + DISPUTE_DAYS * DAY_MS);

/** İtirazın kendiliğinden alıcı lehine kapanacağı gün: itirazın Türkiye'deki gününden 5 iş günü sonra; o gün bitince */
export const autoDisputeDecideDay = (disputedAt: Date): CalendarDay => addBusinessDays(istanbulDay(disputedAt), DISPUTE_DECIDE_BUSINESS_DAYS);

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
