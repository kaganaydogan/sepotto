import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  listingNumberSchema,
  listingSearchQuerySchema,
  type ListingDetail,
  type ListingSearchQuery,
  type ListingSearchResponse,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { ListingDetailService } from './listing-detail.service.js';
import { SearchService } from './search.service.js';

/**
 * Üyelerin gördüğü ilanlar. Oturum ister (platform yalnız onaylı üyelere açık, karar #1); rol fark etmez.
 * İlan Ara: GET /listings. İlan Detay: GET /listings/:no (ilan numarasıyla).
 * İkisinde de yalnız Yayında ve sahibi aktif ilanlar görünür (`PUBLIC_LISTING_WHERE`).
 */
@Controller('listings')
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly detailService: ListingDetailService,
  ) {}

  /** GET /listings?q=bisiklet&categoryId=…&minPrice=100&maxPrice=500&currency=TRY&days=7&sort=price_asc&page=2 */
  @Get()
  search(
    @CurrentUser() viewer: AuthUser,
    @Query({ schema: listingSearchQuerySchema }) query: ListingSearchQuery,
  ): Promise<ListingSearchResponse> {
    return this.searchService.search(viewer, query);
  }

  /** GET /listings/1234 — yayında olmayan ilan, hiç olmayan ilanla aynı 404'ü döner (karar #53) */
  @Get(':no')
  detail(
    @CurrentUser() viewer: AuthUser,
    @Param('no', { schema: listingNumberSchema }) no: number,
  ): Promise<ListingDetail> {
    return this.detailService.get(viewer, no);
  }
}
