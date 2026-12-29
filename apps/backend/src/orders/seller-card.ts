import type { SellerScorecard } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ratingSummary } from '../reviews/review-view.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Karar #92 · satıcı karnesinin süresi */
const SCORECARD_DAYS = 90;

/** İlk kargo anı: ulaşmayan paket yeniden gönderilince `shippedAt` yenilenir, zamanında kargo ilk gönderiyle ölçülür (karar #125) */
const FIRST_SHIPPED = Prisma.sql`COALESCE((SELECT min(e."createdAt") FROM "OrderPackageEvent" e WHERE e."packageId" = p."id" AND e."action" = 'SHIP'), p."shippedAt")`;
const ON_TIME = Prisma.sql`p."shippedAt" IS NOT NULL AND ((${FIRST_SHIPPED} AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul')::date <= p."shipBy"`;

/**
 * Karar #92 · satıcı karnesi: son 90 günde verilen paketlerden. Zamanında kargo Türkiye günüyle (kargoya veriliş günü ≤ son gün).
 * Hiç satışı ve kargoya verilmemiş açık paketi yoksa null.
 */
export async function sellerScorecard(prisma: PrismaService, id: string): Promise<SellerScorecard | null> {
  const since = new Date(Date.now() - SCORECARD_DAYS * DAY_MS);
  const [rows, openToShip] = await Promise.all([
    prisma.$queryRaw<
      { sales: number; shipped: number; onTime: number; sellerCancels: number; lateCancels: number; delivered: number; returned: number; disputes: number; disputesLost: number }[]
    >`
      SELECT
        count(*)::int AS "sales",
        count(*) FILTER (WHERE "shippedAt" IS NOT NULL)::int AS "shipped",
        count(*) FILTER (WHERE ${ON_TIME})::int AS "onTime",
        count(*) FILTER (WHERE "status" = 'CANCELLED' AND "cancelledBy" = 'SELLER' AND "shippedAt" IS NULL)::int AS "sellerCancels",
        count(*) FILTER (WHERE "status" = 'CANCELLED' AND "cancelReason" = 'SELLER_LATE')::int AS "lateCancels",
        count(*) FILTER (WHERE "deliveredAt" IS NOT NULL)::int AS "delivered",
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "OrderReturn" r WHERE r."packageId" = p."id" AND r."status" = 'REFUNDED'))::int AS "returned",
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Dispute" d WHERE d."packageId" = p."id"))::int AS "disputes",
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Dispute" d WHERE d."packageId" = p."id" AND d."outcome" = 'BUYER'))::int AS "disputesLost"
      FROM "OrderPackage" p
      WHERE "sellerId" = ${id}::uuid AND "createdAt" >= ${since}`,
    prisma.orderPackage.count({ where: { sellerId: id, status: { in: ['PLACED', 'PREPARING'] } } }),
  ]);
  const r = rows[0];
  if (!r || (r.sales === 0 && openToShip === 0)) return null;
  const [rating, site] = await Promise.all([
    ratingSummary(prisma, { sellerId: id }),
    prisma.$queryRaw<{ shipped: number; onTime: number }[]>`
      SELECT count(*) FILTER (WHERE "shippedAt" IS NOT NULL)::int AS "shipped",
        count(*) FILTER (WHERE ${ON_TIME})::int AS "onTime"
      FROM "OrderPackage" p WHERE "createdAt" >= ${since}`,
  ]);
  const s = site[0];
  const rate = (n: number, of: number) => (of > 0 ? n / of : null);
  return {
    days: SCORECARD_DAYS,
    sales: r.sales,
    onTimeRate: rate(r.onTime, r.shipped),
    sellerCancels: r.sellerCancels,
    lateCancels: r.lateCancels,
    returnRate: rate(r.returned, r.delivered),
    disputes: r.disputes,
    disputesLost: r.disputesLost,
    openToShip,
    rating: rating ? { average: rating.average, count: rating.count } : null,
    siteOnTimeRate: s ? rate(s.onTime, s.shipped) : null,
  };
}
