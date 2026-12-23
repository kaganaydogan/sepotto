import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { Reflector } from '@nestjs/core';
import type { Permission, Role } from '@sepotto/shared';
import { ApiException } from '../common/api-exception.js';
import { CAN, RECENT_AUTH, ROLES, type AuthUser } from './decorators.js';
import { forbidden } from './permissions.js';

/** Şifresini son 15 dakikada doğrulamamış oturumu reddeder. Uç yalnız bazı kararlarda şifre istiyorsa servis bunu kendisi çağırır. */
export function requireRecentAuth(user: AuthUser | undefined): void {
  if (!(user?.reauthUntil && user.reauthUntil > new Date())) {
    throw new ApiException(403, 'REAUTH_REQUIRED', 'Bu işlem için şifrenizi yeniden doğrulayın.');
  }
}

/** Uç yönetime mi ait? (`admin/...`; denetleyicinin ya da işleyicinin yolunda) */
export function isAdminRoute(controller: object, handler: object): boolean {
  const paths = [controller, handler].map((t) => [Reflect.getMetadata(PATH_METADATA, t) ?? ''].flat() as string[]);
  return paths[0].some((c) => paths[1].some((h) => `${c}/${h}`.replace(/^\/+/, '').split('/')[0] === 'admin'));
}

/**
 * Yönetim uçlarının kapısı: @Can(yetki), @Staff() ve @Roles(rol) (karar #104). `admin/` altında işaretsiz uç KAPALIDIR: unutulan işaret
 * açık kapı değil, çalışmayan uç olur. Karar #93: @RecentAuth() ile işaretli uçta yetkiden SONRA şifre doğrulamasına bakılır (yetkisiz
 * kişiye şifre sorulmaz, "yetkiniz yok" denir).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  private readonly logger = new Logger('RolesGuard');

  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    const permission = this.reflector.getAllAndOverride<Permission | undefined>(CAN, targets);
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!roles?.length && !permission && isAdminRoute(ctx.getClass(), ctx.getHandler())) {
      this.logger.error(`Yetkisi belirtilmemiş yönetim ucu kapatıldı: ${ctx.getClass().name}.${ctx.getHandler().name}`);
      throw forbidden();
    }
    if (roles?.length && (!user || !roles.includes(user.role))) throw forbidden();
    if (permission && !user?.permissions.includes(permission)) throw forbidden();
    const recent = this.reflector.getAllAndOverride<boolean | undefined>(RECENT_AUTH, targets);
    if (recent) requireRecentAuth(user);
    return true;
  }
}
