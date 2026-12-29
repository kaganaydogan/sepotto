import { Module } from '@nestjs/common';
import { AdminUsersModule } from '../admin-users/admin-users.module.js';
import { ModerationModule } from '../moderation/moderation.module.js';
import { QuestionsModule } from '../questions/questions.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import { AdminReportsController, ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

// Karar #89 · Şikâyetler: üyenin şikâyeti ve Yönetim › Şikâyetler (karar, ilgili modülün işlemiyle aynı veritabanı işleminde)
@Module({
  imports: [ModerationModule, ReviewsModule, QuestionsModule, AdminUsersModule],
  controllers: [ReportsController, AdminReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
