import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@sepotto/shared';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const RECENT_AUTH = 'recentAuth';

/**
 * Oturum gerektirmeyen uç nokta (kayıt, giriş, şifremi unuttum, vitrin). Varsayılan: oturum ZORUNLU.
 * Oturum varsa kullanıcı yine okunur: `@CurrentUser()` misafirde `undefined` olur
 * (`viewer: AuthUser | undefined` yaz).
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Yalnız bu rollerin erişebileceği uç nokta. Örn: @Roles('MODERATOR', 'ADMIN') */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/**
 * Karar #93 · hassas işlem: oturumda son `REAUTH_MINUTES` dakikada şifre doğrulanmış olmalı, yoksa 403 REAUTH_REQUIRED (RolesGuard,
 * rol denetiminden sonra). Doğrulama: POST /my/account/confirm-password.
 */
export const RecentAuth = () => SetMetadata(RECENT_AUTH, true);

/** Oturumdaki kullanıcı. SessionGuard tarafından request.user'a yerleştirilir. */
export interface AuthUser {
  id: string;
  sessionId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  /** Karar #93: şifrenin bu oturumda doğrulandığı süre sonu (yoksa null) */
  reauthUntil?: Date | null;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | undefined => ctx.switchToHttp().getRequest().user,
);
