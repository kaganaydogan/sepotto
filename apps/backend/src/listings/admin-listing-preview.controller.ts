import { Controller, Get, Header, Param } from '@nestjs/common';
import { listingIdSchema, type ListingDetail } from '@sepotto/shared';
import { Can } from '../auth/decorators.js';
import { ListingDetailService } from './listing-detail.service.js';

/**
 * Karar #93 · yönetimde "Sitede nasıl görünecek": onay bekleyen (ya da başka durumdaki) ilanın, sitedeki ilan sayfasının verisi.
 * `listing.view` yetkisi olana; üye 403. Taslak ve silinmiş ilan 404.
 */
@Controller('admin/listings')
export class AdminListingPreviewController {
  constructor(private readonly detail: ListingDetailService) {}

  @Can('listing.view')
  @Get(':id/preview')
  @Header('Cache-Control', 'private, no-store')
  preview(@Param('id', { schema: listingIdSchema }) id: string): Promise<ListingDetail> {
    return this.detail.preview(id);
  }
}
