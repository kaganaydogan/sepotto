import { Injectable } from '@nestjs/common';
import {
  CURRENCIES,
  HOME_SHELF_SIZE,
  SEARCH_PAGE_SIZE,
  type Currency,
  type HomeShelvesResponse,
  type ListingSearchQuery,
  type ListingSearchResponse,
  type SearchListingItem,
  type SearchSort,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/decorators.js';
import { SIBLING_ORDER } from '../categories/categories.service.js';
import { PUBLIC_LISTING_WHERE, listingTextWhere } from './listing-visibility.js';
import { PHOTO_ORDER, photoUrl } from './listings.service.js';
import { pageSlices } from './page-slices.js';

/** Arama kartının okuduğu alanlar (Benzer ilanlar da aynı kartı kullanır) */
export const SEARCH_ITEM_SELECT = {
  id: true,
  number: true,
  ownerId: true, // yalnız "Sizin ilanınız" için okunur, yanıta konmaz
  title: true,
  price: true,
  currency: true,
  publishedAt: true,
  category: { select: { name: true, parent: { select: { name: true } } } },
  photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } },
  _count: { select: { photos: true } },
} satisfies Prisma.ListingSelect;

type Row = Prisma.ListingGetPayload<{ select: typeof SEARCH_ITEM_SELECT }>;

/** Her sıralamanın son anahtarı `id`: aynı tarih/fiyattaki ilanlar sayfalar arasında yer değiştirmesin (tekrar/eksik olmaz). */
const ORDER: Record<SearchSort, Prisma.ListingOrderByWithRelationInput[]> = {
  newest: [{ publishedAt: 'desc' }, { id: 'desc' }],
  oldest: [{ publishedAt: 'asc' }, { id: 'asc' }],
  price_asc: [{ price: 'asc' }, { publishedAt: 'desc' }, { id: 'desc' }],
  price_desc: [{ price: 'desc' }, { publishedAt: 'desc' }, { id: 'desc' }],
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * İlan Ara (karar #52). Herkes arar (karar #63); sonuçlarda yalnız Yayında ve sahibi aktif ilanlar
 * (`PUBLIC_LISTING_WHERE`). Filtre, sıralama ve sayfalama sunucuda yapılır.
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(viewer: AuthUser | undefined, query: ListingSearchQuery): Promise<ListingSearchResponse> {
    const where = buildWhere(query);
    const pageSize = SEARCH_PAGE_SIZE;
    const skip = (query.page - 1) * pageSize;
    const orderBy = ORDER[query.sort];

    let total: number;
    let rows: Row[];
    if (query.sort === 'price_asc' || query.sort === 'price_desc') {
      // Fiyat sıralaması para birimi grupları içinde: önce TL, sonra $, sonra € (kur çevrimi yapılmaz)
      const groups = await this.prisma.listing.groupBy({ by: ['currency'], where, _count: { _all: true } });
      const counts = CURRENCIES.map((c) => ({ key: c, count: groups.find((g) => g.currency === c)?._count._all ?? 0 }));
      total = counts.reduce((a, g) => a + g.count, 0);
      const parts = await Promise.all(
        pageSlices(counts, skip, pageSize).map((s) =>
          this.prisma.listing.findMany({
            where: { AND: [where, { currency: s.key }] },
            select: SEARCH_ITEM_SELECT,
            orderBy,
            skip: s.skip,
            take: s.take,
          }),
        ),
      );
      rows = parts.flat();
    } else {
      [total, rows] = await Promise.all([
        this.prisma.listing.count({ where }),
        this.prisma.listing.findMany({ where, select: SEARCH_ITEM_SELECT, orderBy, skip, take: pageSize }),
      ]);
    }

    return { items: rows.map((r) => toSearchItem(r, viewer)), total, page: query.page, pageSize };
  }

  /**
   * Ana sayfanın kategori rafları (karar #67): her ana kategorinin en yeni ilanları ve ilan sayıları tek istekte.
   * Görünürlük kuralı aramayla aynıdır; kategori sırası menüdeki sıradır, pasif kategori gelmez.
   */
  async homeShelves(viewer: AuthUser | undefined): Promise<HomeShelvesResponse> {
    const [mains, groups] = await Promise.all([
      this.prisma.category.findMany({
        where: { parentId: null, isActive: true },
        orderBy: SIBLING_ORDER,
        select: { id: true, children: { where: { isActive: true }, select: { id: true } } },
      }),
      this.prisma.listing.groupBy({ by: ['categoryId'], where: PUBLIC_LISTING_WHERE, _count: { _all: true } }),
    ]);
    const direct = new Map(groups.map((g) => [g.categoryId, g._count._all]));
    const counts: Record<string, number> = {};
    for (const main of mains) {
      let total = direct.get(main.id) ?? 0;
      for (const child of main.children) {
        const n = direct.get(child.id) ?? 0;
        if (n > 0) counts[child.id] = n;
        total += n;
      }
      if (total > 0) counts[main.id] = total;
    }
    const shelves = await Promise.all(
      mains
        .filter((main) => counts[main.id])
        .map(async (main) => {
          const rows = await this.prisma.listing.findMany({
            where: { AND: [PUBLIC_LISTING_WHERE, { categoryId: { in: [main.id, ...main.children.map((c) => c.id)] } }] },
            select: SEARCH_ITEM_SELECT,
            orderBy: ORDER.newest,
            take: HOME_SHELF_SIZE,
          });
          return { categoryId: main.id, total: counts[main.id], items: rows.map((r) => toSearchItem(r, viewer)) };
        }),
    );
    return { shelves, counts };
  }
}

function buildWhere(q: ListingSearchQuery): Prisma.ListingWhereInput {
  const and: Prisma.ListingWhereInput[] = [PUBLIC_LISTING_WHERE, listingTextWhere(q.q)];
  // Ana kategori seçildiyse alt kategorilerinin ilanları; alt kategori seçildiyse yalnız onun ilanları
  if (q.categoryId) and.push({ OR: [{ categoryId: q.categoryId }, { category: { parentId: q.categoryId } }] });
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    and.push({ currency: q.currency, price: { gte: q.minPrice, lte: q.maxPrice } });
  }
  if (q.days !== undefined) and.push({ publishedAt: { gte: new Date(Date.now() - q.days * DAY_MS) } });
  return { AND: and };
}

export function toSearchItem(row: Row, viewer: AuthUser | undefined): SearchListingItem {
  const cover = row.photos[0];
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    price: row.price === null ? null : row.price.toNumber(),
    currency: row.currency as Currency,
    categoryPath: row.category ? [row.category.parent?.name, row.category.name].filter(Boolean).join(' › ') : null,
    coverThumbUrl: cover ? photoUrl(cover.id, 'sm') : null,
    photoCount: row._count.photos,
    // PUBLIC_LISTING_WHERE yayın tarihi olmayanı zaten dışarıda bırakır
    publishedAt: (row.publishedAt as Date).toISOString(),
    isOwn: row.ownerId === viewer?.id,
  };
}
