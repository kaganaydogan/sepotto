import { Injectable } from '@nestjs/common';
import {
  BUYER_PHONE_STATUSES,
  MY_ORDERS_PAGE_SIZE,
  MY_SALE_TAB_STATUSES,
  foldForSearch,
  istanbulDay,
  type ApproveReturnInput,
  type ContestMissingInput,
  type MySaleTab,
  type MySalesPage,
  type MySalesQuery,
  type PackageStatus,
  type ReceiveReturnInput,
  type RejectReturnData,
  type ReturnProblemInput,
  type SellerCancelData,
  type ShipPackageData,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import {
  RETURN_ADDRESS_SELECT,
  activeReturn,
  approveReturn,
  catchUpPackage,
  closeIssue,
  lockPackage,
  notifyParty,
  openDispute,
  openIssue,
  packageNotFound,
  refundPackage,
  refundReturn,
  stateChanged,
  transition,
  updateReturn,
  type LockedPackage,
} from './package-workflow.js';
import { PACKAGE_CORE_SELECT, PAID_SHARE_SELECT, foldedSql, likePattern, packageCoreView, paidShares } from './package-view.js';
import { OrderSweeper } from './order-sweeper.service.js';
import { sellerReviewSummary } from '../reviews/review-view.js';

const statusArray = (s: readonly string[]) => Prisma.sql`ARRAY[${Prisma.join(s)}]::"PackageStatus"[]`;
const WAITING = Prisma.sql`p."status" IN ('PLACED', 'PREPARING')`;

/**
 * Satışlarım (satıcı, karar #86). Satıcı yalnız kendi paketini görür; alıcının adını ve teslimat adresini yalnız o
 * pakette görür; telefon yalnız paket teslim edilene kadar gelir, e-posta hiç gelmez. Başkasının paketi ve olmayan paket aynı 404.
 */
@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sweeper: OrderSweeper,
  ) {}

  async list(user: AuthUser, query: MySalesQuery): Promise<MySalesPage> {
    await this.sweeper.sweepIfDue();
    const base = Prisma.sql`p."sellerId" = ${user.id}::uuid`;
    // Bir kısmı iade edilen paket Teslim edildi'dir ama "İptal ve iade"de de görünür (karar #124)
    const cancelledOrReturned = Prisma.sql`(p."status" = ANY(${statusArray(MY_SALE_TAB_STATUSES.iptal!)})
      OR EXISTS (SELECT 1 FROM "OrderReturn" r WHERE r."packageId" = p."id" AND r."status" = 'REFUNDED'))`;
    // Sepotto'nun incelediği pakette satıcının yapacağı iş yoktur: "İşlem bekleyen"de değil, kendi aşamasında durur
    const inReviewSql = Prisma.sql`EXISTS (SELECT 1 FROM "Dispute" d WHERE d."packageId" = p."id" AND d."resolvedAt" IS NULL)`;
    const in_ = (s: readonly string[]) => Prisma.sql`p."status" = ANY(${statusArray(s)})`;
    const tabs: Record<MySaleTab, Prisma.Sql> = {
      tumu: Prisma.sql`TRUE`,
      bekleyen: Prisma.sql`(${in_(MY_SALE_TAB_STATUSES.bekleyen!)} AND NOT ${inReviewSql})`,
      kargo: Prisma.sql`(${in_(MY_SALE_TAB_STATUSES.kargo!)} OR (p."status" = 'NOT_DELIVERED' AND ${inReviewSql}))`,
      teslim: in_(MY_SALE_TAB_STATUSES.teslim!),
      iptal: Prisma.sql`(${cancelledOrReturned} OR (p."status" = 'RETURN_SHIPPED' AND ${inReviewSql}))`,
    };
    const q = query.q ? likePattern(foldForSearch(query.q)) : null;
    const where = Prisma.sql`${base}
      AND ${tabs[query.sekme]}
      ${
        q
          ? Prisma.sql`AND (${foldedSql(Prisma.raw('o."number"'))} LIKE ${q}
              OR ${foldedSql(Prisma.raw(`(o."shippingAddress"->>'fullName')`))} LIKE ${q}
              OR EXISTS (SELECT 1 FROM "OrderItem" i WHERE i."packageId" = p."id" AND ${foldedSql(Prisma.raw('i."title"'))} LIKE ${q}))`
          : Prisma.empty
      }`;
    const t = istanbulDay(new Date());
    const today = new Date(Date.UTC(t.year, t.month - 1, t.day));

    const offset = (query.page - 1) * MY_ORDERS_PAGE_SIZE;
    const [ids, [{ total }], [counts]] = await Promise.all([
      // Önce ulaşmayan paketler ve iadeler, sonra kargoya son günü en yakın bekleyenler, sonra en yeniler
      this.prisma.$queryRaw<{ id: string }[]>`
        SELECT p."id" FROM "OrderPackage" p JOIN "Order" o ON o."id" = p."orderId" WHERE ${where}
        ORDER BY CASE WHEN p."status" IN ('NOT_DELIVERED', 'RETURN_REQUESTED', 'RETURN_SHIPPED') AND NOT ${inReviewSql} THEN 0 WHEN ${WAITING} THEN 1 ELSE 2 END,
          CASE WHEN ${WAITING} THEN p."shipBy" END ASC NULLS LAST,
          p."createdAt" DESC, p."id" DESC
        LIMIT ${MY_ORDERS_PAGE_SIZE} OFFSET ${offset}`,
      this.prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS "total" FROM "OrderPackage" p JOIN "Order" o ON o."id" = p."orderId" WHERE ${where}`,
      // Sekme sayıları aramayla süzülmez
      this.prisma.$queryRaw<(Record<MySaleTab, number> & { dueToday: number; overdue: number })[]>`
        SELECT count(*)::int AS "tumu",
          count(*) FILTER (WHERE ${tabs.bekleyen})::int AS "bekleyen",
          count(*) FILTER (WHERE ${tabs.kargo})::int AS "kargo",
          count(*) FILTER (WHERE ${tabs.teslim})::int AS "teslim",
          count(*) FILTER (WHERE ${tabs.iptal})::int AS "iptal",
          count(*) FILTER (WHERE ${WAITING} AND p."shipBy" = ${today}::date)::int AS "dueToday",
          count(*) FILTER (WHERE ${WAITING} AND p."shipBy" < ${today}::date)::int AS "overdue"
        FROM "OrderPackage" p WHERE ${base}`,
    ]);

    const rows = await this.prisma.orderPackage.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      select: { ...PACKAGE_CORE_SELECT, order: { select: { number: true, createdAt: true, shippingAddress: true, ...PAID_SHARE_SELECT } } },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const { dueToday, overdue, ...tabCounts } = counts;
    return {
      items: ids.flatMap(({ id }) => {
        const p = byId.get(id);
        if (!p) return [];
        const a = p.order.shippingAddress as Record<string, string | undefined>;
        return [
          {
            ...packageCoreView(p, paidShares(p.order).get(p.id) ?? p.itemsTotal.toNumber() + p.shippingFee.toNumber()),
            orderNumber: p.order.number,
            createdAt: p.order.createdAt.toISOString(),
            // Yalnız bu alanlar; telefon teslimden (ya da iptalden) sonra satıcıya GİTMEZ
            buyer: {
              fullName: a.fullName ?? '',
              neighborhood: a.neighborhood ?? '',
              line: a.line ?? '',
              district: a.district ?? '',
              city: a.city ?? '',
              phone: BUYER_PHONE_STATUSES.includes(p.status as PackageStatus) ? (a.phone ?? null) : null,
            },
          },
        ];
      }),
      total,
      page: query.page,
      pageSize: MY_ORDERS_PAGE_SIZE,
      counts: tabCounts,
      dueToday,
      overdue,
      reviews: await sellerReviewSummary(this.prisma, user.id),
    };
  }

  prepare(user: AuthUser, id: string): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      await transition(tx, p, { action: 'PREPARE', actor: 'SELLER', actorId: user.id });
    });
  }

  /** Kargoya verdim; kargodaysa takip numarasını düzeltir (ilk kargo anı değişmez) */
  ship(user: AuthUser, id: string, input: ShipPackageData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const now = new Date();
      await transition(tx, p, {
        action: 'SHIP',
        actor: 'SELLER',
        actorId: user.id,
        at: now,
        data: { carrier: input.carrier, trackingNo: input.trackingNo, shippedAt: p.shippedAt ?? now },
        event: { carrier: input.carrier, trackingNo: input.trackingNo },
      });
    });
  }

  cancel(user: AuthUser, id: string, input: SellerCancelData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const now = new Date();
      await transition(tx, p, {
        action: 'CANCEL',
        actor: 'SELLER',
        actorId: user.id,
        at: now,
        data: { cancelledAt: now, cancelledBy: 'SELLER', cancelReason: input.reason, cancelNote: input.note },
        event: { reason: input.reason },
      });
    });
  }

  /** Karar #125 · ulaşmayan paketi yeniden gönderdim: kargo süresi baştan başlar. Sepotto incelemeye başladıysa artık yapılamaz. */
  resend(user: AuthUser, id: string, input: ShipPackageData): Promise<void> {
    return this.missing(user, id, async (tx, p) => {
      const now = new Date();
      await closeIssue(tx, p, now);
      await transition(tx, p, {
        action: 'RESEND',
        actor: 'SELLER',
        actorId: user.id,
        at: now,
        data: { carrier: input.carrier, trackingNo: input.trackingNo, shippedAt: now },
        event: { carrier: input.carrier, trackingNo: input.trackingNo },
      });
    });
  }

  /** Karar #125 · ulaşmayan paketin tutarını iade et */
  refund(user: AuthUser, id: string): Promise<void> {
    return this.missing(user, id, (tx, p) => refundPackage(tx, p, { actor: 'SELLER', actorId: user.id, at: new Date() }));
  }

  /** Karar #125 · "paket teslim edildi": satıcı teslim bilgisini yazar, karar Sepotto'nun */
  contest(user: AuthUser, id: string, input: ContestMissingInput): Promise<void> {
    return this.missing(user, id, async (tx, p) => {
      const now = new Date();
      await tx.dispute.create({
        data: { packageId: p.id, issueId: openIssue(p)!.id, kind: 'NOT_DELIVERED', openedBy: 'SELLER', openedAt: now, note: input.note },
        select: { id: true },
      });
      await notifyParty(tx, p, 'BUYER', 'PACKAGE_ESCALATED', now, user.id);
    });
  }

  private missing(user: AuthUser, id: string, work: (tx: Prisma.TransactionClient, p: LockedPackage) => Promise<void>): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      if (p.status !== 'NOT_DELIVERED' || !openIssue(p)) throw stateChanged();
      if (openDispute(p)) throw inReview();
      await work(tx, p);
    });
  }

  /** İadeyi onayla (karar #124): ürünün geleceği adres satıcının kendi adreslerinden, kargo ücretini satıcı öder */
  approveReturn(user: AuthUser, id: string, input: ApproveReturnInput): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const r = activeReturn(p);
      // Süre dolup kendiliğinden onaylandıysa seçilen adres kullanılmadı: satıcı bilmeli
      if (r?.status === 'APPROVED') {
        throw new ApiException(409, 'RETURN_AUTO_APPROVED', 'Bu iade daha önce onaylandı. İade adresini ve kargo firmasını siparişte görebilirsiniz.');
      }
      if (r?.status !== 'REQUESTED') throw stateChanged();
      const address = await tx.address.findFirst({ where: { id: input.addressId, userId: user.id }, select: RETURN_ADDRESS_SELECT });
      if (!address) throw new ApiException(404, 'ADDRESS_NOT_FOUND', 'Adres bulunamadı. Adresinizi yeniden seçin.');
      await approveReturn(tx, p, r, 'APPROVE_RETURN', { actor: 'SELLER', actorId: user.id, at: new Date(), address, carrier: input.carrier });
    });
  }

  /** İade ürünü teslim aldım: tutar ödenir; istenirse ürün yeniden satışa çıkar */
  receiveReturn(user: AuthUser, id: string, input: ReceiveReturnInput): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const r = activeReturn(p);
      if (r?.status !== 'SHIPPED') throw stateChanged();
      if (openDispute(p)) throw inReview();
      await refundReturn(tx, p, r, { actor: 'SELLER', actorId: user.id, at: new Date(), restock: input.restock });
    });
  }

  /** İade edilen üründe sorun: tutar ödenmez, karar Sepotto'nun */
  reportReturnProblem(user: AuthUser, id: string, input: ReturnProblemInput): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const r = activeReturn(p);
      if (r?.status !== 'SHIPPED') throw stateChanged();
      if (openDispute(p)) throw inReview();
      const now = new Date();
      await tx.dispute.create({
        data: { packageId: p.id, returnId: r.id, kind: 'RETURN_PROBLEM', openedBy: 'SELLER', openedAt: now, reason: input.reason, note: input.note },
        select: { id: true },
      });
      await notifyParty(tx, p, 'BUYER', 'RETURN_PROBLEM', now, user.id);
    });
  }

  /** Reddedince paket Teslim edildi'ye döner; gerekçe alıcıya gösterilir, aynı ürünler için yeniden iade istenemez */
  rejectReturn(user: AuthUser, id: string, input: RejectReturnData): Promise<void> {
    return this.own(user, id, async (tx, p) => {
      const r = activeReturn(p);
      if (r?.status === 'APPROVED' || (!r && p.returns.at(-1)?.status === 'REFUNDED')) {
        throw new ApiException(409, 'RETURN_AUTO_APPROVED', 'Yanıt süresi dolduğu için iade kendiliğinden onaylandı; artık reddedilemez.');
      }
      if (r?.status !== 'REQUESTED') throw stateChanged();
      const now = new Date();
      await updateReturn(tx, r, { status: 'REJECTED', rejectedAt: now, rejectReason: input.reason });
      await transition(tx, p, {
        action: 'REJECT_RETURN',
        actor: 'SELLER',
        actorId: user.id,
        at: now,
        event: { reason: input.reason },
      });
    });
  }

  /** Paketi kilitler; satıcısı değilse 404 */
  private async own(user: AuthUser, id: string, work: (tx: Prisma.TransactionClient, p: LockedPackage) => Promise<void>): Promise<void> {
    // Önce vakti gelmiş kendiliğinden geçiş (ayrı işlem): süresi dolan iade reddedilemez, geç "Teslim aldım" süreyi uzatmaz
    await catchUpPackage(this.prisma, id);
    return this.prisma.$transaction(async (tx) => {
      const p = await lockPackage(tx, id);
      if (!p || p.sellerId !== user.id) throw packageNotFound();
      await work(tx, p);
    });
  }
}


const inReview = () => new ApiException(409, 'IN_REVIEW', 'Bu paketi Sepotto inceliyor; karar verilene kadar işlem yapılamaz.');
