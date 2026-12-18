import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { MyOrdersService } from './my-orders.service.js';
import { SalesController } from './sales.controller.js';
import { SalesService } from './sales.service.js';
import { OrderSweeper } from './order-sweeper.service.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminOrdersService } from './admin-orders.service.js';

// Sipariş ve test kartlı ödeme (karar #84); Siparişlerim, Satışlarım ve kendiliğinden geçişler (karar #86);
// Yönetim › Siparişler, iade itirazı, kendiliğinden iptal (karar #92)
@Module({
  controllers: [OrdersController, SalesController, AdminOrdersController],
  providers: [OrdersService, MyOrdersService, SalesService, OrderSweeper, AdminOrdersService],
  exports: [OrderSweeper],
})
export class OrdersModule {}
