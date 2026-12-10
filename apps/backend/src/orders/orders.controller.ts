import { Body, Controller, Get, Header, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { orderNumberSchema, placeOrderSchema, type OrderDetail, type PlaceOrderData, type PlaceOrderResponse } from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { OrdersService } from './orders.service.js';

/** Sipariş verme, adres (IP) başına: 10 dakikada 10 istek. Gerçek alışverişte bu kadar sık sipariş verilmez; yağmuru keser. */
export const ORDER_THROTTLE = { limit: 10, ttl: 10 * 60_000 };

/**
 * Sipariş (karar #84). Oturum ister (varsayılan). Adreste kullanıcı kimliği yoktur: herkes yalnız kendi siparişini verir ve
 * görür. Yanıtlar adres ve sipariş bilgisi içerir: `private, no-store`.
 */
@Controller('my/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** POST /my/orders — sepetten sipariş */
  @Post()
  @Throttle({ default: ORDER_THROTTLE })
  @Header('Cache-Control', 'private, no-store')
  place(@CurrentUser() user: AuthUser, @Body({ schema: placeOrderSchema }) body: PlaceOrderData): Promise<PlaceOrderResponse> {
    return this.orders.place(user, body);
  }

  /** GET /my/orders/SP-12345678 */
  @Get(':number')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() user: AuthUser, @Param('number', { schema: orderNumberSchema }) number: string): Promise<OrderDetail> {
    return this.orders.detail(user, number);
  }
}
