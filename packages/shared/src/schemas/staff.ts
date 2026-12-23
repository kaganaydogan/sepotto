import { z } from 'zod';
import { PERMISSIONS, type Permission } from '../permissions.js';
import type { Role, UserStatus } from '../roles.js';
import { reasonRequiredSchema } from './admin-users.js';
import { isoDayField } from './day.js';

/**
 * Karar #104 · Yönetim › Roller ve yetkiler. Bütün uçlar yalnız Sistem Yöneticisine açıktır (yetki isteği göndermek hariç); değişiklikler
 * gerekçe ve şifre doğrulaması ister, işlem geçmişine yazılır.
 */

export const ROLE_NAME_MIN = 2;
export const ROLE_NAME_MAX = 40;
export const ROLE_DESCRIPTION_MAX = 120;
/** Tek seferde en çok bu kadar kişiye yetki verilir */
export const GRANT_USERS_MAX = 50;

const uuid = (message: string) => z.uuid({ error: message });
export const staffRoleIdSchema = uuid('Geçersiz rol');
export const permissionRequestIdSchema = uuid('Geçersiz istek');

const reason = reasonRequiredSchema.shape.reason;
const permission = z.enum(PERMISSIONS, { error: 'Bilinmeyen yetki' });
const permissionList = z.array(permission).max(PERMISSIONS.length, 'Çok fazla yetki seçildi');
const version = z.int({ error: 'Geçersiz sürüm bilgisi, sayfayı yenileyin' }).min(1);

const roleName = z
  .string({ error: 'Rolün adını yazın' })
  .trim()
  .min(ROLE_NAME_MIN, `Rolün adı en az ${ROLE_NAME_MIN} karakter olmalı`)
  .max(ROLE_NAME_MAX, `Rolün adı en fazla ${ROLE_NAME_MAX} karakter olabilir`);
const roleDescription = z.string().trim().max(ROLE_DESCRIPTION_MAX, `Açıklama en fazla ${ROLE_DESCRIPTION_MAX} karakter olabilir`);

/** POST /admin/roles */
export const createStaffRoleSchema = z.strictObject({
  name: roleName,
  description: roleDescription.default(''),
  permissions: permissionList.min(1, 'En az bir yetki seçin'),
});
export type CreateStaffRoleInput = z.infer<typeof createStaffRoleSchema>;

/** PATCH /admin/roles/:id — ad ve açıklama */
export const updateStaffRoleSchema = z.strictObject({ name: roleName, description: roleDescription.default(''), version });
export type UpdateStaffRoleInput = z.infer<typeof updateStaffRoleSchema>;

/** PUT /admin/roles/:id/permissions — rolün yetkilerinin yeni hâli (hepsi) */
export const staffRolePermissionsSchema = z.strictObject({
  permissions: permissionList.min(1, 'En az bir yetki seçin'),
  version,
  reason,
});
export type StaffRolePermissionsInput = z.infer<typeof staffRolePermissionsSchema>;

/** POST /admin/roles/:id/delete — rolde kişi varsa taşınacakları rol zorunlu */
export const deleteStaffRoleSchema = z.strictObject({ moveToId: staffRoleIdSchema.nullable().default(null), reason });
export type DeleteStaffRoleInput = z.infer<typeof deleteStaffRoleSchema>;

/**
 * POST /admin/staff/permissions — bir ya da birden çok kişiye ek yetki. `until`: son geçerli gün (Türkiye günü, dahil); null = süresiz.
 * Kişide zaten olan ek yetkinin süresi ve gerekçesi yenilenir. `requestId`: bu isteği karşılıyorsa istek onaylanmış sayılır.
 */
export const grantPermissionsSchema = z.strictObject({
  userIds: z.array(uuid('Geçersiz kişi')).min(1, 'Kişi seçin').max(GRANT_USERS_MAX, `Tek seferde en çok ${GRANT_USERS_MAX} kişi seçin`),
  permissions: permissionList.min(1, 'Yetki seçin'),
  until: isoDayField.unwrap().nullable(),
  reason,
  requestId: permissionRequestIdSchema.optional(),
});
export type GrantPermissionsInput = z.infer<typeof grantPermissionsSchema>;

/** POST /admin/staff/:id/permissions — tek kişinin ek yetkilerinde aynı anda ekleme, süre değiştirme ve kaldırma */
export const updateUserPermissionsSchema = z
  .strictObject({
    grant: z.array(z.strictObject({ permission, until: isoDayField.unwrap().nullable() })).max(PERMISSIONS.length).default([]),
    revoke: permissionList.default([]),
    reason,
  })
  .refine((v) => v.grant.length + v.revoke.length > 0, { path: ['grant'], message: 'Değişiklik yok' })
  .refine((v) => new Set([...v.grant.map((g) => g.permission), ...v.revoke]).size === v.grant.length + v.revoke.length, {
    path: ['grant'],
    message: 'Aynı yetki iki kez yazılamaz',
  });
export type UpdateUserPermissionsInput = z.infer<typeof updateUserPermissionsSchema>;

/** POST /admin/permission-requests — ekip üyesi yetki ister */
export const createPermissionRequestSchema = z.strictObject({ permissions: permissionList.min(1, 'Yetki seçin'), reason });
export type CreatePermissionRequestInput = z.infer<typeof createPermissionRequestSchema>;

export const rejectPermissionRequestSchema = z.strictObject({ reason });
export type RejectPermissionRequestInput = z.infer<typeof rejectPermissionRequestSchema>;

export const extraPermissionsQuerySchema = z.object({ durum: z.enum(['gecerli', 'biten']).default('gecerli') });
export type ExtraPermissionsQuery = z.infer<typeof extraPermissionsQuerySchema>;
export const permissionRequestsQuerySchema = z.object({ durum: z.enum(['acik', 'sonuclanan']).default('acik') });
export type PermissionRequestsQuery = z.infer<typeof permissionRequestsQuerySchema>;

// ───────────── Yanıt tipleri ─────────────

export interface StaffRoleView {
  id: string;
  name: string;
  description: string;
  /** Yerleşik Moderatör rolü: yetkileri düzenlenir, silinemez */
  builtIn: boolean;
  permissions: Permission[];
  version: number;
  members: number;
  updatedAt: string;
}

export interface StaffRolesResponse {
  roles: StaffRoleView[];
  /** Sistem Yöneticisi sayısı (bu rol listede sabittir, yetkileri değişmez) */
  admins: number;
  /** Geçerli ek yetki ve açık istek sayısı (sol listedeki sayaçlar) */
  extras: number;
  requests: number;
}

/** Rolün geçmişindeki bir kayıt; `added` / `removed` "geri al" için de kullanılır */
export interface StaffRoleHistoryEntry {
  id: string;
  at: string;
  action: string;
  actor: string;
  added: Permission[];
  removed: Permission[];
  detail: string | null;
  reason: string | null;
}

export interface StaffMember {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: UserStatus;
  role: Extract<Role, 'MODERATOR' | 'ADMIN'>;
  staffRole: { id: string; name: string } | null;
  /** Etkin yetkiler (rol + ek) */
  permissions: Permission[];
  /** Rolünde olmayan, süresi dolmamış ek yetkiler */
  extras: Permission[];
  lastSeenAt: string | null;
}

export interface UserExtraPermission {
  id: string;
  permission: Permission;
  /** Son geçerli gün (Türkiye günü); süresizse null */
  until: string | null;
  reason: string;
  grantedBy: string;
  grantedAt: string;
}

/** Yönetim › Roller › Kişiye özel: bir satır */
export interface ExtraPermissionRow extends UserExtraPermission {
  user: { id: string; firstName: string; lastName: string; email: string; staffRole: string | null };
  /** Sona erenlerde: süresi mi doldu, yönetici mi kaldırdı */
  ended: { at: string; how: 'EXPIRED' | 'REVOKED' } | null;
}

/** GET /admin/staff/:id/permissions */
export interface UserPermissionsView {
  role: Role;
  staffRole: { id: string; name: string } | null;
  rolePermissions: Permission[];
  extras: UserExtraPermission[];
}

export type PermissionRequestStatus = 'OPEN' | 'APPROVED' | 'REJECTED';

export interface PermissionRequestView {
  id: string;
  user: { id: string; firstName: string; lastName: string; email: string; staffRole: string | null };
  permissions: Permission[];
  reason: string;
  status: PermissionRequestStatus;
  createdAt: string;
  decision: { at: string; reason: string | null } | null;
}

/** GET /admin/permission-requests/mine — ekip üyesinin kendi yetkileri ve son istekleri (gerekçeler yönetimde kalır) */
export interface MyStaffAccess extends Omit<UserPermissionsView, 'extras'> {
  extras: Pick<UserExtraPermission, 'id' | 'permission' | 'until' | 'grantedAt'>[];
  requests: PermissionRequestView[];
}
