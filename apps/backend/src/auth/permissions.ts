import { PERMISSIONS, can, effectivePermissions, type Permission, type Role, type SessionUser } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiException } from '../common/api-exception.js';

/** Geçerli ek yetki: kaldırılmamış ve süresi dolmamış */
export const activeExtra = (now = new Date()) =>
  ({ endedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }) satisfies Prisma.UserPermissionWhereInput;

/**
 * Karar #104 · kişinin yönetim yetkileri, o anki hâliyle. Her istekte okunur (SessionGuard): rolden ya da kişiden alınan yetki bir sonraki
 * istekte geçersizdir, süresi dolan ek yetki kendiliğinden düşer. Üye ve Sistem Yöneticisi için veritabanına gidilmez.
 */
export async function staffAccess(
  db: Pick<Prisma.TransactionClient, 'user'>,
  user: { id: string; role: Role },
): Promise<Pick<SessionUser, 'staffRole' | 'permissions'>> {
  if (user.role === 'ADMIN') return { staffRole: null, permissions: [...PERMISSIONS] };
  if (user.role !== 'MODERATOR') return { staffRole: null, permissions: [] };
  const u = await db.user.findUnique({
    where: { id: user.id },
    select: {
      staffRole: { select: { id: true, name: true, permissions: true } },
      extraPermissions: { where: activeExtra(), select: { permission: true } },
    },
  });
  if (!u?.staffRole) return { staffRole: null, permissions: [] };
  const { permissions, ...staffRole } = u.staffRole;
  return { staffRole, permissions: effectivePermissions(permissions, u.extraPermissions.map((p) => p.permission)) };
}

export const forbidden = () => new ApiException(403, 'FORBIDDEN', 'Bu işlem için yetkiniz yok');

/** Uç birden çok işi yapıyorsa (şikâyetten ilan kaldırma, askıyla satış iptali) servis ikinci yetkiyi kendisi arar. */
export function requirePermission(user: { permissions: readonly Permission[] }, key: Permission): void {
  if (!can(user, key)) throw forbidden();
}
