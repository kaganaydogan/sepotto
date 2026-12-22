import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { StatisticsController } from './statistics.controller.js';
import { StatisticsService } from './statistics.service.js';

// Karar #94 · Yönetim › Raporlar ve Genel bakış › Son 14 gün (yalnız Sistem Yöneticisi)
@Module({
  imports: [OrdersModule],
  controllers: [StatisticsController],
  providers: [StatisticsService],
})
export class StatisticsModule {}
