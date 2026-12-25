import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  accountEventsQuerySchema,
  changeEmailSchema,
  changeNameSchema,
  changePasswordSchema,
  confirmPasswordSchema,
  deleteAccountSchema,
  emailChangeTokenSchema,
  freezeAccountSchema,
  sessionIdSchema,
  updateNotificationSettingsSchema,
  type AccountEventsPage,
  type AccountOverview,
  type AccountSecurity,
  type AccountSession,
  type ChangeEmailInput,
  type ChangeNameInput,
  type ChangePasswordInput,
  type DeleteAccountInput,
  type EmailChangeTokenInput,
  type FreezeAccountInput,
  type NotificationSettings,
  type UpdateNotificationSettingsInput,
  type ConfirmPasswordInput,
} from '@sepotto/shared';
import { CurrentUser, HalfSession, Public, type AuthUser } from '../auth/decorators.js';
import { SESSION_COOKIE, sessionCookieOptions } from '../auth/session.js';
import { AccountService } from './account.service.js';
import { DEVICE_COOKIE, readDeviceToken } from './device.js';

/** Şifre doğrulayan uçlar (şifre, e-posta, dondurma, silme): IP başına 15 dakikada 20 (hesap başına ayrıca giriş kilidi) */
export const ACCOUNT_SECRET_THROTTLE = { limit: 20, ttl: 15 * 60_000 };
/** E-posta gönderen uçlar ve ad değişikliği: saatte 10 */
export const ACCOUNT_MAIL_THROTTLE = { limit: 10, ttl: 60 * 60_000 };
/** Bağlantı açma: 15 dakikada 30 (token tahminine karşı) */
export const EMAIL_LINK_THROTTLE = { limit: 30, ttl: 15 * 60_000 };

const NO_STORE = ['Cache-Control', 'private, no-store'] as const;

/**
 * Karar #91 · Hesabım. Adreste ve gövdede kullanıcı kimliği YOK: her şey oturumdaki kişinin. Gövdeler sıkı şema (kural 5).
 * Kişiye özel yanıtlar ara sunucularda saklanmaz.
 */
@Controller()
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Header(...NO_STORE)
  @Get('my/account/overview')
  overview(@CurrentUser() user: AuthUser): Promise<AccountOverview> {
    return this.account.overview(user);
  }

  @Header(...NO_STORE)
  @Get('my/account/security')
  security(@CurrentUser() user: AuthUser): Promise<AccountSecurity> {
    return this.account.security(user);
  }

  /** Karar #93 · hassas yönetim işleminden önce şifre doğrulaması (bu oturumda 15 dakika geçerli) */
  @HalfSession('setup')
  @Throttle({ default: ACCOUNT_SECRET_THROTTLE })
  @HttpCode(200)
  @Post('my/account/confirm-password')
  confirmPassword(@CurrentUser() user: AuthUser, @Body({ schema: confirmPasswordSchema }) body: ConfirmPasswordInput): Promise<{ until: string }> {
    return this.account.confirmPassword(user, body.password);
  }

  @Throttle({ default: ACCOUNT_SECRET_THROTTLE })
  @HttpCode(204)
  @Post('my/account/password')
  async changePassword(@CurrentUser() user: AuthUser, @Body({ schema: changePasswordSchema }) body: ChangePasswordInput, @Req() req: Request) {
    await this.account.changePassword(user, body, req.headers['user-agent'], readDeviceToken(req.cookies?.[DEVICE_COOKIE]));
  }

  @Throttle({ default: ACCOUNT_MAIL_THROTTLE })
  @HttpCode(204)
  @Patch('my/account/name')
  async changeName(@CurrentUser() user: AuthUser, @Body({ schema: changeNameSchema }) body: ChangeNameInput, @Req() req: Request) {
    await this.account.changeName(user, body, req.headers['user-agent']);
  }

  /** Yeni adrese bağlantı → her zaman 204 (adres başkasınınsa da; ekran fark göstermez) */
  @Throttle({ default: ACCOUNT_SECRET_THROTTLE })
  @HttpCode(204)
  @Post('my/account/email')
  async changeEmail(@CurrentUser() user: AuthUser, @Body({ schema: changeEmailSchema }) body: ChangeEmailInput) {
    await this.account.requestEmailChange(user, body);
  }

  @Throttle({ default: ACCOUNT_MAIL_THROTTLE })
  @HttpCode(204)
  @Post('my/account/email/resend')
  async resendEmail(@CurrentUser() user: AuthUser) {
    await this.account.resendEmailChange(user);
  }

  @HttpCode(204)
  @Delete('my/account/email')
  async cancelEmail(@CurrentUser() user: AuthUser) {
    await this.account.cancelEmailChange(user);
  }

  /** Yeni adrese gelen bağlantı açıldı (oturumsuz da olur) → { email } */
  @Public()
  @Throttle({ default: EMAIL_LINK_THROTTLE })
  @HttpCode(200)
  @Post('auth/email-change/confirm')
  confirmEmail(@Body({ schema: emailChangeTokenSchema }) body: EmailChangeTokenInput): Promise<{ email: string }> {
    return this.account.confirmEmailChange(body.token);
  }

  @Header(...NO_STORE)
  @Get('my/account/sessions')
  sessions(@CurrentUser() user: AuthUser): Promise<AccountSession[]> {
    return this.account.sessions(user);
  }

  @HttpCode(204)
  @Delete('my/account/sessions/:id')
  async closeSession(@CurrentUser() user: AuthUser, @Param('id', { schema: sessionIdSchema }) id: string, @Req() req: Request) {
    await this.account.closeSession(user, id, req.headers['user-agent']);
  }

  @HttpCode(200)
  @Post('my/account/sessions/close-others')
  closeOthers(@CurrentUser() user: AuthUser, @Req() req: Request): Promise<{ closed: number }> {
    return this.account.closeOtherSessions(user, req.headers['user-agent']);
  }

  @Header(...NO_STORE)
  @Get('my/account/events')
  events(@CurrentUser() user: AuthUser, @Query({ schema: accountEventsQuerySchema }) query: { before?: string }): Promise<AccountEventsPage> {
    return this.account.events(user, query.before);
  }

  @Header(...NO_STORE)
  @Get('my/notification-settings')
  settings(@CurrentUser() user: AuthUser): Promise<NotificationSettings> {
    return this.account.notificationSettings(user.id);
  }

  @HttpCode(200)
  @Patch('my/notification-settings')
  updateSettings(
    @CurrentUser() user: AuthUser,
    @Body({ schema: updateNotificationSettingsSchema }) body: UpdateNotificationSettingsInput,
  ): Promise<NotificationSettings> {
    return this.account.updateNotificationSettings(user.id, body);
  }

  /** Dondurmayı / silmeyi engelleyen süren siparişler (pencere önce bunu sorar) */
  @Header(...NO_STORE)
  @Get('my/account/blockers')
  blockers(@CurrentUser() user: AuthUser) {
    return this.account.blockers(user);
  }

  /** Hesabı dondur → 204; bütün oturumlar kapanır, bu tarayıcının çerezi de silinir */
  @Throttle({ default: ACCOUNT_SECRET_THROTTLE })
  @HttpCode(204)
  @Post('my/account/freeze')
  async freeze(
    @CurrentUser() user: AuthUser,
    @Body({ schema: freezeAccountSchema }) body: FreezeAccountInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.account.freeze(user, body, req.headers['user-agent']);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  }

  /** Silme talebi → 204; hesap dondurulur, yönetim en geç 30 gün içinde uygular */
  @Throttle({ default: ACCOUNT_SECRET_THROTTLE })
  @HttpCode(204)
  @Post('my/account/delete-request')
  async requestDeletion(
    @CurrentUser() user: AuthUser,
    @Body({ schema: deleteAccountSchema }) body: DeleteAccountInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.account.requestDeletion(user, body, req.headers['user-agent']);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  }

  /** Verilerim (JSON dosyası olarak iner); saatte bir */
  @Header(...NO_STORE)
  @Get('my/account/export')
  async export(@CurrentUser() user: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const data = await this.account.exportData(user, req.headers['user-agent']);
    const day = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="sepotto-verilerim-${day}.json"`);
    return data;
  }
}
