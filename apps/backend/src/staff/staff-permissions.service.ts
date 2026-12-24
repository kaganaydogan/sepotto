import { Injectable, Logger } from '@nestjs/common';
import {
  PERMISSIONS,
  dependentPermissions,
  effectivePermissions,
  isPermission,
  isoDayOf,
  permissionArea,
  permissionLabel,
  withBasePermissions,
  type CreatePermissionRequestInput,
  type ExtraPermissionRow,
  type GrantPermissionsInput,
  type MyStaffAccess,
  type Permission,
  type PermissionRequestView,
  type StaffMember,
  type UpdateUserPermissionsInput,
  type UserExtraPermission,
  type UserPermissionsView,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { BackgroundJobs } from '../common/background-jobs.js';
import { dayEnd } from '../common/istanbul-day.js';
import { Mailer, type Mail } from '../mail/mailer.js';
import { accountMail } from '../account/account-mail.js';
import { recordEvent } from '../account/device.js';
import type { AuthUser } from '../auth/decorators.js';
import { activeExtra } from '../auth/permissions.js';
import { actorView, lockStaff, type LockedPerson } from './staff-lock.js';

const AUDIT_TARGET = 'user';
/** "Sona erenler" ve "Karara bağlananlar" listelerinde gösterilen en yeni kayıt sayısı (tamamı İşlem geçmişi'nde) */
const PAST_LIMIT = 100;

interface Grant {
  permission: Permission;
  until: string | null;
}

/**
 * Karar #104 · Kişiye özel ek yetki ve yetki istekleri. Ek yetki yalnız ekip üyesine verilir ve rolünün yetkilerine EKLENİR; süresi dolan
 * kendiliğinden düşer (SessionGuard her istekte okur). Rolde zaten olan yetki ayrıca verilmez. "… gör" ön koşulu eksikse o da verilir.
 */
@Injectable()
export class StaffPermissionsService {
  private readonly jobs = new BackgroundJobs(new Logger('StaffPermissions'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
  ) {}

  /** Arka plandaki e-postaların bitmesini bekler (testler için) */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  /** Ekip: Sistem Yöneticileri ve ekip üyeleri, etkin yetkileriyle */
  async members(): Promise<StaffMember[]> {
    const users = await this.prisma.user.findMany({
      where: { role: { not: 'MEMBER' } },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        status: true,
        role: true,
        staffRole: { select: { id: true, name: true, permissions: true } },
        extraPermissions: { where: activeExtra(), select: { permission: true } },
        sessions: { orderBy: { lastSeenAt: 'desc' }, take: 1, select: { lastSeenAt: true } },
      },
    });
    return users.map(({ staffRole, extraPermissions, sessions, ...u }) => {
      const base = staffRole?.permissions ?? [];
      const extras = extraPermissions.map((p) => p.permission).filter(isPermission);
      return {
        ...u,
        role: u.role as StaffMember['role'],
        staffRole: staffRole && { id: staffRole.id, name: staffRole.name },
        permissions: u.role === 'ADMIN' ? [...PERMISSIONS] : effectivePermissions(base, extras),
        extras: PERMISSIONS.filter((p) => extras.includes(p) && !base.includes(p)),
        lastSeenAt: sessions[0]?.lastSeenAt.toISOString() ?? null,
      };
    });
  }

  /** Bir kişinin rolü ve geçerli ek yetkileri */
  async ofUser(id: string): Promise<UserPermissionsView> {
    const u = await this.prisma.user.findUnique({
      where: { id },
      select: {
        role: true,
        staffRole: { select: { id: true, name: true, permissions: true } },
        extraPermissions: { where: activeExtra(), select: EXTRA_SELECT, orderBy: { grantedAt: 'asc' } },
      },
    });
    if (!u) throw personNotFound();
    const names = await this.names(u.extraPermissions.map((p) => p.grantedById));
    return {
      role: u.role,
      staffRole: u.staffRole && { id: u.staffRole.id, name: u.staffRole.name },
      rolePermissions: u.role === 'ADMIN' ? [...PERMISSIONS] : effectivePermissions(u.staffRole?.permissions ?? [], []),
      extras: u.extraPermissions.map((p) => extraView(p, names)).filter((p) => p !== null),
    };
  }

  /** Ekibin geçerli ek yetkileri (süresi en yakın üstte) ya da sona erenler (en son sona eren üstte) */
  async extras(ended: boolean): Promise<ExtraPermissionRow[]> {
    const now = new Date();
    const rows = await this.prisma.userPermission.findMany({
      where: ended ? { NOT: activeExtra(now) } : activeExtra(now),
      orderBy: ended ? [{ grantedAt: 'desc' }, { id: 'desc' }] : [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { grantedAt: 'desc' }],
      ...(ended && { take: PAST_LIMIT }),
      select: { ...EXTRA_SELECT, endedAt: true, endedById: true, user: { select: PERSON_SELECT } },
    });
    const names = await this.names(rows.map((r) => r.grantedById));
    const list = rows.flatMap((r) => {
      const extra = extraView(r, names);
      if (!extra) return [];
      const at = r.endedAt ?? r.expiresAt;
      return [{ ...extra, user: person(r.user), ended: ended && at ? { at: at.toISOString(), how: r.endedById ? ('REVOKED' as const) : ('EXPIRED' as const) } : null }];
    });
    return ended ? list.sort((a, b) => b.ended!.at.localeCompare(a.ended!.at)) : list;
  }

  /**
   * Bir ya da birden çok kişiye ek yetki. Hepsi olur ya da hiçbiri: kişilerden biri uygun değilse kimseye verilmez ve kim olduğu söylenir.
   * `requestId` verildiyse o kişinin açık isteği aynı işlemde onaylanır.
   */
  async grant(actor: AuthUser, input: GrantPermissionsInput): Promise<void> {
    const ids = [...new Set(input.userIds)];
    const now = new Date();
    checkDay(input.until, now);
    const mails = await this.prisma.$transaction(async (tx) => {
      const people = await this.lockPeople(tx, actor, ids);
      if (input.requestId) await this.approve(tx, actor, input.requestId, ids, input.reason, now);
      const out: Mail[] = [];
      for (const p of people) {
        const grants = await this.grantTo(tx, actor, p, input.permissions.map((permission) => ({ permission, until: input.until })), input.reason, now);
        if (grants.length === 0) {
          const who = people.length > 1 ? `${p.firstName} ${p.lastName} bu yetkilere` : 'Bu kişi bu yetkilere';
          throw new ApiException(409, 'ALREADY_IN_ROLE', `${who} rolüyle zaten sahip`);
        }
        out.push(accountMail.permissionsChanged(p.email, p.firstName, grants.map(grantText), [], now));
      }
      return out;
    });
    this.send(mails);
  }

  /** Tek kişinin ek yetkilerini düzenle: aynı işlemde ver, süresini değiştir, kaldır */
  async update(actor: AuthUser, id: string, input: UpdateUserPermissionsInput): Promise<UserPermissionsView> {
    const now = new Date();
    for (const g of input.grant) checkDay(g.until, now);
    const mail = await this.prisma.$transaction(async (tx) => {
      const [p] = await this.lockPeople(tx, actor, [id]);
      // Önce kaldırılır: aynı istekte verilen yetkinin ön koşulu yeniden verilebilsin
      const revoked = input.revoke.length ? await this.revokeFrom(tx, actor, p!, input.revoke, input.reason, now) : [];
      const granted = input.grant.length ? await this.grantTo(tx, actor, p!, input.grant, input.reason, now) : [];
      if (revoked.length + granted.length === 0) throw new ApiException(409, 'NO_CHANGES', 'Değişiklik yok. Sayfayı yenileyin.');
      const back = new Set(granted.map((g) => g.permission));
      return accountMail.permissionsChanged(p!.email, p!.firstName, granted.map(grantText), revoked.filter((r) => !back.has(r)).map(permissionLabel), now);
    });
    this.send([mail]);
    return this.ofUser(id);
  }

  // ───────────── Yetki istekleri ─────────────

  /** Oturumdaki ekip üyesinin kendi yetkileri, açık ve son sonuçlanan isteği */
  async mine(viewer: AuthUser): Promise<MyStaffAccess> {
    const [access, requests] = await Promise.all([
      this.ofUser(viewer.id),
      this.prisma.permissionRequest.findMany({
        where: { userId: viewer.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 5,
        select: REQUEST_SELECT,
      }),
    ]);
    // Kime ne gerekçeyle verildiği yönetimin notudur: kişiye yetki, süre ve tarih yeter
    return {
      ...access,
      extras: access.extras.map(({ id, permission, until, grantedAt }) => ({ id, permission, until, grantedAt })),
      requests: requests.map((r) => {
        const view = requestView(r);
        // Reddin gerekçesi kişiye yazılır; onayınki verilen yetkinin iç notudur
        return view.decision && view.status !== 'REJECTED' ? { ...view, decision: { ...view.decision, reason: null } } : view;
      }),
    };
  }

  async request(viewer: AuthUser, input: CreatePermissionRequestInput): Promise<PermissionRequestView> {
    if (viewer.role !== 'MODERATOR') throw new ApiException(409, 'ALREADY_HAS_PERMISSION', 'Bütün yetkilere zaten sahipsiniz');
    const wanted = withBasePermissions(input.permissions).filter((p) => !viewer.permissions.includes(p));
    if (wanted.length === 0) throw new ApiException(409, 'ALREADY_HAS_PERMISSION', 'Bu yetkilere zaten sahipsiniz');
    try {
      return requestView(
        await this.prisma.permissionRequest.create({ data: { userId: viewer.id, permissions: wanted, reason: input.reason }, select: REQUEST_SELECT }),
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ApiException(409, 'REQUEST_OPEN', 'Bekleyen bir isteğiniz var. Önce onun sonuçlanmasını bekleyin ya da geri çekin.');
      }
      throw e;
    }
  }

  /** Kendi açık isteğini geri çek (karar verilmediği için kayıt kalmaz) */
  async withdraw(viewer: AuthUser): Promise<void> {
    const { count } = await this.prisma.permissionRequest.deleteMany({ where: { userId: viewer.id, status: 'OPEN' } });
    if (count === 0) throw requestClosed();
  }

  async requests(open: boolean): Promise<PermissionRequestView[]> {
    const rows = await this.prisma.permissionRequest.findMany({
      where: open ? { status: 'OPEN' } : { status: { not: 'OPEN' } },
      orderBy: open ? [{ createdAt: 'asc' }, { id: 'asc' }] : [{ decidedAt: 'desc' }, { id: 'desc' }],
      ...(!open && { take: PAST_LIMIT }),
      select: REQUEST_SELECT,
    });
    return rows.map(requestView);
  }

  async reject(actor: AuthUser, id: string, reason: string): Promise<void> {
    const now = new Date();
    const mail = await this.prisma.$transaction(async (tx) => {
      const request = await tx.permissionRequest.findUnique({ where: { id }, select: { userId: true } });
      if (!request) throw requestNotFound();
      const [p] = await lockStaff(tx, actor, [request.userId]);
      const permissions = await closeRequest(tx, actor, id, 'REJECTED', reason, now);
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'permission.request-reject',
          targetType: AUDIT_TARGET,
          targetId: request.userId,
          reason,
          metadata: { actor: actorView(actor), target: actorView(p!), permissions },
        },
        select: { id: true },
      });
      return accountMail.permissionRequestRejected(p!.email, p!.firstName, permissions.map(permissionLabel), reason);
    });
    this.send([mail]);
  }

  // ───────────── Yardımcılar ─────────────

  private send(mails: Mail[]): void {
    for (const mail of mails) this.jobs.run(() => this.mailer.send(mail), 'Yetki e-postası gönderilemedi');
  }

  /** Kişileri kilitler; hepsi aktif ekip üyesi olmalı (Sistem Yöneticisi zaten hepsine sahip, üyeye önce rol verilir) */
  private async lockPeople(tx: Prisma.TransactionClient, actor: AuthUser, ids: string[]): Promise<LockedPerson[]> {
    if (ids.includes(actor.id)) throw new ApiException(403, 'SELF_ACTION', 'Kendi yetkilerinizi değiştiremezsiniz');
    const people = await lockStaff(tx, actor, ids);
    if (people.length !== ids.length) throw personNotFound();
    for (const p of people) {
      if (p.role !== 'MODERATOR') {
        throw new ApiException(409, 'NOT_STAFF', `${p.firstName} ${p.lastName} ekip üyesi değil. Ek yetki yalnız ekip üyesine verilir.`);
      }
      if (p.status !== 'ACTIVE') throw new ApiException(409, 'STAFF_NOT_ACTIVE', `${p.firstName} ${p.lastName} aktif bir hesap değil`);
    }
    return people;
  }

  /** Verilen (rolünde olmayan) yetkiler; hiçbiri kalmadıysa boş. Eksik ön koşul aynı süreyle eklenir, daha uzunu varsa kısaltılmaz. */
  private async grantTo(tx: Prisma.TransactionClient, actor: AuthUser, p: LockedPerson, wanted: Grant[], reason: string, now: Date): Promise<Grant[]> {
    const role = await tx.staffRole.findUniqueOrThrow({ where: { id: p.staffRoleId! }, select: { permissions: true } });
    // Süresi dolmuş satır kapatılır (dolduğu anla), yenisi ayrı satır olur: "sona erenler" listesi doğru kalır
    await tx.$executeRaw`
      UPDATE "UserPermission" SET "endedAt" = "expiresAt"
      WHERE "userId" = ${p.id}::uuid AND "endedAt" IS NULL AND "expiresAt" <= ${now}`;
    const open = await tx.userPermission.findMany({ where: { userId: p.id, endedAt: null }, select: { id: true, permission: true, expiresAt: true } });
    const current = new Map(open.map((o) => [o.permission, o]));

    // Bağlı yetkiyle birlikte istenen "… gör" kişide daha uzun süreyle varsa ona dokunulmaz: ona bağlı öteki yetkileri de erken kapanırdı.
    // Süresi yalnız tek başına istenince kısalır.
    const keepsLonger = ({ permission: key, until }: Grant) => {
      const held = current.get(key);
      return !!held && !shorter(held.expiresAt, until) && wanted.some((w) => w.permission !== key && permissionArea(w.permission).base === key);
    };
    const extra = wanted.filter((g) => !role.permissions.includes(g.permission) && !keepsLonger(g));
    const grants = new Map<Permission, Grant>(extra.map((g) => [g.permission, g]));
    for (const g of extra) {
      const { base } = permissionArea(g.permission);
      if (!base || role.permissions.includes(base) || wanted.some((w) => w.permission === base)) continue;
      const held = current.get(base);
      const until = later(grants.get(base)?.until, g.until, grants.has(base));
      if (held && !shorter(held.expiresAt, until)) continue;
      grants.set(base, { permission: base, until });
    }

    const list = PERMISSIONS.flatMap((key) => grants.get(key) ?? []);
    for (const g of list) {
      const data = { reason, grantedById: actor.id, grantedAt: now, expiresAt: g.until ? dayEnd(g.until) : null };
      const held = current.get(g.permission);
      if (held) await tx.userPermission.update({ where: { id: held.id }, data, select: { id: true } });
      else await tx.userPermission.create({ data: { ...data, userId: p.id, permission: g.permission }, select: { id: true } });
    }
    if (list.length > 0) await this.changed(tx, actor, p, 'permission.grant', reason, { grants: list.map((g) => ({ ...g })) }, now);
    return list;
  }

  /** Kaldırılan yetkiler; ön koşul kalkarsa (rolünde de yoksa) ona bağlı ek yetkiler de kalkar */
  private async revokeFrom(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    p: LockedPerson,
    keys: Permission[],
    reason: string,
    now: Date,
  ): Promise<Permission[]> {
    const role = await tx.staffRole.findUniqueOrThrow({ where: { id: p.staffRoleId! }, select: { permissions: true } });
    const all = new Set(keys.flatMap((k) => (role.permissions.includes(k) ? [k] : dependentPermissions(k))));
    const open = await tx.userPermission.findMany({
      where: { userId: p.id, ...activeExtra(now), permission: { in: [...all] } },
      select: { id: true, permission: true },
    });
    if (open.length === 0) return [];
    await tx.userPermission.updateMany({ where: { id: { in: open.map((o) => o.id) } }, data: { endedAt: now, endedById: actor.id } });
    const revoked = PERMISSIONS.filter((k) => open.some((o) => o.permission === k));
    await this.changed(tx, actor, p, 'permission.revoke', reason, { permissions: revoked }, now);
    return revoked;
  }

  /** Her yetki değişikliğinde: işlem geçmişi, kişinin hesap hareketi, şifre doğrulamasının sıfırlanması */
  private async changed(
    tx: Prisma.TransactionClient,
    actor: AuthUser,
    p: LockedPerson,
    action: string,
    reason: string,
    metadata: Prisma.InputJsonObject,
    at: Date,
  ): Promise<void> {
    await tx.session.updateMany({ where: { userId: p.id }, data: { reauthUntil: null } });
    await recordEvent(tx, p.id, 'PERMISSIONS_CHANGED', null);
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action,
        targetType: AUDIT_TARGET,
        targetId: p.id,
        reason,
        createdAt: at,
        metadata: { actor: actorView(actor), target: actorView(p), ...metadata },
      },
      select: { id: true },
    });
  }

  private async approve(tx: Prisma.TransactionClient, actor: AuthUser, requestId: string, ids: string[], reason: string, now: Date): Promise<void> {
    const request = await tx.permissionRequest.findUnique({ where: { id: requestId }, select: { userId: true } });
    if (!request) throw requestNotFound();
    if (ids.length !== 1 || ids[0] !== request.userId) throw new ApiException(400, 'REQUEST_MISMATCH', 'Yetki, isteği gönderen kişiye verilir');
    await closeRequest(tx, actor, requestId, 'APPROVED', reason, now);
  }

  private async names(ids: string[]): Promise<Map<string, string>> {
    const users = ids.length
      ? await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, firstName: true, lastName: true } })
      : [];
    return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]));
  }
}

const PERSON_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  staffRole: { select: { name: true } },
} satisfies Prisma.UserSelect;
const EXTRA_SELECT = { id: true, permission: true, reason: true, grantedById: true, grantedAt: true, expiresAt: true } satisfies Prisma.UserPermissionSelect;
const REQUEST_SELECT = {
  id: true,
  permissions: true,
  reason: true,
  status: true,
  createdAt: true,
  decidedAt: true,
  decisionReason: true,
  user: { select: PERSON_SELECT },
} satisfies Prisma.PermissionRequestSelect;

const person = ({ staffRole, ...u }: Prisma.UserGetPayload<{ select: typeof PERSON_SELECT }>) => ({ ...u, staffRole: staffRole?.name ?? null });

/** Bitiş anı (ertesi gün 00:00) → son geçerli gün */
const lastDay = (expiresAt: Date | null): string | null => (expiresAt ? isoDayOf(new Date(expiresAt.getTime() - 1)) : null);

function extraView(p: Prisma.UserPermissionGetPayload<{ select: typeof EXTRA_SELECT }>, names: Map<string, string>): UserExtraPermission | null {
  if (!isPermission(p.permission)) return null;
  return {
    id: p.id,
    permission: p.permission,
    until: lastDay(p.expiresAt),
    reason: p.reason,
    grantedBy: names.get(p.grantedById) ?? 'Bir yetkili',
    grantedAt: p.grantedAt.toISOString(),
  };
}

const requestView = (r: Prisma.PermissionRequestGetPayload<{ select: typeof REQUEST_SELECT }>): PermissionRequestView => ({
  id: r.id,
  user: person(r.user),
  permissions: r.permissions.filter(isPermission),
  reason: r.reason,
  status: r.status,
  createdAt: r.createdAt.toISOString(),
  decision: r.decidedAt ? { at: r.decidedAt.toISOString(), reason: r.decisionReason } : null,
});

/** İsteği kapatır; başkası az önce karar verdiyse 409. İstenen yetkileri döndürür. */
async function closeRequest(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  id: string,
  status: 'APPROVED' | 'REJECTED',
  reason: string,
  at: Date,
): Promise<Permission[]> {
  const { count } = await tx.permissionRequest.updateMany({
    where: { id, status: 'OPEN' },
    data: { status, decidedById: actor.id, decidedAt: at, decisionReason: reason },
  });
  if (count === 0) throw requestClosed();
  const r = await tx.permissionRequest.findUniqueOrThrow({ where: { id }, select: { permissions: true } });
  return r.permissions.filter(isPermission);
}

const grantText = (g: Grant): string => (g.until ? `${permissionLabel(g.permission)} (son gün ${g.until.split('-').reverse().join('.')})` : permissionLabel(g.permission));

/** Ön koşulun süresi: ona bağlı yetkilerin en uzunu (süresiz en uzundur) */
const later = (a: string | null | undefined, b: string | null, known: boolean): string | null =>
  !known ? b : a === null || a === undefined || b === null ? null : a > b ? a : b;

/** Eldeki yetki, istenen günden önce mi bitiyor? */
const shorter = (expiresAt: Date | null, until: string | null): boolean => expiresAt !== null && (until === null || expiresAt < dayEnd(until));

function checkDay(until: string | null, now: Date): void {
  if (until && until < isoDayOf(now)) {
    const message = 'Bitiş günü geçmişte olamaz';
    throw new ApiException(400, 'VALIDATION_ERROR', message, { until: [message] });
  }
}

const personNotFound = () => new ApiException(404, 'USER_NOT_FOUND', 'Kullanıcı bulunamadı');
const requestNotFound = () => new ApiException(404, 'REQUEST_NOT_FOUND', 'İstek bulunamadı');
const requestClosed = () => new ApiException(409, 'REQUEST_CLOSED', 'Bu istek az önce sonuçlandı. Sayfayı yenileyin.');
