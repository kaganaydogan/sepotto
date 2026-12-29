import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  approveReturnSchema,
  contestMissingSchema,
  mySalesQuerySchema,
  packageIdSchema,
  receiveReturnSchema,
  rejectReturnSchema,
  returnProblemSchema,
  sellerCancelSchema,
  shipPackageSchema,
  type ApproveReturnInput,
  type ContestMissingInput,
  type MySalesPage,
  type MySalesQuery,
  type ReceiveReturnInput,
  type RejectReturnData,
  type ReturnProblemInput,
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

  /** Karar #125 · ulaşmayan paket: yeniden gönderdim, tutarı iade et, paket teslim edildi (Sepotto karar verir) */
  @Post(':id/resend')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  resend(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: shipPackageSchema }) body: ShipPackageData,
  ): Promise<void> {
    return this.sales.resend(user, id, body);
  }

  @Post(':id/refund')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  refund(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
  ): Promise<void> {
    return this.sales.refund(user, id);
  }

  @Post(':id/contest')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  contest(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: contestMissingSchema }) body: ContestMissingInput,
  ): Promise<void> {
    return this.sales.contest(user, id, body);
  }

  @Post(':id/return/approve')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  approveReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: approveReturnSchema }) body: ApproveReturnInput,
  ): Promise<void> {
    return this.sales.approveReturn(user, id, body);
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

  /** Karar #124 · iade ürünü teslim aldım / üründe sorun var */
  @Post(':id/return/receive')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  receiveReturn(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: receiveReturnSchema }) body: ReceiveReturnInput,
  ): Promise<void> {
    return this.sales.receiveReturn(user, id, body);
  }

  @Post(':id/return/problem')
  @HttpCode(204)
  @Throttle({ default: PACKAGE_ACTION_THROTTLE })
  reportReturnProblem(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: packageIdSchema }) id: string,
    @Body({ schema: returnProblemSchema }) body: ReturnProblemInput,
  ): Promise<void> {
    return this.sales.reportReturnProblem(user, id, body);
  }
}
