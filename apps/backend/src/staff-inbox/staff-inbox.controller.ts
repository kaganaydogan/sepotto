import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { staffInboxSeenSchema, type StaffInbox, type StaffInboxSeenInput } from '@sepotto/shared';
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';
import { StaffInboxService } from './staff-inbox.service.js';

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
