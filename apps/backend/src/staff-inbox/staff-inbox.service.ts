import { Injectable } from '@nestjs/common';
import { can, type StaffInbox } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Yetkilinin bildirim zili (karar #78). "Bekleyen" iş bitince, "yeni" zil açılınca azalır.
 * Onay bekleyen ilanın gönderilme anı `updatedAt`tır: onay bekleyen ilan düzenlenemez, stok değişikliği `updatedAt`a dokunmaz
 * (karar #69); yönetim özetindeki "en eski bekleyen" de aynı alandan hesaplanır, sayılar birbirini tutar.
 */
@Injectable()
export class StaffInboxService {
  constructor(private readonly prisma: PrismaService) {}

  async get(viewer: AuthUser): Promise<StaffInbox> {
    // Sayım anı sorgulardan ÖNCE alınır: sayım sürerken gelen iş bir sonraki yoklamada "yeni" görünür.
    // Bilinen sınır: gönderim işlemi `updatedAt`ı yazıp sayımdan SONRA kesinleşirse (milisaniyelik pencere) o ilan "yeni" sayılmadan
    // görülmüş olabilir; bekleyen sayısında (yan menü, Genel bakış) yine görünür, iş kaybolmaz.
    const asOf = new Date();
    const me = await this.prisma.user.findUnique({ where: { id: viewer.id }, select: { staffInboxSeenAt: true } });
    const seenAt = me?.staffInboxSeenAt ?? null;
    const after = seenAt ? { gt: seenAt } : undefined;
    // Karar #104 · kişi yalnız görebildiği alanın sayısını alır; "yeni" (zil rozeti) yalnız o işi yapabiliyorsa artar
    const sees = {
      listings: can(viewer, 'listing.view'),
      reports: can(viewer, 'report.view'),
      requests: can(viewer, 'user.deletion'),
      orders: can(viewer, 'order.view'),
      permissionRequests: viewer.role === 'ADMIN',
    };
    const acts = {
      listings: can(viewer, 'listing.review'),
      reports: can(viewer, 'report.decide'),
      orders: can(viewer, 'order.cancel') || can(viewer, 'order.deliver') || can(viewer, 'order.dispute'),
    };

    // Sayılar TEK veritabanı anından (REPEATABLE READ): arada ilan gelse ya da karara bağlansa da "yeni" hiçbir zaman "bekleyen"i
    // geçmez. Yetkilinin KENDİ ilanı ona yeni iş değildir (karar veremez, 403 OWN_LISTING); bekleyen sayısı İlanlar ekranındaki
    // "Onay bekleyen" sekmesiyle aynı kalsın diye onu da içerir.
    const pendingWhere = { status: 'PENDING_REVIEW' } as const;
    const counts = await this.prisma.$transaction(
      async (tx): Promise<Omit<StaffInbox, 'asOf' | 'seenAt'>> => ({
        listings: sees.listings
          ? {
              pending: await tx.listing.count({ where: pendingWhere }),
              new: acts.listings
                ? await tx.listing.count({ where: { ...pendingWhere, ownerId: { not: viewer.id }, ...(after && { updatedAt: after }) } })
                : 0,
              oldestPendingAt:
                (
                  await tx.listing.findFirst({
                    where: pendingWhere,
                    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
                    select: { updatedAt: true },
                  })
                )?.updatedAt.toISOString() ?? null,
            }
          : null,
        reports: sees.reports ? await this.reports(tx, viewer.id, seenAt, acts.reports) : null,
        requests: sees.requests
          ? {
              open: await tx.user.count({ where: { accountRequests: { some: { status: 'OPEN' } } } }),
              new: await tx.user.count({ where: { accountRequests: { some: { status: 'OPEN', ...(after && { createdAt: after }) } } } }),
            }
          : null,
        orders: sees.orders ? await this.orders(tx, viewer.id, seenAt, acts.orders) : null,
        permissionRequests: sees.permissionRequests
          ? {
              open: await tx.permissionRequest.count({ where: { status: 'OPEN' } }),
              new: await tx.permissionRequest.count({ where: { status: 'OPEN', ...(after && { createdAt: after }) } }),
            }
          : null,
      }),
      { isolationLevel: 'RepeatableRead' },
    );
    return { asOf: asOf.toISOString(), seenAt: seenAt?.toISOString() ?? null, ...counts };
  }

  /** Şikâyet vakaları (karar #89): hedef başına bir; "yeni" = zil açıldıktan sonra şikâyet gelen ve yetkilinin kendisi hakkında olmayan */
  private async reports(tx: Prisma.TransactionClient, viewerId: string, seenAt: Date | null, acts: boolean) {
    const [row] = await tx.$queryRaw<{ open: number; new: number }[]>`
      SELECT count(DISTINCT ("targetType", COALESCE("reviewId", "conversationId", "questionId", "listingId"), "reportedUserId"))::int AS "open",
        count(DISTINCT ("targetType", COALESCE("reviewId", "conversationId", "questionId", "listingId"), "reportedUserId"))
          FILTER (WHERE ${acts} AND "reportedUserId" <> ${viewerId}::uuid AND (${seenAt}::timestamp IS NULL OR "createdAt" > ${seenAt}::timestamp))::int AS "new"
      FROM "Report" WHERE "status" = 'OPEN' AND NOT ("targetType" = 'CONVERSATION' AND "reportedUserId" = ${viewerId}::uuid)`;
    return row ?? { open: 0, new: 0 };
  }

  /** Karar #92 · dikkat isteyen paketler. Gecikme Türkiye günüyle: son gün bitince (ertesi gün 00:00 TSİ) başlar. */
  private async orders(tx: Prisma.TransactionClient, viewerId: string, seenAt: Date | null, acts: boolean) {
    const [row] = await tx.$queryRaw<{ attention: number; new: number }[]>`
      WITH t AS (
        SELECT d."openedAt" AS "disputedAt", p."shipBy",
          (p."status" IN ('PLACED', 'PREPARING') AND p."shipBy" < (now() AT TIME ZONE 'Europe/Istanbul')::date) AS "late",
          (d."id" IS NOT NULL) AS "disputed",
          (p."status" IN ('PLACED', 'PREPARING') AND u."status" IN ('SUSPENDED', 'FROZEN')) AS "inactive",
          (p."sellerId" = ${viewerId}::uuid OR o."buyerId" = ${viewerId}::uuid) AS "mine"
        FROM "OrderPackage" p
        JOIN "User" u ON u."id" = p."sellerId"
        JOIN "Order" o ON o."id" = p."orderId"
        -- Pakette en çok bir açık anlaşmazlık olur (kısmi tekil indeks): satır çoğalmaz
        LEFT JOIN "Dispute" d ON d."packageId" = p."id" AND d."resolvedAt" IS NULL
        WHERE p."status" IN ('PLACED', 'PREPARING') OR d."id" IS NOT NULL
      )
      SELECT count(*) FILTER (WHERE "late" OR "disputed" OR "inactive")::int AS "attention",
        count(*) FILTER (WHERE ${acts} AND NOT "mine" AND (${seenAt}::timestamp IS NULL
          OR ("disputed" AND "disputedAt" > ${seenAt}::timestamp)
          OR ("late" AND (("shipBy" + 1)::timestamp - interval '3 hours') > ${seenAt}::timestamp))
          AND ("late" OR "disputed"))::int AS "new"
      FROM t`;
    return row ?? { attention: 0, new: 0 };
  }

  /**
   * Zil açıldı: `asOf` anına kadar gelen işler görülmüş sayılır. Zaman yalnız İLERİ gider (eski sekmeden gelen geç istek
   * görülmüş işi yeniden "yeni" yapmaz) ve sunucu saatini geçemez (istemci geleceği gönderip yeni işleri gizleyemez).
   * Ham SQL: Prisma `update` hesabın `updatedAt`ını da yazar; zili açmak hesapta değişiklik değildir ("Son güncelleme" oynamasın).
   * Sütun saat dilimsiz (UTC) tutulur: değer UTC'ye çevrilerek yazılır, oturumun saat dilimi sonucu değiştirmez.
   */
  async markSeen(viewer: AuthUser, asOf: string): Promise<void> {
    const at = new Date(Math.min(new Date(asOf).getTime(), Date.now())).toISOString();
    await this.prisma.$executeRaw`
      UPDATE "User" SET "staffInboxSeenAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
      WHERE "id" = ${viewer.id}::uuid
        AND ("staffInboxSeenAt" IS NULL OR "staffInboxSeenAt" < (${at}::timestamptz AT TIME ZONE 'UTC'))`;
  }
}
