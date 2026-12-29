import { Injectable } from '@nestjs/common';
import { can, foldForSearch, type AdminSearchResult } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { photoUrl } from '../listings/listings.service.js';
import { caseVariants } from '../common/like.js';
import { foldedSql, likePattern } from '../orders/package-view.js';

const LIMIT = 5;

/**
 * Karar #93 · yönetimde her yerden arama (Ctrl + K). Rakamlar numarada (ilan no, sipariş no), sözler ad ve başlıkta (Türkçe harf
 * duyarsız) ve e-postada aranır. Her tür yalnız onu görme yetkisi olana aranır (karar #104).
 * Taslak ve silinmiş ilan çıkmaz (yönetim onları göstermez).
 */
@Injectable()
export class AdminSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(viewer: AuthUser, q: string): Promise<AdminSearchResult> {
    const sees = { listings: can(viewer, 'listing.view'), orders: can(viewer, 'order.view'), users: can(viewer, 'user.view') };
    const digits = q.replace(/^sp-?/i, '').replace(/\s+/g, '');
    const isNumber = /^\d{2,9}$/.test(digits);
    const folded = foldForSearch(q);
    const like = likePattern(folded);

    const listingWhere: Prisma.ListingWhereInput = {
      status: { notIn: ['DRAFT', 'DELETED'] },
      ...(isNumber && Number(digits) <= 2_147_483_647
        ? { number: Number(digits) }
        : { OR: caseVariants(q.trim()).map((v) => ({ title: { contains: v, mode: 'insensitive' as const } })) }),
    };

    const people = (sees.orders || sees.users) && !isNumber
      ? await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "User"
          WHERE ${foldedSql(Prisma.sql`"firstName" || ' ' || "lastName"`)} LIKE ${like} OR lower("email") LIKE ${likePattern(q.trim().toLowerCase())}
          LIMIT 50`
      : [];
    const ids = people.map((p) => p.id);

    const [listings, orders, users] = await Promise.all([
      sees.listings
        ? this.prisma.listing.findMany({
            where: listingWhere,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            take: LIMIT,
            select: {
              id: true,
              number: true,
              title: true,
              status: true,
              photos: { where: { isCover: true }, select: { id: true }, take: 1 },
            },
          })
        : [],
      sees.orders && (isNumber || ids.length)
        ? this.prisma.order.findMany({
            where: isNumber
              ? { number: { contains: digits } }
              : { OR: [{ buyerId: { in: ids } }, { packages: { some: { sellerId: { in: ids } } } }] },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: LIMIT,
            select: {
              number: true,
              buyer: { select: { firstName: true, lastName: true } },
              packages: {
                orderBy: { createdAt: 'asc' },
                take: 1,
                select: {
                  status: true,
                  seller: { select: { firstName: true, lastName: true } },
                  items: { orderBy: { id: 'asc' }, take: 1, select: { title: true } },
                },
              },
            },
          })
        : [],
      sees.users && ids.length
        ? this.prisma.user.findMany({
            where: { id: { in: ids } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: LIMIT,
            select: { id: true, firstName: true, lastName: true, email: true, status: true },
          })
        : [],
    ]);

    return {
      listings: listings.map((l) => ({
        id: l.id,
        number: l.number,
        title: l.title || 'Başlıksız ilan',
        status: l.status,
        thumbUrl: l.photos[0] ? photoUrl(l.photos[0].id, 'sm') : null,
      })),
      orders: orders.map((o) => ({
        number: o.number,
        title: o.packages[0]?.items[0]?.title ?? '',
        buyer: `${o.buyer.firstName} ${o.buyer.lastName}`,
        seller: o.packages[0] ? `${o.packages[0].seller.firstName} ${o.packages[0].seller.lastName}` : '',
        status: o.packages[0]?.status ?? 'PLACED',
      })),
      users: users.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`, email: u.email, status: u.status })),
    };
  }
}
