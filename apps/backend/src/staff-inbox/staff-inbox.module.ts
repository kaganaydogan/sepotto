import { Module } from '@nestjs/common';
import { ActivityController, AdminSearchController, StaffInboxController } from './staff-inbox.controller.js';
import { AdminSearchService } from './search.service.js';
import { ActivityService } from './activity.service.js';
import { StaffInboxService } from './staff-inbox.service.js';

// Yetkilinin bildirim zili (karar #78). Şikâyetler ve kişisel bildirimler aynı zile eklenir.
// Karar #93: yönetimin genel işlem akışı (Genel bakış › Son işlemler).
@Module({
  controllers: [StaffInboxController, ActivityController, AdminSearchController],
  providers: [StaffInboxService, ActivityService, AdminSearchService],
})
export class StaffInboxModule {}
