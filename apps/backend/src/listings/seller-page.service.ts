import { Injectable } from '@nestjs/common';
import { SEARCH_PAGE_SIZE, type SellerPage } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { SELLER_SELECT, toSeller } from './listing-detail.service.js';
import { LISTED_WHERE } from './listing-visibility.js';
import { SEARCH_ITEM_SELECT, toSearchItem } from './search.service.js';
import { ratingSummary, withCardRatings } from '../reviews/review-view.js';

/**
 * Karar #81 · herkese açık satıcı sayfası (`/satici/<handle>`). Yalnız AKTİF hesabın sayfası açılır: askıdaki, doğrulama bekleyen
 * ya da hiç olmayan satıcı aynı 404'ü alır (hesabın varlığı ele verilmez; askıdaki satıcının ilanları da zaten hiçbir yerde çıkmaz).
 * Yanıtta ad + soyadın baş harfi, üyelik ve listelenen ilanlar; telefon, e-posta, kimlik, rol yok (telefon ilan sayfasında kalır).
 */
@Injectable()
export class SellerPageService {
  constructor(private readonly prisma: PrismaService) {}

  async get(viewer: AuthUser | undefined, handle: string, page: number): Promise<SellerPage> {
    const owner = await this.prisma.user.findFirst({
      where: { sellerHandle: handle, status: 'ACTIVE' },
      select: { id: true, ...SELLER_SELECT },
    });
    if (!owner) throw new ApiException(404, 'SELLER_NOT_FOUND', 'Satıcı bulunamadı');

    const where = { AND: [LISTED_WHERE, { ownerId: owner.id }] } satisfies Prisma.ListingWhereInput;
    const [total, rows, rating] = await Promise.all([
      this.prisma.listing.count({ where }),
      this.prisma.listing.findMany({
        where,
        select: SEARCH_ITEM_SELECT,
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * SEARCH_PAGE_SIZE,
        take: SEARCH_PAGE_SIZE,
      }),
      ratingSummary(this.prisma, { sellerId: owner.id }),
    ]);
    const { phone: _phone, phoneForMembers: _shared, ...seller } = toSeller(owner, false, total, rating);
    return {
      seller,
      listings: { items: await withCardRatings(this.prisma, rows.map((r) => toSearchItem(r, viewer))), total, page, pageSize: SEARCH_PAGE_SIZE },
    };
  }
}
