import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import {
  adminAuditQuerySchema,
  adminUserListQuerySchema,
  changeRoleSchema,
  closeUserSessionsSchema,
  reasonOptionalSchema,
  reasonRequiredSchema,
  suspendUserSchema,
  userIdSchema,
  type AdminAuditQuery,
  type AdminUserListQuery,
  type ChangeRoleInput,
  type CloseUserSessionsInput,
  type ReasonRequiredInput,
  type SuspendUserInput,
} from '@sepotto/shared';
import { CurrentUser, RecentAuth, Can, Roles, type AuthUser } from '../auth/decorators.js';
import { AdminUsersService } from './admin-users.service.js';

/**
 * Yönetim › Kullanıcılar.
 * Her uç kendi yetkisiyle açılır (karar #104); rol değiştirmek YALNIZ Sistem Yöneticisinde. Ekip üyesinin hesabına yalnız Sistem
 * Yöneticisi işlem yapar.
 * Kayıtları silen veya işlem geçmişini değiştiren bir uç bilerek YOK (karar #24).
 */
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  /** GET /admin/users?q=ayşe&status=PENDING&openRequest=1&page=2 */
  @Can('user.view')
  @Get()
  list(@Query({ schema: adminUserListQuerySchema }) query: AdminUserListQuery, @CurrentUser() viewer: AuthUser) {
    return this.users.list(viewer, query);
  }

  /** GET /admin/users/summary — yönetim paneli sayaçları ve bildirim zili (":id"den önce tanımlı olmalı) */
  @Can('user.view')
  @Get('summary')
  summary(@CurrentUser() viewer: AuthUser) {
    return this.users.summary(viewer);
  }

  /** GET /admin/users/history?page=1&userId=… — kullanıcı işlemleri (":id"den önce tanımlı olmalı) */
  @Can('user.view')
  @Get('history')
  history(@CurrentUser() viewer: AuthUser, @Query({ schema: adminAuditQuerySchema }) query: AdminAuditQuery) {
    return this.users.history(viewer, query.page, query.userId);
  }

  @Can('user.view')
  @Get(':id')
  detail(@CurrentUser() viewer: AuthUser, @Param('id', { schema: userIdSchema }) id: string) {
    return this.users.detail(viewer, id);
  }

  /** Bekleyen başvuruyu onayla → hesap giriş yapabilir. */
  @Can('user.registration')
  @Post(':id/approve')
  @HttpCode(200)
  approve(@CurrentUser() actor: AuthUser, @Param('id', { schema: userIdSchema }) id: string) {
    return this.users.decide(actor, id, 'APPROVE');
  }

  /** Bekleyen başvuruyu gerekçeyle reddet. */
  @Can('user.registration')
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
  @Can('user.suspend')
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
  @Can('user.deletion')
  @Post(':id/deletion/apply')
  @RecentAuth()
  @HttpCode(200)
  applyDeletion(@CurrentUser() actor: AuthUser, @Param('id', { schema: userIdSchema }) id: string) {
    return this.users.applyDeletion(actor, id);
  }

  /** Silme talebini gerekçeyle reddet: hesap yeniden açılır, üyeye e-posta gider. */
  @Can('user.deletion')
  @Post(':id/deletion/reject')
  @HttpCode(200)
  rejectDeletion(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: reasonRequiredSchema }) body: ReasonRequiredInput,
  ) {
    return this.users.rejectDeletion(actor, id, body.reason);
  }

  /** Karar #105 · Hesabın bir oturumunu ya da bütün oturumlarını kapat (çalınan cihaz, ele geçirilen hesap). */
  @Can('user.suspend')
  @Post(':id/sessions/close')
  @RecentAuth()
  @HttpCode(200)
  closeSessions(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: closeUserSessionsSchema }) body: CloseUserSessionsInput,
  ) {
    return this.users.closeSessions(actor, id, body.sessionId);
  }

  /** Karar #105 · Şifre yenileme bağlantısını kişinin e-postasına gönder (bağlantı yönetime gösterilmez). */
  @Can('user.suspend')
  @Post(':id/password-link')
  @RecentAuth()
  @HttpCode(200)
  sendPasswordLink(@CurrentUser() actor: AuthUser, @Param('id', { schema: userIdSchema }) id: string) {
    return this.users.sendPasswordLink(actor, id);
  }

  /** Karar #110 · Ekip üyesinin iki adımlı girişini sıfırla (telefon ve yedek kodlar kayıp). Devredilemez. */
  @Roles('ADMIN')
  @Post(':id/two-factor/reset')
  @RecentAuth()
  @HttpCode(200)
  resetTwoFactor(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: reasonRequiredSchema }) body: ReasonRequiredInput,
  ) {
    return this.users.resetTwoFactor(actor, id, body.reason);
  }

  /** Karar #94 · Rolü değiştir (gerekçe zorunlu, şifre doğrulaması; son aktif Sistem Yöneticisi korunur). */
  @Roles('ADMIN')
  @Post(':id/role')
  @RecentAuth()
  @HttpCode(200)
  changeRole(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: userIdSchema }) id: string,
    @Body({ schema: changeRoleSchema }) body: ChangeRoleInput,
  ) {
    return this.users.changeRole(actor, id, body);
  }

  /** Askıdaki hesabı yeniden etkinleştir (gerekçe isteğe bağlı). */
  @Can('user.suspend')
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
