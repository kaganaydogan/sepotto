import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  mySalesQuerySchema,
  packageIdSchema,
  rejectReturnSchema,
  sellerCancelSchema,
  shipPackageSchema,
  type MySalesPage,
  type MySalesQuery,
  type RejectReturnData,
  type SellerCancelData,
  type ShipPackageData,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { SalesService } from './sales.service.js';
import { PACKAGE_ACTION_THROTTLE } from './orders.controller.js';

/**
 * Satışlarım (karar #86). Oturum ister; satıcı yalnız kendi paketini görür ve ilerletir (başkasınınki 404). Yanıt
 * alıcının adını ve teslimat adresini içerir: `private, no-store`.
 */
@Controller('my/sales')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  /** GET /my/sales?sekme=bekleyen&q=&page=1 */
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthUser, @Query({ schema: mySalesQuerySchema }) query: MySalesQuery): Promise<MySalesPage> {
    return this.sales.list(user, query);
  }

  @Post(':id/prepare')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  prepare(@CurrentUser() user: AuthUser, @Param('id', { schema: packageIdSchema }) id: string): Promise<void> {
    return this.sales.prepare(user, id);
  }

  @Post(':id/ship')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  ship(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: shipPackageSchema }) body: ShipPackageData,
  ): Promise<void> {
    return this.sales.ship(user, id, body);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: sellerCancelSchema }) body: SellerCancelData,
  ): Promise<void> {
    return this.sales.cancel(user, id, body);
  }

  @Post(':id/return/approve')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  approveReturn(@CurrentUser() user: AuthUser, @Param('id', { schema: packageIdSchema }) id: string): Promise<void> {
    return this.sales.approveReturn(user, id);
  }

  @Post(':id/return/reject')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  rejectReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: rejectReturnSchema }) body: RejectReturnData,
  ): Promise<void> {
    return this.sales.rejectReturn(user, id, body);
  }
}
