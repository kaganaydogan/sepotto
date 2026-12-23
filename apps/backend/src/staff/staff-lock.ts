import type { Role, UserStatus } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/decorators.js';
import { forbidden } from '../auth/permissions.js';

export interface LockedPerson {
  id: string;
  role: Role;
  staffRoleId: string | null;
  status: UserStatus;
  email: string;
  firstName: string;
  lastName: string;
}

/**
 * Yetki dağıtan her işlemin ilk adımı (karar #104): işlemi yapan ve hedef kişiler kimlik sırasıyla kilitlenir, işlemi yapanın HÂLÂ aktif
 * Sistem Yöneticisi olduğu kilit altında doğrulanır. Rolü aynı anda düşürülen yönetici, isteği yolda olsa bile yetki dağıtamaz.
 */
export async function lockStaff(tx: Prisma.TransactionClient, actor: AuthUser, targetIds: string[]): Promise<LockedPerson[]> {
  const ids = [...new Set([actor.id, ...targetIds])];
  const rows = await tx.$queryRaw<LockedPerson[]>`
    SELECT id, role::text AS role, "staffRoleId", status::text AS status, email, "firstName", "lastName"
    FROM "User" WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id FOR UPDATE`;
  const me = rows.find((r) => r.id === actor.id);
  if (!me || me.role !== 'ADMIN' || me.status !== 'ACTIVE') throw forbidden();
  return rows.filter((r) => targetIds.includes(r.id));
}

export const actorView = (u: { firstName: string; lastName: string; email: string }) => ({
  name: `${u.firstName} ${u.lastName}`,
  email: u.email,
});
