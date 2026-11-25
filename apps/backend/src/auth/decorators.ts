import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@sepotto/shared';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';

/**
 * Oturum gerektirmeyen uç nokta (kayıt, giriş, şifremi unuttum, vitrin). Varsayılan: oturum ZORUNLU.
 * Oturum varsa kullanıcı yine okunur: `@CurrentUser()` misafirde `undefined` olur
 * (`viewer: AuthUser | undefined` yaz).
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Yalnız bu rollerin erişebileceği uç nokta. Örn: @Roles('MODERATOR', 'ADMIN') */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Oturumdaki kullanıcı. SessionGuard tarafından request.user'a yerleştirilir. */
export interface AuthUser {
  id: string;
  sessionId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | undefined => ctx.switchToHttp().getRequest().user,
);
