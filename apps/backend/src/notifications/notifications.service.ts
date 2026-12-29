import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_KEEP_DAYS,
  NOTIFICATIONS_PAGE_SIZE,
  notificationTabOf,
  notificationTitle,
  notificationTypesIn,
  type ListingStatus,
  type NotificationItem,
  type NotificationOpenResult,
  type NotificationsPage,
  type NotificationsQuery,
  type NotificationType,
  type UnreadNotifications,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { errorText, trackWork } from '../common/background-jobs.js';
import type { AuthUser } from '../auth/decorators.js';
import { PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from '../listings/listing-visibility.js';
import { PUBLIC_REVIEW_WHERE } from '../reviews/review-view.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Bir temizlikte en çok bu kadar satır (kalanlar bir sonrakinde) */
const CLEAN_BATCH = 5_000;

const notFound = () => new ApiException(404, 'NOTIFICATION_NOT_FOUND', 'Bildirim bulunamadı');

/** İlanlarım sekmesi (adresteki `durum`) */
const MY_LISTINGS_TAB: Partial<Record<ListingStatus, string>> = {
  PUBLISHED: 'yayinda',
  PENDING_REVIEW: 'onay-bekleyen',
  DRAFT: 'taslak',
  REJECTED: 'reddedilen',
  INACTIVE: 'pasif',
  COMPLETED: 'tamamlanan',
  REMOVED: 'kaldirilan',
};

const go = (href: string): NotificationOpenResult => ({ href, notice: null });
const gone = (notice: string): NotificationOpenResult => ({ href: null, notice });
const LISTING_GONE = gone('Bu ilan artık yayında değil.');

/** Paketin satıcı tarafındaki bildirimleri (ötekiler alıcının) */
const SELLER_PACKAGE_TYPES = new Set<NotificationType>([
  'ORDER_RECEIVED',
  'ORDER_CANCELLED_BY_BUYER',
  'RETURN_REQUESTED',
  'SALE_CANCELLED_BY_SEPOTTO',
  'DISPUTE_OPENED',
  'SALE_DISPUTE_DECIDED',
  'SALE_CANCEL_WARNING',
  'RETURN_WITHDRAWN',
  'RETURN_SENT_BACK',
  'SALE_RETURN_APPROVED',
  'SALE_RETURN_REFUNDED',
  'PACKAGE_MISSING',
  'PACKAGE_ARRIVED',
]);

/**
 * Karar #90 · Bildirimlerim. Kimlik her zaman oturumdan gelir; başkasının bildirimi yokmuş gibi 404. Bildirimi yazan işlemler
 * `notify.ts`'i kendi işlemlerinde çağırır. Okunmuş bildirimler `NOTIFICATION_KEEP_DAYS` gün sonra silinir (sunucu içinde altı
 * saatte bir; kuyruk yok).
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Notifications');
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      trackWork(this.cleanUp()).catch((e: unknown) => this.logger.error(`Eski bildirim temizliği başarısız: ${errorText(e)}`));
    }, 6 * HOUR);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Okunalı `NOTIFICATION_KEEP_DAYS` günü geçmiş bildirimleri siler; testler `now` verir */
  async cleanUp(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - NOTIFICATION_KEEP_DAYS * DAY);
    return this.prisma.$executeRaw`DELETE FROM "Notification" WHERE "id" IN (
      SELECT "id" FROM "Notification" WHERE "readAt" < ${before} OR ("silent" AND "createdAt" < ${before}) LIMIT ${CLEAN_BATCH})`;
  }

  async list(user: AuthUser, { sekme, page }: NotificationsQuery): Promise<NotificationsPage> {
    const asOf = new Date();
    const mine = { userId: user.id, silent: false };
    const where: Prisma.NotificationWhereInput =
      sekme === 'tumu' ? mine : sekme === 'okunmamis' ? { ...mine, readAt: null } : { ...mine, type: { in: notificationTypesIn(sekme) } };
    const [rows, byType] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * NOTIFICATIONS_PAGE_SIZE,
        take: NOTIFICATIONS_PAGE_SIZE,
        select: { id: true, type: true, subject: true, count: true, createdAt: true, readAt: true },
      }),
      // `readAt` sayımı yalnız dolu olanları sayar: okunmuşlar
      this.prisma.notification.groupBy({ by: ['type'], where: mine, _count: { _all: true, readAt: true } }),
    ]);
    const counts: NotificationsPage['counts'] = { tumu: 0, okunmamis: 0, siparis: 0, satis: 0, ilan: 0, mesaj: 0 };
    for (const { type, _count: n } of byType) {
      counts.tumu += n._all;
      counts.okunmamis += n._all - n.readAt;
      counts[notificationTabOf(type)] += n._all;
    }
    return {
      items: rows.map(
        (n): NotificationItem => ({
          id: n.id,
          type: n.type,
          title: notificationTitle(n.type, n.count),
          subject: n.subject,
          count: n.count,
          at: n.createdAt.toISOString(),
          read: n.readAt !== null,
        }),
      ),
      total: counts[sekme],
      page,
      pageSize: NOTIFICATIONS_PAGE_SIZE,
      unread: counts.okunmamis,
      counts,
      asOf: asOf.toISOString(),
    };
  }

  async unread(user: AuthUser): Promise<UnreadNotifications> {
    return { count: await this.prisma.notification.count({ where: { userId: user.id, silent: false, readAt: null } }) };
  }

  /** "Tümünü okundu yap": yalnız listenin sayım anına kadar gelenler (arada gelen okunmamış kalır) */
  async readAll(user: AuthUser, asOf: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { userId: user.id, silent: false, readAt: null, createdAt: { lte: new Date(asOf) } },
      data: { readAt: new Date() },
    });
  }

  /** Tek bildirimi siler; başkasının ya da olmayan bildirim 404 */
  async remove(user: AuthUser, id: string): Promise<void> {
    const { count } = await this.prisma.notification.deleteMany({ where: { id, userId: user.id, silent: false } });
    if (count === 0) throw notFound();
  }

  /** "Okunmuşları sil": listenin sayım anına kadar gelmiş ve okunmuş olanlar (okunmamışa ve sonra gelene dokunulmaz) */
  async removeRead(user: AuthUser, asOf: string): Promise<void> {
    await this.prisma.notification.deleteMany({ where: { userId: user.id, silent: false, readAt: { not: null }, createdAt: { lte: new Date(asOf) } } });
  }

  /** Bildirim okunur; hedef bu an yeniden denetlenir */
  async open(user: AuthUser, id: string): Promise<NotificationOpenResult> {
    const n = await this.prisma.notification.findFirst({
      where: { id, userId: user.id, silent: false },
      select: { id: true, type: true, targetId: true, readAt: true },
    });
    if (!n) throw notFound();
    if (!n.readAt) await this.prisma.notification.updateMany({ where: { id, readAt: null }, data: { readAt: new Date() } });
    if (!n.targetId) return { href: null, notice: null };
    return this.target(user.id, n.type, n.targetId);
  }

  private async target(me: string, type: NotificationType, targetId: string): Promise<NotificationOpenResult> {
    switch (type) {
      case 'NEW_MESSAGE': {
        const c = await this.prisma.conversation.findFirst({
          where: { id: targetId, OR: [{ buyerId: me }, { sellerId: me }] },
          select: { id: true },
        });
        return c ? go(`/mesajlar/${c.id}`) : gone('Bu konuşma artık yok.');
      }
      case 'LISTING_APPROVED':
      case 'LISTING_REJECTED':
      case 'LISTING_REMOVED': {
        const l = await this.prisma.listing.findFirst({
          where: { id: targetId, ownerId: me },
          select: { number: true, ...PUBLIC_VISIBILITY_SELECT },
        });
        if (!l || l.status === 'DELETED') return gone('Bu ilan artık yok.');
        if (type === 'LISTING_APPROVED' && isPubliclyVisible(l)) return go(`/ilan/${l.number}`);
        const tab = MY_LISTINGS_TAB[l.status];
        return go(tab ? `/ilanlarim?durum=${tab}` : '/ilanlarim');
      }
      case 'PRICE_DROPPED': {
        const l = await this.prisma.listing.findUnique({ where: { id: targetId }, select: { number: true, ...PUBLIC_VISIBILITY_SELECT } });
        return l && isPubliclyVisible(l) ? go(`/ilan/${l.number}`) : LISTING_GONE;
      }
      case 'QUESTION_RECEIVED':
      case 'QUESTION_ANSWERED': {
        const q = await this.prisma.listingQuestion.findUnique({
          where: { id: targetId },
          select: {
            status: true,
            askerId: true,
            listing: { select: { ownerId: true, number: true, ...PUBLIC_VISIBILITY_SELECT } },
          },
        });
        const mine = q && (type === 'QUESTION_RECEIVED' ? q.listing.ownerId === me : q.askerId === me);
        if (!q || !mine) return gone('Bu soru artık yok.');
        if (q.status === 'REMOVED') return gone('Bu soru kaldırıldı.');
        if (q.status === 'WITHDRAWN') return gone('Bu soru geri çekildi.');
        if (!isPubliclyVisible(q.listing)) return LISTING_GONE;
        return go(`/ilan/${q.listing.number}#soru-ve-cevap`);
      }
      case 'ORDER_RECEIVED':
      case 'ORDER_CANCELLED_BY_BUYER':
      case 'RETURN_REQUESTED':
      case 'ORDER_SHIPPED':
      case 'ORDER_CANCELLED_BY_SELLER':
      case 'RETURN_APPROVED':
      case 'RETURN_REJECTED':
      case 'ORDER_CANCELLED_BY_SEPOTTO':
      case 'SALE_CANCELLED_BY_SEPOTTO':
      case 'ORDER_MARKED_DELIVERED':
      case 'DISPUTE_OPENED':
      case 'DISPUTE_DECIDED':
      case 'SALE_DISPUTE_DECIDED':
      case 'SALE_CANCEL_WARNING':
      case 'RETURN_WITHDRAWN':
      case 'RETURN_LAPSED':
      case 'RETURN_SENT_BACK':
      case 'RETURN_PROBLEM':
      case 'RETURN_REFUNDED':
      case 'SALE_RETURN_APPROVED':
      case 'SALE_RETURN_REFUNDED':
      case 'PACKAGE_MISSING':
      case 'PACKAGE_RESENT':
      case 'PACKAGE_ARRIVED':
      case 'PACKAGE_REFUNDED':
      case 'PACKAGE_ESCALATED': {
        const p = await this.prisma.orderPackage.findUnique({
          where: { id: targetId },
          select: { sellerId: true, order: { select: { number: true, buyerId: true } } },
        });
        if (SELLER_PACKAGE_TYPES.has(type)) {
          return p?.sellerId === me ? go(`/satislarim?sekme=tumu&q=${p.order.number}`) : gone('Bu sipariş artık yok.');
        }
        return p?.order.buyerId === me ? go(`/siparislerim/${p.order.number}`) : gone('Bu sipariş artık yok.');
      }
      case 'REVIEW_RECEIVED':
      case 'REVIEW_REPLIED':
      case 'REVIEW_REMOVED': {
        const r = await this.prisma.review.findUnique({
          where: { id: targetId },
          select: {
            sellerId: true,
            authorId: true,
            status: true,
            author: { select: { status: true } },
            seller: { select: { sellerHandle: true, status: true } },
            listing: { select: { number: true, ...PUBLIC_VISIBILITY_SELECT } },
            orderItem: { select: { package: { select: { order: { select: { number: true } } } } } },
          },
        });
        const mine = r && (type === 'REVIEW_RECEIVED' ? r.sellerId === me : r.authorId === me);
        if (!r || !mine) return gone('Bu değerlendirme artık yok.');
        if (type === 'REVIEW_REMOVED') return go(`/siparislerim/${r.orderItem.package.order.number}`);
        const published = r.status === PUBLIC_REVIEW_WHERE.status && r.author.status === PUBLIC_REVIEW_WHERE.author.status;
        if (!published) return gone('Bu değerlendirme artık yayında değil.');
        if (isPubliclyVisible(r.listing)) return go(`/ilan/${r.listing.number}#degerlendirmeler`);
        if (r.seller.status === 'ACTIVE') return go(`/satici/${r.seller.sellerHandle}`);
        return gone('Bu değerlendirme artık yayında değil.');
      }
      case 'REPORT_RESOLVED':
        return { href: null, notice: null };
    }
  }
}
