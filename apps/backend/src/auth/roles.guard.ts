import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@sepotto/shared';
import { ApiException } from '../common/api-exception.js';
import { RECENT_AUTH, ROLES, type AuthUser } from './decorators.js';

/** Şifresini son 15 dakikada doğrulamamış oturumu reddeder. Uç yalnız bazı kararlarda şifre istiyorsa servis bunu kendisi çağırır. */
export function requireRecentAuth(user: AuthUser | undefined): void {
  if (!(user?.reauthUntil && user.reauthUntil > new Date())) {
    throw new ApiException(403, 'REAUTH_REQUIRED', 'Bu işlem için şifrenizi yeniden doğrulayın.');
  }
}

/**
 * @Roles(...) ile işaretlenmiş uç noktalarda kullanıcının rolünü kontrol eder. Karar #93: @RecentAuth() ile işaretli uçta rolden SONRA
 * şifre doğrulamasına bakılır (yetkisiz kişiye şifre sorulmaz, "yetkiniz yok" denir).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (roles?.length && (!user || !roles.includes(user.role))) {
      throw new ApiException(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok');
    }
    const recent = this.reflector.getAllAndOverride<boolean | undefined>(RECENT_AUTH, [ctx.getHandler(), ctx.getClass()]);
    if (recent) requireRecentAuth(user);
    return true;
  }
}
