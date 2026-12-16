import { Module } from '@nestjs/common';
import { PhotoStorage } from '../listings/photo-storage.js';
import { SettingsModule } from '../settings/settings.module.js';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

// Karar #87 · Değerlendirme (alıcının puanı ve yorumu, satıcının yanıtı, moderatörün kaldırması, fotoğraflar)
@Module({
  imports: [SettingsModule],
  controllers: [ReviewsController],
  providers: [ReviewsService, PhotoStorage],
  exports: [ReviewsService],
})
export class ReviewsModule {}
