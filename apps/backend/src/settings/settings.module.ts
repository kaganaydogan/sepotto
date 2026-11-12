import { Module } from '@nestjs/common';
import { SettingsService } from './settings.service.js';

// Sistem ayarları: okuma ve yönetim ekranı
@Module({
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
