import { Module } from '@nestjs/common';
import { StaffInboxController } from './staff-inbox.controller.js';
import { StaffInboxService } from './staff-inbox.service.js';

// Yetkilinin bildirim zili (karar #78). Şikâyetler ve kişisel bildirimler aynı zile eklenir.
@Module({
  controllers: [StaffInboxController],
  providers: [StaffInboxService],
})
export class StaffInboxModule {}
