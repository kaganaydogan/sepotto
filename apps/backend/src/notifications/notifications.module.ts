import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationMailer } from './notification-mailer.service.js';

// Karar #90 · Bildirimlerim (liste, okundu, hedefe gitme, eski bildirim temizliği). Yazma: notify.ts, olayı doğuran işlemde.
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationMailer],
})
export class NotificationsModule {}
