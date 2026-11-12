import { Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ListingPhotosController } from './listing-photos.controller.js';
import { ListingsService } from './listings.service.js';
import { MyListingsController } from './my-listings.controller.js';
import { PhotoStorage } from './photo-storage.js';

// İlan Ver (taslak, fotoğraflar, onaya gönderme). İlanlarım, Düzenle, Ara, Detay buraya eklenir.
@Module({
  imports: [CategoriesModule, SettingsModule],
  controllers: [MyListingsController, ListingPhotosController],
  providers: [ListingsService, PhotoStorage],
  exports: [ListingsService],
})
export class ListingsModule {}
