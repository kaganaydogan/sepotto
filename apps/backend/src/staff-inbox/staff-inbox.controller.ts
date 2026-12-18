import { Body, Controller, Get, Header, HttpCode, Post, Query } from '@nestjs/common';
import {
  activityQuerySchema,
  adminSearchQuerySchema,
  type AdminSearchQuery,
  type AdminSearchResult,
  staffInboxSeenSchema,
  type ActivityItem,
  type ActivityQuery,
  type StaffInbox,
  type StaffInboxSeenInput,
} from '@sepotto/shared';
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';
import { StaffInboxService } from './staff-inbox.service.js';
import { ActivityService } from './activity.service.js';
import { AdminSearchService } from './search.service.js';
import { Throttle } from '@nestjs/throttler';

/**
 * Yetkilinin bildirim zili (karar #78). Moderatör ve Sistem Yöneticisine açık; üye 403 alır.
 * Hesap talepleri yanıtta yalnız Sistem Yöneticisine döner (moderatörün Kullanıcılar ekranına yetkisi yok, karar #19).
 */
@Roles('MODERATOR', 'ADMIN')
@Controller('admin/inbox')
export class StaffInboxController {
  constructor(private readonly inbox: StaffInboxService) {}

  /** GET /admin/inbox — bekleyen ve zil açıldıktan sonra gelen işlerin sayısı */
  @Get()
  get(@CurrentUser() viewer: AuthUser): Promise<StaffInbox> {
    return this.inbox.get(viewer);
  }

  /** POST /admin/inbox/seen { asOf } — zil açıldı; gövdesiz yanıt (karar #73) */
  @Post('seen')
  @HttpCode(204)
  async seen(@CurrentUser() viewer: AuthUser, @Body({ schema: staffInboxSeenSchema }) body: StaffInboxSeenInput): Promise<void> {
    await this.inbox.markSeen(viewer, body.asOf);
  }
}

/** Karar #93 · yönetimin genel işlem akışı (Genel bakış › Son işlemler). Moderatör yalnız içerik işlemlerini görür. */
@Roles('MODERATOR', 'ADMIN')
@Controller('admin/activity')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  recent(@CurrentUser() viewer: AuthUser, @Query({ schema: activityQuerySchema }) query: ActivityQuery): Promise<ActivityItem[]> {
    return this.activity.recent(viewer, query.limit);
  }
}

/** Karar #93 · her yerden arama (Ctrl + K): yazarken istenir, adres başına dakikada 120 */
@Roles('MODERATOR', 'ADMIN')
@Controller('admin/search')
export class AdminSearchController {
  constructor(private readonly searcher: AdminSearchService) {}

  @Get()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  search(@CurrentUser() viewer: AuthUser, @Query({ schema: adminSearchQuerySchema }) query: AdminSearchQuery): Promise<AdminSearchResult> {
    return this.searcher.search(viewer, query.q);
  }
}

