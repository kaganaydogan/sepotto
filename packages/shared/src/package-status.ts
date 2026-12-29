/**
 * Sipariş paketi durum makinesi (karar #86, #124, #125) — tek doğruluk kaynağı.
 * Sipariş satıcı başına paketlere bölünür; her paketin durumu ayrı ilerler. Sunucu her geçişi `canPackageTransition` ile
 * denetler, arayüz aynı kurallarla hangi düğmenin görüneceğine karar verir.
 *
 *   Teslimat:  PLACED ─PREPARE▶ PREPARING ─SHIP▶ SHIPPED ─DELIVER▶ DELIVERED
 *              PLACED / PREPARING ─CANCEL▶ CANCELLED
 *   Ulaşmayan: SHIPPED ─REPORT_MISSING▶ NOT_DELIVERED ─RESEND▶ SHIPPED | ─DELIVER▶ DELIVERED | ─REFUND_PACKAGE▶ CANCELLED
 *   İade:      DELIVERED ─REQUEST_RETURN▶ RETURN_REQUESTED ─APPROVE_RETURN▶ RETURN_APPROVED ─SHIP_RETURN▶ RETURN_SHIPPED ─REFUND_RETURN▶ RETURNED
 *              RETURN_REQUESTED ─REJECT_RETURN▶ DELIVERED; istek ya da onay ─WITHDRAW_RETURN▶ DELIVERED
 *
 * İade ürün seçilerek istenir: paketin bir kısmı iade edildiyse tutar ödenince paket Teslim edildi'ye döner (kalan ürünler alıcıdadır, süresi
 * içinde onlar için de iade istenebilir); bütün ürünler iade edildiyse İade edildi olur. Bir pakette aynı anda tek iade sürer.
 *
 * Kendiliğinden geçişler (sistem):
 *   - Kargodan `AUTO_DELIVER_DAYS` gün sonra Teslim edildi (alıcı "Paket ulaşmadı" dediyse işlemez).
 *   - Kargolama son gününden `AUTO_CANCEL_LATE_BUSINESS_DAYS` iş günü sonra hâlâ kargoya verilmeyen paket İptal (karar #92).
 *   - Satıcının `AUTO_RETURN_APPROVE_BUSINESS_DAYS` iş günü yanıtlamadığı iade onaylanır.
 *   - Alıcının `RETURN_SHIP_DAYS` gün içinde göndermediği onaylı iade kapanır; satıcının `AUTO_RETURN_REFUND_DAYS` gün içinde sonuçlandırmadığı
 *     iadenin tutarı ödenir.
 *   - Satıcının `MISSING_ANSWER_BUSINESS_DAYS` iş günü yanıtlamadığı "ulaşmadı" bildirimi Sepotto'ya geçer.
 *   - Sepotto'nun `DISPUTE_DECIDE_BUSINESS_DAYS` iş günü karara bağlamadığı anlaşmazlık alıcı lehine kapanır.
 */
import { addBusinessDays, istanbulDay, type CalendarDay } from './installments.js';

export const PACKAGE_STATUSES = [
  'PLACED',
  'PREPARING',
  'SHIPPED',
  'NOT_DELIVERED',
  'DELIVERED',
  'CANCELLED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
  'RETURNED',
] as const;
export type PackageStatus = (typeof PACKAGE_STATUSES)[number];

/** Alıcının gördüğü ad */
export const PACKAGE_STATUS_LABELS: Record<PackageStatus, string> = {
  PLACED: 'Sipariş alındı',
  PREPARING: 'Hazırlanıyor',
  SHIPPED: 'Kargoda',
  NOT_DELIVERED: 'Ulaşmadı',
  DELIVERED: 'Teslim edildi',
  CANCELLED: 'İptal edildi',
  RETURN_REQUESTED: 'İade istendi',
  RETURN_APPROVED: 'İade onaylandı',
  RETURN_SHIPPED: 'İade kargoda',
  RETURNED: 'İade edildi',
};

/** Süren paket: hesap kapatma, mesajlaşma ve "devam eden" sayıları */
export const OPEN_PACKAGE_STATUSES = [
  'PLACED',
  'PREPARING',
  'SHIPPED',
  'NOT_DELIVERED',
  'RETURN_REQUESTED',
  'RETURN_APPROVED',
  'RETURN_SHIPPED',
] as const satisfies readonly PackageStatus[];

/** Sıranın satıcıda olduğu durumlar ("İşlem bekleyen") */
export const SELLER_TURN_STATUSES = [
  'PLACED',
  'PREPARING',
  'NOT_DELIVERED',
  'RETURN_REQUESTED',
  'RETURN_SHIPPED',
] as const satisfies readonly PackageStatus[];

/** İadesi süren paket */
export const RETURN_STATUSES = ['RETURN_REQUESTED', 'RETURN_APPROVED', 'RETURN_SHIPPED'] as const satisfies readonly PackageStatus[];

export type PackageAction =
  | 'PREPARE' // satıcı: hazırlamaya başla
  | 'SHIP' // satıcı: kargoya verdim (firma + takip no); kargodayken takip no düzeltme de bu işlemdir
  | 'CANCEL' // alıcı, satıcı, Sepotto ya da sistem: kargoya verilmeden iptal (gerekçeli); stok `restocksOnCancel` ise geri gelir
  | 'DELIVER' // alıcı: teslim aldım (ya da sistem, AUTO_DELIVER_DAYS sonra; ya da Sepotto)
  | 'REPORT_MISSING' // alıcı: paket ulaşmadı (gerekçeli); kendiliğinden teslim durur
  | 'RESEND' // satıcı: ulaşmayan paketi yeni takip numarasıyla yeniden gönderdi
  | 'REFUND_PACKAGE' // satıcı (yalnız ulaşmayanda), Sepotto ya da sistem: kargodaki paketin tutarı iade edilir, stok geri gelmez
  | 'REQUEST_RETURN' // alıcı: iade süresi içinde, ürün seçerek, gerekçeli
  | 'APPROVE_RETURN' // satıcı (iade adresi ve kargo firmasıyla) ya da sistem
  | 'REJECT_RETURN' // satıcı: gerekçeli; aynı ürünler için yeniden iade istenemez
  | 'GRANT_RETURN' // Sepotto ya da sistem: itirazda alıcı haklı, reddedilen iade onaylanır
  | 'WITHDRAW_RETURN' // alıcı vazgeçti ya da süresinde göndermedi (sistem)
  | 'SHIP_RETURN' // alıcı: iade ürünü kargoya verdim; takip no düzeltme de bu işlemdir
  | 'REFUND_RETURN' // satıcı teslim aldı, süresi doldu (sistem) ya da Sepotto alıcıyı haklı buldu: tutar iade edilir
  | 'DENY_RETURN'; // Sepotto: iade edilen üründeki sorunda satıcı haklı, iade kabul edilmedi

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
  DELIVER: { from: ['SHIPPED', 'NOT_DELIVERED'], to: 'DELIVERED', by: ['BUYER', 'SYSTEM', 'PLATFORM'] },
  REPORT_MISSING: { from: ['SHIPPED'], to: 'NOT_DELIVERED', by: ['BUYER'] },
  RESEND: { from: ['NOT_DELIVERED'], to: 'SHIPPED', by: ['SELLER'] },
  REFUND_PACKAGE: { from: ['SHIPPED', 'NOT_DELIVERED'], to: 'CANCELLED', by: ['SELLER', 'PLATFORM', 'SYSTEM'] },
  REQUEST_RETURN: { from: ['DELIVERED'], to: 'RETURN_REQUESTED', by: ['BUYER'] },
  APPROVE_RETURN: { from: ['RETURN_REQUESTED'], to: 'RETURN_APPROVED', by: ['SELLER', 'SYSTEM'] },
  REJECT_RETURN: { from: ['RETURN_REQUESTED'], to: 'DELIVERED', by: ['SELLER'] },
  GRANT_RETURN: { from: ['DELIVERED'], to: 'RETURN_APPROVED', by: ['PLATFORM', 'SYSTEM'] },
  WITHDRAW_RETURN: { from: ['RETURN_REQUESTED', 'RETURN_APPROVED'], to: 'DELIVERED', by: ['BUYER', 'SYSTEM'] },
  SHIP_RETURN: { from: ['RETURN_APPROVED', 'RETURN_SHIPPED'], to: 'RETURN_SHIPPED', by: ['BUYER'] },
  // Satıcının iade adresi yoksa ürün istenmeden ödenir: o yüzden istek ve itiraz durumundan da geçer
  REFUND_RETURN: { from: ['RETURN_REQUESTED', 'RETURN_SHIPPED', 'DELIVERED'], to: 'RETURNED', by: ['SELLER', 'PLATFORM', 'SYSTEM'] },
  DENY_RETURN: { from: ['RETURN_SHIPPED'], to: 'DELIVERED', by: ['PLATFORM'] },
};

export function canPackageTransition(action: PackageAction, from: PackageStatus, actor: PackageActor): boolean {
  const t = TRANSITIONS[action];
  if (action === 'REFUND_PACKAGE' && actor === 'SELLER') return from === 'NOT_DELIVERED';
  if (action === 'REFUND_RETURN' && actor === 'SELLER') return from === 'RETURN_SHIPPED';
  return t.from.includes(from) && t.by.includes(actor);
}

/** Geçişin vardığı durum. `partial`: iadeden sonra pakette alıcıda kalan ürün var (paket Teslim edildi'ye döner). */
export const packageTargetStatus = (action: PackageAction, partial = false): PackageStatus =>
  action === 'REFUND_RETURN' && partial ? 'DELIVERED' : TRANSITIONS[action].to;

/** Ürünün satıcının elinde satılabilir hâlde kalmadığını söyleyen iptal gerekçeleri */
const NO_RESTOCK_REASONS: readonly string[] = ['OUT_OF_STOCK', 'DAMAGED', 'NOT_DELIVERED'];

/**
 * İptal edilen adet ilana geri döner mi? "Stokta kalmadı" ve "Ürün hasar gördü" iptalinde dönmez: olmayan ürün yeniden satılmasın.
 * Kargoya verilmiş paketin tutarı iade edilince de dönmez (ürün satıcıda değil). İadede satıcı, ürünü teslim alırken kendisi seçer.
 */
export const restocksOnCancel = (reason: string | null | undefined): boolean => !reason || !NO_RESTOCK_REASONS.includes(reason);

/** Satıcının alıcı telefonunu gördüğü durumlar: gönderi hazırlanırken ve yoldayken (kargo etiketi, teslimat) */
export const BUYER_PHONE_STATUSES: readonly PackageStatus[] = ['PLACED', 'PREPARING', 'SHIPPED', 'NOT_DELIVERED'];

// ───────────────────────── Süreler ─────────────────────────

/** Kargoya verilen paket bu kadar gün sonra kendiliğinden Teslim edildi sayılır (gerçek kargo bağlantısı yok) */
export const AUTO_DELIVER_DAYS = 14;
/** İade isteğine satıcı bu kadar iş günü içinde yanıt vermezse iade kendiliğinden onaylanır */
export const AUTO_RETURN_APPROVE_BUSINESS_DAYS = 3;
/** Karar #92: kargolama son gününden sonra bu kadar iş günü daha kargoya verilmeyen paket kendiliğinden iptal edilir */
export const AUTO_CANCEL_LATE_BUSINESS_DAYS = 3;
/** Karar #124: onaylanan iadede alıcı ürünü bu kadar gün içinde kargoya verir; vermezse iade kapanır */
export const RETURN_SHIP_DAYS = 14;
/** Karar #124: kargoya verilen iadeyi satıcı bu kadar gün içinde teslim almaz ya da sorun bildirmezse tutar kendiliğinden iade edilir */
export const AUTO_RETURN_REFUND_DAYS = 10;
/** Karar #125: "Kargo takibinde hareket yok" kargoya verildikten bu kadar iş günü sonra seçilebilir */
export const NO_MOVEMENT_BUSINESS_DAYS = 3;
/** Karar #125: ulaşmayan pakete satıcı bu kadar iş günü içinde yanıt vermezse Sepotto devreye girer */
export const MISSING_ANSWER_BUSINESS_DAYS = 3;
/** Karar #92: iadesi reddedilen alıcı, redden sonra bu kadar gün içinde bir kez Sepotto'ya itiraz edebilir */
export const DISPUTE_DAYS = 7;
/** Karar #92: yönetim anlaşmazlığı bu kadar iş günü içinde karara bağlamazsa alıcı lehine kapanır */
export const DISPUTE_DECIDE_BUSINESS_DAYS = 5;

/**
 * İade süresi teslimden başlar (2026-12-10, Satış ve İade Koşulları):
 *   - Pakette sıfır ürün varsa 14 gün (cayma hakkı).
 *   - Yalnız ikinci el ürün varsa 3 gün.
 * "Vazgeçtim" (gerekçesiz cayma) yalnız iade için SEÇİLEN bütün ürünler sıfırsa kullanılabilir; ikinci elde yalnız kusur, açıklamaya
 * uymama ya da yanlış ürün (karar #124).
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

/** İadenin süreleri durdurduğu zamanı hesaplamak için gerekenler */
export interface ReturnTimes {
  id: string;
  status: string;
  requestedAt: Date;
  rejectedAt: Date | null;
  closedAt: Date | null;
  disputes: readonly { openedAt: Date; resolvedAt: Date | null }[];
}

/**
 * Karar #124: pakette iade ya da itirazı sürerken öbür ürünler için istek gönderilemez; o zaman öbür ürünlerin süresinden sayılmaz. `from`:
 * sürenin başladığı an, `end`: durmasaydı biteceği an. Süre bittikten sonra başlayan iş onu yeniden açmaz; vazgeçilen iade süreyi uzatmaz.
 */
export function extendedDeadline(from: Date, end: Date, returns: readonly ReturnTimes[]): Date {
  const busy = returns.flatMap((r) => {
    const over = r.status === 'REFUNDED' ? r.closedAt : r.status === 'REJECTED' ? r.rejectedAt : null;
    if (!over) return [];
    const later = r.disputes.flatMap((d) => (d.resolvedAt && d.openedAt >= over ? [[d.openedAt, d.resolvedAt] as const] : []));
    return [[r.requestedAt, over] as const, ...later];
  });
  busy.sort((a, b) => a[0].getTime() - b[0].getTime());
  let until = end.getTime();
  for (const [start, stop] of busy) if (start >= from && start.getTime() <= until) until += Math.max(0, stop.getTime() - start.getTime());
  return new Date(until);
}

/** Paketin iade süresinin son anı: teslimden `days` gün sonra, başka iadenin sürdüğü zaman sayılmadan */
export const packageReturnDeadline = (deliveredAt: Date, days: number, returns: readonly ReturnTimes[]): Date =>
  extendedDeadline(deliveredAt, returnDeadline(deliveredAt, days), returns);

/** Reddedilen iadeye itirazın son anı: aynı kural, paketteki öbür iadelerle */
export const returnDisputeDeadline = (r: ReturnTimes & { rejectedAt: Date }, returns: readonly ReturnTimes[]): Date =>
  extendedDeadline(r.rejectedAt, disputeDeadline(r.rejectedAt), returns.filter((x) => x.id !== r.id));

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

const plusDays = (d: CalendarDay, n: number): CalendarDay => {
  const x = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() };
};

/** Onaylanan iadeyi kargoya vermenin son günü; o gün bitince iade kapanır */
export const returnShipDay = (approvedAt: Date): CalendarDay => plusDays(istanbulDay(approvedAt), RETURN_SHIP_DAYS);

/** Satıcının iadeyi teslim almasının son günü; o gün bitince tutar kendiliğinden iade edilir */
export const autoReturnRefundDay = (shippedAt: Date): CalendarDay => plusDays(istanbulDay(shippedAt), AUTO_RETURN_REFUND_DAYS);

/** Satıcının ulaşmayan pakete yanıtının son günü; o gün bitince Sepotto devreye girer */
export const missingAnswerDay = (openedAt: Date): CalendarDay => addBusinessDays(istanbulDay(openedAt), MISSING_ANSWER_BUSINESS_DAYS);

/** "Kargo takibinde hareket yok"un seçilebildiği ilk gün */
export const noMovementDay = (shippedAt: Date): CalendarDay => addBusinessDays(istanbulDay(shippedAt), NO_MOVEMENT_BUSINESS_DAYS);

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

// ───────────────────────── İade tutarı ─────────────────────────

/** İade tutarının hesaplandığı paket bilgisi (tutarlar TL) */
export interface RefundBasis {
  /** Alıcının paket için ödediği: ürünler + kargo + vade farkının payı */
  paidTotal: number;
  itemsTotal: number;
  shippingFee: number;
  items: readonly { id: string; unitPrice: number; quantity: number; returnedQuantity: number }[];
}

const kurus = (tl: number) => Math.round(tl * 100);

/** Bu adetler iade edilmiş olsaydı toplam kaç kuruş ödenirdi */
function refundedKurus(p: RefundBasis, quantityOf: (i: RefundBasis['items'][number]) => number): number {
  const paid = kurus(p.paidTotal);
  if (p.items.every((i) => quantityOf(i) >= i.quantity)) return paid;
  const goods = p.items.reduce((sum, i) => sum + kurus(i.unitPrice) * quantityOf(i), 0);
  const own = kurus(p.itemsTotal) + kurus(p.shippingFee);
  const extra = Math.max(0, paid - own);
  return goods + (own > 0 ? Math.floor((goods * extra) / own) : 0);
}

/**
 * Karar #124 · seçilen ürünlerin iade tutarı: ürünlerin fiyatı + vade farkından düşen pay. Paketteki SON ürün de iade ediliyorsa kargo ücreti ve
 * kalan kuruşlar eklenir: iadelerin toplamı ödenen tutara kuruşu kuruşuna eşittir.
 */
export function returnRefund(p: RefundBasis, selected: ReadonlyMap<string, number>): number {
  const before = p.items.some((i) => i.returnedQuantity > 0) ? refundedKurus(p, (i) => i.returnedQuantity) : 0;
  const after = refundedKurus(p, (i) => i.returnedQuantity + (selected.get(i.id) ?? 0));
  return (after - before) / 100;
}
