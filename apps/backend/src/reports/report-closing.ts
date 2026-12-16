import type { Prisma } from '../generated/prisma/client.js';
import { notifyMany } from '../notifications/notify.js';

type Tx = Prisma.TransactionClient;

/** İçerik başka yoldan kalkınca kapanan şikâyetlere yazılan gerekçeler (karar #89) */
export const AUTO_RESOLUTIONS = {
  LISTING_REMOVED: 'İlan yayından kaldırıldı',
  LISTING_DELETED: 'İlan sahibi ilanı sildi',
  LISTING_COMPLETED: 'İlan sahibi satışı tamamladı',
  REVIEW_REMOVED: 'Değerlendirme kaldırıldı',
  USER_SUSPENDED: 'Hesap askıya alındı',
} as const;

/**
 * Hedefin açık şikâyetlerini kapatır (karar #89). Karar veren yetkili varsa `actorId` (kendiliğinden kapanmada boş); o zaman
 * şikâyet edenlere bildirim gider (karar #90).
 * Çağıranın işleminde çalışır: içerik kalkarsa şikâyetler de aynı anda kapanır, yarım kalmaz.
 */
export async function resolveOpenReports(
  tx: Tx,
  where: Prisma.ReportWhereInput,
  status: 'CLOSED' | 'ACTIONED',
  resolution: string,
  actorId: string | null,
  at = new Date(),
): Promise<number> {
  // Yetkili karar verdiyse şikâyet edenlere yalnız "incelendi" gider (karar #11, #90); kendiliğinden kapanmada bildirim yok
  const reporters = actorId
    ? await tx.report.findMany({
        where: { ...where, status: 'OPEN' },
        select: { reporterId: true, listing: { select: { title: true } } },
      })
    : [];
  const { count } = await tx.report.updateMany({
    where: { ...where, status: 'OPEN' },
    data: { status, resolution, resolvedById: actorId, resolvedAt: at },
  });
  await notifyMany(
    tx,
    reporters.map((r) => ({ userId: r.reporterId, type: 'REPORT_RESOLVED' as const, subject: r.listing.title, targetId: null, at })),
    actorId,
  );
  return count;
}
