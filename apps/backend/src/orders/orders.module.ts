import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

// Sipariş ve test kartlı ödeme (karar #84)
@Module({
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
