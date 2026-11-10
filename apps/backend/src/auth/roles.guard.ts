import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@sepotto/shared';
import { ApiException } from '../common/api-exception.js';
import { ROLES, type AuthUser } from './decorators.js';

/** @Roles(...) ile işaretlenmiş uç noktalarda kullanıcının rolünü kontrol eder. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;

    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user || !roles.includes(user.role)) {
      throw new ApiException(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok');
    }
    return true;
  }
}
