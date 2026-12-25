import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, Role, TwoFactorStage } from '@sepotto/shared';

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const CAN = 'can';
export const RECENT_AUTH = 'recentAuth';
export const HALF_SESSION = 'halfSession';

/**
 * Oturum gerektirmeyen uç nokta (kayıt, giriş, şifremi unuttum, vitrin). Varsayılan: oturum ZORUNLU.
 * Oturum varsa kullanıcı yine okunur: `@CurrentUser()` misafirde `undefined` olur
 * (`viewer: AuthUser | undefined` yaz).
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Karar #104 · yönetim ucu: yalnız bu yetkiye sahip olan (rolünden ya da kişiye özel) kullanır. Örn: @Can('order.cancel').
 * `admin/` ile başlayan her uç @Can, @Staff ya da @Roles('ADMIN') ile işaretlenir; işaretsiz uç kapalıdır (RolesGuard) ve testte kırılır.
 */
export const Can = (permission: Permission) => SetMetadata(CAN, permission);

/** Yetki dağıtma işleri (roller, ek yetkiler): yalnız Sistem Yöneticisi, kimseye devredilmez */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Bütün ekibe açık uç (zil, arama, son işlemler): servis yanıtı kişinin yetkilerine göre süzer */
export const Staff = () => SetMetadata(ROLES, ['MODERATOR', 'ADMIN'] satisfies Role[]);

/**
 * Karar #93 · hassas işlem: oturumda son `REAUTH_MINUTES` dakikada şifre doğrulanmış olmalı, yoksa 403 REAUTH_REQUIRED (RolesGuard,
 * rol denetiminden sonra). Doğrulama: POST /my/account/confirm-password.
 */
export const RecentAuth = () => SetMetadata(RECENT_AUTH, true);

/**
 * Karar #110 · şifresi doğru ama ikinci adımı eksik oturum da kullanabilir. Yazılmayan her uç bu oturuma KAPALIDIR (SessionGuard);
 * yeni işaret `test/iki-adimli-giris.e2e-spec.ts`teki listeye de yazılır.
 */
export const HalfSession = (...stages: ('setup' | 'code')[]) => SetMetadata(HALF_SESSION, stages);

/** Oturumdaki kullanıcı. SessionGuard tarafından request.user'a yerleştirilir. */
export interface AuthUser {
  id: string;
  sessionId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  /** Karar #104: ekip rolü ve etkin yetkiler (her istekte yeniden okunur) */
  staffRole: { id: string; name: string } | null;
  permissions: readonly Permission[];
  /** Karar #93: şifrenin bu oturumda doğrulandığı süre sonu (yoksa null) */
  reauthUntil?: Date | null;
  /** Karar #110: ikinci adım. 'setup' / 'code' iken yetkiler boştur ve yalnız @HalfSession uçları açılır */
  twoFactor: TwoFactorStage;
  /** Bu oturumda kodun en son girildiği an */
  twoFactorAt: Date | null;
  /** Şifreyle giriş anı */
  signedInAt: Date;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser | undefined => ctx.switchToHttp().getRequest().user,
);
