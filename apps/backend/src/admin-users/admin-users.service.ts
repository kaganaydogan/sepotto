import { Injectable, Logger } from '@nestjs/common';
import {
  ACCOUNT_DELETION_DAYS,
  ADMIN_USERS_PAGE_SIZE,
  ROLE_AUDIT_ACTION,
  ROLE_LABELS,
  USER_AUDIT_ACTIONS,
  USER_STATUS_LABELS,
  USER_STATUSES,
  PASSWORD_LINK_STATUSES,
  accountCareBlock,
  can,
  defaultUserSort,
  USER_TRANSITIONS,
  activatedStatus,
  checkUserAction,
  isPermission,
  isHalfSession,
  isStaff,
  type AdminUserDetail,
  type AdminUserListQuery,
  type AdminUserListItem,
  type AdminUserListResponse,
  type AdminUserSummary,
  type ChangeRoleInput,
  type Paginated,
  type Permission,
  type Role,
  type UserAction,
  type UserAuditEntry,
  type UserStatus,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { caseVariants, searchTerms } from '../common/like.js';
import { betweenDays } from '../common/istanbul-day.js';
import type { AuthUser } from '../auth/decorators.js';
import { AUTO_RESOLUTIONS, resolveOpenReports } from '../reports/report-closing.js';
import { BackgroundJobs } from '../common/background-jobs.js';
import { Mailer } from '../mail/mailer.js';
import { accountMail, maskEmail } from '../account/account-mail.js';
import { openPackagesOf } from '../orders/open-packages.js';
import { isOrderParty, lockPackage, transition } from '../orders/package-workflow.js';
import { sellerScorecard } from '../orders/seller-card.js';
import { deviceLabel, recordEvent } from '../account/device.js';
import { PasswordResetService } from '../auth/password-reset.service.js';
import { forbidden, requirePermission } from '../auth/permissions.js';
import { halfSessionExpiry } from '../auth/session.js';
import { readStage } from '../auth/two-factor/stage.js';
import { TwoFactorService, forgetTwoFactor } from '../auth/two-factor/two-factor.service.js';
import { STAFF_ACTIONS, staffChange } from '../staff-inbox/audit-subject.js';
import { roleChangeText, sessionsText } from './role-text.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** İşlem geçmişinde kullanıcı işlemlerinin hedef türü (AuditLog.targetType). */
const AUDIT_TARGET = 'user';

/** Açık silme talebi bu durumlarda karara bağlanır (dondurulmuş hesap sonradan askıya alınmış olabilir) */
const DELETABLE: UserStatus[] = ['FROZEN', 'SUSPENDED'];

/** Detay ekranında gösterilen son işlem sayısı. Tamamı "İşlem geçmişi" ekranında. */
const DETAIL_HISTORY_LIMIT = 50;

/** Yönetim panelinde gösterilen bekleyen başvuru ve son işlem sayısı. */
const SUMMARY_PENDING_LIMIT = 5;
const SUMMARY_RECENT_LIMIT = 6;

/**
 * Yanıta giren alanlar AÇIKÇA seçilir. passwordHash, oturum ve şifre sıfırlama token'ları
 * hiçbir zaman seçilmez; böylece yanlışlıkla bile yanıta giremez (karar #24).
 */
const LIST_FIELDS = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  status: true,
  createdAt: true,
  staffRole: { select: { name: true } },
  accountRequests: { where: { status: 'OPEN' }, select: { type: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
} satisfies Prisma.UserSelect;

/**
 * İşlem geçmişine yazılan ek bilgi. Kişilerin adı/e-postası işlem anındaki hâliyle saklanır:
 * kişi sonradan adını değiştirse de geçmiş kaydı "o gün kim, kime" sorusuna doğru cevap verir.
 */
interface UserAuditMetadata {
  fromStatus?: UserStatus;
  toStatus?: UserStatus;
  /** Karar #94 · rol değişikliği */
  fromRole?: Role;
  toRole?: Role;
  /** Karar #104 · ekip rolünün o günkü adı (MODERATOR iken) */
  fromStaffRole?: string;
  toStaffRole?: string;
  /** Ekipten çıkınca (ya da yönetici olunca) sona eren ek yetkiler */
  endedPermissions?: Permission[];
  actor: { name: string; email: string };
  target: { name: string; email: string };
  /** Kapatılan tek oturumun cihazı: "Chrome · Windows" */
  device?: string;
  /** Kapatılan oturum sayısı (oturumun kendisi değil, yalnız sayı) */
  sessionsClosed?: number;
}

@Injectable()
export class AdminUsersService {
  private readonly jobs = new BackgroundJobs(new Logger('AdminUsers'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly passwordReset: PasswordResetService,
    private readonly twoFactor: TwoFactorService,
  ) {}

  /** Arka plandaki e-postaların bitmesini bekler (testler için) */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  /**
   * Karar #91 · Silme talebini uygula. Tek işlemde, hesap satırı kilitlenerek: hesap DONDURULMUŞ (ya da sonradan askıya
   * alınmış) ve açık talebi var, kendi hesabı ve yetkili
   * hesabı değil, süren sipariş / iade yok. Kişisel veriler silinir (ad, e-posta, telefon, adresler, favoriler, sepet, oturumlar, bağlantılar,
   * tercihler, hareketler, bildirimler, engeller); satır DELETED olarak sipariş kayıtları için kalır (yasal saklama). İlanlar, değerlendirmeler ve
   * sorular "sahibi etkin" kuralıyla zaten görünmez. İşlem geçmişine yazılır; kişinin adı ve e-postası geçmişin
   * eski kayıtlarından da silinir.
   */
  async applyDeletion(actor: AuthUser, id: string): Promise<AdminUserDetail> {
    if (id === actor.id) throw new ApiException(403, 'SELF_ACTION', 'Kendi hesabınızda bu işlemi yapamazsınız');
    const now = new Date();
    const notice = await this.prisma.$transaction(async (tx) => {
      const [u] = await tx.$queryRaw<{ email: string; firstName: string; status: string; role: string }[]>`
        SELECT email, "firstName", status::text AS status, role::text AS role FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
      if (!u) throw userNotFound();
      const request = await tx.accountRequest.findFirst({ where: { userId: id, type: 'DELETE', status: 'OPEN' }, select: { id: true } });
      if (!DELETABLE.includes(u.status as UserStatus) || !request) throw stateConflict(u.status as UserStatus);
      if (u.role !== 'MEMBER') throw new ApiException(403, 'PROTECTED_ACCOUNT', 'Yetkili hesap silinemez. Önce rolünün değiştirilmesi gerekir.');
      if ((await tx.orderPackage.count({ where: openPackagesOf(id) })) > 0) {
        throw new ApiException(409, 'OPEN_ORDERS', 'Hesabın süren siparişi, iadesi ya da iade süresi dolmamış satışı var. Tamamlanınca uygulayın.');
      }
      await tx.user.update({
        where: { id },
        data: {
          email: `silinmis-${id}@sepotto.invalid`,
          firstName: 'Silinmiş üye',
          lastName: '',
          phone: null,
          showPhone: false,
          passwordHash: '!',
          emailVerifiedAt: null,
          statusReason: null,
          status: 'DELETED',
          deletedAt: now,
        },
        select: { id: true },
      });
      for (const model of ['address', 'favorite', 'cartItem', 'session', 'passwordResetToken', 'emailVerificationToken', 'knownDevice', 'accountEvent', 'notification', 'notificationSetting', 'emailChangeToken', 'userPermission', 'permissionRequest'] as const) {
        await (tx[model] as unknown as { deleteMany: (a: { where: { userId: string } }) => Promise<unknown> }).deleteMany({ where: { userId: id } });
      }
      await forgetTwoFactor(tx, id);
      await tx.block.deleteMany({ where: { OR: [{ blockerId: id }, { blockedId: id }] } });
      await tx.accountRequest.update({ where: { id: request.id }, data: { status: 'DONE', resolvedById: actor.id, resolvedAt: now }, select: { id: true } });
      await this.anonymizeAudit(tx, id, maskEmail(u.email));
      const metadata: UserAuditMetadata = {
        fromStatus: u.status as UserStatus,
        toStatus: 'DELETED',
        actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
        target: { name: 'Silinmiş üye', email: maskEmail(u.email) },
      };
      await tx.auditLog.create({
        data: { actorId: actor.id, action: 'user.delete', targetType: AUDIT_TARGET, targetId: id, reason: null, metadata: metadata as unknown as Prisma.InputJsonObject },
      });
      return accountMail.deleted(u.email, u.firstName);
    });
    this.jobs.run(() => this.mailer.send(notice), 'Hesap silindi e-postası gönderilemedi');
    return this.detail(actor, id);
  }

  /**
   * Silinen üyenin adı ve e-postası işlem geçmişinde de kalmaz: ona yapılan işlemler, ilanları, değerlendirmeleri, hakkındaki şikâyet
   * kararları ve eskiden yetkiliyse kendi yaptığı işlemler (karar #96). Kaydın kendisi (ne yapıldı, yapanın kimliği, gerekçe, zaman) durur.
   * Kayıtlar değiştirilemez: 'anonymize' izni yalnız `metadata`yı açar, yalnız bu işlemde, ve hemen kapatılır.
   */
  private async anonymizeAudit(tx: Prisma.TransactionClient, id: string, maskedEmail: string): Promise<void> {
    const who = JSON.stringify({ name: 'Silinmiş üye', email: maskedEmail });
    await tx.$queryRaw`SELECT set_config('sepotto.audit_maintenance', 'anonymize', true)`;
    await tx.$executeRaw`
      UPDATE "AuditLog" SET "metadata" = "metadata"
        || CASE WHEN "targetType" = ${AUDIT_TARGET} AND "targetId" = ${id} AND "metadata" ? 'target'
             THEN jsonb_build_object('target', ("metadata"->'target') || ${who}::jsonb) ELSE '{}'::jsonb END
        || CASE WHEN "metadata"->'person'->>'id' = ${id} THEN jsonb_build_object('person', ("metadata"->'person') || ${who}::jsonb) ELSE '{}'::jsonb END
        || CASE WHEN "metadata"->'owner'->>'id' = ${id} THEN jsonb_build_object('owner', ("metadata"->'owner') || ${who}::jsonb) ELSE '{}'::jsonb END
        || CASE WHEN "actorId" = ${id}::uuid AND "metadata" ? 'actor' THEN jsonb_build_object('actor', ("metadata"->'actor') || ${who}::jsonb) ELSE '{}'::jsonb END
      WHERE "actorId" = ${id}::uuid OR ("targetType" = ${AUDIT_TARGET} AND "targetId" = ${id}) OR "metadata"->'person'->>'id' = ${id} OR "metadata"->'owner'->>'id' = ${id}`;
    await tx.$executeRaw`
      UPDATE "AuditLog" SET "metadata" = "metadata" || '{"author":"Silinmiş üye"}'::jsonb
      WHERE "action" = 'review.remove' AND "targetId" IN (SELECT "id"::text FROM "Review" WHERE "authorId" = ${id}::uuid)`;
    await tx.$queryRaw`SELECT set_config('sepotto.audit_maintenance', 'off', true)`;
  }

  /**
   * Silme talebini gerekçeyle reddet: talep kapanır, hesap yeniden açılır, üyeye gerekçe e-postayla gider. Hesap bu arada askıya
   * alındıysa askı sürer; askı kalkınca hesap açık olur.
   */
  async rejectDeletion(actor: AuthUser, id: string, reason: string): Promise<AdminUserDetail> {
    const notice = await this.prisma.$transaction(async (tx) => {
      const [u] = await tx.$queryRaw<{ email: string; firstName: string; lastName: string; status: string }[]>`
        SELECT email, "firstName", "lastName", status::text AS status FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
      if (!u) throw userNotFound();
      const request = await tx.accountRequest.findFirst({ where: { userId: id, type: 'DELETE', status: 'OPEN' }, select: { id: true } });
      if (!DELETABLE.includes(u.status as UserStatus) || !request) throw stateConflict(u.status as UserStatus);
      const next: UserStatus = u.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
      const now = new Date();
      await tx.accountRequest.update({ where: { id: request.id }, data: { status: 'CANCELLED', note: reason, resolvedById: actor.id, resolvedAt: now }, select: { id: true } });
      await tx.user.update({ where: { id }, data: { status: next, frozenAt: null }, select: { id: true } });
      const metadata: UserAuditMetadata = {
        fromStatus: u.status as UserStatus,
        toStatus: next,
        actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
        target: { name: `${u.firstName} ${u.lastName}`, email: u.email },
      };
      await tx.auditLog.create({
        data: { actorId: actor.id, action: 'user.deletion-reject', targetType: AUDIT_TARGET, targetId: id, reason, metadata: metadata as unknown as Prisma.InputJsonObject },
      });
      return accountMail.deletionRejected(u.email, u.firstName, reason, next === 'ACTIVE');
    });
    this.jobs.run(() => this.mailer.send(notice), 'Silme talebi ret e-postası gönderilemedi');
    return this.detail(actor, id);
  }

  /**
   * Karar #105 · Oturum kapat: yalnız verilen oturum ya da hepsi. Kişi bir sonraki isteğinde 401 alır; hesabının hareketlerine ve
   * işlem geçmişine yazılır.
   */
  async closeSessions(actor: AuthUser, id: string, sessionId?: string): Promise<AdminUserDetail> {
    await this.prisma.$transaction(async (tx) => {
      const target = await lockForCare(tx, actor, id);
      const where = { userId: id, ...(sessionId && { id: sessionId }) };
      const one = sessionId ? await tx.session.findFirst({ where, select: { userAgent: true } }) : null;
      const { count } = await tx.session.deleteMany({ where });
      if (count === 0) throw new ApiException(409, 'SESSION_ALREADY_CLOSED', sessionId ? 'Bu oturum zaten kapalı' : 'Açık oturum yok');
      await recordEvent(tx, id, sessionId ? 'SESSION_CLOSED' : 'OTHER_SESSIONS_CLOSED', null, count);
      await careLog(tx, actor, target, 'user.sessions-close', { sessionsClosed: count, ...(one && { device: deviceLabel(one.userAgent) }) });
    });
    return this.detail(actor, id);
  }

  /** Karar #105 · Şifre yenileme bağlantısı: yalnız kişinin kendi e-postasına gider, yanıtta ve kayıtta yer almaz */
  async sendPasswordLink(actor: AuthUser, id: string): Promise<AdminUserDetail> {
    const target = await this.prisma.$transaction((tx) => lockForCare(tx, actor, id));
    if (!PASSWORD_LINK_STATUSES.includes(target.status)) throw stateConflict(target.status);
    const sent = await this.passwordReset.sendByStaff(target, async (tx) => {
      // Satır bu işlemde yeniden kilitlendi: o arada ekibe alındıysa bağlantı gitmez
      const now = await lockForCare(tx, actor, id);
      await careLog(tx, actor, now, 'user.password-link', {});
    });
    if (!sent) throw new ApiException(409, 'PASSWORD_LINK_RECENT', 'Bağlantı az önce gönderildi. Bir dakika sonra yeniden deneyin.');
    return this.detail(actor, id);
  }

  /**
   * Karar #110 · Telefonunu ve yedek kodlarını kaybeden ekip üyesi: kayıt silinir, bütün oturumlar kapanır; kişi şifresi ve e-postasıyla
   * yeniden kurar. Kendi hesabında yapılamaz.
   */
  async resetTwoFactor(actor: AuthUser, id: string, reason: string): Promise<AdminUserDetail> {
    const now = new Date();
    const target = await this.prisma.$transaction(async (tx) => {
      const t = await lockForCare(tx, actor, id);
      const row = await tx.twoFactor.findUnique({ where: { userId: id }, select: { enabledAt: true } });
      if (!row?.enabledAt) throw new ApiException(409, 'TWO_FACTOR_NOT_ENABLED', 'İki adımlı giriş kurulu değil. Sayfayı yenileyin.');
      await forgetTwoFactor(tx, id);
      const { count } = await tx.session.deleteMany({ where: { userId: id } });
      await recordEvent(tx, id, 'TWO_FACTOR_RESET', null);
      await careLog(tx, actor, t, 'user.two-factor-reset', { sessionsClosed: count }, reason);
      return t;
    });
    this.jobs.run(() => this.mailer.send(accountMail.twoFactorReset(target.email, target.firstName, now)), 'İki adımlı giriş sıfırlama e-postası gönderilemedi');
    return this.detail(actor, id);
  }

  /** Liste: arama + durum sekmesi + açık talep filtresi + sayfalama. Sayfa boyutu sabit. */
  async list(viewer: AuthUser, query: AdminUserListQuery): Promise<AdminUserListResponse> {
    const base: Prisma.UserWhereInput = {
      AND: [
        searchWhere(query.q),
        query.openRequest ? { accountRequests: { some: { status: 'OPEN' } } } : {},
        { createdAt: betweenDays(query.from, query.to) },
      ],
    };
    const staff: Prisma.UserWhereInput = { AND: [base, { role: { not: 'MEMBER' } }] };
    // Karar #110 · kimin korumasız olduğunu yalnız Sistem Yöneticisi görür
    const seesTwoFactor = viewer.role === 'ADMIN';
    if (query.noTwoFactor && !seesTwoFactor) throw forbidden();
    const unprotected: Prisma.UserWhereInput = { AND: [staff, { OR: [{ twoFactor: null }, { twoFactor: { enabledAt: null } }] }] };
    const where: Prisma.UserWhereInput = query.noTwoFactor ? unprotected : query.staff ? staff : query.status ? { ...base, status: query.status } : base;
    const pageSize = ADMIN_USERS_PAGE_SIZE;
    const sort = query.sirala ?? defaultUserSort(query.status);
    const orderBy: Prisma.UserOrderByWithRelationInput[] =
      sort === 'ad' ? [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }] : [{ createdAt: sort === 'eski' ? 'asc' : 'desc' }, { id: 'asc' }];
    const seesOrders = can(viewer, 'order.view');

    const [groups, staffCount, staffWithoutTwoFactor, rows] = await Promise.all([
      // Sekmelerdeki sayılar: aramaya uyan hesaplar duruma göre (tek sorgu)
      this.prisma.user.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
      this.prisma.user.count({ where: staff }),
      seesTwoFactor ? this.prisma.user.count({ where: unprotected }) : null,
      this.prisma.user.findMany({
        where,
        select: {
          ...LIST_FIELDS,
          twoFactor: { select: { enabledAt: true } },
          _count: { select: { listings: { where: { status: { notIn: ['DRAFT', 'DELETED'] } } }, soldPackages: true, orders: true } },
        },
        orderBy,
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const counts = Object.fromEntries(USER_STATUSES.map((s) => [s, 0])) as Record<UserStatus, number>;
    for (const g of groups) counts[g.status] = g._count._all;
    const total = query.noTwoFactor ? (staffWithoutTwoFactor ?? 0) : query.staff ? staffCount : query.status ? counts[query.status] : Object.values(counts).reduce((a, b) => a + b, 0);

    const items = rows.map(({ _count: n, twoFactor, ...u }) => ({
      ...toListItem(u),
      twoFactor: seesTwoFactor && isStaff(u.role) ? Boolean(twoFactor?.enabledAt) : null,
      listings: n.listings,
      sales: seesOrders ? n.soldPackages : null,
      orders: seesOrders ? n.orders : null,
    }));
    return { items, total, page: query.page, pageSize, counts, staffCount, staffWithoutTwoFactor };
  }

  /**
   * Yönetim paneli ve bildirim zili: durum sayıları, açık talepler, haftalık başvuru,
   * en eski bekleyen başvurular ve son işlemler. Sayılar liste ucuyla aynı koşullardan hesaplanır.
   */
  async summary(viewer: AuthUser): Promise<AdminUserSummary> {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [groups, openRequests, newThisWeek, pending, logs] = await Promise.all([
      this.prisma.user.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.user.count({ where: { accountRequests: { some: { status: 'OPEN' } } } }),
      this.prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.user.findMany({
        where: { status: 'PENDING' },
        select: LIST_FIELDS,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: SUMMARY_PENDING_LIMIT,
      }),
      this.prisma.auditLog.findMany({
        where: { targetType: AUDIT_TARGET, ...visibleActions(viewer) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: SUMMARY_RECENT_LIMIT,
      }),
    ]);

    const counts = Object.fromEntries(USER_STATUSES.map((s) => [s, 0])) as Record<UserStatus, number>;
    for (const g of groups) counts[g.status] = g._count._all;

    return { counts, openRequests, newThisWeek, pending: pending.map(toListItem), recent: logs.map(toAuditEntry) };
  }

  /** Kullanıcı detayı: bilgiler + açık hesap talepleri + bu hesaba yapılan son işlemler. */
  async detail(viewer: AuthUser, id: string): Promise<AdminUserDetail> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...LIST_FIELDS,
        phone: true,
        statusReason: true,
        emailVerifiedAt: true,
        updatedAt: true,
        accountRequests: {
          where: { status: 'OPEN' },
          select: { id: true, type: true, note: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!user) throw userNotFound();

    const logs = await this.prisma.auditLog.findMany({
      where: { targetType: AUDIT_TARGET, targetId: id, ...visibleActions(viewer) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: DETAIL_HISTORY_LIMIT,
    });

    const deletionRequest = user.accountRequests.find((r) => r.type === 'DELETE');
    const deletion = deletionRequest
      ? {
          requestedAt: deletionRequest.createdAt.toISOString(),
          dueAt: new Date(deletionRequest.createdAt.getTime() + ACCOUNT_DELETION_DAYS * DAY_MS).toISOString(),
          openOrders: await this.prisma.orderPackage.count({ where: openPackagesOf(id) }),
        }
      : null;

    // Karar #105 · etkinlik ve oturumlar: yalnız o alanı görebilene
    const seesOrders = can(viewer, 'order.view');
    const [listings, published, sales, orders, reports, sessions] = await Promise.all([
      this.prisma.listing.count({ where: { ownerId: id, status: { notIn: ['DRAFT', 'DELETED'] } } }),
      this.prisma.listing.count({ where: { ownerId: id, status: 'PUBLISHED' } }),
      seesOrders ? this.prisma.orderPackage.count({ where: { sellerId: id } }) : null,
      seesOrders ? this.prisma.order.count({ where: { buyerId: id } }) : null,
      // Kendi hakkındaki mesaj şikâyetini kimse öğrenmez (karar #89)
      can(viewer, 'report.view')
        ? this.prisma.report.count({ where: { reportedUserId: id, ...(id === viewer.id && { targetType: { not: 'CONVERSATION' } }) } })
        : null,
      can(viewer, 'user.suspend') && accountCareBlock({ id, role: user.role }, viewer) === null
        ? this.prisma.session.findMany({
            where: { userId: id, expiresAt: { gt: new Date() } },
            select: { id: true, userAgent: true, lastSeenAt: true, createdAt: true },
            orderBy: { lastSeenAt: 'desc' },
          })
        : null,
    ]);

    const { accountRequests, createdAt, updatedAt, emailVerifiedAt, staffRole, ...rest } = user;
    return {
      ...rest,
      staffRole: staffRole?.name ?? null,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      emailVerifiedAt: emailVerifiedAt?.toISOString() ?? null,
      openRequests: accountRequests.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      deletion,
      twoFactor: viewer.role === 'ADMIN' && isStaff(user.role) ? await this.twoFactor.info(id) : null,
      sellerHandle: (await this.prisma.user.findUniqueOrThrow({ where: { id }, select: { sellerHandle: true } })).sellerHandle,
      seller: seesOrders ? await sellerScorecard(this.prisma, id) : null,
      lastLogin: await this.prisma.accountEvent
        .findFirst({
          where: { userId: id, type: { in: ['LOGIN', 'NEW_DEVICE_LOGIN'] } },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true, device: true },
        })
        .then((e) => (e ? { at: e.createdAt.toISOString(), device: e.device } : null)),
      activity: { listings, published, sales, orders, reports },
      sessions:
        sessions?.map((s) => ({
          id: s.id,
          device: deviceLabel(s.userAgent),
          lastSeenAt: s.lastSeenAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
        })) ?? null,
      history: logs.map(toAuditEntry),
    };
  }

  /**
   * İşlem geçmişi: kullanıcı işlemleri, en yeni üstte. userId verilirse yalnız o hesaba yapılanlar.
   * Yalnız okunur; silme/düzenleme ucu yok.
   */
  async history(viewer: AuthUser, page: number, userId?: string): Promise<Paginated<UserAuditEntry>> {
    const pageSize = ADMIN_USERS_PAGE_SIZE;
    const where = { targetType: AUDIT_TARGET, ...(userId && { targetId: userId }), ...visibleActions(viewer) };
    const [total, logs] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);
    return { items: logs.map(toAuditEntry), total, page, pageSize };
  }

  /**
   * Onay / ret / askı / etkinleştirme. Hepsi tek transaction: durum değişir, (askıda) oturumlar
   * silinir ve işlem geçmişine yazılır. Biri başarısız olursa hiçbiri kalıcı olmaz.
   */
  async decide(actor: AuthUser, id: string, action: UserAction, reason?: string, opts?: { cancelOpenSales?: boolean }): Promise<AdminUserDetail> {
    // Karar #104 · satış iptali siparişlere dokunur: askı yetkisinin yanında sipariş iptal yetkisi de gerekir
    if (opts?.cancelOpenSales) requirePermission(actor, 'order.cancel');
    await this.prisma.$transaction(async (tx) => {
      await this.decideTx(tx, actor, id, action, reason);
      if (action === 'SUSPEND' && opts?.cancelOpenSales) await this.cancelOpenSales(tx, actor, id);
    });
    return this.detail(actor, id);
  }

  /**
   * Karar #94 · Rol değiştir. Tek işlemde; hedef, işlemi yapan ve bütün Sistem Yöneticisi satırları kimlik sırasıyla kilitlenir
   * (`FOR UPDATE`): iki yönetici aynı anda birbirinin rolünü düşürmeye kalkarsa ikincisi beklerken ilkinin sonucunu görür ve yetkisi
   * kalmadığı için reddedilir; sistem hiçbir zaman aktif yöneticisiz kalmaz. Rol bir sonraki istekte geçerli olur (oturum her istekte
   * hesabı okur); bu kişinin oturumlarındaki şifre doğrulaması sıfırlanır. Üyeye hesap hareketi ve e-posta; gerekçe yalnız yönetimde.
   * Karar #104 · ekip üyesine hangi rolün verileceği `staffRoleId`; ekipten çıkanın (ve yönetici olanın) ek yetkileri sona erer ve açık
   * yetki isteği kapanır: ileride yeniden ekibe alınırsa eski ek yetkiler kendiliğinden geri gelmez.
   */
  async changeRole(actor: AuthUser, id: string, { role, staffRoleId, reason }: ChangeRoleInput): Promise<AdminUserDetail> {
    const now = new Date();
    const { target, from, to } = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        { id: string; role: Role; staffRoleId: string | null; status: UserStatus; verified: boolean; email: string; firstName: string; lastName: string }[]
      >`
        SELECT id, role::text AS role, "staffRoleId", status::text AS status, ("emailVerifiedAt" IS NOT NULL) AS verified, email, "firstName", "lastName"
        FROM "User"
        WHERE id = ${id}::uuid OR id = ${actor.id}::uuid OR role = 'ADMIN'
        ORDER BY id
        FOR UPDATE`;
      const me = rows.find((r) => r.id === actor.id);
      if (!me || me.role !== 'ADMIN' || me.status !== 'ACTIVE') throw forbidden();
      const t = rows.find((r) => r.id === id);
      if (!t) throw userNotFound();
      if (t.id === actor.id) throw new ApiException(403, 'SELF_ACTION', 'Kendi rolünüzü değiştiremezsiniz');
      // Yeni ekip rolü bu işlem bitene kadar kilitli: aynı anda silinirse kişi sahipsiz role geçmez
      const next =
        role === 'MODERATOR'
          ? ((
              await tx.$queryRaw<{ id: string; name: string }[]>`
                SELECT id, name FROM "StaffRole" WHERE ${staffRoleId ? Prisma.sql`id = ${staffRoleId}::uuid` : Prisma.sql`"builtIn"`} FOR SHARE`
            )[0] ?? null)
          : null;
      if (role === 'MODERATOR' && !next) throw new ApiException(404, 'STAFF_ROLE_NOT_FOUND', 'Bu rol silinmiş. Sayfayı yenileyin.');
      if (t.role === role && t.staffRoleId === (next?.id ?? null)) throw new ApiException(409, 'ROLE_UNCHANGED', 'Hesap zaten bu rolde');
      if (t.status !== 'ACTIVE') throw new ApiException(409, 'ROLE_TARGET_NOT_ACTIVE', 'Yalnız aktif hesabın rolü değiştirilebilir');
      if (role !== 'MEMBER' && !t.verified) {
        throw new ApiException(409, 'ROLE_NEEDS_VERIFIED', 'E-postasını doğrulamamış hesaba yetki verilemez');
      }
      const open = await tx.accountRequest.count({ where: { userId: id, status: 'OPEN' } });
      if (open > 0) throw new ApiException(409, 'ROLE_OPEN_REQUEST', 'Açık hesap talebi olan hesabın rolü değiştirilemez');
      if (t.role === 'ADMIN') {
        const others = rows.filter((r) => r.role === 'ADMIN' && r.status === 'ACTIVE' && r.id !== id).length;
        if (others === 0) throw new ApiException(409, 'LAST_ADMIN', 'Son aktif Sistem Yöneticisinin rolü değiştirilemez');
      }

      const old = t.staffRoleId ? await tx.staffRole.findUnique({ where: { id: t.staffRoleId }, select: { name: true } }) : null;
      await tx.user.update({ where: { id }, data: { role, staffRoleId: next?.id ?? null }, select: { id: true } });
      const ended = role === 'MODERATOR' ? [] : await endExtras(tx, id, actor.id, now);
      await tx.session.updateMany({ where: { userId: id }, data: { reauthUntil: null, twoFactorAt: null } });
      // Yarım kalan açık oturum da yeni açılmış gibi kısa yaşar
      if (isHalfSession(await readStage(tx, { id, role }, null))) {
        const expiresAt = halfSessionExpiry(now);
        await tx.session.updateMany({ where: { userId: id, expiresAt: { gt: expiresAt } }, data: { expiresAt } });
      }
      // Karar #110 · üyeyken başlatılmış e-posta değişikliği yetkili hesabı başka adrese taşımasın
      if (role !== 'MEMBER') await tx.emailChangeToken.deleteMany({ where: { userId: id, usedAt: null } });
      else await forgetTwoFactor(tx, id);
      await recordEvent(tx, id, 'ROLE_CHANGED', null);
      const metadata: UserAuditMetadata = {
        fromRole: t.role,
        toRole: role,
        ...(old && { fromStaffRole: old.name }),
        ...(next && { toStaffRole: next.name }),
        ...(ended.length > 0 && { endedPermissions: ended }),
        actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
        target: { name: `${t.firstName} ${t.lastName}`, email: t.email },
      };
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: ROLE_AUDIT_ACTION,
          targetType: AUDIT_TARGET,
          targetId: id,
          reason,
          metadata: metadata as unknown as Prisma.InputJsonObject,
          createdAt: now,
        },
      });
      return { target: t, from: old?.name ?? ROLE_LABELS[t.role], to: next?.name ?? ROLE_LABELS[role] };
    });
    const mail = accountMail.roleChanged(target.email, target.firstName, from, to, now);
    this.jobs.run(() => this.mailer.send(mail), 'Rol değişikliği e-postası gönderilemedi');
    return this.detail(actor, id);
  }

  /**
   * Karar #92 · askıyla birlikte: satıcının kargoya verilmemiş paketleri Sepotto tarafından iptal edilir (stok geri gelir, iki tarafa
   * bildirim, her paket işlem geçmişine). Askı gerekçesi alıcıya gösterilmez: pakette yalnız "Satıcı hesabı askıya alındı" yazar.
   */
  private async cancelOpenSales(tx: Prisma.TransactionClient, actor: AuthUser, sellerId: string): Promise<void> {
    const open = await tx.orderPackage.findMany({
      where: { sellerId, status: { in: ['PLACED', 'PREPARING'] } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    for (const { id } of open) {
      const p = await lockPackage(tx, id);
      if (!p || (p.status !== 'PLACED' && p.status !== 'PREPARING')) continue;
      if (isOrderParty(p, actor.id)) continue; // yönetici taraf olduğu siparişe dokunmaz
      const now = new Date();
      await transition(tx, p, {
        action: 'CANCEL',
        actor: 'PLATFORM',
        actorId: actor.id,
        at: now,
        data: { cancelledAt: now, cancelledBy: 'PLATFORM', cancelReason: 'SELLER_SUSPENDED', cancelNote: null },
        event: { reason: 'SELLER_SUSPENDED' },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'order.cancel',
          targetType: 'order',
          targetId: p.order.id,
          reason: 'Satıcı hesabı askıya alındı',
          metadata: { number: p.order.number, packageId: p.id, reason: 'SELLER_SUSPENDED' },
          createdAt: now,
        },
      });
    }
  }

  /**
   * Kararın kendisi, çağıranın işleminde. Şikâyet kararı (karar #89) "Hesabı askıya al"ı bununla yapar. Askıya alınan hesap hakkındaki
   * açık mesaj şikâyetleri "işlem yapıldı" olarak kapanır (hangi ekrandan askıya alınırsa alınsın).
   */
  async decideTx(tx: Prisma.TransactionClient, actor: AuthUser, id: string, action: UserAction, reason?: string): Promise<void> {
    const transition = USER_TRANSITIONS[action];
    const target = await tx.user.findUnique({
      where: { id },
      select: { id: true, email: true, firstName: true, lastName: true, role: true, status: true, frozenAt: true },
    });
    if (!target) throw userNotFound();

    const block = checkUserAction(action, target, actor);
    if (block === 'SELF') {
      throw new ApiException(403, 'SELF_ACTION', 'Kendi hesabınızda bu işlemi yapamazsınız');
    }
    if (block === 'STAFF') throw new ApiException(403, 'STAFF_ACCOUNT', 'Ekip üyesinin hesabına yalnız Sistem Yöneticisi işlem yapabilir');
    if (block === 'INVALID_STATE') throw stateConflict(target.status);
    if (block === 'PROTECTED') {
      throw new ApiException(
        403,
        'PROTECTED_ACCOUNT',
        'Sistem yöneticisi hesabı askıya alınamaz. Önce rolünün değiştirilmesi gerekir.',
      );
    }

    // Durum yalnız beklenen durumdaysa değişir (iyimser kilit). Bu arada başka bir yönetici
    // işlem yaptıysa count 0 olur → 409. O arada rolün değişmesi de yakalanır: yönetici askıya alınamaz, ekip üyesine yalnız yönetici
    // işlem yapar.
    const to = action === 'ACTIVATE' ? activatedStatus(target.frozenAt) : transition.to;
    const { count } = await tx.user.updateMany({
      where: { id, status: target.status, ...(actor.role !== 'ADMIN' ? { role: 'MEMBER' } : action === 'SUSPEND' ? { role: { not: 'ADMIN' } } : {}) },
      data: { status: to, statusReason: action === 'SUSPEND' || action === 'REJECT' ? (reason ?? null) : null },
    });
    if (count === 0) throw stateConflict();

    // Askı: bütün açık oturumlar silinir → kullanıcı bir sonraki isteğinde 401 alır (karar #23).
    // (SessionGuard ayrıca her istekte hesabın ACTIVE olduğunu kontrol eder; iki kat koruma.)
    const sessionsClosed =
      action === 'SUSPEND' ? (await tx.session.deleteMany({ where: { userId: id } })).count : undefined;

    const metadata: UserAuditMetadata = {
      fromStatus: target.status,
      toStatus: to,
      actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
      target: { name: `${target.firstName} ${target.lastName}`, email: target.email },
      ...(sessionsClosed !== undefined && { sessionsClosed }),
    };
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: USER_AUDIT_ACTIONS[action],
        targetType: AUDIT_TARGET,
        targetId: id,
        reason: reason ?? null,
        metadata: metadata as unknown as Prisma.InputJsonObject,
      },
    });

    if (action === 'SUSPEND') {
      await resolveOpenReports(
        tx,
        { targetType: 'CONVERSATION', reportedUserId: id },
        'ACTIONED',
        reason ?? AUTO_RESOLUTIONS.USER_SUSPENDED,
        actor.id,
      );
    }
  }
}

interface CareTarget {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: UserStatus;
}

/** Hesap satırını kilitler ve güvenlik işlemi yapılabilir mi diye bakar (kendi hesabı ve ekip üyesi korunur) */
async function lockForCare(tx: Prisma.TransactionClient, actor: AuthUser, id: string): Promise<CareTarget> {
  const [target] = await tx.$queryRaw<CareTarget[]>`
    SELECT id, email, "firstName", "lastName", role::text AS role, status::text AS status FROM "User" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!target) throw userNotFound();
  const block = accountCareBlock(target, actor);
  if (block === 'SELF') throw new ApiException(403, 'SELF_ACTION', 'Kendi hesabınızda bu işlemi yapamazsınız');
  if (block === 'STAFF') throw new ApiException(403, 'STAFF_ACCOUNT', 'Ekip üyesinin hesabına yalnız Sistem Yöneticisi işlem yapabilir');
  return target;
}

async function careLog(
  tx: Prisma.TransactionClient,
  actor: AuthUser,
  target: CareTarget,
  action: 'user.sessions-close' | 'user.password-link' | 'user.two-factor-reset',
  extra: Pick<UserAuditMetadata, 'sessionsClosed' | 'device'>,
  reason?: string,
): Promise<void> {
  const metadata: UserAuditMetadata = {
    ...extra,
    actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
    target: { name: `${target.firstName} ${target.lastName}`, email: target.email },
  };
  await tx.auditLog.create({
    data: { actorId: actor.id, action, targetType: AUDIT_TARGET, targetId: target.id, reason: reason ?? null, metadata: metadata as unknown as Prisma.InputJsonObject },
  });
}

/**
 * Arama: ad, soyad veya e-postada "içinde geçiyor", büyük/küçük harf duyarsız.
 * Birden çok kelime yazılırsa her kelime bir alanda geçmeli ("ayşe yılmaz" → ad Ayşe VE soyad Yılmaz).
 * Türkçe harfler veritabanının dil ayarına bırakılmaz (`caseVariants`): "İNCE" ↔ "ince", "ışık" ↔ "Işık".
 */
function searchWhere(q: string | undefined): Prisma.UserWhereInput {
  const terms = searchTerms(q);
  return {
    AND: terms.map((term) => ({
      OR: (['firstName', 'lastName', 'email'] as const).flatMap((field) =>
        caseVariants(term).map((v) => ({ [field]: { contains: v, mode: 'insensitive' as const } })),
      ),
    })),
  };
}

/** Veritabanı satırı → liste satırı (tarih metne, açık talep türü tek alana). */
function toListItem({
  accountRequests,
  createdAt,
  staffRole,
  ...u
}: Prisma.UserGetPayload<{ select: typeof LIST_FIELDS }>): AdminUserListItem {
  return {
    ...u,
    createdAt: createdAt.toISOString(),
    openRequest: accountRequests[0]?.type ?? null,
    openRequestAt: accountRequests[0]?.createdAt.toISOString() ?? null,
    staffRole: staffRole?.name ?? null,
  };
}

function toAuditEntry(log: {
  id: string;
  action: string;
  actorId: string;
  targetId: string;
  reason: string | null;
  metadata: Prisma.JsonValue;
  createdAt: Date;
}): UserAuditEntry {
  const m = (log.metadata ?? {}) as Partial<UserAuditMetadata>;
  return {
    id: log.id,
    action: log.action,
    actor: { id: log.actorId, name: m.actor?.name ?? '—', email: m.actor?.email ?? '' },
    target: { id: log.targetId, name: m.target?.name ?? '—', email: m.target?.email ?? '' },
    fromStatus: m.fromStatus ?? null,
    toStatus: m.toStatus ?? null,
    fromRole: m.fromRole ?? null,
    toRole: m.toRole ?? null,
    detail: log.action === ROLE_AUDIT_ACTION ? roleChangeText(m) : (sessionsText(log.action, m) ?? staffChange(log.action, m as Record<string, unknown>)),
    reason: log.reason,
    createdAt: log.createdAt.toISOString(),
  };
}

/** Rol ve yetki işlemleri kullanıcı geçmişinde yalnız Sistem Yöneticisine görünür (karar #104) */
const visibleActions = (viewer: AuthUser): Prisma.AuditLogWhereInput => (viewer.role === 'ADMIN' ? {} : { action: { notIn: STAFF_ACTIONS } });

/** Kişinin açık ek yetkilerini sona erdirir, bekleyen yetki isteğini kapatır; sona eren (süresi dolmamış) yetkileri döndürür */
async function endExtras(tx: Prisma.TransactionClient, userId: string, actorId: string, at: Date): Promise<Permission[]> {
  const open = await tx.userPermission.findMany({ where: { userId, endedAt: null }, select: { id: true, permission: true, expiresAt: true } });
  const active = open.filter((p) => !p.expiresAt || p.expiresAt > at);
  await tx.userPermission.updateMany({ where: { id: { in: active.map((p) => p.id) } }, data: { endedAt: at, endedById: actorId } });
  await tx.permissionRequest.updateMany({
    where: { userId, status: 'OPEN' },
    data: { status: 'REJECTED', decidedAt: at, decidedById: actorId, decisionReason: 'Rol değişti' },
  });
  return active.map((p) => p.permission).filter(isPermission);
}

function userNotFound() {
  return new ApiException(404, 'USER_NOT_FOUND', 'Kullanıcı bulunamadı');
}

/** Hesap bu arada başka bir işlemle değişti (veya bu durumda bu işlem yapılamaz). */
function stateConflict(current?: UserStatus) {
  const now = current ? ` Hesabın şu anki durumu: ${USER_STATUS_LABELS[current]}.` : '';
  return new ApiException(409, 'USER_STATE_CONFLICT', `Bu işlem artık yapılamıyor.${now} Sayfayı yenileyin.`);
}
