import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  adminCancelPackageSchema,
  adminDeliverPackageSchema,
  adminOrdersQuerySchema,
  disputeDecisionSchema,
  orderNoteSchema,
  orderNumberSchema,
  packageIdSchema,
  type AdminCancelPackageInput,
  type AdminDeliverPackageInput,
  type AdminOrderDetail,
  type AdminOrderNote,
  type AdminOrdersPage,
  type AdminOrdersQuery,
  type AdminOrdersSummary,
  type DisputeDecisionInput,
  type OrderNoteInput,
} from '@sepotto/shared';
import { CurrentUser, RecentAuth, Can, type AuthUser } from '../auth/decorators.js';
import { AdminOrdersService } from './admin-orders.service.js';

/** Yönetim müdahaleleri ve notlar, adres başına: dakikada 30 */
export const ADMIN_ORDER_ACTION_THROTTLE = { limit: 30, ttl: 60_000 };

/**
 * Karar #92 · Yönetim › Siparişler. YALNIZ Sistem Yöneticisi: moderatör ve üye 403. Yanıtlar adres, e-posta ve ödeme bilgisi içerir:
 * `private, no-store`. Siparişi ya da notu silen bir uç bilerek YOK.
 */
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orders: AdminOrdersService) {}

  @Can('order.view')
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query({ schema: adminOrdersQuerySchema }) query: AdminOrdersQuery): Promise<AdminOrdersPage> {
    return this.orders.list(query);
  }

  /** ":number"dan önce tanımlı olmalı */
  @Can('order.view')
  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  summary(): Promise<AdminOrdersSummary> {
    return this.orders.summary();
  }

  @Can('order.view')
  @Get(':number')
  @Header('Cache-Control', 'private, no-store')
  detail(@CurrentUser() viewer: AuthUser, @Param('number', { schema: orderNumberSchema }) number: string): Promise<AdminOrderDetail> {
    return this.orders.detail(viewer, number);
  }

  @Can('order.cancel')
  @Post('packages/:id/cancel')
  @RecentAuth()
  @HttpCode(204)
  @Throttle({ default: ADMIN_ORDER_ACTION_THROTTLE })
  cancel(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: adminCancelPackageSchema }) body: AdminCancelPackageInput,
  ): Promise<void> {
    return this.orders.cancel(viewer, id, body);
  }

  @Can('order.deliver')
  @Post('packages/:id/deliver')
  @RecentAuth()
  @HttpCode(204)
  @Throttle({ default: ADMIN_ORDER_ACTION_THROTTLE })
  deliver(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: adminDeliverPackageSchema }) body: AdminDeliverPackageInput,
  ): Promise<void> {
    return this.orders.deliver(viewer, id, body);
  }

  @Can('order.dispute')
  @Post('packages/:id/dispute')
  @RecentAuth()
  @HttpCode(204)
  @Throttle({ default: ADMIN_ORDER_ACTION_THROTTLE })
  decide(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: disputeDecisionSchema }) body: DisputeDecisionInput,
  ): Promise<void> {
    return this.orders.decide(viewer, id, body);
  }

  @Can('order.note')
  @Post(':number/notes')
  @HttpCode(201)
  @Throttle({ default: ADMIN_ORDER_ACTION_THROTTLE })
  addNote(
    @CurrentUser() viewer: AuthUser,
    @Param('number', { schema: orderNumberSchema }) number: string,
    @Body({ schema: orderNoteSchema }) body: OrderNoteInput,
  ): Promise<AdminOrderNote> {
    return this.orders.addNote(viewer, number, body);
  }
}
