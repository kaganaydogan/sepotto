import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { MyOrdersService } from './my-orders.service.js';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';
import { OrderSweeper } from './order-sweeper.service.js';

// Sipariş ve test kartlı ödeme (karar #84); Siparişlerim, Satışlarım ve kendiliğinden geçişler (karar #86)
@Module({
  controllers: [OrdersController, SalesController],
  providers: [OrdersService, MyOrdersService, SalesService, OrderSweeper],
  exports: [OrderSweeper],
})
export class OrdersModule {}
