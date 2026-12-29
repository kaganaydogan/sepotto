import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ACCOUNT_DELETION_DAYS,
  ACCOUNT_EVENT_KEEP_DAYS,
  ACCOUNT_EVENTS_PAGE_SIZE,
  DATA_EXPORT_COOLDOWN_MINUTES,
  EMAIL_CHANGE_TTL_HOURS,
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_TOPICS,
  TOPIC_OF,
  resolveNotificationSettings,
  type AccountEventsPage,
  type AccountOverview,
  type AccountSecurity,
  type AccountSession,
  type ChangeEmailInput,
  type ChangeNameInput,
  type ChangePasswordInput,
  type DeleteAccountInput,
  type FreezeAccountInput,
  type NotificationSettings,
  type NotificationTopic,
  type NotificationType,
  type OngoingWork,
  type UpdateNotificationSettingsInput,
  REAUTH_MINUTES,
  isStaff,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { BackgroundJobs, errorText, trackWork } from '../common/background-jobs.js';
import { Mailer } from '../mail/mailer.js';
import type { AuthUser } from '../auth/decorators.js';
import { LoginAttempts, attemptKey, loginLocked } from '../auth/login-attempts.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { hashToken, newToken } from '../auth/session.js';
import { TwoFactorService } from '../auth/two-factor/two-factor.service.js';
import { photoUrl } from '../listings/listings.service.js';
import { ratingSummary } from '../reviews/review-view.js';
import { accountMail, webUrl } from './account-mail.js';
import { deviceLabel, forgetDevices, recordEvent } from './device.js';
import { openPackagesOf } from '../orders/open-packages.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Aynı yeni adrese en çok bu sıklıkta e-posta (vazgeçip yeniden istemek de süreyi sıfırlamaz) */
const EMAIL_RESEND_COOLDOWN_MS = MINUTE;
/** Tanınan cihaz bu kadar gün görülmezse unutulur */
const KNOWN_DEVICE_KEEP_DAYS = 365;

/** Hesabı dondurmayı ve silmeyi engelleyen paket durumları: sipariş ya da iade sürüyor */

type Tx = Prisma.TransactionClient;

const wrongPassword = (field: string) =>
  new ApiException(400, 'WRONG_PASSWORD', 'Şifre yanlış', { [field]: ['Şifre yanlış'] });
const staffAccount = () =>
  new ApiException(403, 'STAFF_ACCOUNT', 'Yetkili hesaplar dondurulamaz ve silinemez. Önce rolünüzün değiştirilmesi gerekir.');
const openOrders = () =>
  new ApiException(409, 'OPEN_ORDERS', 'Süren siparişleriniz, iadeleriniz ve satışlarınızın iade süresi bitmeden bu işlem yapılamaz.');
const stateChanged = () => new ApiException(409, 'ACCOUNT_STATE_CHANGED', 'Hesabınızın durumu değişti. Sayfayı yenileyin.');

/**
 * Karar #91 · Hesabım: giriş ve güvenlik, hareketler, bildirim tercihleri, dondurma ve silme talebi, verilerim, özet. Kimlik her zaman
 * oturumdan gelir. Kişinin kendi kaydıdır, yönetim işlemi değildir: işlem geçmişine (AuditLog) değil hesap hareketlerine yazılır.
 */
@Injectable()
export class AccountService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Account');
  private readonly jobs = new BackgroundJobs(this.logger);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: LoginAttempts,
    private readonly mailer: Mailer,
    private readonly twoFactor: TwoFactorService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      trackWork(this.cleanUp()).catch((e: unknown) => this.logger.error(`Hesap hareketi temizliği başarısız: ${errorText(e)}`));
    }, 6 * HOUR);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Arka plandaki e-postaların bitmesini bekler (testler için) */
  whenIdle(): Promise<void> {
    return this.jobs.whenIdle();
  }

  /** Eski hareketler, süresi geçmiş e-posta bağlantıları ve uzun süredir görülmeyen cihazlar; testler `now` verir */
  async cleanUp(now = new Date()): Promise<void> {
    await this.prisma.accountEvent.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - ACCOUNT_EVENT_KEEP_DAYS * DAY) } } });
    await this.prisma.emailChangeToken.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - DAY) } } });
    await this.prisma.knownDevice.deleteMany({ where: { lastSeenAt: { lt: new Date(now.getTime() - KNOWN_DEVICE_KEEP_DAYS * DAY) } } });
  }

  // ───────────────────────── Giriş ve güvenlik ─────────────────────────

  async security(user: AuthUser): Promise<AccountSecurity> {
    const [u, pending, twoFactor] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { email: true, emailVerifiedAt: true, passwordChangedAt: true } }),
      this.pendingEmailChange(user.id),
      isStaff(user.role) ? this.twoFactor.info(user.id) : null,
    ]);
    return {
      email: u.email,
      emailVerified: u.emailVerifiedAt !== null,
      passwordChangedAt: u.passwordChangedAt?.toISOString() ?? null,
      pendingEmail: pending ? { email: pending.newEmail, expiresAt: pending.expiresAt.toISOString() } : null,
      twoFactor,
    };
  }

  /**
   * Şifre değiştir. Mevcut şifre giriş kilidiyle aynı sayaçla denetlenir (5 yanlış → 15 dakika). Yeni özet işlemden önce hesaplanır;
   * işlemde özet hâlâ aynıysa yazılır (aynı anda iki değişiklikte ikincisi 409), bu oturum dışındaki oturumlar, şifre yenileme
   * ve bekleyen e-posta değişikliği bağlantıları silinir.
   */
  async changePassword(user: AuthUser, input: ChangePasswordInput, userAgent: string | undefined, deviceToken: string | null): Promise<void> {
    const current = await this.checkPassword(user, input.currentPassword, 'currentPassword');
    const passwordHash = await hashPassword(input.newPassword);
    const device = deviceLabel(userAgent);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: user.id, status: 'ACTIVE', passwordHash: current },
        data: { passwordHash, passwordChangedAt: new Date() },
      });
      if (count === 0) throw stateChanged();
      const sessions = await tx.session.deleteMany({ where: { userId: user.id, id: { not: user.sessionId } } });
      await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
      // Şifreyi bilen başka birinin başlattığı e-posta değişikliği de düşer (bağlantı oturumsuz açılır, hesabı alabilirdi)
      await tx.emailChangeToken.deleteMany({ where: { userId: user.id, usedAt: null } });
      await forgetDevices(tx, user.id, deviceToken);
      await recordEvent(tx, user.id, 'PASSWORD_CHANGED', device, sessions.count);
    });
    const mail = accountMail.passwordChanged(user.email, user.firstName, new Date(), device);
    this.jobs.run(() => this.mailer.send(mail), 'Şifre değişikliği e-postası gönderilemedi');
  }

  /**
   * E-posta değiştir: şifre denetlenir, yeni adrese bağlantı gider. Yeni adres başka hesapta kayıtlıysa kayıt yine açılır ama
   * bağlantı yerine "bu adresle hesap var" e-postası gider: istekte bulunan ekranda fark görmez (hesabın varlığı ele verilmez).
   * Yalnız son istek geçerlidir.
   */
  async requestEmailChange(user: AuthUser, input: ChangeEmailInput): Promise<void> {
    const passwordHash = await this.checkPassword(user, input.password, 'password');
    if (input.newEmail === user.email) {
      throw new ApiException(400, 'SAME_EMAIL', 'Bu zaten e-postanız', { newEmail: ['Bu zaten e-postanız'] });
    }
    await this.issueEmailChange(user, input.newEmail, { passwordHash });
  }

  /** Bağlantıyı yeniden gönder (dakikada bir) */
  async resendEmailChange(user: AuthUser): Promise<void> {
    const pending = await this.pendingEmailChange(user.id);
    if (!pending) throw noPendingEmail();
    await this.issueEmailChange(user, pending.newEmail, { resend: true });
  }

  async cancelEmailChange(user: AuthUser): Promise<void> {
    await expireEmailChanges(this.prisma, user.id, new Date());
  }

  /**
   * Bağlantı açıldı (oturumsuz da olur: bağlantı yeni posta kutusuna erişimi kanıtlar, istek şifreyle yapılmıştı). Tek işlemde: bağlantı
   * tüketilir, e-posta değişir (benzersizlik veritabanında), isteği yapan oturum dışındakiler ve bekleyen şifre yenileme / doğrulama
   * bağlantıları silinir. Eski adrese haber gider.
   */
  async confirmEmailChange(token: string): Promise<{ email: string }> {
    const link = await this.prisma.emailChangeToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, userId: true, newEmail: true, sessionId: true, expiresAt: true, usedAt: true },
    });
    if (!link) throw emailLinkInvalid();
    if (link.usedAt) throw new ApiException(400, 'EMAIL_LINK_USED', 'Bu bağlantı daha önce kullanıldı.');
    if (link.expiresAt <= new Date()) throw new ApiException(400, 'EMAIL_LINK_EXPIRED', 'Bu bağlantının süresi doldu. Yeni bağlantı isteyin.');

    const now = new Date();
    let old: { email: string; firstName: string };
    try {
      old = await this.prisma.$transaction(async (tx) => {
        // Önce hesap satırı, sonra bağlantı (hesap işlemlerinin ortak kilit sırası, karar #96)
        const [u] = await tx.$queryRaw<{ email: string; firstName: string; status: string }[]>`
          SELECT email, "firstName", status::text AS status FROM "User" WHERE id = ${link.userId}::uuid FOR UPDATE`;
        if (!u || u.status !== 'ACTIVE') throw emailLinkInvalid();
        const consumed = await tx.emailChangeToken.updateMany({
          where: { id: link.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (consumed.count === 0) throw emailLinkInvalid();
        await tx.user.update({ where: { id: link.userId }, data: { email: link.newEmail, emailVerifiedAt: now }, select: { id: true } });
        await tx.session.deleteMany({ where: { userId: link.userId, ...(link.sessionId ? { id: { not: link.sessionId } } : {}) } });
        await tx.passwordResetToken.deleteMany({ where: { userId: link.userId } });
        await tx.emailVerificationToken.deleteMany({ where: { userId: link.userId } });
        await tx.emailChangeToken.deleteMany({ where: { userId: link.userId, usedAt: null } });
        await recordEvent(tx, link.userId, 'EMAIL_CHANGED', null);
        return { email: u.email, firstName: u.firstName };
      });
    } catch (e) {
      // Bu arada yeni adresle başka biri kayıt oldu: benzersizlik kuralı yakalar
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ApiException(409, 'EMAIL_TAKEN', 'Bu e-posta adresi artık kullanılamıyor. Başka bir adres deneyin.');
      }
      throw e;
    }
    const mail = accountMail.emailChanged(old.email, old.firstName, link.newEmail, now);
    this.jobs.run(() => this.mailer.send(mail), 'E-posta değişikliği bildirimi gönderilemedi');
    return { email: link.newEmail };
  }

  async sessions(user: AuthUser): Promise<AccountSession[]> {
    const rows = await this.prisma.session.findMany({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
      select: { id: true, userAgent: true, lastSeenAt: true, createdAt: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    const current = rows.find((r) => r.id === user.sessionId);
    const ordered = current ? [current, ...rows.filter((r) => r !== current)] : rows;
    return ordered.map((r) => ({
      id: r.id,
      device: deviceLabel(r.userAgent),
      current: r.id === user.sessionId,
      lastSeenAt: r.lastSeenAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /** Başka bir cihazdan çıkış. Bu oturum buradan kapatılmaz (Çıkış Yap kullanılır); başkasının oturumu yokmuş gibi 404. */
  async closeSession(user: AuthUser, id: string, userAgent: string | undefined): Promise<void> {
    if (id === user.sessionId) throw new ApiException(400, 'CURRENT_SESSION', 'Bu cihazdan çıkmak için Çıkış Yap’ı kullanın.');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.deleteMany({ where: { id, userId: user.id } });
      if (count === 0) throw new ApiException(404, 'SESSION_NOT_FOUND', 'Bu oturum zaten kapalı.');
      await recordEvent(tx, user.id, 'SESSION_CLOSED', deviceLabel(userAgent), 1);
    });
  }

  async closeOtherSessions(user: AuthUser, userAgent: string | undefined): Promise<{ closed: number }> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.deleteMany({ where: { userId: user.id, id: { not: user.sessionId } } });
      if (count > 0) await recordEvent(tx, user.id, 'OTHER_SESSIONS_CLOSED', deviceLabel(userAgent), count);
      return { closed: count };
    });
  }

  async events(user: AuthUser, before?: string): Promise<AccountEventsPage> {
    const rows = await this.prisma.accountEvent.findMany({
      where: { userId: user.id, ...(before ? { id: { lt: before } } : {}) },
      orderBy: { id: 'desc' },
      take: ACCOUNT_EVENTS_PAGE_SIZE + 1,
      select: { id: true, type: true, device: true, count: true, createdAt: true },
    });
    return {
      items: rows.slice(0, ACCOUNT_EVENTS_PAGE_SIZE).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      hasMore: rows.length > ACCOUNT_EVENTS_PAGE_SIZE,
    };
  }

  /** Ad soyad: yalnız iki sütun yazılır; satıcı sayfasında ve değerlendirmelerde "Ayşe Y." biçimiyle görünür */
  async changeName(user: AuthUser, input: ChangeNameInput, userAgent: string | undefined): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.user.updateMany({
        where: { id: user.id, status: 'ACTIVE' },
        data: { firstName: input.firstName, lastName: input.lastName },
      });
      if (count === 0) throw stateChanged();
      await recordEvent(tx, user.id, 'NAME_CHANGED', deviceLabel(userAgent));
    });
  }

  // ───────────────────────── Bildirim tercihleri ─────────────────────────

  async notificationSettings(userId: string): Promise<NotificationSettings> {
    const rows = await this.prisma.notificationSetting.findMany({ where: { userId }, select: { topic: true, inApp: true, email: true } });
    return resolveNotificationSettings(rows);
  }

  /** Yalnız gelen konular yazılır; varsayılanla aynı olan satır silinir (tablo yalnız farkları tutar) */
  async updateNotificationSettings(userId: string, input: UpdateNotificationSettingsInput): Promise<NotificationSettings> {
    const current = await this.notificationSettings(userId);
    await this.prisma.$transaction(async (tx) => {
      for (const topic of NOTIFICATION_TOPICS as readonly NotificationTopic[]) {
        const patch = input[topic];
        if (!patch) continue;
        const next = { inApp: patch.inApp ?? current[topic].inApp, email: patch.email ?? current[topic].email };
        const d = NOTIFICATION_DEFAULTS[topic];
        if (next.inApp === d.inApp && next.email === d.email) {
          await tx.notificationSetting.deleteMany({ where: { userId, topic } });
        } else {
          await tx.notificationSetting.upsert({
            where: { userId_topic: { userId, topic } },
            create: { userId, topic, ...next },
            update: next,
          });
        }
        // E-postası kapatılan konunun sırada bekleyen e-postaları da gitmez (karar #96)
        if (!next.email) {
          const types = (Object.keys(TOPIC_OF) as NotificationType[]).filter((t) => TOPIC_OF[t] === topic);
          await tx.notification.updateMany({ where: { userId, type: { in: types }, emailPending: true, emailedAt: null }, data: { emailPending: false } });
        }
      }
    });
    return this.notificationSettings(userId);
  }

  // ───────────────────────── Dondurma ve silme ─────────────────────────

  /** Dondurmayı / silmeyi engelleyen süren siparişler ve iadeler (pencere bağlantılarıyla gösterir) */
  async blockers(user: AuthUser) {
    const rows = await this.prisma.orderPackage.findMany({
      where: openPackagesOf(user.id),
      select: {
        id: true,
        status: true,
        sellerId: true,
        order: { select: { number: true, buyerId: true } },
        items: { select: { title: true }, take: 1, orderBy: { id: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return rows.map((r) => ({
      side: r.sellerId === user.id ? ('SELLER' as const) : ('BUYER' as const),
      orderNumber: r.order.number,
      packageId: r.id,
      title: r.items[0]?.title ?? '',
      status: r.status,
    }));
  }

  /**
   * Hesabı dondur: şifre denetlenir; yetkili hesap ve süren sipariş varken olmaz. İşlemde hesap satırı kilitlenir, durum Donduruldu olur,
   * bütün oturumlar ve bekleyen e-posta değişikliği silinir. İlanlar, satıcı sayfası, mesajlaşma "sahibi etkin" kuralıyla kendiliğinden kapanır.
   */
  async freeze(user: AuthUser, input: FreezeAccountInput, userAgent: string | undefined): Promise<void> {
    await this.checkPassword(user, input.password, 'password');
    await this.closeAccount(user, userAgent, false);
    const mail = accountMail.frozen(user.email, user.firstName);
    this.jobs.run(() => this.mailer.send(mail), 'Dondurma e-postası gönderilemedi');
  }

  /** Silme talebi: dondurmayla aynı ön koşullar; ayrıca açık bir silme talebi açılır (en çok bir tane, kısmi tekil indeks) */
  async requestDeletion(user: AuthUser, input: DeleteAccountInput, userAgent: string | undefined): Promise<void> {
    await this.checkPassword(user, input.password, 'password');
    const at = await this.closeAccount(user, userAgent, true);
    const mail = accountMail.deletionRequested(user.email, user.firstName, at, new Date(at.getTime() + ACCOUNT_DELETION_DAYS * DAY));
    this.jobs.run(() => this.mailer.send(mail), 'Silme talebi e-postası gönderilemedi');
  }

  private async closeAccount(user: AuthUser, userAgent: string | undefined, deletion: boolean): Promise<Date> {
    if (user.role !== 'MEMBER') throw staffAccount();
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const [u] = await tx.$queryRaw<{ status: string; role: string }[]>`
        SELECT status::text AS status, role::text AS role FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      if (!u || u.status !== 'ACTIVE') throw stateChanged();
      if (u.role !== 'MEMBER') throw staffAccount();
      if ((await tx.orderPackage.count({ where: openPackagesOf(user.id) })) > 0) throw openOrders();
      await tx.user.update({ where: { id: user.id }, data: { status: 'FROZEN', frozenAt: now }, select: { id: true } });
      if (deletion) await tx.accountRequest.create({ data: { userId: user.id, type: 'DELETE', createdAt: now }, select: { id: true } });
      await tx.session.deleteMany({ where: { userId: user.id } });
      await tx.emailChangeToken.deleteMany({ where: { userId: user.id } });
      await recordEvent(tx, user.id, deletion ? 'DELETION_REQUESTED' : 'ACCOUNT_FROZEN', deviceLabel(userAgent));
    });
    return now;
  }

  // ───────────────────────── Verilerim ─────────────────────────

  /**
   * KVKK md. 11 · kişinin kendi verisinin bir örneği (JSON). Saatte bir; indirme hesap hareketlerine yazılır. Başka kişilerin kişisel
   * verisi konmaz: karşı tarafın adı yalnız kısa biçimiyle, mesajlardan yalnız kişinin kendi yazdıkları (hepsi). Hak, hesap
   * satırı kilitliyken baştan yazılır: aynı anda gelen iki istekten yalnız biri indirir; hazırlanamazsa hak geri verilir (karar #96).
   */
  async exportData(user: AuthUser, userAgent: string | undefined): Promise<Record<string, unknown>> {
    const claim = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      await assertExportAllowed(tx, user.id);
      return tx.accountEvent.create({
        data: { userId: user.id, type: 'DATA_EXPORTED', device: deviceLabel(userAgent).slice(0, 60) },
        select: { id: true },
      });
    });
    try {
      return await this.collectData(user.id);
    } catch (e) {
      await this.prisma.accountEvent.deleteMany({ where: { id: claim.id } });
      throw e;
    }
  }
  private async collectData(id: string): Promise<Record<string, unknown>> {
    const [profile, addresses, listings, orders, sales, reviews, questions, messages, favorites, settings, events] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id },
        select: { firstName: true, lastName: true, email: true, phone: true, showPhone: true, role: true, createdAt: true, emailVerifiedAt: true, termsVersion: true, termsAcceptedAt: true },
      }),
      this.prisma.address.findMany({ where: { userId: id }, select: { title: true, fullName: true, phone: true, city: true, district: true, neighborhood: true, line: true, isDefault: true, createdAt: true } }),
      this.prisma.listing.findMany({
        where: { ownerId: id },
        select: { number: true, title: true, description: true, price: true, condition: true, brand: true, city: true, stock: true, status: true, createdAt: true, publishedAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.order.findMany({
        where: { buyerId: id },
        select: {
          number: true, total: true, installments: true, cardBrand: true, cardLast4: true, shippingAddress: true, billingAddress: true, legalVersion: true, createdAt: true,
          packages: { select: { status: true, items: { select: { title: true, unitPrice: true, quantity: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.orderPackage.findMany({
        where: { sellerId: id },
        select: { status: true, itemsTotal: true, createdAt: true, order: { select: { number: true } }, items: { select: { title: true, unitPrice: true, quantity: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.review.findMany({ where: { authorId: id }, select: { itemTitle: true, rating: true, comment: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.listingQuestion.findMany({ where: { askerId: id }, select: { text: true, status: true, answer: true, createdAt: true, listing: { select: { number: true, title: true } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.message.findMany({ where: { senderId: id }, select: { body: true, createdAt: true, conversation: { select: { listing: { select: { number: true, title: true } } } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.favorite.findMany({ where: { userId: id }, select: { createdAt: true, listing: { select: { number: true, title: true } } } }),
      this.notificationSettings(id),
      this.prisma.accountEvent.findMany({ where: { userId: id }, select: { type: true, device: true, createdAt: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      profile,
      addresses,
      listings,
      orders,
      sales,
      reviews,
      questions: questions.map((q) => ({ ...q, listing: q.listing ? { number: q.listing.number, title: q.listing.title } : null })),
      messagesSent: messages.map((m) => ({ body: m.body, createdAt: m.createdAt, listing: m.conversation.listing })),
      favorites: favorites.map((f) => ({ addedAt: f.createdAt, listing: f.listing })),
      notificationSettings: settings,
      accountEvents: events,
    };
  }

  // ───────────────────────── Hesabım özeti ─────────────────────────

  async overview(user: AuthUser): Promise<AccountOverview> {
    const id = user.id;
    const [u, ordersInProgress, publishedListings, salesAwaiting, addresses, defaultAddress, blocked, questionsWaiting, pendingReviews, sessions, settings, rating, lastLogin, ongoingSales, ongoingOrders] =
      await Promise.all([
        this.prisma.user.findUniqueOrThrow({
          where: { id },
          select: { firstName: true, lastName: true, email: true, role: true, createdAt: true, emailVerifiedAt: true, sellerHandle: true, phone: true, passwordChangedAt: true },
        }),
        this.prisma.orderPackage.count({ where: { order: { buyerId: id }, status: { in: ['PLACED', 'PREPARING', 'SHIPPED'] } } }),
        this.prisma.listing.count({ where: { ownerId: id, status: 'PUBLISHED' } }),
        this.prisma.orderPackage.count({ where: { sellerId: id, status: { in: ['PLACED', 'PREPARING', 'RETURN_REQUESTED'] } } }),
        this.prisma.address.count({ where: { userId: id } }),
        this.prisma.address.findFirst({ where: { userId: id, isDefault: true }, select: { title: true } }),
        this.prisma.block.count({ where: { blockerId: id } }),
        this.prisma.listingQuestion.count({ where: { askerId: id, status: 'PENDING' } }),
        this.prisma.orderItem.count({ where: { review: null, package: { deliveredAt: { not: null }, order: { buyerId: id } } } }),
        this.prisma.session.count({ where: { userId: id, expiresAt: { gt: new Date() } } }),
        this.notificationSettings(id),
        ratingSummary(this.prisma, { sellerId: id }),
        this.prisma.accountEvent.findFirst({
          where: { userId: id, type: { in: ['LOGIN', 'NEW_DEVICE_LOGIN', 'ACCOUNT_REOPENED'] } },
          orderBy: { id: 'desc' },
          select: { createdAt: true, device: true },
        }),
        this.prisma.orderPackage.findMany({
          where: { sellerId: id, status: { in: ['PLACED', 'PREPARING', 'RETURN_REQUESTED'] } },
          orderBy: { shipBy: 'asc' },
          take: 3,
          select: ONGOING_SELECT,
        }),
        this.prisma.orderPackage.findMany({
          where: { order: { buyerId: id }, status: { in: ['PLACED', 'PREPARING', 'SHIPPED', 'RETURN_REQUESTED'] } },
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: ONGOING_SELECT,
        }),
      ]);
    const ongoing: OngoingWork[] = [
      ...ongoingSales.map((p) => toOngoing(p, 'SELLER')),
      ...ongoingOrders.map((p) => toOngoing(p, 'BUYER')),
    ].slice(0, 3);
    return {
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      role: u.role,
      memberSince: u.createdAt.toISOString(),
      emailVerified: u.emailVerifiedAt !== null,
      sellerHandle: u.sellerHandle,
      phone: u.phone,
      counts: {
        ordersInProgress,
        publishedListings,
        salesAwaiting,
        addresses,
        blocked,
        questionsWaiting,
        pendingReviews,
        sessions,
        emailTopicsOn: Object.values(settings).filter((s) => s.email).length,
      },
      defaultAddressTitle: defaultAddress?.title ?? null,
      sellerRating: rating,
      passwordChangedAt: u.passwordChangedAt?.toISOString() ?? null,
      lastLogin: lastLogin ? { at: lastLogin.createdAt.toISOString(), device: lastLogin.device } : null,
      ongoing,
    };
  }

  // ───────────────────────── Yardımcılar ─────────────────────────

  /**
   * Mevcut şifre: giriş kilidi açık mı, şifre doğru mu. Yanlış şifre giriş sayacına yazılır (aynı hesabın şifresi bu yoldan da
   * tahmin edilemesin). Doğruysa özet döner (işlemde "hâlâ aynı mı" diye denetlenir).
   */
  /**
   * Karar #93 · hassas işlem için şifre doğrulaması: şifre denetlenir (yanlış denemeler bu oturumun sayacına, kilitlenir), yalnız bu
   * oturuma `REAUTH_MINUTES` dakikalık süre yazılır.
   */
  async confirmPassword(user: AuthUser, password: string): Promise<{ until: string }> {
    await this.checkPassword(user, password, 'password');
    const until = new Date(Date.now() + REAUTH_MINUTES * 60_000);
    await this.prisma.session.updateMany({ where: { id: user.sessionId, userId: user.id }, data: { reauthUntil: until } });
    return { until: until.toISOString() };
  }

  private async checkPassword(user: AuthUser, plain: string, field: string): Promise<string> {
    const attempt = attemptKey(user.email, `session:${user.sessionId}`);
    const lockedMs = this.attempts.lockedFor(attempt);
    if (lockedMs > 0) throw loginLocked(lockedMs);
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { passwordHash: true } });
    if (!(await verifyPassword(u.passwordHash, plain))) {
      this.attempts.recordFailure(attempt);
      throw wrongPassword(field);
    }
    this.attempts.reset(attempt);
    return u.passwordHash;
  }

  private pendingEmailChange(userId: string) {
    return this.prisma.emailChangeToken.findFirst({
      where: { userId, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { newEmail: true, expiresAt: true, createdAt: true },
    });
  }

  /**
   * Bağlantıyı yazar ve gönderir. Hesap satırı kilitliyken aynı adrese son bir dakikada gönderilmiş mi bakılır: başkasının posta kutusu
   * art arda isteklerle doldurulamaz. Eski bağlantılar silinmez, süresi bitirilir (süre denetimi onlara bakar); temizlik sonra siler.
   * İsteğin dayandığı bilgi kilit altında yeniden denetlenir (karar #96): arada şifre değiştiyse, oturum kapandıysa ya da bekleyen
   * değişiklikten vazgeçildiyse yeni bağlantı çıkmaz.
   */
  private async issueEmailChange(user: AuthUser, newEmail: string, basis: { passwordHash: string } | { resend: true }): Promise<void> {
    const token = newToken();
    const taken = (await this.prisma.user.count({ where: { email: newEmail } })) > 0;
    await this.prisma.$transaction(async (tx) => {
      const [u] = await tx.$queryRaw<{ status: string; role: string; passwordHash: string }[]>`
        SELECT status::text AS status, role::text AS role, "passwordHash" FROM "User" WHERE id = ${user.id}::uuid FOR UPDATE`;
      if (u?.status !== 'ACTIVE' || (await tx.session.count({ where: { id: user.sessionId, userId: user.id } })) === 0) throw stateChanged();
      // Bu arada yetki verildiyse (karar #110) üyeyken yapılan istek yetkili hesabı başka adrese taşımaz
      if (u.role !== user.role) throw stateChanged();
      if ('passwordHash' in basis && u.passwordHash !== basis.passwordHash) throw stateChanged();
      const now = new Date();
      if ('resend' in basis && (await tx.emailChangeToken.count({ where: { userId: user.id, newEmail, usedAt: null, expiresAt: { gt: now } } })) === 0) {
        throw noPendingEmail();
      }
      const recent = await tx.emailChangeToken.count({
        where: { userId: user.id, newEmail, createdAt: { gt: new Date(now.getTime() - EMAIL_RESEND_COOLDOWN_MS) } },
      });
      if (recent > 0) throw new ApiException(429, 'TOO_SOON', 'Bağlantı az önce gönderildi. Bir dakika sonra tekrar deneyin.');
      await expireEmailChanges(tx, user.id, now);
      await tx.emailChangeToken.create({
        data: {
          userId: user.id,
          newEmail,
          // Adres başkasınınsa bağlantı gönderilmez; kayıt yine açılır ki ekran aynı görünsün (özeti bilinmeyen rastgele değer)
          tokenHash: hashToken(taken ? newToken() : token),
          sessionId: user.sessionId,
          expiresAt: new Date(Date.now() + EMAIL_CHANGE_TTL_HOURS * HOUR),
        },
        select: { id: true },
      });
    });
    const mail = taken
      ? accountMail.emailAlreadyUsed(newEmail)
      : accountMail.confirmNewEmail(newEmail, user.firstName, webUrl(`/eposta-degistir#${token}`), EMAIL_CHANGE_TTL_HOURS);
    this.jobs.run(() => this.mailer.send(mail), 'E-posta değişikliği bağlantısı gönderilemedi');
  }
}

/** Kullanılmamış bağlantılar geçersiz olur; satır, gönderim sıklığı denetimi için bir gün daha durur */
function expireEmailChanges(db: Pick<Tx, 'emailChangeToken'>, userId: string, now: Date) {
  return db.emailChangeToken.updateMany({ where: { userId, usedAt: null, expiresAt: { gt: now } }, data: { expiresAt: now } });
}

const noPendingEmail = () => new ApiException(404, 'NO_PENDING_EMAIL', 'Bekleyen bir e-posta değişikliği yok');
const emailLinkInvalid = () => new ApiException(400, 'EMAIL_LINK_INVALID', 'Bu bağlantı geçerli değil. Yalnız en son istediğiniz bağlantı geçerlidir.');


const ONGOING_SELECT = {
  id: true,
  status: true,
  shipBy: true,
  shippedAt: true,
  carrier: true,
  trackingNo: true,
  order: { select: { number: true } },
  items: { select: { title: true, coverPhotoId: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.OrderPackageSelect;

function toOngoing(p: Prisma.OrderPackageGetPayload<{ select: typeof ONGOING_SELECT }>, side: 'BUYER' | 'SELLER'): OngoingWork {
  const first = p.items[0];
  return {
    side,
    packageId: p.id,
    orderNumber: p.order.number,
    title: first?.title ?? '',
    moreItems: Math.max(0, p.items.length - 1),
    thumbUrl: first?.coverPhotoId ? photoUrl(first.coverPhotoId, 'sm') : null,
    status: p.status as OngoingWork['status'],
    shipBy: p.shipBy.toISOString().slice(0, 10),
    shippedAt: p.shippedAt?.toISOString() ?? null,
    carrier: p.carrier,
    trackingNo: p.trackingNo,
  };
}

/** Verilerim saatte bir: son indirme yakınsa 429 */
async function assertExportAllowed(tx: Tx, userId: string): Promise<void> {
  const last = await tx.accountEvent.findFirst({
    where: { userId, type: 'DATA_EXPORTED', createdAt: { gt: new Date(Date.now() - DATA_EXPORT_COOLDOWN_MINUTES * MINUTE) } },
    select: { createdAt: true },
  });
  if (last) {
    const minutes = Math.max(1, Math.ceil((last.createdAt.getTime() + DATA_EXPORT_COOLDOWN_MINUTES * MINUTE - Date.now()) / MINUTE));
    throw new ApiException(429, 'EXPORT_TOO_SOON', `Verilerinizi az önce indirdiniz. ${minutes} dakika sonra yeniden indirebilirsiniz.`);
  }
}
