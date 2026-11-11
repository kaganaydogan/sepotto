import { Body, Controller, Get, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { registerSchema, type RegisterInput } from '@sepotto/shared';
import { AuthService } from './auth.service.js';
import { CurrentUser, Public, type AuthUser } from './decorators.js';

/**
 * Kayıt ucu sınırı: aynı IP'den 15 dakikada en fazla 10 deneme.
 * E-posta taramasını, toplu sahte başvuruyu ve pahalı parola özetiyle sunucuyu yorma girişimini yavaşlatır.
 */
export const REGISTER_THROTTLE = { limit: 10, ttl: 15 * 60_000 };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Oturumdaki kullanıcı. Oturum yoksa SessionGuard 401 döner. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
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

  // TODO POST /auth/login, POST /auth/logout
  // TODO POST /auth/forgot-password, POST /auth/reset-password
}
