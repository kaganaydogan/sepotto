import { Injectable } from '@nestjs/common';
import {
  BUYER_CANCEL_REASONS,
  MY_ORDERS_PAGE_SIZE,
  MY_ORDER_TAB_STATUSES,
  REFUNDED_PART_TAB,
  dayAfter,
  foldForSearch,
  isShipLate,
  istanbulDay,
  noMovementDay,
  packageReturnDeadline,
  returnDisputeDeadline,
  type BuyerCancelData,
  type MyOrderTab,
  type MyOrdersPage,
  type MyOrdersQuery,
  type OpenDisputeData,
  type OrderPeriod,
  type ReportMissingData,
  type ReturnRequestData,
  type ShipReturnInput,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import {
  activeReturn,
  catchUpPackage,
  deliverPackage,
  lockPackage,
  notifyParty,
  openDispute,
  packageNotFound,
  policyOf,
  stateChanged,
  transition,
  updateReturn,
  type LockedPackage,
} from './package-workflow.js';
import {
  PACKAGE_CORE_SELECT,
  PAID_SHARE_SELECT,
  dbDay,
  foldedSql,
  isoDay,
  likePattern,
  packageCoreView,
  paidShares,
  returnableQuantity,
  sellerDisplayName,
} from './package-view.js';
import { OrderSweeper } from './order-sweeper.service.js';

const statusArray = (s: readonly string[]) => Prisma.sql`ARRAY[${Prisma.join(s)}]::"PackageStatus"[]`;

/**
 * Takvimde N ay geri, gün o ayın son gününe sabitlenir: 31 Mayıs'tan 3 ay geri 28 / 29 Şubat'tır, 3 Mart değil
 * (`setUTCMonth` taşan günü sonraki aya atar).
 */
export function monthsBack(now: Date, months: number): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(
    Date.UTC(y, m, Math.min(now.getUTCDate(), lastDay), now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds(), now.getUTCMilliseconds()),
  );
}

/** Dönemin başlangıcı (Türkiye saatiyle). "Bu yıl" 1 Ocak 00:00 (UTC+3). */
function periodStart(period: OrderPeriod, now: Date): Date | null {
  switch (period) {
    case '3ay':
    case '6ay':
      return monthsBack(now, period === '3ay' ? 3 : 6);
    case 'yil': {
      const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric' }).format(now));
      return new Date(Date.UTC(year, 0, 1) - 3 * 60 * 60 * 1000);
    }
    case 'tumu':
      return null;
  }
}

/**
 * Siparişlerim (alıcı, karar #86). Herkes yalnız kendi siparişini görür ve yalnız kendi paketinde işlem yapar; başkasının
 * paketi ve olmayan paket aynı 404. Durum geçişleri `package-workflow.ts`'ten geçer.
 */
@Injectable()
export class MyOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sweeper: OrderSweeper,
  ) {}

  async list(user: AuthUser, query: MyOrdersQuery): Promise<MyOrdersPage> {
    await this.sweeper.sweepIfDue();
    const since = periodStart(query.donem, new Date());
    const base = Prisma.sql`o."buyerId" = ${user.id}::uuid ${since ? Prisma.sql`AND o."createdAt" >= ${since}` : Prisma.empty}`;
    const hasStatus = (statuses: readonly string[]) =>
      Prisma.sql`EXISTS (SELECT 1 FROM "OrderPackage" p WHERE p."orderId" = o."id" AND p."status" = ANY(${statusArray(statuses)}))`;

    // Bir kısmı iade edilen paket Teslim edildi'dir ama "İptal ve iade"de de görünür (karar #124)
    const cancelledOrReturned = Prisma.sql`(${hasStatus(MY_ORDER_TAB_STATUSES.iptal!)} OR EXISTS (
      SELECT 1 FROM "OrderPackage" p JOIN "OrderReturn" r ON r."packageId" = p."id" WHERE p."orderId" = o."id" AND r."status" = 'REFUNDED'))`;

    const tabStatuses = MY_ORDER_TAB_STATUSES[query.sekme];
    const inTab = query.sekme === REFUNDED_PART_TAB ? cancelledOrReturned : tabStatuses ? hasStatus(tabStatuses) : null;
    const q = query.q ? likePattern(foldForSearch(query.q)) : null;
    const where = Prisma.sql`${base}
      ${inTab ? Prisma.sql`AND ${inTab}` : Prisma.empty}
      ${
        q
          ? Prisma.sql`AND (${foldedSql(Prisma.raw('o."number"'))} LIKE ${q} OR EXISTS (
              SELECT 1 FROM "OrderItem" i JOIN "OrderPackage" p2 ON p2."id" = i."packageId"
              WHERE p2."orderId" = o."id" AND ${foldedSql(Prisma.raw('i."title"'))} LIKE ${q}))`
          : Prisma.empty
      }`;

    const offset = (query.page - 1) * MY_ORDERS_PAGE_SIZE;
    const [ids, [{ total }], [counts]] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>`
        SELECT o."id" FROM "Order" o WHERE ${where}
        ORDER BY o."createdAt" DESC, o."id" DESC LIMIT ${MY_ORDERS_PAGE_SIZE} OFFSET ${offset}`,
      this.prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS "total" FROM "Order" o WHERE ${where}`,
      // Sekme sayıları dönemle süzülür, aramayla süzülmez
      this.prisma.$queryRaw<Record<MyOrderTab, number>[]>`
        SELECT count(*)::int AS "tumu",
          count(*) FILTER (WHERE ${hasStatus(MY_ORDER_TAB_STATUSES.devam!)})::int AS "devam",
          count(*) FILTER (WHERE ${hasStatus(MY_ORDER_TAB_STATUSES.teslim!)})::int AS "teslim",
          count(*) FILTER (WHERE ${cancelledOrReturned})::int AS "iptal"
        FROM "Order" o WHERE ${base}`,
    ]);

    const rows = await this.prisma.order.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      select: {
        id: true,
        number: true,
        createdAt: true,
        installmentTotal: true,
        shippingAddress: true,
        _count: { select: { packages: true } },
        packages: {
          where: tabStatuses
            ? {
                OR: [
                  { status: { in: [...tabStatuses] } },
                  ...(query.sekme === REFUNDED_PART_TAB ? [{ returns: { some: { status: 'REFUNDED' as const } } }] : []),
                ],
              }
            : undefined,
          orderBy: { createdAt: 'asc' },
          select: { ...PACKAGE_CORE_SELECT, seller: { select: { firstName: true, lastName: true, sellerHandle: true } } },
        },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    // Paketlerin ödenen payı siparişin BÜTÜN paketlerinden hesaplanır (sekme yalnız bir kısmını gösterse de)
    const paid = new Map(
      (
        await this.prisma.order.findMany({ where: { id: { in: ids.map((r) => r.id) } }, select: { id: true, ...PAID_SHARE_SELECT } })
      ).map((o) => [o.id, paidShares(o)]),
    );
    return {
      items: ids.flatMap(({ id }) => {
        const o = byId.get(id);
        if (!o) return [];
        const shares = paid.get(id) ?? new Map<string, number>();
        const addr = o.shippingAddress as { fullName?: string; district?: string };
        return [
          {
            number: o.number,
            createdAt: o.createdAt.toISOString(),
            // Ödenen toplam (taksitli siparişte vade farkı dahil)
            total: o.installmentTotal.toNumber(),
            shipTo: { firstName: (addr.fullName ?? '').trim().split(/\s+/)[0] ?? '', district: addr.district ?? '' },
            packageCount: o._count.packages,
            packages: o.packages.map((p) => ({
              ...packageCoreView(p, shares.get(p.id) ?? p.itemsTotal.toNumber() + p.shippingFee.toNumber(), true),
              seller: { handle: p.seller.sellerHandle, displayName: sellerDisplayName(p.seller) },
            })),
          },
        ];
      }),
      total,
      page: query.page,
      pageSize: MY_ORDERS_PAGE_SIZE,
      counts,
      hasOrders: counts.tumu > 0 || (await this.prisma.order.findFirst({ where: { buyerId: user.id }, select: { id: true } })) !== null,
    };
  }

  /** Alıcı iptali: kargoya verilmeden. "Satıcı zamanında kargoya vermedi" yalnız son gün geçtiyse. */
  cancel(user: AuthUser, id: string, input: BuyerCancelData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      if (input.reason === 'SELLER_LATE' && !isShipLate(p.status, isoDay(dbDay(p.shipBy)), new Date())) {
        throw new ApiException(422, 'REASON_NOT_ALLOWED', `"${BUYER_CANCEL_REASONS.SELLER_LATE}" kargoya son gün geçince seçilebilir.`);
      }
      const now = new Date();
      await transition(tx, p, {
        action: 'CANCEL',
        actor: 'BUYER',
        actorId: user.id,
        at: now,
        data: { cancelledAt: now, cancelledBy: 'BUYER', cancelReason: input.reason, cancelNote: null },
        event: { reason: input.reason },
      });
    });
  }

  deliver(user: AuthUser, id: string): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      if (p.status === 'DELIVERED') return; // kargodan 14 gün geçmiş, kendiliğinden teslim edildi sayıldı: sonuç aynı
      await deliverPackage(tx, p, { actor: 'BUYER', actorId: user.id, at: new Date() });
    });
  }

  /** Karar #125 · paket ulaşmadı: kendiliğinden teslim durur, sıra satıcıya geçer. "Hareket yok" ilk iş günlerinde seçilemez. */
  reportMissing(user: AuthUser, id: string, input: ReportMissingData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const now = new Date();
      if (p.status !== 'SHIPPED' || !p.shippedAt) throw stateChanged();
      if (input.reason === 'NO_MOVEMENT' && dayAfter(noMovementDay(p.shippedAt), istanbulDay(now))) {
        throw new ApiException(422, 'REASON_NOT_ALLOWED', 'Paket yeni kargoya verildi. Takipte hareket olması için birkaç gün bekleyin.');
      }
      await tx.deliveryIssue.create({
        data: { packageId: p.id, reason: input.reason, note: input.note, openedAt: now },
        select: { id: true },
      });
      await transition(tx, p, { action: 'REPORT_MISSING', actor: 'BUYER', actorId: user.id, at: now, event: { reason: input.reason } });
    });
  }

  /**
   * İade isteği (karar #124): teslimden sonra süresi içinde, ürün ve adet seçilerek. Reddedilen ürün yeniden istenemez; cayma yalnız seçilen
   * bütün ürünler sıfırsa.
   */
  requestReturn(user: AuthUser, id: string, input: ReturnRequestData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const now = new Date();
      if (p.status !== 'DELIVERED') throw stateChanged();
      if (openDispute(p)) throw new ApiException(409, 'RETURN_IN_REVIEW', 'İtirazınız sonuçlanınca yeniden iade isteyebilirsiniz.');
      const { days } = policyOf(p);
      const selected = input.items.map((x) => ({ ...x, item: p.items.find((i) => i.id === x.itemId) }));
      for (const { item, quantity } of selected) {
        if (!item) throw new ApiException(422, 'RETURN_ITEM_NOT_FOUND', 'Seçtiğiniz ürün bu pakette yok. Sayfayı yenileyin.');
        if (quantity > returnableQuantity(item, p.returns)) {
          const rejected = p.returns.some((r) => r.status === 'REJECTED' && r.items.some((i) => i.itemId === item.id));
          throw rejected
            ? new ApiException(409, 'RETURN_ALREADY_REJECTED', 'Bu ürün için iade isteğiniz daha önce reddedildi.')
            : new ApiException(409, 'RETURN_QUANTITY', 'Seçtiğiniz adet, iade edilebilecek adetten fazla.');
        }
      }
      if (!p.deliveredAt || now > packageReturnDeadline(p.deliveredAt, days, p.returns)) {
        throw new ApiException(409, 'RETURN_WINDOW_CLOSED', `İade süresi doldu (teslimden sonra ${days} gün).`);
      }
      if (input.reason === 'CHANGED_MIND' && selected.some(({ item }) => item!.condition !== 'NEW')) {
        throw new ApiException(422, 'REASON_NOT_ALLOWED', 'İkinci el üründe iade yalnız kusur, açıklamaya uymama ya da yanlış ürün için istenebilir.');
      }
      await tx.orderReturn.create({
        data: {
          packageId: p.id,
          reason: input.reason,
          note: input.note,
          requestedAt: now,
          items: { create: input.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity })) },
        },
        select: { id: true },
      });
      await transition(tx, p, { action: 'REQUEST_RETURN', actor: 'BUYER', actorId: user.id, at: now, event: { reason: input.reason } });
    });
  }

  /** İadeden vazgeç: ürün kargoya verilene kadar. Süresi dolmadıysa yeniden istenebilir. */
  withdrawReturn(user: AuthUser, id: string): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const r = activeReturn(p);
      if (!r || r.status === 'SHIPPED') throw stateChanged();
      const now = new Date();
      await updateReturn(tx, r, { status: 'WITHDRAWN', closedAt: now });
      await transition(tx, p, { action: 'WITHDRAW_RETURN', actor: 'BUYER', actorId: user.id, at: now });
    });
  }

  /** İade ürünü kargoya verdim; kargodaysa takip numarasını düzeltir (ilk kargo anı değişmez). İncelenen iadede düzeltilmez. */
  shipReturn(user: AuthUser, id: string, input: ShipReturnInput): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const r = activeReturn(p);
      if (!r || r.status === 'REQUESTED' || openDispute(p)) throw stateChanged();
      const now = new Date();
      await updateReturn(tx, r, { status: 'SHIPPED', trackingNo: input.trackingNo, shippedAt: r.shippedAt ?? now });
      const { carrier } = await tx.orderReturn.findUniqueOrThrow({ where: { id: r.id }, select: { carrier: true } });
      await transition(tx, p, {
        action: 'SHIP_RETURN',
        actor: 'BUYER',
        actorId: user.id,
        at: now,
        event: { carrier, trackingNo: input.trackingNo },
      });
    });
  }

  /**
   * Karar #92 · iade itirazı: satıcının reddettiği iadeye, redden sonra `DISPUTE_DAYS` gün içinde, bir kez. Paket durumu değişmez
   * (Teslim edildi); satıcıya bildirim gider, yönetimin kuyruğuna düşer.
   */
  openDispute(user: AuthUser, id: string, input: OpenDisputeData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const rejected = p.returns.find((r) => r.id === input.returnId);
      if (p.status !== 'DELIVERED' || rejected?.status !== 'REJECTED' || !rejected.rejectedAt) throw stateChanged();
      if (rejected.disputes.length) throw new ApiException(409, 'DISPUTE_EXISTS', 'Bu iade daha önce Sepotto tarafından incelendi.');
      if (openDispute(p)) throw new ApiException(409, 'RETURN_IN_REVIEW', 'Bu paketteki başka bir iadeyi Sepotto inceliyor. Karardan sonra itiraz edebilirsiniz.');
      const now = new Date();
      if (now > returnDisputeDeadline({ ...rejected, rejectedAt: rejected.rejectedAt }, p.returns)) {
        throw new ApiException(409, 'DISPUTE_WINDOW_CLOSED', 'İtiraz süresi doldu (iadenin reddinden sonra 7 gün).');
      }
      await tx.dispute.create({
        data: { packageId: p.id, returnId: rejected.id, kind: 'RETURN_REJECTED', openedBy: 'BUYER', openedAt: now, note: input.note },
        select: { id: true },
      });
      await notifyParty(tx, p, 'SELLER', 'DISPUTE_OPENED', now, user.id);
    });
  }

  /** Paketi kilitler; alıcısı değilse 404 (olmayanla aynı yanıt) */
  private async own(user: AuthUser, id: string, work: (tx: Prisma.TransactionClient, p: LockedPackage) => Promise<void>): Promise<void> {
    // Önce vakti gelmiş kendiliğinden geçiş (ayrı işlem): süresi dolan iade reddedilemez, geç "Teslim aldım" süreyi uzatmaz
    await catchUpPackage(this.prisma, id);
    return this.prisma.$transaction(async (tx) => {
      const p = await lockPackage(tx, id);
      if (!p || p.order.buyerId !== user.id) throw packageNotFound();
      await work(tx, p);
    });
  }
}
