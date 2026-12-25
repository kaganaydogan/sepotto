import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  twoFactorCodeSchema,
  twoFactorVerifySchema,
  type BackupCodes,
  type SessionUser,
  type TwoFactorCodeInput,
  type TwoFactorEmailSent,
  type TwoFactorSecret,
  type TwoFactorVerifyInput,
} from '@sepotto/shared';
import { CurrentUser, HalfSession, type AuthUser } from '../decorators.js';
import { SESSION_COOKIE, sessionCookieOptions } from '../session.js';
import { TwoFactorService } from './two-factor.service.js';

/** Kod denemesi: IP başına 15 dakikada 30 (kişi başına kilit ayrıca veritabanında) */
export const TWO_FACTOR_THROTTLE = { limit: 30, ttl: 15 * 60_000 };
export const TWO_FACTOR_MAIL_THROTTLE = { limit: 20, ttl: 60 * 60_000 };

/**
 * Karar #110 · İki adımlı giriş. Kod bekleyen oturum YALNIZ `verify`ı kullanabilir; kurulum uçları ona kapalıdır (yoksa şifreyi bilen
 * kişi kod sormadan kendi telefonunu kaydederdi).
 */
@Controller('auth/two-factor')
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @HalfSession('code')
  @Throttle({ default: TWO_FACTOR_THROTTLE })
  @HttpCode(200)
  @Post('verify')
  async verify(
    @CurrentUser() user: AuthUser,
    @Body({ schema: twoFactorVerifySchema }) body: TwoFactorVerifyInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { user: me, session } = await this.twoFactor.verify(user, body, req.headers['user-agent']);
    if (session) setSession(res, session);
    return me;
  }

  @HalfSession('setup')
  @Throttle({ default: TWO_FACTOR_MAIL_THROTTLE })
  @HttpCode(200)
  @Post('setup/email')
  sendCode(@CurrentUser() user: AuthUser): Promise<TwoFactorEmailSent> {
    return this.twoFactor.sendSetupCode(user);
  }

  @HalfSession('setup')
  @Throttle({ default: TWO_FACTOR_THROTTLE })
  @HttpCode(200)
  @Post('setup/check-email')
  checkEmail(@CurrentUser() user: AuthUser, @Body({ schema: twoFactorCodeSchema }) body: TwoFactorCodeInput): Promise<TwoFactorSecret> {
    return this.twoFactor.checkSetupCode(user, body.code);
  }

  @HalfSession('setup')
  @Throttle({ default: TWO_FACTOR_THROTTLE })
  @HttpCode(200)
  @Post('setup/finish')
  async finish(
    @CurrentUser() user: AuthUser,
    @Body({ schema: twoFactorCodeSchema }) body: TwoFactorCodeInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<BackupCodes> {
    const { codes, session } = await this.twoFactor.finishSetup(user, body.code, req.headers['user-agent']);
    setSession(res, session);
    return { codes };
  }

  @Throttle({ default: TWO_FACTOR_MAIL_THROTTLE })
  @HttpCode(200)
  @Post('backup-codes')
  renew(@CurrentUser() user: AuthUser, @Req() req: Request): Promise<BackupCodes> {
    return this.twoFactor.renewBackupCodes(user, req.headers['user-agent']);
  }
}

const setSession = (res: Response, s: { token: string; expiresAt: Date }) =>
  res.cookie(SESSION_COOKIE, s.token, { ...sessionCookieOptions(), expires: s.expiresAt });
