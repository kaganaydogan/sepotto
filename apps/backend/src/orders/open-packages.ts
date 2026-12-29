import { DISPUTE_DAYS, OPEN_PACKAGE_STATUSES, RETURN_DAYS, SELLER_TURN_STATUSES } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';

/**
 * Kişinin alıcı ya da satıcı olarak taraf olduğu, süren paketler: hesap dondurma / silme bunlar varken olmaz (karar #91). Karar #92: teslim
 * edilmiş ama anlaşmazlığı karara bağlanmamış paket de sürüyor sayılır. Satıcı için iade ya da itiraz süresi dolmamış satış da sürüyor
 * sayılır: alıcının isteğini yanıtlayacak kimse kalmalı.
 */
export function openPackagesOf(userId: string, now = new Date()): Prisma.OrderPackageWhereInput {
  const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000);
  return {
    AND: [
      { OR: [{ sellerId: userId }, { order: { buyerId: userId } }] },
      {
        OR: [
          { status: { in: [...OPEN_PACKAGE_STATUSES] } },
          { disputes: { some: { resolvedAt: null } } },
          {
            sellerId: userId,
            status: 'DELIVERED',
            OR: [
              { deliveredAt: { gte: daysAgo(RETURN_DAYS.USED) } },
              { deliveredAt: { gte: daysAgo(RETURN_DAYS.NEW) }, items: { some: { condition: 'NEW' } } },
              { returns: { some: { status: 'REJECTED', rejectedAt: { gte: daysAgo(DISPUTE_DAYS) }, disputes: { none: {} } } } },
              // Başka ürünün iadesi sürerken süre durur (karar #124): iade yeni bittiyse kalan ürünler için istek gelebilir
              {
                items: { some: { OR: [{ returns: { none: {} } }, { quantity: { gt: 1 } }] } },
                returns: {
                  some: {
                    OR: [
                      { status: 'REFUNDED', closedAt: { gte: daysAgo(RETURN_DAYS.NEW) } },
                      { status: 'REJECTED', rejectedAt: { gte: daysAgo(RETURN_DAYS.NEW) } },
                      { status: 'REJECTED', disputes: { some: { resolvedAt: { gte: daysAgo(RETURN_DAYS.NEW) } } } },
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

/** Sıranın satıcıda olduğu paketler. Sepotto'nun incelediği pakette satıcının yapacağı iş yoktur. */
export const sellerTurnWhere = (sellerId: string) =>
  ({ sellerId, status: { in: [...SELLER_TURN_STATUSES] }, disputes: { none: { resolvedAt: null } } }) satisfies Prisma.OrderPackageWhereInput;
