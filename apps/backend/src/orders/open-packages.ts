import { DISPUTE_DAYS, RETURN_DAYS } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';

/** Süren paket durumları: hesap dondurma / silme bunlar varken olmaz (karar #91) */
export const OPEN_PACKAGE_STATUSES = ['PLACED', 'PREPARING', 'SHIPPED', 'RETURN_REQUESTED'] as const;

/**
 * Kişinin alıcı ya da satıcı olarak taraf olduğu, süren paketler. Karar #92: teslim edilmiş ama iade itirazı karara bağlanmamış paket de
 * sürüyor sayılır. Satıcı için iade ya da itiraz süresi dolmamış satış da sürüyor sayılır: alıcının isteğini yanıtlayacak kimse kalmalı.
 */
export function openPackagesOf(userId: string, now = new Date()): Prisma.OrderPackageWhereInput {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
  return {
    AND: [
      { OR: [{ sellerId: userId }, { order: { buyerId: userId } }] },
      {
        OR: [
          { status: { in: [...OPEN_PACKAGE_STATUSES] } },
          { status: 'DELIVERED', disputedAt: { not: null }, disputeResolvedAt: null },
          {
            sellerId: userId,
            status: 'DELIVERED',
            returnRejectedAt: null,
            OR: [
              { deliveredAt: { gte: daysAgo(RETURN_DAYS.USED) } },
              { deliveredAt: { gte: daysAgo(RETURN_DAYS.NEW) }, items: { some: { condition: 'NEW' } } },
            ],
          },
          { sellerId: userId, status: 'DELIVERED', returnRejectedAt: { gte: daysAgo(DISPUTE_DAYS) }, disputedAt: null },
        ],
      },
    ],
  };
}
