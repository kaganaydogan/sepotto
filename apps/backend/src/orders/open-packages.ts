import type { Prisma } from '../generated/prisma/client.js';

/** Süren paket durumları: hesap dondurma / silme bunlar varken olmaz (karar #91) */
export const OPEN_PACKAGE_STATUSES = ['PLACED', 'PREPARING', 'SHIPPED', 'RETURN_REQUESTED'] as const;

/**
 * Kişinin alıcı ya da satıcı olarak taraf olduğu, süren paketler. Karar #92: teslim edilmiş ama iade itirazı karara bağlanmamış paket de
 * sürüyor sayılır (karar alıcıya iade, satıcıya stok olarak döner).
 */
export function openPackagesOf(userId: string): Prisma.OrderPackageWhereInput {
  return {
    AND: [
      { OR: [{ sellerId: userId }, { order: { buyerId: userId } }] },
      {
        OR: [
          { status: { in: [...OPEN_PACKAGE_STATUSES] } },
          { status: 'DELIVERED', disputedAt: { not: null }, disputeResolvedAt: null },
        ],
      },
    ],
  };
}
