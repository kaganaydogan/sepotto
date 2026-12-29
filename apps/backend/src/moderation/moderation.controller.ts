import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  adminListingListQuerySchema,
  adminNextPendingQuerySchema,
  approveListingSchema,
  bulkListingsSchema,
  listingIdSchema,
  rejectListingSchema,
  type AdminListingDetail,
  type AdminListingListQuery,
  type AdminListingListResponse,
  type AdminListingSummary,
  type AdminNextPendingQuery,
  type AdminNextPendingResponse,
  type ApproveListingInput,
  type BulkListingsInput,
  type BulkResult,
  type RejectListingInput,
} from '@sepotto/shared';
import { CurrentUser, Can, type AuthUser } from '../auth/decorators.js';
import { ModerationService } from './moderation.service.js';

/**
 * Yönetim › İlanlar. Her uç kendi yetkisiyle açılır (`listing.*`, karar #104); üye 403 alır.
 * İlanı silen veya durum geçmişini değiştiren bir uç bilerek YOK.
 */
@Controller('admin/listings')
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  /** GET /admin/listings?q=&status=PENDING_REVIEW&page=1 */
  @Can('listing.view')
  @Get()
  list(@Query({ schema: adminListingListQuerySchema }) query: AdminListingListQuery): Promise<AdminListingListResponse> {
    return this.moderation.list(query);
  }

  /** GET /admin/listings/summary — sayaçlar (":id"den önce tanımlı olmalı) */
  @Can('listing.view')
  @Get('summary')
  summary(): Promise<AdminListingSummary> {
    return this.moderation.summary();
  }

  /** GET /admin/listings/next?exclude=<id> — karardan sonra sıradaki ilan (":id"den önce tanımlı olmalı) */
  @Can('listing.view')
  @Get('next')
  next(
    @CurrentUser() viewer: AuthUser,
    @Query({ schema: adminNextPendingQuerySchema }) query: AdminNextPendingQuery,
  ): Promise<AdminNextPendingResponse> {
    return this.moderation.nextPending(viewer, query.exclude);
  }

  @Can('listing.view')
  @Get(':id')
  detail(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
  ): Promise<AdminListingDetail> {
    return this.moderation.detail(viewer, id);
  }

  /** POST /admin/listings/bulk { action, items, reason? } — toplu karar; kararın kendi yetkisi serviste aranır (karar #129) */
  @Can('listing.view')
  @Post('bulk')
  @HttpCode(200)
  bulk(@CurrentUser() viewer: AuthUser, @Body({ schema: bulkListingsSchema }) body: BulkListingsInput): Promise<BulkResult> {
    return this.moderation.decideMany(viewer, body);
  }

  /** Onay bekleyen ilanı yayına al. */
  @Can('listing.review')
  @Post(':id/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: approveListingSchema }) body: ApproveListingInput,
  ): Promise<AdminListingDetail> {
    return this.moderation.decide(viewer, id, 'APPROVE', body);
  }

  /** Onay bekleyen ilanı gerekçeyle reddet → sahibi düzeltip yeniden gönderebilir. */
  @Can('listing.review')
  @Post(':id/reject')
  @HttpCode(200)
  reject(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: rejectListingSchema }) body: RejectListingInput,
  ): Promise<AdminListingDetail> {
    return this.moderation.decide(viewer, id, 'REJECT', body);
  }

  /** İlanı gerekçeyle yayından kaldır (kesin: sahibi yeniden gönderemez). */
  @Can('listing.remove')
  @Post(':id/remove')
  @HttpCode(200)
  remove(
    @CurrentUser() viewer: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: rejectListingSchema }) body: RejectListingInput,
  ): Promise<AdminListingDetail> {
    return this.moderation.decide(viewer, id, 'REMOVE', body);
  }
}
