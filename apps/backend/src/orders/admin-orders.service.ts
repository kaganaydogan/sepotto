import { Injectable } from '@nestjs/common';
import {
  can,
  ADMIN_ORDERS_PAGE_SIZE,
  ADMIN_ORDER_STAGES,
  defaultOrderSort,
  autoCancelDay,
  carrierName,
  autoDisputeDecideDay,
  foldForSearch,
  istanbulDay,
  type AddressSnapshot,
  type AdminCancelPackageInput,
  type AdminDeliverPackageInput,
  type AdminOrderAttention,
  type AdminOrderDetail,
  type AdminOrderNote,
  type AdminOrderStage,
  type AdminOrdersPage,
  type AdminOrdersQuery,
  type AdminOrdersSummary,
  type AdminPackageRow,
  type CalendarDay,
  type DisputeDecisionInput,
  type PackageNoticeLog,
  type OrderNoteInput,
  type PackageActor,
  type PackageStatus,
  type UserStatus,
  OPEN_PACKAGE_STATUSES,
  PLATFORM_CANCEL_REASONS,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { photoUrl } from '../listings/listings.service.js';
import { OrderSweeper } from './order-sweeper.service.js';
import {
  catchUpPackage,
  decideDispute,
  deliverPackage,
  isOrderParty,
  lockPackage,
  openDispute,
  packageNotFound,
  refundPackage,
  stateChanged,
  transition,
  type LockedPackage,
} from './package-workflow.js';
import { sellerScorecard } from './seller-card.js';
import { PACKAGE_CORE_SELECT, PAID_SHARE_SELECT, dbDay, foldedSql, isoDay, likePattern, packageCoreView, paidShares } from './package-view.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Türkiye saati UTC+3 (yaz saati yok): günün başladığı an */
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const AUDIT_TARGET = 'order';
/** Ad aramasında en çok bu kadar kişi (daha genişi için aramayı daraltmak gerekir) */
const NAME_MATCH_LIMIT = 200;

const UNSHIPPED: PackageStatus[] = ['PLACED', 'PREPARING'];
/** Kargoya verilmiş, henüz teslim edilmemiş: yönetici teslim edildi sayabilir ya da tutarı iade edebilir */
const IN_TRANSIT: PackageStatus[] = ['SHIPPED', 'NOT_DELIVERED'];
/** Satıcısı işlem yapamayan hesaplar: askıda ya da donmuş (silinme bekleyen de donmuştur) */
const INACTIVE_SELLER: UserStatus[] = ['SUSPENDED', 'FROZEN'];

const dayStart = (d: CalendarDay) => new Date(Date.UTC(d.year, d.month - 1, d.day) - ISTANBUL_OFFSET_MS);
/** `@db.Date` sütunuyla karşılaştırılacak gün (UTC gece yarısı) */
const dbDate = (d: CalendarDay) => new Date(Date.UTC(d.year, d.month - 1, d.day));
const parseDay = (s: string): CalendarDay => {
  const [year, month, day] = s.split('-').map(Number);
  return { year: year!, month: month!, day: day! };
};
const nextDay = (d: CalendarDay): CalendarDay => {
  const n = new Date(Date.UTC(d.year, d.month - 1, d.day) + DAY_MS);
  return { year: n.getUTCFullYear(), month: n.getUTCMonth() + 1, day: n.getUTCDate() };
};

const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();
const PARTY_SELECT = { id: true, firstName: true, lastName: true, status: true } satisfies Prisma.UserSelect;
const party = (u: Prisma.UserGetPayload<{ select: typeof PARTY_SELECT }>) => ({ id: u.id, fullName: fullName(u), status: u.status as UserStatus });

const ROW_SELECT = {
  id: true,
  status: true,
  shipBy: true,
  carrier: true,
  trackingNo: true,
  disputes: { select: { resolvedAt: true } },
  seller: { select: PARTY_SELECT },
  order: { select: { number: true, createdAt: true, buyer: { select: PARTY_SELECT }, ...PAID_SHARE_SELECT } },
  items: { select: { title: true, coverPhotoId: true }, orderBy: { id: 'asc' }, take: 1 },
  events: { select: { createdAt: true, actor: true, toStatus: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 },
} satisfies Prisma.OrderPackageSelect;

const conflict = () => new ApiException(403, 'ORDER_CONFLICT', 'Taraf olduğunuz bir siparişe yönetimden işlem yapamazsınız.');
const orderNotFound = () => new ApiException(404, 'ORDER_NOT_FOUND', 'Sipariş bulunamadı.');

/**
 * Karar #92 · Yönetim › Siparişler (`order.*`; yetki denetleyicide, karar #104). Müdahaleler alıcı ve satıcı işlemleriyle aynı yoldan
 * (`transition`, paket kilidi) geçer: aynı anda gelen alıcı / satıcı / sistem işlemiyle çakışırsa yalnız biri olur. Her müdahale işlem
 * geçmişine (AuditLog) yazılır. Yönetici taraf olduğu siparişe müdahale edemez, not da yazamaz.
 */
@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sweeper: OrderSweeper,
  ) {}

  async list(query: AdminOrdersQuery): Promise<AdminOrdersPage> {
    await this.sweeper.sweepIfDue();
    const now = new Date();
    const today = istanbulDay(now);
    const where: Prisma.OrderPackageWhereInput[] = [];

    if (query.dikkat) where.push(this.attentionWhere(query.dikkat, today));
    if (query.kullanici) where.push({ OR: [{ sellerId: query.kullanici }, { order: { buyerId: query.kullanici } }] });
    if (query.from) where.push({ order: { createdAt: { gte: dayStart(parseDay(query.from)) } } });
    if (query.to) where.push({ order: { createdAt: { lt: dayStart(nextDay(parseDay(query.to))) } } });
    if (query.q) where.push(await this.searchWhere(query.q));

    // Aşama sekmelerinin sayıları aşamanın kendisi dışındaki süzgeçlere göre (sekme değişince sayılar oynamasın)
    const base: Prisma.OrderPackageWhereInput = { AND: where };
    const stageWhere = (st: AdminOrderStage): Prisma.OrderPackageWhereInput => ({
      AND: [...where, { status: { in: [...ADMIN_ORDER_STAGES[st]] } }],
    });
    const filter = query.asama ? stageWhere(query.asama) : base;
    const sort = query.sirala ?? defaultOrderSort(query.dikkat);
    const orderBy: Prisma.OrderPackageOrderByWithRelationInput[] =
      sort === 'gecikme'
        ? [{ shipBy: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]
        : sort === 'eski'
          ? [{ createdAt: 'asc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'desc' }];
    const stageKeys = Object.keys(ADMIN_ORDER_STAGES) as AdminOrderStage[];

    const [total, rows, attention, all, ...perStage] = await Promise.all([
      this.prisma.orderPackage.count({ where: filter }),
      this.prisma.orderPackage.findMany({
        where: filter,
        select: ROW_SELECT,
        orderBy,
        skip: (query.page - 1) * ADMIN_ORDERS_PAGE_SIZE,
        take: ADMIN_ORDERS_PAGE_SIZE,
      }),
      this.attentionCounts(today),
      this.prisma.orderPackage.count({ where: base }),
      ...stageKeys.map((st) => this.prisma.orderPackage.count({ where: stageWhere(st) })),
    ]);

    // Kalem sayısı yalnız bu sayfadaki paketler için: satır seçimindeki `_count` bütün kalem tablosunu toplardı (karar #117)
    const itemGroups = await this.prisma.orderItem.groupBy({
      by: ['packageId'],
      where: { packageId: { in: rows.map((r) => r.id) } },
      _count: { _all: true },
    });
    const itemCounts = new Map(itemGroups.map((g) => [g.packageId, g._count._all]));

    return {
      items: rows.map((r) => this.toRow(r, today, itemCounts.get(r.id) ?? 0)),
      total,
      page: query.page,
      pageSize: ADMIN_ORDERS_PAGE_SIZE,
      attention,
      stages: { tumu: all, ...Object.fromEntries(stageKeys.map((st, i) => [st, perStage[i]!])) } as AdminOrdersPage['stages'],
    };
  }

  async summary(): Promise<AdminOrdersSummary> {
    await this.sweeper.sweepIfDue();
    const today = istanbulDay(new Date());
    const [orders, open, attention, unshipped, oldestDispute] = await Promise.all([
      this.prisma.order.aggregate({ where: { createdAt: { gte: dayStart(today) } }, _count: { _all: true }, _sum: { installmentTotal: true } }),
      this.prisma.orderPackage.count({ where: { status: { in: [...OPEN_PACKAGE_STATUSES] } } }),
      this.attentionCounts(today),
      this.prisma.orderPackage.groupBy({ by: ['shipBy'], where: { status: { in: UNSHIPPED } }, _count: { _all: true } }),
      this.prisma.dispute.findFirst({ where: { resolvedAt: null }, orderBy: { openedAt: 'asc' }, select: { openedAt: true } }),
    ]);
    const todayIso = isoDay(today);
    let toShip = 0;
    let dueToday = 0;
    let cancelTomorrow = 0;
    for (const g of unshipped) {
      const n = g._count._all;
      const day = dbDay(g.shipBy);
      toShip += n;
      if (isoDay(day) === todayIso) dueToday += n;
      // Kendiliğinden iptal günü bugünse bugün bitince (yarın) iptal edilir
      if (isoDay(autoCancelDay(day)) === todayIso) cancelTomorrow += n;
    }
    return {
      today: { orders: orders._count._all, total: orders._sum.installmentTotal?.toNumber() ?? 0 },
      open,
      attention,
      toShip,
      dueToday,
      cancelTomorrow,
      nextDecideDay: oldestDispute ? isoDay(autoDisputeDecideDay(oldestDispute.openedAt)) : null,
    };
  }

  async detail(viewer: AuthUser, number: string): Promise<AdminOrderDetail> {
    await this.sweeper.sweepIfDue();
    const o = await this.prisma.order.findUnique({
      where: { number },
      select: {
        number: true,
        createdAt: true,
        legalVersion: true,
        itemsTotal: true,
        shippingTotal: true,
        total: true,
        installments: true,
        installmentTotal: true,
        cardBrand: true,
        cardBank: true,
        cardLast4: true,
        shippingAddress: true,
        billingAddress: true,
        invoice: true,
        buyer: { select: { ...PARTY_SELECT, email: true, createdAt: true } },
        packages: {
          orderBy: { createdAt: 'asc' },
          select: {
            ...PACKAGE_CORE_SELECT,
            seller: { select: { ...PARTY_SELECT, sellerHandle: true, email: true, phone: true } },
          },
        },
        notes: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, createdAt: true, text: true, author: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    if (!o) throw orderNotFound();
    const shares = paidShares(o);
    const packageIds = o.packages.map((p) => p.id);
    const sellerIds = [...new Set(o.packages.map((p) => p.seller.id))];
    const [buyerOrders, buyerReturns, notices, cards] = await Promise.all([
      this.prisma.order.count({ where: { buyerId: o.buyer.id } }),
      this.prisma.orderPackage.count({ where: { returns: { some: { status: 'REFUNDED' } }, order: { buyerId: o.buyer.id } } }),
      // Paketin bildirim kaydı (karar #93): tür, kime, ne zaman, e-posta gitti mi. Konu ve içerik değil.
      this.prisma.notification.findMany({
        where: { targetId: { in: packageIds }, userId: { in: [o.buyer.id, ...sellerIds] } },
        select: { targetId: true, userId: true, type: true, createdAt: true, emailedAt: true, emailPending: true, emailAttempts: true, readAt: true },
        orderBy: { createdAt: 'asc' },
        take: 200,
      }),
      Promise.all(sellerIds.map(async (id) => [id, await sellerScorecard(this.prisma, id)] as const)),
    ]);
    const cardOf = new Map(cards);
    const today = istanbulDay(new Date());
    const isParty = o.buyer.id === viewer.id || o.packages.some((p) => p.seller.id === viewer.id);
    const shipping = o.shippingAddress as unknown as AddressSnapshot;
    const billing = o.billingAddress as unknown as AddressSnapshot;

    return {
      number: o.number,
      createdAt: o.createdAt.toISOString(),
      legalVersion: o.legalVersion,
      buyer: {
        ...party(o.buyer),
        email: o.buyer.email,
        orders: buyerOrders,
        returns: buyerReturns,
        memberSince: o.buyer.createdAt.toISOString(),
      },
      shippingAddress: shipping,
      billingAddress: sameAddress(shipping, billing) ? null : billing,
      invoice: (o.invoice as AdminOrderDetail['invoice']) ?? null,
      payment: {
        cardBrand: o.cardBrand,
        cardBank: o.cardBank,
        cardLast4: o.cardLast4,
        installments: o.installments,
        itemsTotal: o.itemsTotal.toNumber(),
        shippingTotal: o.shippingTotal.toNumber(),
        total: o.total.toNumber(),
        installmentTotal: o.installmentTotal.toNumber(),
      },
      packages: o.packages.map((p) => {
        const status = p.status as PackageStatus;
        const unshipped = UNSHIPPED.includes(status);
        const view = packageCoreView(p, shares.get(p.id) ?? p.itemsTotal.toNumber() + p.shippingFee.toNumber());
        const disputed = [...view.returns.flatMap((r) => r.disputes), view.issue?.dispute].some((d) => d && !d.decision);
        const inTransit = IN_TRANSIT.includes(status) && !disputed;
        return {
          ...view,
          seller: {
            ...party(p.seller),
            handle: p.seller.sellerHandle,
            email: p.seller.email,
            phone: p.seller.phone,
            card: (() => {
              const c = cardOf.get(p.seller.id);
              return {
                sales: c?.sales ?? 0,
                onTimeRate: c?.onTimeRate ?? null,
                cancels: (c?.sellerCancels ?? 0) + (c?.lateCancels ?? 0),
                returnRate: c?.returnRate ?? null,
              };
            })(),
          },
          notices: notices
            .filter((n) => n.targetId === p.id)
            .map(
              (n): PackageNoticeLog => ({
                at: n.createdAt.toISOString(),
                to: n.userId === o.buyer.id ? 'BUYER' : 'SELLER',
                type: n.type as PackageNoticeLog['type'],
                emailedAt: n.emailedAt?.toISOString() ?? null,
                emailPending: n.emailPending,
                emailFailed: n.emailedAt === null && !n.emailPending && n.emailAttempts > 0,
                read: n.readAt !== null,
              }),
            ),
          lateDays: lateDays(status, p.shipBy, today),
          autoCancelDay: unshipped ? isoDay(autoCancelDay(dbDay(p.shipBy))) : null,
          can: {
            cancel: !isParty && (unshipped || inTransit) && can(viewer, 'order.cancel'),
            deliver: !isParty && inTransit && can(viewer, 'order.deliver'),
            decide: !isParty && disputed && can(viewer, 'order.dispute'),
          },
        };
      }),
      notes: o.notes.map((n) => toNote(n)),
      conflict: isParty,
    };
  }

  /**
   * Paketi iptal: tutar iade edilir, iki tarafa bildirim; gerekçe ve not iki tarafa gösterilir. Kargoya verilmemiş pakette stok geri gelir;
   * kargodaki ya da ulaşmayan pakette gelmez (karar #125). Açık anlaşmazlık varsa önce karar verilir.
   */
  cancel(viewer: AuthUser, id: string, input: AdminCancelPackageInput): Promise<void> {
    return this.act(viewer, id, async (tx, p, now) => {
      if (IN_TRANSIT.includes(p.status)) {
        if (openDispute(p)) throw stateChanged();
        await refundPackage(tx, p, { actor: 'PLATFORM', actorId: viewer.id, at: now, reason: input.reason, note: input.note });
        return { action: 'order.refund', reason: input.note, metadata: { reason: input.reason } };
      }
      // Kargoya verilmemiş paket "ulaşmadı" olamaz (o gerekçede stok da geri gelmezdi)
      if (input.reason === 'NOT_DELIVERED') {
        throw new ApiException(422, 'REASON_NOT_ALLOWED', `"${PLATFORM_CANCEL_REASONS.NOT_DELIVERED}" yalnız kargoya verilmiş pakette seçilebilir.`);
      }
      await transition(tx, p, {
        action: 'CANCEL',
        actor: 'PLATFORM',
        actorId: viewer.id,
        at: now,
        data: { cancelledAt: now, cancelledBy: 'PLATFORM', cancelReason: input.reason, cancelNote: input.note },
        event: { reason: input.reason },
      });
      return { action: 'order.cancel', reason: input.note, metadata: { reason: input.reason } };
    });
  }

  /** Takılı kalan kargoyu Teslim edildi say (iade süresi şimdiden başlar); not yalnız işlem geçmişinde */
  deliver(viewer: AuthUser, id: string, input: AdminDeliverPackageInput): Promise<void> {
    return this.act(viewer, id, async (tx, p, now) => {
      if (openDispute(p)) throw stateChanged();
      await deliverPackage(tx, p, { actor: 'PLATFORM', actorId: viewer.id, at: now });
      return { action: 'order.deliver', reason: input.note, metadata: {} };
    });
  }

  /** Açık anlaşmazlığı karara bağla (sonuçları `decideDispute`ta). Gerekçe iki tarafa gösterilir, iki tarafa bildirim gider. */
  decide(viewer: AuthUser, id: string, input: DisputeDecisionInput): Promise<void> {
    return this.act(viewer, id, async (tx, p, now) => {
      const kind = openDispute(p)?.kind;
      if (!kind) throw stateChanged();
      await decideDispute(tx, p, { outcome: input.outcome, by: 'PLATFORM', note: input.note, at: now }, viewer.id);
      return { action: input.outcome === 'BUYER' ? 'order.dispute-buyer' : 'order.dispute-seller', reason: input.note, metadata: { kind } };
    });
  }

  /** Yönetimin iç notu: yalnız yöneticiler görür; düzenlenmez, silinmez */
  async addNote(viewer: AuthUser, number: string, input: OrderNoteInput): Promise<AdminOrderNote> {
    const o = await this.prisma.order.findUnique({
      where: { number },
      select: { id: true, buyerId: true, packages: { select: { sellerId: true } } },
    });
    if (!o) throw orderNotFound();
    if (o.buyerId === viewer.id || o.packages.some((p) => p.sellerId === viewer.id)) throw conflict();
    const note = await this.prisma.orderNote.create({
      data: { orderId: o.id, authorId: viewer.id, text: input.text },
      select: { id: true, createdAt: true, text: true, author: { select: { firstName: true, lastName: true } } },
    });
    return toNote(note);
  }

  // ───────────────────────── iç yardımcılar ─────────────────────────

  /** Paketi kilitler, taraf mı bakar, işi yapar ve işlem geçmişine yazar (hepsi tek işlemde) */
  private async act(
    viewer: AuthUser,
    id: string,
    work: (
      tx: Prisma.TransactionClient,
      p: LockedPackage,
      now: Date,
    ) => Promise<{ action: string; reason: string; metadata: Record<string, string> }>,
  ): Promise<void> {
    // Önce vakti gelmiş kendiliğinden geçiş (ayrı işlem): yönetici güncel duruma göre işlem yapsın
    await catchUpPackage(this.prisma, id);
    await this.prisma.$transaction(async (tx) => {
      const p = await lockPackage(tx, id);
      if (!p) throw packageNotFound();
      if (isOrderParty(p, viewer.id)) throw conflict();
      const now = new Date();
      const done = await work(tx, p, now);
      await tx.auditLog.create({
        data: {
          actorId: viewer.id,
          action: done.action,
          targetType: AUDIT_TARGET,
          targetId: p.order.id,
          reason: done.reason,
          metadata: { number: p.order.number, packageId: p.id, ...done.metadata },
          createdAt: now,
        },
      });
    });
  }

  private attentionWhere(kind: AdminOrderAttention, today: CalendarDay): Prisma.OrderPackageWhereInput {
    switch (kind) {
      case 'gecikme':
        return { status: { in: UNSHIPPED }, shipBy: { lt: dbDate(today) } };
      case 'itiraz':
        return { disputes: { some: { resolvedAt: null } } };
      case 'askida':
        return { status: { in: UNSHIPPED }, seller: { status: { in: INACTIVE_SELLER } } };
    }
  }

  private async attentionCounts(today: CalendarDay): Promise<Record<AdminOrderAttention, number>> {
    const [gecikme, itiraz, askida] = await Promise.all(
      (['gecikme', 'itiraz', 'askida'] as const).map((k) => this.prisma.orderPackage.count({ where: this.attentionWhere(k, today) })),
    );
    return { gecikme: gecikme!, itiraz: itiraz!, askida: askida! };
  }

  /**
   * Arama: "SP-12345678" ya da rakamlar sipariş numarasında; öbür sözler alıcı ya da satıcı adında (Türkçe harf duyarsız), e-postasında
   * ve kargo takip numarasında.
   */
  private async searchWhere(q: string): Promise<Prisma.OrderPackageWhereInput> {
    const digits = q.replace(/^sp-?/i, '');
    if (/^\d{3,8}$/.test(digits)) return { order: { number: { contains: digits } } };
    const folded = foldForSearch(q);
    const people = folded
      ? await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "User"
          WHERE ${foldedSql(Prisma.sql`"firstName" || ' ' || "lastName"`)} LIKE ${likePattern(folded)}
            OR lower("email") LIKE ${likePattern(q.trim().toLowerCase())}
          LIMIT ${NAME_MATCH_LIMIT}`
      : [];
    const ids = people.map((p) => p.id);
    return {
      OR: [
        ...(ids.length ? [{ sellerId: { in: ids } }, { order: { buyerId: { in: ids } } }] : []),
        { trackingNo: { contains: q.trim(), mode: 'insensitive' } },
      ],
    };
  }

  private toRow(r: Prisma.OrderPackageGetPayload<{ select: typeof ROW_SELECT }>, today: CalendarDay, itemCount: number): AdminPackageRow {
    const status = r.status as PackageStatus;
    const shares = paidShares(r.order);
    const first = r.items[0];
    const last = r.events[0];
    return {
      id: r.id,
      orderNumber: r.order.number,
      createdAt: r.order.createdAt.toISOString(),
      status,
      buyer: party(r.order.buyer),
      seller: party(r.seller),
      title: first?.title ?? '',
      thumbUrl: first?.coverPhotoId ? photoUrl(first.coverPhotoId, 'sm') : null,
      itemCount,
      paidTotal: shares.get(r.id) ?? 0,
      shipBy: isoDay(dbDay(r.shipBy)),
      carrier: carrierName(r.carrier),
      trackingNo: r.trackingNo,
      lateDays: lateDays(status, r.shipBy, today),
      dispute: r.disputes.some((d) => d.resolvedAt === null) ? 'OPEN' : r.disputes.length ? 'DECIDED' : null,
      lastEvent: last
        ? { at: last.createdAt.toISOString(), actor: last.actor as PackageActor, status: last.toStatus as PackageStatus }
        : { at: r.order.createdAt.toISOString(), actor: 'BUYER', status },
    };
  }
}

/** Kargoya verilmemiş pakette son gün geçtiyse kaç gün geçti */
function lateDays(status: PackageStatus, shipBy: Date, today: CalendarDay): number | null {
  if (!UNSHIPPED.includes(status)) return null;
  const days = Math.round((dbDate(today).getTime() - shipBy.getTime()) / DAY_MS);
  return days > 0 ? days : null;
}

function sameAddress(a: AddressSnapshot, b: AddressSnapshot): boolean {
  const keys = ['title', 'fullName', 'phone', 'city', 'district', 'neighborhood', 'line'] as const;
  return keys.every((k) => a[k] === b[k]);
}

function toNote(n: { id: string; createdAt: Date; text: string; author: { firstName: string; lastName: string } }): AdminOrderNote {
  return { id: n.id, at: n.createdAt.toISOString(), author: fullName(n.author), text: n.text };
}
