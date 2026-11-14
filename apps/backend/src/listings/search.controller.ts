import { Controller, Get, Query } from '@nestjs/common';
import { listingSearchQuerySchema, type ListingSearchQuery, type ListingSearchResponse } from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { SearchService } from './search.service.js';

/**
 * Üyelerin gördüğü ilanlar. Oturum ister (platform yalnız onaylı üyelere açık, karar #1); rol fark etmez.
 * İlan Ara: GET /listings. İlan Detay buraya eklenecek.
 */
@Controller('listings')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  /** GET /listings?q=bisiklet&categoryId=…&minPrice=100&maxPrice=500&currency=TRY&days=7&sort=price_asc&page=2 */
  @Get()
  search(
    @CurrentUser() viewer: AuthUser,
    @Query({ schema: listingSearchQuerySchema }) query: ListingSearchQuery,
  ): Promise<ListingSearchResponse> {
    return this.searchService.search(viewer, query);
  }
}
