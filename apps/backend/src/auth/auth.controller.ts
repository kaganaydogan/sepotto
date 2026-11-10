import { Controller, Get } from '@nestjs/common';
import { CurrentUser, type AuthUser } from './decorators.js';

@Controller('auth')
export class AuthController {
  /** Oturumdaki kullanıcı. Oturum yoksa SessionGuard 401 döner. */
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    const { sessionId: _, ...publicUser } = user;
    return publicUser;
  }

  // TODO POST /auth/register
  // TODO POST /auth/login, POST /auth/logout
  // TODO POST /auth/forgot-password, POST /auth/reset-password
}
