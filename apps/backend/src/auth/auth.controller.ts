import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  registerRequestSchema,
  reopenAccountSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  resetTokenSchema,
  verifyEmailSchema,
  verifyTokenSchema,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterRequest,
  type ReopenAccountInput,
  type ResendVerificationInput,
  type ResetPasswordInput,
  type ResetTokenInfo,
  type ResetTokenInput,
  type SessionUser,
  type VerifyEmailInput,
  type VerifyTokenInfo,
  type VerifyTokenInput,
} from '@sepotto/shared';
import { ApiException } from '../common/api-exception.js';
import { AuthService } from './auth.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { PasswordResetService } from './password-reset.service.js';
import { CurrentUser, HalfSession, Public, type AuthUser } from './decorators.js';
import { SESSION_COOKIE, sessionCookieOptions } from './session.js';
import { DEVICE_COOKIE, deviceCookieOptions, newDeviceToken, readDeviceToken } from '../account/device.js';

/**
 * Kayıt ucu sınırı: aynı IP'den 15 dakikada en fazla 10 deneme.
 * E-posta taramasını, toplu sahte kaydı ve pahalı parola özetiyle sunucuyu yorma girişimini yavaşlatır.
 */
export const REGISTER_THROTTLE = { limit: 10, ttl: 15 * 60_000 };

/**
 * Giriş ucu sınırı: aynı IP'den 15 dakikada en fazla 30 deneme (karar tablosu #17).
 * Hesap başına sınır ayrıca LoginAttempts içinde (5 hatalı deneme → 15 dakika kilit).
 */
export const LOGIN_THROTTLE = { limit: 30, ttl: 15 * 60_000 };

/**
 * Şifremi Unuttum sınırı: aynı IP'den 15 dakikada en fazla 10 istek (karar tablosu #27).
 * Başkalarına toplu e-posta yağdırmayı keser. Hesap başına ayrıca 60 saniyede en fazla 1 e-posta gider.
 */
export const FORGOT_THROTTLE = { limit: 10, ttl: 15 * 60_000 };

/** Bağlantı kontrolü ve yeni şifre: aynı IP'den 15 dakikada en fazla 30 istek (token tahmin girişimine karşı). */
export const RESET_THROTTLE = { limit: 30, ttl: 15 * 60_000 };

/** Doğrulama e-postasını yeniden gönderme ve bağlantı denemesi sınırları: şifre sıfırlamayla aynı gerekçe (karar #62). */
export const RESEND_THROTTLE = { limit: 10, ttl: 15 * 60_000 };
export const VERIFY_THROTTLE = { limit: 30, ttl: 15 * 60_000 };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwordReset: PasswordResetService,
    private readonly verification: EmailVerificationService,
  ) {}

  /** Oturumdaki kullanıcı. Oturum yoksa SessionGuard 401 döner. */
  @HalfSession('setup', 'code')
  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<SessionUser> {
    const { id, email, firstName, lastName, role } = user;
    // Yetkiler yeniden okunur: 12 saatlik kodun süresi dolunca `user.permissions` boşalır ama panel ekranı yerinde kalır (karar #110)
    return { id, email, firstName, lastName, role, ...(await this.auth.accessOf(user)) };
  }

  /** Kayıt Ol → 201 { status: 'PENDING' } */
  @Public()
  @Throttle({ default: REGISTER_THROTTLE })
  @Post('register')
  register(@Body({ schema: registerRequestSchema }) body: RegisterRequest) {
    return this.auth.register(body);
  }

  /** Doğrulama bağlantısını yeniden gönder → her zaman 204 (hesap var mı, doğrulanmış mı belli edilmez). */
  @Public()
  @Throttle({ default: RESEND_THROTTLE })
  @HttpCode(204)
  @Post('verification/resend')
  resendVerification(@Body({ schema: resendVerificationSchema }) body: ResendVerificationInput) {
    this.verification.requestLink(body.email);
  }

  /** Doğrulama ekranı açılınca bağlantının kontrolü → 200 { email } veya 400 VERIFY_LINK_*. Token gövdede gider. */
  @Public()
  @Throttle({ default: VERIFY_THROTTLE })
  @HttpCode(200)
  @Post('verification/check')
  checkVerification(@Body({ schema: verifyTokenSchema }) body: VerifyTokenInput): Promise<VerifyTokenInfo> {
    return this.verification.checkLink(body.token);
  }

  /** Bağlantı + şifre → hesap etkinleşir, oturum açılır (karar #62). Bu tarayıcının önceki oturumu kapanır. */
  @Public()
  @Throttle({ default: VERIFY_THROTTLE })
  @HttpCode(200)
  @Post('verification/confirm')
  async confirmVerification(
    @Body({ schema: verifyEmailSchema }) body: VerifyEmailInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { user, verifiedPasswordHash } = await this.verification.confirm(body);
    const session = await this.auth.openSession(
      user.id,
      { userAgent: req.headers['user-agent'], previousToken: req.cookies?.[SESSION_COOKIE] },
      verifiedPasswordHash,
    );
    // Hesap etkinleşti ama bu arada şifre yenilendi / hesap askıya alındı: eski şifreyle oturum açılmaz
    if (!session) {
      throw new ApiException(
        400,
        'VERIFY_LINK_USED',
        'Hesabınız doğrulandı ama şifreniz bu arada değişti. Yeni şifrenizle giriş yapın.',
      );
    }
    res.cookie(SESSION_COOKIE, session.token, { ...sessionCookieOptions(), expires: session.expiresAt });
    const me: SessionUser = { ...user, ...(await this.auth.accessOf({ ...user, twoFactor: session.twoFactor })) };
    await this.afterSignIn(req, res, me);
    return me;
  }

  /** Giriş Yap → 200 kullanıcı bilgisi + HttpOnly `sid` cookie */
  @Public()
  @Throttle({ default: LOGIN_THROTTLE })
  @HttpCode(200)
  @Post('login')
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { token, expiresAt, user } = await this.auth.login(body, {
      userAgent: req.headers['user-agent'],
      previousToken: req.cookies?.[SESSION_COOKIE],
      device: readDeviceToken(req.cookies?.[DEVICE_COOKIE]),
    });
    res.cookie(SESSION_COOKIE, token, { ...sessionCookieOptions(), expires: expiresAt });
    await this.afterSignIn(req, res, user);
    return user;
  }

  /**
   * Karar #91 · Dondurulmuş hesabı aç → 200 kullanıcı + oturum. Girişteki e-posta ve şifre yeniden gelir; kilit ve istek sınırı
   * girişle aynı.
   */
  @Public()
  @Throttle({ default: LOGIN_THROTTLE })
  @HttpCode(200)
  @Post('reopen')
  async reopen(
    @Body({ schema: reopenAccountSchema }) body: ReopenAccountInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { token, expiresAt, user } = await this.auth.reopen(body, {
      userAgent: req.headers['user-agent'],
      previousToken: req.cookies?.[SESSION_COOKIE],
      device: readDeviceToken(req.cookies?.[DEVICE_COOKIE]),
    });
    res.cookie(SESSION_COOKIE, token, { ...sessionCookieOptions(), expires: expiresAt });
    await this.afterSignIn(req, res, user);
    return user;
  }

  /** Cihaz çerezi (yoksa verilir) + giriş hareketi + gerekiyorsa "yeni cihaz" e-postası (karar #91) */
  private async afterSignIn(req: Request, res: Response, user: SessionUser) {
    let device = readDeviceToken(req.cookies?.[DEVICE_COOKIE]);
    if (!device) {
      device = newDeviceToken();
      res.cookie(DEVICE_COOKIE, device, deviceCookieOptions());
    }
    await this.auth.recordLogin(user, device, req.headers['user-agent']);
  }

  /** Çıkış Yap → 204. Oturum zaten yoksa da 204 (çift tıklama hata vermez). */
  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  }

  /**
   * Şifremi Unuttum → her zaman 204. E-posta kayıtlı olsa da olmasa da yanıt aynıdır;
   * kayıtlıysa bağlantı arka planda gönderilir.
   */
  @Public()
  @Throttle({ default: FORGOT_THROTTLE })
  @HttpCode(204)
  @Post('forgot-password')
  forgotPassword(@Body({ schema: forgotPasswordSchema }) body: ForgotPasswordInput) {
    this.passwordReset.requestLink(body.email);
  }

  /**
   * Yeni Şifre ekranı açılınca bağlantının kontrolü → 200 { email } veya 400 RESET_LINK_*.
   * Token adreste değil gövdede gider: sunucu kayıtlarına düşmez.
   */
  @Public()
  @Throttle({ default: RESET_THROTTLE })
  @HttpCode(200)
  @Post('reset-password/check')
  checkResetLink(@Body({ schema: resetTokenSchema }) body: ResetTokenInput): Promise<ResetTokenInfo> {
    return this.passwordReset.checkLink(body.token);
  }

  /**
   * Yeni şifreyi kaydet → 204. Bağlantı tüketilir, kullanıcının bütün oturumları kapanır.
   * Bu tarayıcıda açık bir oturum varsa (başka hesaba ait olsa bile) o da kapanır: kullanıcı Giriş Yap'a
   * yönlendirilir ve yeni şifresiyle girer.
   */
  @Public()
  @Throttle({ default: RESET_THROTTLE })
  @HttpCode(204)
  @Post('reset-password')
  async resetPassword(
    @Body({ schema: resetPasswordSchema }) body: ResetPasswordInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.passwordReset.resetPassword(body);
    await this.auth.logout(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  }
}
