import { MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import {
  PERMISSIONS,
  PERMISSION_AREAS,
  can,
  dependentPermissions,
  effectivePermissions,
  permissionLabel,
  roleName,
  withBasePermissions,
  type Permission,
} from '@sepotto/shared';
import { AppModule } from '../app.module.js';
import { CAN, RECENT_AUTH, ROLES } from './decorators.js';
import { isAdminRoute } from './roles.guard.js';

describe('Yetki listesi (karar #104)', () => {
  it('her yetki tam bir alanda; adları tek başına ayırt edilir', () => {
    const inAreas = PERMISSION_AREAS.flatMap((a) => a.items.map((i) => i.key));
    expect([...inAreas].sort()).toEqual([...PERMISSIONS].sort());
    expect(new Set(PERMISSIONS.map(permissionLabel)).size).toBe(PERMISSIONS.length);
    for (const a of PERMISSION_AREAS) if (a.base) expect(a.items.map((i) => i.key)).toContain(a.base);
  });

  it('yetki verilince ön koşulu da gelir, ön koşul kalkınca ona bağlılar da kalkar', () => {
    expect(withBasePermissions(['order.cancel'])).toEqual(['order.view', 'order.cancel']);
    expect(withBasePermissions(['review.remove', 'review.remove'])).toEqual(['review.remove']);
    expect(dependentPermissions('category.view')).toEqual(['category.view', 'category.edit', 'category.toggle', 'category.installments']);
    expect(dependentPermissions('category.edit')).toEqual(['category.edit']);
  });

  it('etkin yetki: rol + ek; bilinmeyen anahtar ve ön koşulsuz yetki sayılmaz', () => {
    expect(effectivePermissions(['listing.view'], ['statistics.view'])).toEqual(['listing.view', 'statistics.view']);
    expect(effectivePermissions(['listing.view', 'root'], ['order.cancel'])).toEqual(['listing.view']);
    expect(effectivePermissions([], [])).toEqual([]);
  });

  it('oturumsuz ve yetkisiz kişi hiçbir şey yapamaz', () => {
    expect(can(undefined, 'listing.view')).toBe(false);
    expect(can({ permissions: [] }, 'listing.view')).toBe(false);
    expect(can({ permissions: ['listing.view'] }, 'listing.review')).toBe(false);
  });

  it('rol adı: ekip üyesinde yönetimin verdiği ad', () => {
    expect(roleName({ role: 'MODERATOR', staffRole: { name: 'Destek' } })).toBe('Destek');
    expect(roleName({ role: 'ADMIN', staffRole: null })).toBe('Sistem Yöneticisi');
    expect(roleName({ role: 'MEMBER', staffRole: null })).toBe('Üye');
  });
});

// ───────────── Bütün yönetim uçları ─────────────

type Ctor = { name: string; prototype: Record<string, unknown> };
type ModuleRef = object | { module: object; imports?: unknown[]; controllers?: unknown[] };

function controllersOf(root: ModuleRef, seen = new Set<object>()): Ctor[] {
  const target = 'module' in root ? root.module : root;
  if (seen.has(target)) return [];
  seen.add(target);
  const meta = (key: string) => (Reflect.getMetadata(key, target) ?? []) as unknown[];
  return [
    ...(meta(MODULE_METADATA.CONTROLLERS) as Ctor[]),
    ...meta(MODULE_METADATA.IMPORTS).flatMap((m) => controllersOf(m as ModuleRef, seen)),
  ];
}

const endpoints = controllersOf(AppModule).flatMap((controller) =>
  Object.getOwnPropertyNames(controller.prototype)
    .map((name) => ({ controller, handler: controller.prototype[name], id: `${controller.name}.${name}` }))
    .filter((e): e is typeof e & { handler: object } => e.handler !== e.controller && typeof e.handler === 'function' && Reflect.hasMetadata(PATH_METADATA, e.handler)),
);
const meta = <T>(key: string, e: (typeof endpoints)[number]): T | undefined =>
  (Reflect.getMetadata(key, e.handler) ?? Reflect.getMetadata(key, e.controller)) as T | undefined;
const admin = endpoints.filter((e) => isAdminRoute(e.controller, e.handler));

describe('Yönetim uçları', () => {
  it('her yönetim ucunun yetkisi belirtilmiş (işaretsiz uç kapalıdır)', () => {
    expect(admin.length).toBeGreaterThan(50);
    expect(admin.filter((e) => !meta(CAN, e) && !meta<string[]>(ROLES, e)?.length).map((e) => e.id)).toEqual([]);
  });

  it('yönetim dışındaki uçta yetki işareti yok (yanlış yere konan işaret)', () => {
    const rest = endpoints.filter((e) => !isAdminRoute(e.controller, e.handler));
    expect(rest.filter((e) => meta(CAN, e) || meta(ROLES, e)).map((e) => e.id)).toEqual([]);
  });

  it('listedeki her yetki en az bir ucu koruyor (ölü yetki yok)', () => {
    const used = new Set(admin.map((e) => meta<Permission>(CAN, e)).filter(Boolean));
    expect(PERMISSIONS.filter((p) => !used.has(p))).toEqual([]);
  });

  it('bütün ekibe açık uçlar yalnız bunlar; yetki dağıtan uçlar yalnız Sistem Yöneticisinde', () => {
    const byRoles = (roles: string) => admin.filter((e) => !meta(CAN, e) && meta<string[]>(ROLES, e)?.join() === roles).map((e) => e.id).sort();
    expect(byRoles('MODERATOR,ADMIN')).toEqual([
      'ActivityController.recent',
      'AdminSearchController.search',
      'PermissionRequestsController.mine',
      'PermissionRequestsController.request',
      'PermissionRequestsController.withdraw',
      'StaffInboxController.get',
      'StaffInboxController.seen',
    ]);
    expect(byRoles('ADMIN')).toEqual([
      'AdminUsersController.changeRole',
      'AdminUsersController.resetTwoFactor',
      'PermissionRequestsController.list',
      'PermissionRequestsController.reject',
      'StaffMembersController.extras',
      'StaffMembersController.grant',
      'StaffMembersController.members',
      'StaffMembersController.ofUser',
      'StaffMembersController.update',
      'StaffRolesController.create',
      'StaffRolesController.history',
      'StaffRolesController.list',
      'StaffRolesController.remove',
      'StaffRolesController.setPermissions',
      'StaffRolesController.update',
    ]);
  });

  it('yetki değiştiren uçlar şifre doğrulaması ister', () => {
    const sensitive = ['changeRole', 'grant', 'update', 'create', 'remove', 'setPermissions'];
    const staff = admin.filter(
      (e) => ['StaffRolesController', 'StaffMembersController'].includes(e.controller.name) || e.id === 'AdminUsersController.changeRole',
    );
    const open = staff.filter((e) => sensitive.includes(e.id.split('.')[1]!) && !meta(RECENT_AUTH, e)).map((e) => e.id);
    expect(open).toEqual([]);
  });
});
