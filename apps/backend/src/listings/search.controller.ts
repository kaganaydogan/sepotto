import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import {
  listingNumberSchema,
  listingSearchQuerySchema,
  type HomeShelvesResponse,
  type ListingDetail,
  type ListingSearchQuery,
  type ListingSearchResponse,
} from '@sepotto/shared';
import { CurrentUser, Public, type AuthUser } from '../auth/decorators.js';
import { ListingDetailService } from './listing-detail.service.js';
import { SearchService } from './search.service.js';

/**
 * Herkesin gördüğü ilanlar (karar #63): giriş gerekmez, rol fark etmez.
 * İlan Ara: GET /listings. İlan Detay: GET /listings/:no (ilan numarasıyla).
 * İkisinde de yalnız Yayında ve sahibi aktif ilanlar görünür (`PUBLIC_LISTING_WHERE`). Yanıt görüntüleyene göre değişir
 * ("Sizin ilanınız", telefon): ara sunucular saklamasın diye `private, no-cache`.
 */
@Controller('listings')
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly detailService: ListingDetailService,
  ) {}

  /** GET /listings?q=bisiklet&categoryId=…&minPrice=100&maxPrice=500&currency=TRY&days=7&sort=price_asc&page=2 */
  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get()
  search(
    @CurrentUser() viewer: AuthUser | undefined,
    @Query({ schema: listingSearchQuerySchema }) query: ListingSearchQuery,
  ): Promise<ListingSearchResponse> {
    return this.searchService.search(viewer, query);
  }

  /** GET /listings/home — ana sayfanın kategori rafları (karar #67); `:no`dan önce durmalı */
  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get('home')
  home(@CurrentUser() viewer: AuthUser | undefined): Promise<HomeShelvesResponse> {
    return this.searchService.homeShelves(viewer);
  }

  /** GET /listings/1234 — yayında olmayan ilan, hiç olmayan ilanla aynı 404'ü döner (karar #53) */
  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get(':no')
  detail(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('no', { schema: listingNumberSchema }) no: number,
  ): Promise<ListingDetail> {
    return this.detailService.get(viewer, no);
  }
}
