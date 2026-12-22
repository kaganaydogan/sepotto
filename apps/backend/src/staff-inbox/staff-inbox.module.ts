import { Module } from '@nestjs/common';
import { ActivityController, AdminSearchController, StaffInboxController } from './staff-inbox.controller.js';
import { AdminSearchService } from './search.service.js';
import { ActivityService } from './activity.service.js';
import { StaffInboxService } from './staff-inbox.service.js';
import { AuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';

// Yetkilinin bildirim zili (karar #78). Şikâyetler ve kişisel bildirimler aynı zile eklenir.
// Karar #93: yönetimin genel işlem akışı (Genel bakış › Son işlemler). Karar #94: Yönetim › İşlem geçmişi.
@Module({
  controllers: [StaffInboxController, ActivityController, AdminSearchController, AuditController],
  providers: [StaffInboxService, ActivityService, AdminSearchService, AuditService],
})
export class StaffInboxModule {}
