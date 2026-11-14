import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ListingPhotosController } from './listing-photos.controller.js';
import { ListingsService } from './listings.service.js';
import { MyListingsController } from './my-listings.controller.js';
import { MyListingsService } from './my-listings.service.js';
import { PhotoStorage } from './photo-storage.js';
import { PublishedEditService } from './published-edit.service.js';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';

// İlan Ver (taslak, fotoğraflar, onaya gönderme) ve İlanlarım (liste, pasife al, tamamlandı, sil).
// İlan Düzenle (yayındaki ilan: PublishedEditService). İlan Ara (SearchService). Detay buraya eklenir.
@Module({
  imports: [CategoriesModule, SettingsModule],
  controllers: [MyListingsController, ListingPhotosController, SearchController],
  providers: [ListingsService, MyListingsService, PublishedEditService, SearchService, PhotoStorage],
  exports: [ListingsService],
})
export class ListingsModule {}
