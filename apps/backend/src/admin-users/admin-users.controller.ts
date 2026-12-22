import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  adminAuditQuerySchema,
  adminUserListQuerySchema,
  changeRoleSchema,
  reasonOptionalSchema,
  reasonRequiredSchema,
  suspendUserSchema,
  userIdSchema,
  type AdminAuditQuery,
  type AdminUserListQuery,
  type ChangeRoleInput,
  type ReasonRequiredInput,
  type SuspendUserInput,
} from '@sepotto/shared';
import { CurrentUser, RecentAuth, Roles, type AuthUser } from '../auth/decorators.js';
import { AdminUsersService } from './admin-users.service.js';

/**
 * Yönetim › Kullanıcılar.
 * Bütün uçlar YALNIZ Sistem Yöneticisine açık (karar #19); moderatör ve üye 403 alır.
 * Kayıtları silen veya işlem geçmişini değiştiren bir uç bilerek YOK (karar #24).
 */
@Roles('ADMIN')
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  /** GET /admin/users?q=ayşe&status=PENDING&openRequest=1&page=2 */
  @Get()
  list(@Query({ schema: adminUserListQuerySchema }) query: AdminUserListQuery) {
    return this.users.list(query);
  }

  /** GET /admin/users/summary — yönetim paneli sayaçları ve bildirim zili (":id"den önce tanımlı olmalı) */
  @Get('summary')
  summary() {
    return this.users.summary();
  }

  /** GET /admin/users/history?page=1&userId=… — kullanıcı işlemleri (":id"den önce tanımlı olmalı) */
  @Get('history')
  history(@Query({ schema: adminAuditQuerySchema }) query: AdminAuditQuery) {
    return this.users.history(query.page, query.userId);
  }

  @Get(':id')
  detail(@Param('id', { schema: userIdSchema }) id: string) {
    return this.users.detail(id);
  }

  /** Bekleyen başvuruyu onayla → hesap giriş yapabilir. */
  @Post(':id/approve')
  @HttpCode(200)
  approve(@CurrentUser() actor: AuthUser, @Param('id', { schema: userIdSchema }) id: string) {
    return this.users.decide(actor, id, 'APPROVE');
  }

  /** Bekleyen başvuruyu gerekçeyle reddet. */
  @Post(':id/reject')
  @HttpCode(200)
  reject(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: reasonRequiredSchema }) body: ReasonRequiredInput,
  ) {
    return this.users.decide(actor, id, 'REJECT', body.reason);
  }

  /** Aktif hesabı gerekçeyle askıya al → bütün oturumları kapanır; istenirse kargoya verilmemiş satışları iptal edilir (karar #92). */
  @Post(':id/suspend')
  @RecentAuth()
  @HttpCode(200)
  suspend(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: suspendUserSchema }) body: SuspendUserInput,
  ) {
    return this.users.decide(actor, id, 'SUSPEND', body.reason, { cancelOpenSales: body.cancelOpenSales === true });
  }

  /** Karar #91 · Üyenin silme talebini uygula (kişisel veriler silinir, geri alınamaz). */
  @Post(':id/deletion/apply')
  @RecentAuth()
  @HttpCode(200)
  applyDeletion(@CurrentUser() actor: AuthUser, @Param('id', { schema: userIdSchema }) id: string) {
    return this.users.applyDeletion(actor, id);
  }

  /** Silme talebini gerekçeyle reddet: hesap yeniden açılır, üyeye e-posta gider. */
  @Post(':id/deletion/reject')
  @HttpCode(200)
  rejectDeletion(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: reasonRequiredSchema }) body: ReasonRequiredInput,
  ) {
    return this.users.rejectDeletion(actor, id, body.reason);
  }

  /** Karar #94 · Rolü değiştir (gerekçe zorunlu, şifre doğrulaması; son aktif Sistem Yöneticisi korunur). */
  @Post(':id/role')
  @RecentAuth()
  @HttpCode(200)
  changeRole(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: changeRoleSchema }) body: ChangeRoleInput,
  ) {
    return this.users.changeRole(actor, id, body.role, body.reason);
  }

  /** Askıdaki hesabı yeniden etkinleştir (gerekçe isteğe bağlı). */
  @Post(':id/activate')
  @HttpCode(200)
  activate(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: reasonOptionalSchema }) body: { reason?: string },
  ) {
    return this.users.decide(actor, id, 'ACTIVATE', body.reason);
  }
}
