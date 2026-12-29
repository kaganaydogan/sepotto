import {
  autoDisputeDecideDay,
  autoReturnApproveDay,
  autoReturnRefundDay,
  missingAnswerDay,
  packageReturnDeadline,
  returnDisputeDeadline,
  returnPolicyOf,
  returnRefund,
  returnShipDay,
  type CalendarDay,
  type DisputeView,
  type PackageActor,
  type PackageCoreView,
  type PackageStatus,
  type ReturnAddress,
  type ReturnView,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { photoUrl } from '../listings/listings.service.js';
import { MY_REVIEW_SELECT, toMyReview } from '../reviews/review-view.js';

const DISPUTE_SELECT = {
  kind: true,
  openedBy: true,
  openedAt: true,
  reason: true,
  note: true,
  resolvedAt: true,
  outcome: true,
  resolvedBy: true,
  decisionNote: true,
} satisfies Prisma.DisputeSelect;

/** Alıcı ve satıcı ekranlarının okuduğu paket alanları. Adres ve kart bilgisi burada YOK: onları çağıran ayrıca seçer. */
export const PACKAGE_CORE_SELECT = {
  id: true,
  status: true,
  itemsTotal: true,
  shippingFee: true,
  shipBy: true,
  carrier: true,
  trackingNo: true,
  shippedAt: true,
  deliveredAt: true,
  cancelledAt: true,
  cancelledBy: true,
  cancelReason: true,
  cancelNote: true,
  returns: {
    orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      status: true,
      reason: true,
      note: true,
      requestedAt: true,
      rejectedAt: true,
      rejectReason: true,
      approvedAt: true,
      carrier: true,
      address: true,
      trackingNo: true,
      shippedAt: true,
      closedAt: true,
      restocked: true,
      items: { select: { itemId: true, quantity: true }, orderBy: { itemId: 'asc' } },
      disputes: { select: DISPUTE_SELECT, orderBy: { openedAt: 'asc' } },
    },
  },
  issues: {
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { reason: true, note: true, openedAt: true, resolvedAt: true, disputes: { select: DISPUTE_SELECT, orderBy: { openedAt: 'desc' }, take: 1 } },
  },
  items: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      listingNo: true,
      title: true,
      condition: true,
      unitPrice: true,
      quantity: true,
      returnedQuantity: true,
      coverPhotoId: true,
      review: { select: MY_REVIEW_SELECT },
    },
  },
  events: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { createdAt: true, action: true, toStatus: true, actor: true, reason: true, carrier: true, trackingNo: true },
  },
} satisfies Prisma.OrderPackageSelect;

export type PackageCoreRow = Prisma.OrderPackageGetPayload<{ select: typeof PACKAGE_CORE_SELECT }>;

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: CalendarDay) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
/** `@db.Date` sütunu (UTC gece yarısı) → takvim günü */
export const dbDay = (d: Date): CalendarDay => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function disputeView(d: Prisma.DisputeGetPayload<{ select: typeof DISPUTE_SELECT }>): DisputeView {
  return {
    kind: d.kind,
    openedBy: d.openedBy as PackageActor,
    at: d.openedAt.toISOString(),
    reason: d.reason,
    note: d.note,
    decideDay: isoDay(autoDisputeDecideDay(d.openedAt)),
    decision:
      d.resolvedAt && d.outcome && d.resolvedBy
        ? { at: d.resolvedAt.toISOString(), by: d.resolvedBy as PackageActor, outcome: d.outcome, note: d.decisionNote }
        : null,
  };
}

/** İadesi istenebilecek adet: iade edilen, iadesi süren ve reddedilen adetler düşülür (vazgeçilen iade yeniden istenebilir) */
export function returnableQuantity(
  item: { id: string; quantity: number; returnedQuantity: number },
  returns: readonly { status: string; items: readonly { itemId: string; quantity: number }[] }[],
): number {
  const held = returns
    .filter((r) => r.status !== 'REFUNDED' && r.status !== 'WITHDRAWN')
    .reduce((sum, r) => sum + (r.items.find((i) => i.itemId === item.id)?.quantity ?? 0), 0);
  return Math.max(0, item.quantity - item.returnedQuantity - held);
}

/** Alıcı iade adresini yalnız ürünü gönderirken görür */
const ADDRESS_STATES: readonly string[] = ['APPROVED', 'SHIPPED'];

function returnViews(p: PackageCoreRow, paidTotal: number, forBuyer: boolean): ReturnView[] {
  const basis = {
    paidTotal,
    itemsTotal: p.itemsTotal.toNumber(),
    shippingFee: p.shippingFee.toNumber(),
    items: p.items.map((i) => ({ id: i.id, unitPrice: i.unitPrice.toNumber(), quantity: i.quantity, returnedQuantity: 0 })),
  };
  // Tutar iadelerin ödendiği sırayla hesaplanır: toplamı ödenen tutarı kuruşu kuruşuna verir
  const amounts = new Map<string, number>();
  const count = (r: PackageCoreRow['returns'][number]) => {
    amounts.set(r.id, returnRefund(basis, new Map(r.items.map((i) => [i.itemId, i.quantity]))));
  };
  const refunded = p.returns.filter((r) => r.status === 'REFUNDED');
  refunded.sort((a, b) => (a.closedAt?.getTime() ?? 0) - (b.closedAt?.getTime() ?? 0));
  for (const r of refunded) {
    count(r);
    for (const i of r.items) {
      const item = basis.items.find((x) => x.id === i.itemId);
      if (item) item.returnedQuantity += i.quantity;
    }
  }
  for (const r of p.returns) if (r.status !== 'REFUNDED') count(r);

  return p.returns.map((r) => {
    const showAddress = r.address !== null && (!forBuyer || ADDRESS_STATES.includes(r.status));
    return {
      id: r.id,
      status: r.status,
      items: r.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity })),
      reason: r.reason,
      note: r.note,
      at: r.requestedAt.toISOString(),
      autoApproveDay: isoDay(autoReturnApproveDay(r.requestedAt)),
      amount: amounts.get(r.id) ?? 0,
      rejectedAt: iso(r.rejectedAt),
      rejectReason: r.rejectReason,
      disputeUntil: r.status === 'REJECTED' && r.rejectedAt && r.disputes.length === 0 ? returnDisputeDeadline({ ...r, rejectedAt: r.rejectedAt }, p.returns).toISOString() : null,
      approvedAt: iso(r.approvedAt),
      carrier: r.carrier,
      address: showAddress ? (r.address as unknown as ReturnAddress) : null,
      shipDay: r.approvedAt ? isoDay(returnShipDay(r.approvedAt)) : null,
      trackingNo: r.trackingNo,
      shippedAt: iso(r.shippedAt),
      refundDay: r.shippedAt ? isoDay(autoReturnRefundDay(r.shippedAt)) : null,
      closedAt: iso(r.closedAt),
      restocked: !forBuyer && r.restocked,
      disputes: r.disputes.map(disputeView),
    };
  });
}

/** `forBuyer`: alıcının ekranı (değerlendirmesi gösterilir, karar #87); satıcıya hep `null` */
export function packageCoreView(p: PackageCoreRow, paidTotal: number, forBuyer = false): PackageCoreView {
  const policy = returnPolicyOf(p.items.map((i) => i.condition));
  const returns = returnViews(p, paidTotal, forBuyer);
  const issue = p.issues[0];
  const kurus = returns.filter((r) => r.status === 'REFUNDED').reduce((sum, r) => sum + Math.round(r.amount * 100), 0);
  return {
    id: p.id,
    status: p.status as PackageStatus,
    itemsTotal: p.itemsTotal.toNumber(),
    shippingFee: p.shippingFee.toNumber(),
    paidTotal,
    shipBy: isoDay(dbDay(p.shipBy)),
    carrier: p.carrier,
    trackingNo: p.trackingNo,
    shippedAt: iso(p.shippedAt),
    deliveredAt: iso(p.deliveredAt),
    cancel:
      p.cancelledAt && p.cancelledBy && p.cancelReason
        ? { by: p.cancelledBy as PackageActor, at: p.cancelledAt.toISOString(), reason: p.cancelReason, note: p.cancelNote }
        : null,
    returns,
    issue: issue
      ? {
          reason: issue.reason,
          note: issue.note,
          at: issue.openedAt.toISOString(),
          answerDay: isoDay(missingAnswerDay(issue.openedAt)),
          resolvedAt: iso(issue.resolvedAt),
          dispute: issue.disputes[0] ? disputeView(issue.disputes[0]) : null,
        }
      : null,
    refunded: p.status === 'CANCELLED' ? paidTotal : kurus / 100,
    returnDeadline: p.deliveredAt ? packageReturnDeadline(p.deliveredAt, policy.days, p.returns).toISOString() : null,
    items: p.items.map((i) => ({
      id: i.id,
      listingNo: i.listingNo,
      title: i.title,
      condition: i.condition,
      unitPrice: i.unitPrice.toNumber(),
      quantity: i.quantity,
      returnedQuantity: i.returnedQuantity,
      returnableQuantity: returnableQuantity(i, p.returns),
      coverThumbUrl: i.coverPhotoId ? photoUrl(i.coverPhotoId, 'sm') : null,
      review: forBuyer && i.review ? toMyReview(i.review) : null,
    })),
    events: p.events.map((e) => ({
      at: e.createdAt.toISOString(),
      action: e.action as PackageCoreView['events'][number]['action'],
      status: e.toStatus as PackageStatus,
      actor: e.actor as PackageActor,
      reason: e.reason,
      carrier: e.carrier,
      trackingNo: e.trackingNo,
    })),
  };
}

/** Satıcının herkese gösterilen adı: "Ayşe K." */
export function sellerDisplayName(s: { firstName: string; lastName: string }): string {
  const first = s.firstName.trim();
  const initial = s.lastName.trim().charAt(0).toLocaleUpperCase('tr');
  return initial ? `${first} ${initial}.` : first;
}

/** LIKE için: kullanıcının yazdığı % _ \ joker sayılmasın. Aranan söz `foldForSearch` ile katlanmış gelir. */
export const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Sütunun aramadaki hâli: `foldForSearch` ile aynı katlama (Türkçe küçük harf, "ı" = "i"; "İPHONE" "iphone" ile bulunur).
 * Türkçe büyük harfler önce elle çevrilir: veritabanının harf kuralı ne olursa olsun `lower` doğru çalışsın.
 */
export const foldedSql = (column: Prisma.Sql) => Prisma.sql`lower(translate(${column}, 'İIıÇĞÖŞÜ', 'iiiçğöşü'))`;

const toKurus = (d: Prisma.Decimal) => Math.round(d.toNumber() * 100);

/** Paket ödemesini hesaplamak için siparişten okunan alanlar */
export const PAID_SHARE_SELECT = {
  total: true,
  installmentTotal: true,
  packages: { select: { id: true, itemsTotal: true, shippingFee: true } },
} satisfies Prisma.OrderSelect;

/**
 * Her paket için alıcının ödediği tutar: ürünler + kargo + vade farkının payı. Vade farkı (taksitli toplam −
 * peşin toplam) paketlere tutarlarıyla orantılı bölünür, kuruşa aşağı yuvarlanır, artan kuruş son pakete (kimlik sırasıyla) eklenir:
 * payların toplamı ödenen tutara birebir eşittir. Tek çekimde ya da vade farksız taksitte paket tutarına eşittir.
 */
export function paidShares(order: {
  total: Prisma.Decimal;
  installmentTotal: Prisma.Decimal;
  packages: { id: string; itemsTotal: Prisma.Decimal; shippingFee: Prisma.Decimal }[];
}): Map<string, number> {
  const total = toKurus(order.total);
  const extra = toKurus(order.installmentTotal) - total;
  const pkgs = [...order.packages].sort((a, b) => (a.id < b.id ? -1 : 1));
  const out = new Map<string, number>();
  let given = 0;
  pkgs.forEach((p, i) => {
    const own = toKurus(p.itemsTotal) + toKurus(p.shippingFee);
    const share = extra <= 0 || total <= 0 ? 0 : i === pkgs.length - 1 ? extra - given : Math.floor((own * extra) / total);
    given += share;
    out.set(p.id, (own + share) / 100);
  });
  return out;
}
