import { Injectable } from '@nestjs/common';
import {
  BRAND_FACET_LIMIT,
  HOME_SHELF_SIZE,
  SEARCH_PAGE_SIZE,
  cityByCode,
  type BrandFacet,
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
import { LISTED_WHERE, listingTextWhere } from './listing-visibility.js';
import { PHOTO_ORDER, photoUrl } from './listings.service.js';

/** Arama kartının okuduğu alanlar (Benzer ilanlar da aynı kartı kullanır) */
export const SEARCH_ITEM_SELECT = {
  id: true,
  number: true,
  ownerId: true, // yalnız "Sizin ilanınız" için okunur, yanıta konmaz
  title: true,
  price: true,
  currency: true,
  condition: true,
  city: true,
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
 * İlan Ara (karar #52), ürün bilgisi süzgeçleriyle (karar #69). Herkes arar (karar #63); sonuçlarda yalnız
 * herkese açık ve stoğu olan ilanlar (`LISTED_WHERE`). Süzgeç, sıralama ve sayfalama sunucuda yapılır.
 * Fiyat yalnız TL'dir (karar #69): başka birimle ilan kaydedilemez, kur çevrimi yoktur.
 */
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(viewer: AuthUser | undefined, query: ListingSearchQuery): Promise<ListingSearchResponse> {
    const where = buildWhere(query);
    const skip = (query.page - 1) * SEARCH_PAGE_SIZE;
    const [total, rows, brands] = await Promise.all([
      this.prisma.listing.count({ where }),
      this.prisma.listing.findMany({ where, select: SEARCH_ITEM_SELECT, orderBy: ORDER[query.sort], skip, take: SEARCH_PAGE_SIZE }),
      this.brandFacets(query),
    ]);
    return { items: rows.map((r) => toSearchItem(r, viewer)), total, page: query.page, pageSize: SEARCH_PAGE_SIZE, brands };
  }

  /**
   * Marka süzgecinin seçenekleri. Sayılar marka DIŞINDAKİ süzgeçlere göre hesaplanır: "Apple" seçiliyken "Samsung"un
   * kaç ilanı olduğu da görünsün (birden fazla marka seçilebilir). Sorgular sınırlıdır: en çok ilanı olan
   * `BRAND_FACET_LIMIT` marka + seçili olup o listede olmayanlar (en fazla `SEARCH_BRANDS_MAX`) + yazılış.
   */
  private async brandFacets(query: ListingSearchQuery): Promise<BrandFacet[]> {
    const facetWhere = buildWhere({ ...query, brands: undefined });
    const selected = query.brands ?? [];

    const top = await this.prisma.listing.groupBy({
      by: ['brandKey'],
      where: { AND: [facetWhere, { brandKey: { not: null } }] },
      _count: { _all: true },
      orderBy: [{ _count: { brandKey: 'desc' } }, { brandKey: 'asc' }],
      take: BRAND_FACET_LIMIT,
    });
    const counts = new Map(top.map((g) => [g.brandKey as string, g._count._all]));
    const missing = selected.filter((k) => !counts.has(k));
    if (missing.length > 0) {
      const extra = await this.prisma.listing.groupBy({
        by: ['brandKey'],
        where: { AND: [facetWhere, { brandKey: { in: missing } }] },
        _count: { _all: true },
      });
      for (const k of missing) counts.set(k, extra.find((g) => g.brandKey === k)?._count._all ?? 0);
    }
    if (counts.size === 0) return [];

    // Ekranda gösterilen yazılış: o markanın ilanlarında en sık yazılan hâli ("apple" değil "Apple"); sayıyla aynı ilan
    // kümesinden. Öbür süzgeçlerle hiç ilanı kalmamış seçili marka için bütün listedeki yazılışa bakılır.
    const spellingsIn = (where: Prisma.ListingWhereInput, keys: string[]) =>
      this.prisma.listing.groupBy({
        by: ['brandKey', 'brand'],
        where: { AND: [where, { brandKey: { in: keys } }] },
        _count: { _all: true },
      });
    const spellings = await spellingsIn(facetWhere, [...counts.keys()]);
    const unlabelled = [...counts.keys()].filter((k) => !spellings.some((s) => s.brandKey === k));
    if (unlabelled.length > 0) spellings.push(...(await spellingsIn(LISTED_WHERE, unlabelled)));
    // Eşitlikte büyük harfle başlayan yazılış ("Apple", "apple"dan önce), sonra alfabe: sonuç her istekte aynı
    const capital = (b: string) => (b.charAt(0) !== b.charAt(0).toLocaleLowerCase('tr') ? 1 : 0);
    const label = (key: string) =>
      spellings
        .filter((s) => s.brandKey === key && s.brand)
        .sort(
          (a, b) =>
            b._count._all - a._count._all ||
            capital(b.brand as string) - capital(a.brand as string) ||
            (a.brand as string).localeCompare(b.brand as string, 'tr'),
        )[0]?.brand ?? key;

    return [...counts]
      .map(([key, count]) => ({ key, label: label(key), count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'tr'));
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
      this.prisma.listing.groupBy({ by: ['categoryId'], where: LISTED_WHERE, _count: { _all: true } }),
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
            where: { AND: [LISTED_WHERE, { categoryId: { in: [main.id, ...main.children.map((c) => c.id)] } }] },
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
  const and: Prisma.ListingWhereInput[] = [LISTED_WHERE, listingTextWhere(q.q)];
  // Ana kategori seçildiyse alt kategorilerinin ilanları; alt kategori seçildiyse yalnız onun ilanları
  if (q.categoryId) and.push({ OR: [{ categoryId: q.categoryId }, { category: { parentId: q.categoryId } }] });
  if (q.minPrice !== undefined || q.maxPrice !== undefined) {
    // Fiyat TL'dir; karar #69 öncesinden kalmış başka birimli bir kayıt (yok, ama olsa) aralığa karışmaz
    and.push({ currency: 'TRY', price: { gte: q.minPrice, lte: q.maxPrice } });
  }
  if (q.condition) and.push({ condition: q.condition });
  if (q.city !== undefined) and.push({ city: cityByCode(q.city)?.name ?? '' });
  if (q.brands) and.push({ brandKey: { in: q.brands } });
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
    condition: row.condition,
    city: row.city,
    categoryPath: row.category ? [row.category.parent?.name, row.category.name].filter(Boolean).join(' › ') : null,
    coverThumbUrl: cover ? photoUrl(cover.id, 'sm') : null,
    photoCount: row._count.photos,
    // LISTED_WHERE yayın tarihi olmayanı zaten dışarıda bırakır
    publishedAt: (row.publishedAt as Date).toISOString(),
    isOwn: row.ownerId === viewer?.id,
  };
}
