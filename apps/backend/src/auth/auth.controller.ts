import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  loginSchema,
  registerSchema,
  type LoginInput,
  type RegisterInput,
  type SessionUser,
} from '@sepotto/shared';
import { AuthService } from './auth.service.js';
import { CurrentUser, Public, type AuthUser } from './decorators.js';
import { SESSION_COOKIE, sessionCookieOptions } from './session.js';

/**
 * Kayıt ucu sınırı: aynı IP'den 15 dakikada en fazla 10 deneme.
 * E-posta taramasını, toplu sahte başvuruyu ve pahalı parola özetiyle sunucuyu yorma girişimini yavaşlatır.
 */
export const REGISTER_THROTTLE = { limit: 10, ttl: 15 * 60_000 };

/**
 * Giriş ucu sınırı: aynı IP'den 15 dakikada en fazla 30 deneme (karar tablosu #17).
 * Hesap başına sınır ayrıca LoginAttempts içinde (5 hatalı deneme → 15 dakika kilit).
 */
export const LOGIN_THROTTLE = { limit: 30, ttl: 15 * 60_000 };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Oturumdaki kullanıcı. Oturum yoksa SessionGuard 401 döner. */
  @Get('me')
  me(@CurrentUser() user: AuthUser): SessionUser {
    const { sessionId: _, ...publicUser } = user;
    return publicUser;
  }

  /** Kayıt Ol → 201 { status: 'PENDING' } */
  @Public()
  @Throttle({ default: REGISTER_THROTTLE })
  @Post('register')
  register(@Body({ schema: registerSchema }) body: RegisterInput) {
    return this.auth.register(body);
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
    });
    res.cookie(SESSION_COOKIE, token, { ...sessionCookieOptions(), expires: expiresAt });
    return user;
  }

  /** Çıkış Yap → 204. Oturum zaten yoksa da 204 (çift tıklama hata vermez). */
  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[SESSION_COOKIE]);
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions());
  }

  // TODO POST /auth/forgot-password, POST /auth/reset-password
}
