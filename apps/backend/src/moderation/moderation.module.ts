import { Module } from '@nestjs/common';
import { ModerationController } from './moderation.controller.js';
import { ModerationService } from './moderation.service.js';

// Yönetim › İlanlar ve İlan İnceleme (moderatör + Sistem Yöneticisi). Şikâyet kararı decideTx'i kullanır.
@Module({
  controllers: [ModerationController],
  providers: [ModerationService],
  exports: [ModerationService],
})
export class ModerationModule {}
