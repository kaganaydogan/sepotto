import { Module } from '@nestjs/common';
import { SettingsService } from './settings.service.js';
import { AdminSettingsController } from './admin-settings.controller.js';

// Sistem ayarları: okuma ve yönetim ekranı (karar #94)
@Module({
  controllers: [AdminSettingsController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}
