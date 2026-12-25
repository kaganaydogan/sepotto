import type { Prisma } from '../generated/prisma/client.js';

/**
 * Karar #117 · bir liste sayfasındaki ilanların fotoğraf sayıları. Listelerde `_count: { photos }` seçilmez: Prisma onu bütün fotoğraf
 * tablosunu toplayan bir alt sorguya çevirir, beş kartlık raf bile tablo büyüdükçe yavaşlar. Fotoğrafı olmayan ilan haritada yoktur (0).
 */
export async function photoCounts(db: Pick<Prisma.TransactionClient, 'listingPhoto'>, listingIds: string[]): Promise<Map<string, number>> {
  if (listingIds.length === 0) return new Map();
  const rows = await db.listingPhoto.groupBy({ by: ['listingId'], where: { listingId: { in: listingIds } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.listingId, r._count._all]));
}
