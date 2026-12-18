import { Controller, Get, Header, Param } from '@nestjs/common';
import { listingIdSchema, type ListingDetail } from '@sepotto/shared';
import { Roles } from '../auth/decorators.js';
import { ListingDetailService } from './listing-detail.service.js';

/**
 * Karar #93 · yönetimde "Sitede nasıl görünecek": onay bekleyen (ya da başka durumdaki) ilanın, sitedeki ilan sayfasının verisi.
 * Moderatör ve Sistem Yöneticisi; üye 403. Taslak ve silinmiş ilan 404.
 */
@Roles('MODERATOR', 'ADMIN')
@Controller('admin/listings')
export class AdminListingPreviewController {
  constructor(private readonly detail: ListingDetailService) {}

  @Get(':id/preview')
  @Header('Cache-Control', 'private, no-store')
  preview(@Param('id', { schema: listingIdSchema }) id: string): Promise<ListingDetail> {
    return this.detail.preview(id);
  }
}
