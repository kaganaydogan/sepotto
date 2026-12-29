import { Injectable } from '@nestjs/common';
import {
  foldForSearch,
  isPermission,
  withBasePermissions,
  type CreateStaffRoleInput,
  type DeleteStaffRoleInput,
  type Permission,
  type StaffRoleHistoryEntry,
  type StaffRolePermissionsInput,
  type StaffRoleView,
  type StaffRolesResponse,
  type UpdateStaffRoleInput,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { activeExtra } from '../auth/permissions.js';
import { obj, staffChange, str, type Meta } from '../staff-inbox/audit-subject.js';
import { actorView, lockStaff } from './staff-lock.js';

const AUDIT_TARGET = 'role';
const HISTORY_LIMIT = 50;

/** Rol sayısı sınırı: ekran tek listede gösterir; deneme amaçlı yığılmayı da önler */
const ROLES_MAX = 30;

type LockedRole = { id: string; name: string; description: string; builtIn: boolean; permissions: string[]; version: number };

/**
 * Karar #104 · Yönetim › Roller. Rol = ad + yetki listesi; ekip üyesi tek rol taşır. Değişiklik o roldeki herkes için bir sonraki istekte
 * geçerlidir. Yazma işlemleri tek işlemde: önce kişiler (kimlik sırasıyla), sonra rol satırı kilitlenir; işlemi yapanın hâlâ aktif Sistem
 * Yöneticisi olduğu kilit altında yeniden doğrulanır. Aynı rolü iki yönetici düzenlerse ikincisi 409 alır (sürüm).
 */
@Injectable()
export class StaffRolesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<StaffRolesResponse> {
    const [roles, admins, extras, requests] = await Promise.all([
      this.prisma.staffRole.findMany({
        orderBy: [{ builtIn: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
        select: { ...ROLE_SELECT, _count: { select: { users: true } } },
      }),
      this.prisma.user.count({ where: { role: 'ADMIN' } }),
      this.prisma.userPermission.count({ where: activeExtra() }),
      this.prisma.permissionRequest.count({ where: { status: 'OPEN' } }),
    ]);
    return { roles: roles.map(({ _count, ...r }) => view(r, _count.users)), admins, extras, requests };
  }

  /** Rolün son değişiklikleri; eklenen ve çıkarılan yetkiler ayrı ayrı (ekran bunlarla "geri al"ı hazırlar) */
  async history(id: string): Promise<StaffRoleHistoryEntry[]> {
    const logs = await this.prisma.auditLog.findMany({
      where: { targetType: AUDIT_TARGET, targetId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: HISTORY_LIMIT,
      select: { id: true, createdAt: true, action: true, reason: true, metadata: true },
    });
    return logs.map((l) => {
      const m = obj(l.metadata as Meta) ?? {};
      return {
        id: l.id,
        at: l.createdAt.toISOString(),
        action: l.action,
        actor: str(obj(m.actor)?.name) ?? 'Bir yetkili',
        added: keys(l.action === 'role.create' ? m.permissions : m.added),
        removed: keys(m.removed),
        detail: staffChange(l.action, m),
        reason: l.reason,
      };
    });
  }

  async create(actor: AuthUser, input: CreateStaffRoleInput): Promise<StaffRoleView> {
    const permissions = withBasePermissions(input.permissions);
    return this.uniqueName(() =>
      this.prisma.$transaction(async (tx) => {
        await lockStaff(tx, actor, []);
        if ((await tx.staffRole.count()) >= ROLES_MAX) {
          throw new ApiException(409, 'TOO_MANY_ROLES', `En çok ${ROLES_MAX} rol olabilir. Kullanılmayan bir rolü silin.`);
        }
        const role = await tx.staffRole.create({
          data: { name: input.name, nameKey: foldForSearch(input.name), description: input.description, permissions },
          select: ROLE_SELECT,
        });
        await this.log(tx, actor, 'role.create', role.id, null, { name: role.name, permissions });
        return view(role, 0);
      }),
    );
  }

  /** Ad ve açıklama */
  async update(actor: AuthUser, id: string, input: UpdateStaffRoleInput): Promise<StaffRoleView> {
    return this.uniqueName(() =>
      this.prisma.$transaction(async (tx) => {
        await lockStaff(tx, actor, []);
        const role = await lockRole(tx, id, input.version);
        if (role.name === input.name && role.description === input.description) throw unchanged();
        const saved = await tx.staffRole.update({
          where: { id },
          data: { name: input.name, nameKey: foldForSearch(input.name), description: input.description, version: { increment: 1 } },
          select: ROLE_SELECT,
        });
        await this.log(tx, actor, 'role.update', id, null, { name: saved.name, from: role.name, to: saved.name });
        return view(saved, await tx.user.count({ where: { staffRoleId: id } }));
      }),
    );
  }

  /** Rolün yetkilerinin yeni hâli. Roldeki kişilerin şifre doğrulaması sıfırlanır: yeni yetkiyle ilk hassas işlem şifre ister. */
  async setPermissions(actor: AuthUser, id: string, input: StaffRolePermissionsInput): Promise<StaffRoleView> {
    const next = withBasePermissions(input.permissions);
    return this.prisma.$transaction(async (tx) => {
      await lockStaff(tx, actor, []);
      const role = await lockRole(tx, id, input.version);
      const before = keys(role.permissions);
      const added = next.filter((p) => !before.includes(p));
      const removed = before.filter((p) => !next.includes(p));
      if (added.length + removed.length === 0) throw unchanged();
      const saved = await tx.staffRole.update({ where: { id }, data: { permissions: next, version: { increment: 1 } }, select: ROLE_SELECT });
      await tx.session.updateMany({ where: { user: { staffRoleId: id } }, data: { reauthUntil: null } });
      const members = await tx.user.count({ where: { staffRoleId: id } });
      await this.log(tx, actor, 'role.permissions', id, input.reason, { name: role.name, added, removed, members });
      return view(saved, members);
    });
  }

  /**
   * Rolü sil. Rolde kişi varsa hepsi seçilen role taşınır (kimse rolsüz kalmaz; veritabanı da rolü kullanılırken sildirmez). Yerleşik
   * Moderatör rolü silinemez.
   */
  async remove(actor: AuthUser, id: string, input: DeleteStaffRoleInput): Promise<void> {
    if (input.moveToId === id) throw new ApiException(400, 'SAME_ROLE', 'Kişilerin taşınacağı başka bir rol seçin');
    await this.prisma.$transaction(async (tx) => {
      const members = await tx.user.findMany({ where: { staffRoleId: id }, select: { id: true } });
      await lockStaff(tx, actor, members.map((m) => m.id));
      const locked = await tx.$queryRaw<LockedRole[]>`
        SELECT id, name, description, "builtIn", permissions, version FROM "StaffRole"
        WHERE id = ${id}::uuid OR id = ${input.moveToId}::uuid ORDER BY id FOR UPDATE`;
      const role = locked.find((r) => r.id === id);
      if (!role) throw roleNotFound();
      if (role.builtIn) throw new ApiException(409, 'BUILT_IN_ROLE', 'Moderatör rolü silinemez');
      const to = locked.find((r) => r.id === input.moveToId);
      if (input.moveToId && !to) throw new ApiException(404, 'STAFF_ROLE_NOT_FOUND', 'Taşınacak rol silinmiş. Başka bir rol seçin.');
      const now = await tx.user.findMany({ where: { staffRoleId: id }, select: { id: true } });
      if (now.length > 0 && !to) throw new ApiException(409, 'ROLE_HAS_MEMBERS', `Bu rolde ${now.length} kişi var. Taşınacakları rolü seçin.`);
      // Kilitlemeden önce okunan kişiler değiştiyse (o arada biri bu role alındı) yönetici güncel listeyi görmeli
      const known = new Set(members.map((m) => m.id));
      if (now.some((m) => !known.has(m.id))) throw roleChanged();
      if (to) {
        const ids = now.map((m) => m.id);
        await tx.user.updateMany({ where: { id: { in: ids } }, data: { staffRoleId: to.id } });
        await tx.session.updateMany({ where: { userId: { in: ids } }, data: { reauthUntil: null } });
      }
      await tx.staffRole.delete({ where: { id }, select: { id: true } });
      await this.log(tx, actor, 'role.delete', id, input.reason, {
        name: role.name,
        permissions: role.permissions,
        members: now.length,
        ...(to && now.length > 0 && { movedTo: to.name }),
      });
    });
  }

  private async log(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    action: string,
    id: string,
    reason: string | null,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.auditLog.create({
      data: { actorId: actor.id, action, targetType: AUDIT_TARGET, targetId: id, reason, metadata: { actor: actorView(actor), ...metadata } },
      select: { id: true },
    });
  }

  /** Aynı ad (harf farkı sayılmaz) ikinci kez verilemez; kural veritabanındaki benzersiz sütunda */
  private async uniqueName<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const message = 'Bu adda bir rol zaten var';
        throw new ApiException(409, 'ROLE_NAME_TAKEN', message, { name: [message] });
      }
      throw e;
    }
  }
}

const ROLE_SELECT = {
  id: true,
  name: true,
  description: true,
  builtIn: true,
  permissions: true,
  version: true,
  updatedAt: true,
} satisfies Prisma.StaffRoleSelect;

const keys = (v: unknown): Permission[] =>
  Array.isArray(v) ? v.filter((k): k is Permission => typeof k === 'string' && isPermission(k)) : [];

const view = (r: Prisma.StaffRoleGetPayload<{ select: typeof ROLE_SELECT }>, members: number): StaffRoleView => ({
  id: r.id,
  name: r.name,
  description: r.description,
  builtIn: r.builtIn,
  permissions: withBasePermissions(keys(r.permissions)),
  version: r.version,
  members,
  updatedAt: r.updatedAt.toISOString(),
});

async function lockRole(tx: Prisma.TransactionClient, id: string, version: number): Promise<LockedRole> {
  const [role] = await tx.$queryRaw<LockedRole[]>`
    SELECT id, name, description, "builtIn", permissions, version FROM "StaffRole" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!role) throw roleNotFound();
  if (role.version !== version) throw roleChanged();
  return role;
}

const roleNotFound = () => new ApiException(404, 'STAFF_ROLE_NOT_FOUND', 'Rol bulunamadı');
const roleChanged = () => new ApiException(409, 'ROLE_CHANGED', 'Bu rol az önce değiştirildi. Güncel hâlini görüp yeniden deneyin.');
const unchanged = () => new ApiException(409, 'NO_CHANGES', 'Değişiklik yok');
