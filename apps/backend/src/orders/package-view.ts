import {
  autoDisputeDecideDay,
  autoReturnApproveDay,
  disputeDeadline,
  returnDeadline,
  returnPolicyOf,
  type CalendarDay,
  type PackageActor,
  type PackageCoreView,
  type PackageStatus,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { photoUrl } from '../listings/listings.service.js';
import { MY_REVIEW_SELECT, toMyReview } from '../reviews/review-view.js';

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
  returnRequestedAt: true,
  returnReason: true,
  returnNote: true,
  returnRejectedAt: true,
  returnRejectReason: true,
  returnedAt: true,
  disputedAt: true,
  disputeNote: true,
  disputeResolvedAt: true,
  disputeOutcome: true,
  disputeResolvedBy: true,
  disputeDecisionNote: true,
  items: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      listingNo: true,
      title: true,
      condition: true,
      unitPrice: true,
      quantity: true,
      coverPhotoId: true,
      review: { select: MY_REVIEW_SELECT },
    },
  },
  events: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { createdAt: true, toStatus: true, actor: true, reason: true, carrier: true, trackingNo: true },
  },
} satisfies Prisma.OrderPackageSelect;

export type PackageCoreRow = Prisma.OrderPackageGetPayload<{ select: typeof PACKAGE_CORE_SELECT }>;

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: CalendarDay) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;
/** `@db.Date` sütunu (UTC gece yarısı) → takvim günü */
export const dbDay = (d: Date): CalendarDay => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** `forBuyer`: alıcının ekranı (değerlendirmesi gösterilir, karar #87); satıcıya hep `null` */
export function packageCoreView(p: PackageCoreRow, paidTotal: number, forBuyer = false): PackageCoreView {
  const policy = returnPolicyOf(p.items.map((i) => i.condition));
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
    returnRequest:
      p.returnRequestedAt && p.returnReason
        ? {
            at: p.returnRequestedAt.toISOString(),
            reason: p.returnReason,
            note: p.returnNote,
            autoApproveDay: isoDay(autoReturnApproveDay(p.returnRequestedAt)),
            rejectedAt: iso(p.returnRejectedAt),
            rejectReason: p.returnRejectReason,
          }
        : null,
    returnedAt: iso(p.returnedAt),
    dispute: p.returnRejectedAt
      ? {
          until: disputeDeadline(p.returnRejectedAt).toISOString(),
          opened: p.disputedAt
            ? {
                at: p.disputedAt.toISOString(),
                note: p.disputeNote,
                decideDay: isoDay(autoDisputeDecideDay(p.disputedAt)),
                decision:
                  p.disputeResolvedAt && p.disputeOutcome && p.disputeResolvedBy
                    ? {
                        at: p.disputeResolvedAt.toISOString(),
                        by: p.disputeResolvedBy as PackageActor,
                        outcome: p.disputeOutcome,
                        note: p.disputeDecisionNote,
                      }
                    : null,
              }
            : null,
        }
      : null,
    returnDeadline: p.deliveredAt ? returnDeadline(p.deliveredAt, policy.days).toISOString() : null,
    allowChangeOfMind: policy.allowChangeOfMind,
    items: p.items.map((i) => ({
      id: i.id,
      listingNo: i.listingNo,
      title: i.title,
      condition: i.condition,
      unitPrice: i.unitPrice.toNumber(),
      quantity: i.quantity,
      coverThumbUrl: i.coverPhotoId ? photoUrl(i.coverPhotoId, 'sm') : null,
      review: forBuyer && i.review ? toMyReview(i.review) : null,
    })),
    events: p.events.map((e) => ({
      at: e.createdAt.toISOString(),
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
