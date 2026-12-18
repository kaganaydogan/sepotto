import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ListingDetailService } from './listing-detail.service.js';
import { ListingPhotosController } from './listing-photos.controller.js';
import { ListingsService } from './listings.service.js';
import { MyListingsController } from './my-listings.controller.js';
import { MyListingsService } from './my-listings.service.js';
import { PriceHintService } from './price-hint.js';
import { PhotoStorage } from './photo-storage.js';
import { PublishedEditService } from './published-edit.service.js';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';
import { SellerPageService } from './seller-page.service.js';
import { SellersController } from './sellers.controller.js';
import { AdminListingPreviewController } from './admin-listing-preview.controller.js';

// İlan Ver (taslak, fotoğraflar, onaya gönderme) ve İlanlarım (liste, pasife al, tamamlandı, sil).
// İlan Düzenle (yayındaki ilan: PublishedEditService). İlan Ara (SearchService). İlan Detay (ListingDetailService).
// Karar #81 · herkese açık satıcı sayfası (SellerPageService).
@Module({
  imports: [CategoriesModule, SettingsModule],
  controllers: [MyListingsController, ListingPhotosController, SearchController, SellersController, AdminListingPreviewController],
  providers: [ListingsService, MyListingsService, PublishedEditService, PriceHintService, SearchService, ListingDetailService, SellerPageService, PhotoStorage],
  exports: [ListingsService],
})
export class ListingsModule {}
