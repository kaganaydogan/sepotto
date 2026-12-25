import { Injectable } from '@nestjs/common';
import {
  BRAND_FACET_LIMIT,
  CITY_FACET_LIMIT,
  HOME_SHELF_SIZE,
  ITEM_CONDITIONS,
  PRICE_BUCKET_EDGES,
  SEARCH_DAYS,
  SEARCH_PAGE_SIZE,
  cityByCode,
  cityByName,
  type BrandFacet,
  type CityFacet,
  type Currency,
  type HomeShelvesResponse,
  type ListingSearchQuery,
  type ListingSearchResponse,
  type SearchFacets,
  type SearchListingItem,
  type SearchSort,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/decorators.js';
import { SIBLING_ORDER } from '../categories/categories.service.js';
import { LISTED_WHERE, listingTextWhere } from './listing-visibility.js';
import { PHOTO_ORDER, photoUrl } from './listings.service.js';
import { withCardRatings } from '../reviews/review-view.js';
import { photoCounts } from './photo-counts.js';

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
  // Kapak + ikinci fotoğraf: kartın fotoğraf noktaları (karar #79)
  photos: { orderBy: PHOTO_ORDER, take: 2, select: { id: true } },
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
    // Tek an: sonuç ve bütün sayılar (marka dahil) aynı "son 7 gün" sınırıyla hesaplanır
    const now = Date.now();
    const where = buildWhere(query, now);
    const skip = (query.page - 1) * SEARCH_PAGE_SIZE;
    // Seçenek sayıları yalnız isteyene (İlan Ara'nın süzgeçleri) ve yalnız 1. sayfada: sonraki sayfalar aynı süzgeçle arka arkaya
    // yüklenir, sayılar değişmez. Kısa listeler (ana sayfa, üst menü önerileri) istemez: her biri ~10 ek sorguydu.
    const first = query.page === 1 && query.facets;
    const [total, rows, brands, facets] = await Promise.all([
      this.prisma.listing.count({ where }),
      this.prisma.listing.findMany({ where, select: SEARCH_ITEM_SELECT, orderBy: ORDER[query.sort], skip, take: SEARCH_PAGE_SIZE }),
      first ? this.brandFacets(query, now) : [],
      first ? this.facets(query, now) : null,
    ]);
    const items = await toSearchItems(this.prisma, rows, viewer);
    return { items, total, page: query.page, pageSize: SEARCH_PAGE_SIZE, brands, facets };
  }

  /**
   * Seçeneklerin yanındaki sayılar (karar #71). Her süzgecin sayısı o süzgeç çıkarılarak hesaplanır; bütün sorgular
   * veritabanında toplanır (satır taşınmaz) ve aynı anda çalışır. Kendi ilanı da sayılır: arama sonucuyla tutarlı.
   */
  private async facets(query: ListingSearchQuery, now: number): Promise<SearchFacets> {
    const without = (change: Partial<ListingSearchQuery>) => buildWhere({ ...query, ...change }, now);
    const daysWhere = without({ days: undefined });
    const cityWhere = without({ city: undefined });
    const selectedCity = query.city === undefined ? undefined : cityByCode(query.city)?.name;

    const [conditions, cities, selectedCityCount, categories, tree, dayCounts, prices] = await Promise.all([
      this.prisma.listing.groupBy({ by: ['condition'], where: without({ condition: undefined }), _count: { _all: true } }),
      this.prisma.listing.groupBy({
        by: ['city'],
        where: { AND: [cityWhere, { city: { not: null } }] },
        _count: { _all: true },
        orderBy: [{ _count: { city: 'desc' } }, { city: 'asc' }],
        take: CITY_FACET_LIMIT,
      }),
      selectedCity ? this.prisma.listing.count({ where: { AND: [cityWhere, { city: selectedCity }] } }) : 0,
      this.prisma.listing.groupBy({ by: ['categoryId'], where: without({ categoryId: undefined }), _count: { _all: true } }),
      this.prisma.category.findMany({ select: { id: true, parentId: true } }),
      Promise.all([
        this.prisma.listing.count({ where: daysWhere }),
        ...SEARCH_DAYS.map((d) => this.prisma.listing.count({ where: { AND: [daysWhere, { publishedAt: { gte: new Date(now - d * DAY_MS) } }] } })),
      ]),
      // Aynı fiyattaki ilanlar tek satırda gelir; dilimlere burada bölünür
      this.prisma.listing.groupBy({ by: ['price'], where: without({ minPrice: undefined, maxPrice: undefined }), _count: { _all: true } }),
    ]);

    const cityFacets: CityFacet[] = cities.flatMap((g) => {
      const city = cityByName(g.city as string);
      return city ? [{ code: city.code, name: city.name, count: g._count._all }] : [];
    });
    // Seçili il en kalabalıklar arasında değilse (ya da öbür süzgeçlerle 0 kaldıysa) yine listede: kaldırılabilsin
    if (selectedCity && !cityFacets.some((c) => c.name === selectedCity)) {
      cityFacets.push({ code: query.city as number, name: selectedCity, count: selectedCityCount });
    }

    // Alt kategorinin sayısı ana kategoriye de eklenir (ana kategori seçilince alt kategorileri de gelir)
    const parentOf = new Map(tree.map((c) => [c.id, c.parentId]));
    const categoryCounts: Record<string, number> = {};
    for (const g of categories) {
      if (!g.categoryId) continue;
      const parent = parentOf.get(g.categoryId);
      for (const id of parent ? [g.categoryId, parent] : [g.categoryId]) categoryCounts[id] = (categoryCounts[id] ?? 0) + g._count._all;
    }

    const buckets = PRICE_BUCKET_EDGES.map(() => 0);
    for (const g of prices) {
      if (g.price === null) continue;
      const p = g.price.toNumber();
      buckets[PRICE_BUCKET_EDGES.findLastIndex((edge) => p >= edge)] += g._count._all;
    }

    const [all, ...last] = dayCounts;
    return {
      conditions: {
        all: conditions.reduce((sum, g) => sum + g._count._all, 0),
        ...Object.fromEntries(ITEM_CONDITIONS.map((c) => [c, conditions.find((g) => g.condition === c)?._count._all ?? 0])),
      } as SearchFacets['conditions'],
      cities: cityFacets,
      categories: categoryCounts,
      days: { all, ...Object.fromEntries(SEARCH_DAYS.map((d, i) => [d, last[i]])) } as SearchFacets['days'],
      prices: buckets,
    };
  }

  /**
   * Marka süzgecinin seçenekleri. Sayılar marka DIŞINDAKİ süzgeçlere göre hesaplanır: "Apple" seçiliyken "Samsung"un
   * kaç ilanı olduğu da görünsün (birden fazla marka seçilebilir). Sorgular sınırlıdır: en çok ilanı olan
   * `BRAND_FACET_LIMIT` marka + seçili olup o listede olmayanlar (en fazla `SEARCH_BRANDS_MAX`) + yazılış.
   */
  private async brandFacets(query: ListingSearchQuery, now: number): Promise<BrandFacet[]> {
    const facetWhere = buildWhere({ ...query, brands: undefined }, now);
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
    const [shelves, covers] = await Promise.all([
      Promise.all(
        mains
          .filter((main) => counts[main.id])
          .map(async (main) => {
            const rows = await this.prisma.listing.findMany({
              where: { AND: [LISTED_WHERE, { categoryId: { in: [main.id, ...main.children.map((c) => c.id)] } }] },
              select: SEARCH_ITEM_SELECT,
              orderBy: ORDER.newest,
              take: HOME_SHELF_SIZE,
            });
            const items = await toSearchItems(this.prisma, rows, viewer);
            return { categoryId: main.id, total: counts[main.id], items };
          }),
      ),
      this.categoryCovers(),
    ]);
    return { shelves, counts, covers };
  }

  /**
   * Kategori görseli (üst menünün kategori paneli, karar #76): her kategoride fotoğrafı olan EN YENİ listelenen ilanın kapağı. Rafın
   * beş ilanından bağımsızdır. Kategori sayısından bağımsız iki sorgu: önce kategori başına en yeni yayın tarihi, sonra o ilanların
   * kapakları. Görünürlük kuralı aramayla aynı (`LISTED_WHERE`): yalnız herkesin görebildiği ilanın fotoğrafı.
   */
  private async categoryCovers(): Promise<Record<string, string>> {
    const withPhoto: Prisma.ListingWhereInput = { AND: [LISTED_WHERE, { photos: { some: {} } }] };
    const latest = await this.prisma.listing.groupBy({ by: ['categoryId'], where: withPhoto, _max: { publishedAt: true } });
    const pairs = latest.flatMap((g) =>
      g.categoryId && g._max.publishedAt ? [{ categoryId: g.categoryId, publishedAt: g._max.publishedAt }] : [],
    );
    if (pairs.length === 0) return {};
    const rows = await this.prisma.listing.findMany({
      where: { AND: [withPhoto, { OR: pairs }] },
      orderBy: ORDER.newest,
      select: { categoryId: true, photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } } },
    });
    const covers: Record<string, string> = {};
    // Aynı anda yayımlanmış iki ilan varsa sıralamadaki ilki (aramadaki "en yeni" ile aynı)
    for (const r of rows) if (r.categoryId && !covers[r.categoryId] && r.photos[0]) covers[r.categoryId] = photoUrl(r.photos[0].id, 'sm');
    return covers;
  }
}

/** `now`: "son N gün" süzgecinin başlangıcı için tek bir an (sonuç ve sayılar aynı sınırı kullansın) */
function buildWhere(q: ListingSearchQuery, now = Date.now()): Prisma.ListingWhereInput {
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
  if (q.days !== undefined) and.push({ publishedAt: { gte: new Date(now - q.days * DAY_MS) } });
  return { AND: and };
}

/** Kartlar: fotoğraf sayısı ve puan yalnız bu sayfadaki ilanlar için, birer sorguda okunur (karar #117) */
export async function toSearchItems(
  db: Pick<Prisma.TransactionClient, 'listingPhoto' | 'review'>,
  rows: Row[],
  viewer: AuthUser | undefined,
): Promise<SearchListingItem[]> {
  const counts = await photoCounts(db, rows.map((r) => r.id));
  return withCardRatings(db, rows.map((r) => toSearchItem(r, viewer, counts.get(r.id) ?? 0)));
}

function toSearchItem(row: Row, viewer: AuthUser | undefined, photoCount: number): SearchListingItem {
  const [cover, second] = row.photos;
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
    secondThumbUrl: second ? photoUrl(second.id, 'sm') : null,
    photoCount,
    // LISTED_WHERE yayın tarihi olmayanı zaten dışarıda bırakır
    publishedAt: (row.publishedAt as Date).toISOString(),
    isOwn: row.ownerId === viewer?.id,
    // Puan ayrıca, toplu doldurulur (`withCardRatings`)
    rating: null,
  };
}
