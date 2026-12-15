import {
  autoReturnApproveDay,
  returnDeadline,
  returnPolicyOf,
  type CalendarDay,
  type PackageActor,
  type PackageCoreView,
  type PackageStatus,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { photoUrl } from '../listings/listings.service.js';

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
  items: {
    orderBy: { id: 'asc' },
    select: { listingNo: true, title: true, condition: true, unitPrice: true, quantity: true, coverPhotoId: true },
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

export function packageCoreView(p: PackageCoreRow): PackageCoreView {
  const policy = returnPolicyOf(p.items.map((i) => i.condition));
  return {
    id: p.id,
    status: p.status as PackageStatus,
    itemsTotal: p.itemsTotal.toNumber(),
    shippingFee: p.shippingFee.toNumber(),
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
    returnDeadline: p.deliveredAt ? returnDeadline(p.deliveredAt, policy.days).toISOString() : null,
    allowChangeOfMind: policy.allowChangeOfMind,
    items: p.items.map((i) => ({
      listingNo: i.listingNo,
      title: i.title,
      condition: i.condition,
      unitPrice: i.unitPrice.toNumber(),
      quantity: i.quantity,
      coverThumbUrl: i.coverPhotoId ? photoUrl(i.coverPhotoId, 'sm') : null,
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
