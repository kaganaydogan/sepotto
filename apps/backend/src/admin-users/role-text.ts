import { ROLE_LABELS, type Role } from '@sepotto/shared';

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** Rolün o anki adı: ekip üyesinde yönetimin verdiği ad (kayıtta saklanır), ötekilerde sabit ad */
const nameOf = (role: unknown, staffRole: unknown): string | null =>
  text(staffRole) ?? (text(role) ? (ROLE_LABELS[role as Role] ?? String(role)) : null);

/** Rol değişikliği kaydının özeti: "Üye → Moderatör", "Moderatör → Sipariş Sorumlusu" (karar #94, #104) */
export function roleChangeText(m: { fromRole?: unknown; toRole?: unknown; fromStaffRole?: unknown; toStaffRole?: unknown }): string | null {
  const from = nameOf(m.fromRole, m.fromStaffRole);
  const to = nameOf(m.toRole, m.toStaffRole);
  return from && to ? `${from} → ${to}` : null;
}
