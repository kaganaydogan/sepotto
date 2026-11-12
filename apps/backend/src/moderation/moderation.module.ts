import { Module } from '@nestjs/common';
import { ModerationController } from './moderation.controller.js';
import { ModerationService } from './moderation.service.js';

// Yönetim › İlanlar ve İlan İnceleme (moderatör + Sistem Yöneticisi). Şikâyetler buraya eklenir.
@Module({
  controllers: [ModerationController],
  providers: [ModerationService],
})
export class ModerationModule {}
