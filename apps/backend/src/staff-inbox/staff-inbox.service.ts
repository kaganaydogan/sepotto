import { Injectable } from '@nestjs/common';
import type { StaffInbox } from '@sepotto/shared';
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
    const isAdmin = viewer.role === 'ADMIN';

    // Sayılar TEK veritabanı anından (REPEATABLE READ, toplu işlem: tek bağlantı, bekleme yok): arada ilan gelse ya da karara
    // bağlansa da "yeni" hiçbir zaman "bekleyen"i geçmez. Yetkilinin KENDİ ilanı ona yeni iş değildir (karar veremez, 403 OWN_LISTING);
    // bekleyen sayısı İlanlar ekranındaki "Onay bekleyen" sekmesiyle aynı kalsın diye onu da içerir.
    const pendingWhere = { status: 'PENDING_REVIEW' } as const;
    const listingQueries = [
      this.prisma.listing.count({ where: pendingWhere }),
      this.prisma.listing.count({ where: { ...pendingWhere, ownerId: { not: viewer.id }, ...(after && { updatedAt: after }) } }),
    ] as const;
    const oldestQuery = this.prisma.listing.findFirst({
      where: pendingWhere,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      select: { updatedAt: true },
    });
    // Şikâyet vakaları (karar #89): hedef başına bir; "yeni" = zil açıldıktan sonra şikâyet gelen ve yetkilinin kendisi hakkında olmayan
    const reportsQuery = this.prisma.$queryRaw<{ open: number; new: number }[]>`
      SELECT count(DISTINCT ("targetType", COALESCE("reviewId", "conversationId", "listingId"), "reportedUserId"))::int AS "open",
        count(DISTINCT ("targetType", COALESCE("reviewId", "conversationId", "listingId"), "reportedUserId"))
          FILTER (WHERE "reportedUserId" <> ${viewer.id}::uuid AND (${seenAt}::timestamp IS NULL OR "createdAt" > ${seenAt}::timestamp))::int AS "new"
      FROM "Report" WHERE "status" = 'OPEN' AND NOT ("targetType" = 'CONVERSATION' AND "reportedUserId" = ${viewer.id}::uuid)`;
    // Karar #92 · dikkat isteyen paketler (yalnız yönetici). Gecikme Türkiye günüyle: son gün bitince (ertesi gün 00:00 TSİ) başlar.
    const ordersQuery = this.prisma.$queryRaw<{ attention: number; new: number }[]>`
      WITH t AS (
        SELECT p."disputedAt", p."shipBy",
          (p."status" IN ('PLACED', 'PREPARING') AND p."shipBy" < (now() AT TIME ZONE 'Europe/Istanbul')::date) AS "late",
          (p."status" = 'DELIVERED' AND p."disputedAt" IS NOT NULL AND p."disputeResolvedAt" IS NULL) AS "disputed",
          (p."status" IN ('PLACED', 'PREPARING') AND u."status" IN ('SUSPENDED', 'FROZEN')) AS "inactive",
          (p."sellerId" = ${viewer.id}::uuid OR o."buyerId" = ${viewer.id}::uuid) AS "mine"
        FROM "OrderPackage" p
        JOIN "User" u ON u."id" = p."sellerId"
        JOIN "Order" o ON o."id" = p."orderId"
        WHERE p."status" IN ('PLACED', 'PREPARING', 'DELIVERED')
      )
      SELECT count(*) FILTER (WHERE "late" OR "disputed" OR "inactive")::int AS "attention",
        count(*) FILTER (WHERE NOT "mine" AND (${seenAt}::timestamp IS NULL
          OR ("disputed" AND "disputedAt" > ${seenAt}::timestamp)
          OR ("late" AND (("shipBy" + 1)::timestamp - interval '3 hours') > ${seenAt}::timestamp))
          AND ("late" OR "disputed"))::int AS "new"
      FROM t`;
    const tx = { isolationLevel: 'RepeatableRead' } as const;
    const [pending, newListings, oldest, reports, open, newRequests, orders] = isAdmin
      ? await this.prisma.$transaction(
          [
            ...listingQueries,
            oldestQuery,
            reportsQuery,
            this.prisma.user.count({ where: { accountRequests: { some: { status: 'OPEN' } } } }),
            this.prisma.user.count({ where: { accountRequests: { some: { status: 'OPEN', ...(after && { createdAt: after }) } } } }),
            ordersQuery,
          ],
          tx,
        )
      : [...(await this.prisma.$transaction([...listingQueries, oldestQuery, reportsQuery], tx)), 0, 0, null];

    return {
      asOf: asOf.toISOString(),
      seenAt: seenAt?.toISOString() ?? null,
      listings: { pending, new: newListings, oldestPendingAt: oldest?.updatedAt.toISOString() ?? null },
      reports: reports[0] ?? { open: 0, new: 0 },
      requests: isAdmin ? { open, new: newRequests } : null,
      orders: isAdmin ? (orders?.[0] ?? { attention: 0, new: 0 }) : null,
    };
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
