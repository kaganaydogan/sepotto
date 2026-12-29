import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  buyerCancelSchema,
  myOrdersQuerySchema,
  openDisputeSchema,
  orderNumberSchema,
  packageIdSchema,
  placeOrderSchema,
  reportMissingSchema,
  returnRequestSchema,
  shipReturnSchema,
  type BuyerCancelData,
  type MyOrdersPage,
  type MyOrdersQuery,
  type OpenDisputeData,
  type OrderDetail,
  type PlaceOrderData,
  type PlaceOrderResponse,
  type ReportMissingData,
  type ReturnRequestData,
  type ShipReturnInput,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { OrdersService } from './orders.service.js';
import { MyOrdersService } from './my-orders.service.js';

/** Sipariş verme, adres (IP) başına: 10 dakikada 10 istek. Gerçek alışverişte bu kadar sık sipariş verilmez; yağmuru keser. */
export const ORDER_THROTTLE = { limit: 10, ttl: 10 * 60_000 };

/** Paket işlemleri (alıcı ve satıcı), adres başına: dakikada 30 */
export const PACKAGE_ACTION_THROTTLE = { limit: 30, ttl: 60_000 };

/**
 * Sipariş (karar #84), Siparişlerim (karar #86). Oturum ister (varsayılan). Adreste kullanıcı kimliği yoktur:
 * herkes yalnız kendi siparişini verir, görür ve kendi paketinde işlem yapar. Yanıtlar adres ve sipariş bilgisi içerir: `private, no-store`.
 */
@Controller('my/orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly myOrders: MyOrdersService,
  ) {}

  /** POST /my/orders — sepetten sipariş */
  @Post()
  @Throttle({ default: ORDER_THROTTLE })
  @Header('Cache-Control', 'private, no-store')
  place(@CurrentUser() user: AuthUser, @Body({ schema: placeOrderSchema }) body: PlaceOrderData): Promise<PlaceOrderResponse> {
    return this.orders.place(user, body);
  }

  /** GET /my/orders?sekme=devam&donem=3ay&q=&page=1 — Siparişlerim */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthUser, @Query({ schema: myOrdersQuerySchema }) query: MyOrdersQuery): Promise<MyOrdersPage> {
    return this.myOrders.list(user, query);
  }

  /** GET /my/orders/SP-12345678 */
  @Get(':number')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() user: AuthUser, @Param('number', { schema: orderNumberSchema }) number: string): Promise<OrderDetail> {
    return this.orders.detail(user, number);
  }

  @Post('packages/:id/cancel')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: buyerCancelSchema }) body: BuyerCancelData,
  ): Promise<void> {
    return this.myOrders.cancel(user, id, body);
  }

  @Post('packages/:id/deliver')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  deliver(@CurrentUser() user: AuthUser, @Param('id', { schema: packageIdSchema }) id: string): Promise<void> {
    return this.myOrders.deliver(user, id);
  }

  /** Karar #125 · paket ulaşmadı */
  @Post('packages/:id/missing')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  reportMissing(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: reportMissingSchema }) body: ReportMissingData,
  ): Promise<void> {
    return this.myOrders.reportMissing(user, id, body);
  }

  @Post('packages/:id/return')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  requestReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: returnRequestSchema }) body: ReturnRequestData,
  ): Promise<void> {
    return this.myOrders.requestReturn(user, id, body);
  }

  /** Karar #124 · iade ürünü kargoya verdim / takip no düzelt */
  @Post('packages/:id/return/ship')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  shipReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: shipReturnSchema }) body: ShipReturnInput,
  ): Promise<void> {
    return this.myOrders.shipReturn(user, id, body);
  }

  @Post('packages/:id/return/withdraw')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  withdrawReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
  ): Promise<void> {
    return this.myOrders.withdrawReturn(user, id);
  }

  /** Karar #92 · reddedilen iadeye Sepotto'ya itiraz */
  @Post('packages/:id/dispute')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  openDispute(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: openDisputeSchema }) body: OpenDisputeData,
  ): Promise<void> {
    return this.myOrders.openDispute(user, id, body);
  }
}
