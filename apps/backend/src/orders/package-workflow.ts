import {
  autoCancelDay,
  autoDeliverAt,
  autoDisputeDecideDay,
  autoReturnApproveDay,
  autoReturnRefundDay,
  canPackageTransition,
  dayAfter,
  istanbulDay,
  missingAnswerDay,
  packageTargetStatus,
  restocksOnCancel,
  returnPolicyOf,
  returnShipDay,
  type CalendarDay,
  type NotificationType,
  type PackageAction,
  type PackageActor,
  type PackageStatus,
  type ReturnAddress,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiException } from '../common/api-exception.js';
import { notify } from '../notifications/notify.js';
import { dbDay } from './package-view.js';

/**
 * Karar #86 · paket durum geçişlerinin TEK yolu. Alıcı ve satıcı işlemleri ile kendiliğinden geçişler (sistem) hep
 * buradan geçer:
 *   1. `lockPackage`: paket satırı kilitlenir (`FOR UPDATE`), durum kilitten SONRA okunur. Aynı pakete aynı anda gelen iki işlemden
 *      ikincisi birincinin sonucunu görür (ör. alıcı iptal ederken satıcı kargoya verdi: biri 409 alır).
 *   2. `transition`: durum makinesi (`canPackageTransition`) denetlenir, paket güncellenir, geçmişe satır yazılır; iptalde
 *      gerekçe uygunsa stok ilana geri eklenir (`restocksOnCancel`; ham SQL: ilanın içerik sürümü ve updatedAt değişmez, karar #73).
 * Yetki (paket kimin?) çağıranın işidir: kilitli kayıttaki `buyerId` / `sellerId`'ye bakar, başkasınınkine 404 döner.
 * Karar #92 · Sepotto (PLATFORM) da aynı yoldan geçer: yönetim müdahalesi ve kendiliğinden iptal / anlaşmazlık kararı.
 * Karar #124, #125 · iade, "ulaşmadı" bildirimi ve anlaşmazlık kayıtları da yalnız paket kilitliyken değişir.
 */

export const LOCKED_PACKAGE_SELECT = {
  id: true,
  status: true,
  sellerId: true,
  shipBy: true,
  shippedAt: true,
  deliveredAt: true,
  carrier: true,
  order: { select: { id: true, buyerId: true, number: true, packages: { select: { sellerId: true } } } },
  items: {
    select: { id: true, listingId: true, quantity: true, returnedQuantity: true, condition: true, title: true },
    orderBy: { id: 'asc' },
  },
  returns: {
    select: {
      id: true,
      status: true,
      requestedAt: true,
      rejectedAt: true,
      approvedAt: true,
      shippedAt: true,
      closedAt: true,
      items: { select: { itemId: true, quantity: true } },
      disputes: { select: { id: true, openedAt: true, resolvedAt: true } },
    },
    orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
  },
  // Yalnız açık olanlar: en çok birer tane (kısmi tekil indeksler)
  issues: { where: { resolvedAt: null }, select: { id: true, openedAt: true } },
  disputes: { where: { resolvedAt: null }, select: { id: true, kind: true, openedAt: true, returnId: true, issueId: true } },
} satisfies Prisma.OrderPackageSelect;

export type LockedPackage = Prisma.OrderPackageGetPayload<{ select: typeof LOCKED_PACKAGE_SELECT }>;
export type LockedReturn = LockedPackage['returns'][number];

const ACTIVE_RETURN: readonly string[] = ['REQUESTED', 'APPROVED', 'SHIPPED'];
/** Süren iade (en çok bir tane) */
export const activeReturn = (p: Pick<LockedPackage, 'returns'>) => p.returns.find((r) => ACTIVE_RETURN.includes(r.status)) ?? null;
export const openIssue = (p: Pick<LockedPackage, 'issues'>) => p.issues[0] ?? null;
/** Sepotto'nun kararını bekleyen anlaşmazlık (en çok bir tane) */
export const openDispute = (p: Pick<LockedPackage, 'disputes'>) => p.disputes[0] ?? null;

export async function lockPackage(tx: Prisma.TransactionClient, id: string): Promise<LockedPackage | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OrderPackage" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (!rows.length) return null;
  return tx.orderPackage.findUnique({ where: { id }, select: LOCKED_PACKAGE_SELECT });
}

/** Siparişin alıcısı ya da HERHANGİ bir paketinin satıcısı: yönetici böyle siparişin hiçbir paketine dokunmaz (karar #92, #96) */
export const isOrderParty = (p: Pick<LockedPackage, 'order'>, userId: string) =>
  p.order.buyerId === userId || p.order.packages.some((x) => x.sellerId === userId);

export const packageNotFound = () => new ApiException(404, 'PACKAGE_NOT_FOUND', 'Sipariş bulunamadı.');

/**
 * İşlem paketin şu anki durumunda yapılamaz: ya durum o arada değişti (başka sekme, karşı taraf, kendiliğinden geçiş) ya da işlem bu
 * durumda hiç yoktur. Sunucu ikisini ayıramaz (istemcinin gördüğü durum gelmez): mesaj ikisinde de doğru olanı söyler.
 */
export const stateChanged = () =>
  new ApiException(409, 'PACKAGE_STATE_CHANGED', 'Bu işlem siparişin şu anki durumunda yapılamaz. Güncel hâline bakın.');

export const policyOf = (p: Pick<LockedPackage, 'items'>) => returnPolicyOf(p.items.map((i) => i.condition));

interface TransitionInput {
  action: PackageAction;
  actor: PackageActor;
  /** Sistem geçişinde boş */
  actorId: string | null;
  /** Durumla birlikte yazılacak alanlar (zaman, gerekçe, kargo) */
  data?: Prisma.OrderPackageUpdateManyMutationInput;
  /** Geçmişe yazılan gerekçe ve (kargo adımında) firma + takip no */
  event?: { reason?: string | null; carrier?: string | null; trackingNo?: string | null };
  at?: Date;
  /** İade edilince pakette alıcıda kalan ürün var */
  partial?: boolean;
  /** Sepotto'nun (ya da süresi dolan) kararıyla: iki tarafa "karar verildi" bildirimi gider */
  decided?: boolean;
}

export async function transition(tx: Prisma.TransactionClient, p: LockedPackage, input: TransitionInput): Promise<PackageStatus> {
  const from = p.status as PackageStatus;
  if (!canPackageTransition(input.action, from, input.actor)) throw stateChanged();
  const to = packageTargetStatus(input.action, input.partial);
  const at = input.at ?? new Date();

  // Durum koşullu yazılır: kilit altında zaten değişemez; yine de beklenen durum dışında hiçbir şey yazılmasın
  const n = await tx.orderPackage.updateMany({
    where: { id: p.id, status: from },
    data: { ...input.data, status: to },
  });
  if (n.count !== 1) throw stateChanged();

  await tx.orderPackageEvent.create({
    data: {
      packageId: p.id,
      action: input.action,
      fromStatus: from,
      toStatus: to,
      actor: input.actor,
      actorId: input.actorId,
      reason: input.event?.reason ?? null,
      carrier: input.event?.carrier ?? null,
      trackingNo: input.event?.trackingNo ?? null,
      createdAt: at,
    },
  });

  // Kargoya verilmeden iptal: ürün satıcıda duruyorsa adet ilana geri döner. Stok sınırı 999 (CHECK): üstüne çıkmaz.
  if (input.action === 'CANCEL' && restocksOnCancel(input.event?.reason)) {
    for (const i of p.items) await restock(tx, i.listingId, i.quantity);
  }

  // Karar #90: karşı tarafa bildirim (kargodayken takip no düzeltmesi yeni olay değildir). Karar #92: Sepotto'nun işleminde iki tarafa.
  const notices = input.decided ? DECIDED_NOTICES : packageNotices(input.action, input.actor, from);
  for (const notice of notices) {
    await notifyParty(tx, p, notice.to, notice.type, at, input.actorId);
  }
  return to;
}

const restock = (tx: Prisma.TransactionClient, listingId: string, quantity: number) =>
  tx.$executeRaw`UPDATE "Listing" SET "stock" = LEAST("stock" + ${quantity}, 999) WHERE "id" = ${listingId}::uuid`;

type Party = 'BUYER' | 'SELLER';

/** Paketin tarafına bildirim (konu ürün adı, hedef paket) */
export async function notifyParty(tx: Prisma.TransactionClient, p: LockedPackage, to: Party, type: NotificationType, at: Date, actorId: string | null) {
  await notify(tx, { userId: to === 'SELLER' ? p.sellerId : p.order.buyerId, type, subject: packageSubject(p.items), targetId: p.id, at }, actorId);
}

const DECIDED_NOTICES: { to: Party; type: NotificationType }[] = [
  { to: 'BUYER', type: 'DISPUTE_DECIDED' },
  { to: 'SELLER', type: 'SALE_DISPUTE_DECIDED' },
];

/** Hangi geçişte kime hangi bildirim gider */
function packageNotices(action: PackageAction, actor: PackageActor, from: PackageStatus): { to: Party; type: NotificationType }[] {
  switch (action) {
    case 'SHIP':
      return from === 'SHIPPED' ? [] : [{ to: 'BUYER', type: 'ORDER_SHIPPED' }];
    case 'CANCEL':
      if (actor === 'BUYER') return [{ to: 'SELLER', type: 'ORDER_CANCELLED_BY_BUYER' }];
      if (actor === 'SELLER') return [{ to: 'BUYER', type: 'ORDER_CANCELLED_BY_SELLER' }];
      // Sepotto ya da kendiliğinden (satıcı geç kaldı): iki taraf
      return CANCELLED_BY_SEPOTTO;
    case 'REFUND_PACKAGE':
      return actor === 'SELLER' ? [{ to: 'BUYER', type: 'PACKAGE_REFUNDED' }] : CANCELLED_BY_SEPOTTO;
    case 'DELIVER':
      if (actor === 'PLATFORM') return [{ to: 'BUYER', type: 'ORDER_MARKED_DELIVERED' }];
      return from === 'NOT_DELIVERED' ? [{ to: 'SELLER', type: 'PACKAGE_ARRIVED' }] : [];
    case 'REPORT_MISSING':
      return [{ to: 'SELLER', type: 'PACKAGE_MISSING' }];
    case 'RESEND':
      return [{ to: 'BUYER', type: 'PACKAGE_RESENT' }];
    case 'REQUEST_RETURN':
      return [{ to: 'SELLER', type: 'RETURN_REQUESTED' }];
    case 'APPROVE_RETURN':
      return [
        { to: 'BUYER', type: 'RETURN_APPROVED' },
        ...(actor === 'SYSTEM' ? [{ to: 'SELLER', type: 'SALE_RETURN_APPROVED' } as const] : []),
      ];
    case 'REJECT_RETURN':
      return [{ to: 'BUYER', type: 'RETURN_REJECTED' }];
    case 'WITHDRAW_RETURN':
      return [
        { to: 'SELLER', type: 'RETURN_WITHDRAWN' },
        ...(actor === 'SYSTEM' ? [{ to: 'BUYER', type: 'RETURN_LAPSED' } as const] : []),
      ];
    case 'SHIP_RETURN':
      return from === 'RETURN_SHIPPED' ? [] : [{ to: 'SELLER', type: 'RETURN_SENT_BACK' }];
    case 'REFUND_RETURN':
      return [
        { to: 'BUYER', type: 'RETURN_REFUNDED' },
        ...(actor === 'SELLER' ? [] : [{ to: 'SELLER', type: 'SALE_RETURN_REFUNDED' } as const]),
      ];
    case 'GRANT_RETURN':
    case 'DENY_RETURN':
      return DECIDED_NOTICES;
    case 'PREPARE':
      return [];
  }
}

const CANCELLED_BY_SEPOTTO: { to: Party; type: NotificationType }[] = [
  { to: 'BUYER', type: 'ORDER_CANCELLED_BY_SEPOTTO' },
  { to: 'SELLER', type: 'SALE_CANCELLED_BY_SEPOTTO' },
];

/** Paketin konusu: tek ürünse adı, çoksa "ad ve N ürün daha" */
export function packageSubject(items: readonly { title: string }[]): string {
  const first = items[0]?.title ?? 'Sipariş';
  return items.length > 1 ? `${first} ve ${items.length - 1} ürün daha` : first;
}

interface Doer {
  actor: PackageActor;
  actorId: string | null;
  at: Date;
  /** Sepotto'nun ya da süresi dolan anlaşmazlığın kararıyla */
  decided?: boolean;
}

/** Karar #124 · iadenin tutarı ödenir: adetler iade edilmiş yazılır, istenirse stok artar; pakette ürün kaldıysa paket Teslim edildi'ye döner */
export async function refundReturn(tx: Prisma.TransactionClient, p: LockedPackage, r: LockedReturn, by: Doer & { restock?: boolean }): Promise<void> {
  await updateReturn(tx, r, { status: 'REFUNDED', closedAt: by.at, restocked: by.restock ?? false });
  const back = new Map(r.items.map((i) => [i.itemId, i.quantity]));
  for (const i of p.items) {
    const n = back.get(i.id);
    if (!n) continue;
    await tx.orderItem.update({ where: { id: i.id }, data: { returnedQuantity: { increment: n } }, select: { id: true } });
    if (by.restock) await restock(tx, i.listingId, n);
  }
  const partial = p.items.some((i) => i.returnedQuantity + (back.get(i.id) ?? 0) < i.quantity);
  await transition(tx, p, { action: 'REFUND_RETURN', ...by, partial });
}

/** Satıcı adına onay (yanıt vermedi ya da Sepotto alıcıyı haklı buldu): iade adresi varsayılan adresi, kargo gönderdiği firma */
async function approveForSeller(tx: Prisma.TransactionClient, p: LockedPackage, r: LockedReturn, action: 'APPROVE_RETURN' | 'GRANT_RETURN', by: Doer) {
  const address = await tx.address.findFirst({
    where: { userId: p.sellerId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    select: RETURN_ADDRESS_SELECT,
  });
  // Ürünün gönderileceği yer yoksa alıcı bekletilmez: tutar ürün istenmeden ödenir
  if (!address || !p.carrier) return refundReturn(tx, p, r, by);
  await approveReturn(tx, p, r, action, { ...by, address, carrier: p.carrier });
}

/** Yalnız kargo etiketine gerekenler: telefon ve adresin adı iadeye yazılmaz */
export const RETURN_ADDRESS_SELECT = {
  fullName: true,
  city: true,
  district: true,
  neighborhood: true,
  line: true,
} satisfies Prisma.AddressSelect;

export async function approveReturn(
  tx: Prisma.TransactionClient,
  p: LockedPackage,
  r: LockedReturn,
  action: 'APPROVE_RETURN' | 'GRANT_RETURN',
  { address, carrier, ...by }: Doer & { address: ReturnAddress; carrier: string },
): Promise<void> {
  await updateReturn(tx, r, { status: 'APPROVED', approvedAt: by.at, carrier, address });
  await transition(tx, p, { action, ...by, event: { carrier } });
}

/** İadenin kaydı beklenen hâldeyse değişir (paket kilidi altında zaten değişemez; yine de başka hiçbir şeyin üstüne yazılmasın) */
export async function updateReturn(tx: Prisma.TransactionClient, r: LockedReturn, data: Prisma.OrderReturnUpdateManyMutationInput): Promise<void> {
  const n = await tx.orderReturn.updateMany({ where: { id: r.id, status: r.status }, data });
  if (n.count !== 1) throw stateChanged();
}

/** Karar #125 · kargodaki ya da ulaşmayan paketin tutarı iade edilir; paket İptal olur, stok geri gelmez */
export async function refundPackage(tx: Prisma.TransactionClient, p: LockedPackage, by: Doer & { reason?: string; note?: string | null }): Promise<void> {
  const reason = by.reason ?? 'NOT_DELIVERED';
  await closeIssue(tx, p, by.at);
  await transition(tx, p, {
    action: 'REFUND_PACKAGE',
    actor: by.actor,
    actorId: by.actorId,
    at: by.at,
    decided: by.decided,
    data: { cancelledAt: by.at, cancelledBy: by.actor, cancelReason: reason, cancelNote: by.note?.slice(0, 300) ?? null },
    event: { reason },
  });
}

export async function closeIssue(tx: Prisma.TransactionClient, p: LockedPackage, at: Date): Promise<void> {
  const issue = openIssue(p);
  if (issue) await tx.deliveryIssue.updateMany({ where: { id: issue.id, resolvedAt: null }, data: { resolvedAt: at } });
}

/** Paket teslim edildi: açık "ulaşmadı" bildirimi ve onun anlaşmazlığı da kapanır (alıcı paketi aldığını söylediyse satıcı haklıdır) */
export async function deliverPackage(tx: Prisma.TransactionClient, p: LockedPackage, by: Doer): Promise<void> {
  const dispute = openDispute(p);
  if (dispute) await resolveDispute(tx, dispute.id, { outcome: 'SELLER', by: by.actor, at: by.at, note: null });
  await closeIssue(tx, p, by.at);
  await transition(tx, p, { action: 'DELIVER', ...by, data: { deliveredAt: by.at } });
}

export interface Decision {
  outcome: 'BUYER' | 'SELLER';
  by: PackageActor;
  note: string | null;
  at: Date;
}

async function resolveDispute(tx: Prisma.TransactionClient, id: string, d: Decision): Promise<void> {
  const n = await tx.dispute.updateMany({
    where: { id, resolvedAt: null },
    data: { resolvedAt: d.at, outcome: d.outcome, resolvedBy: d.by, decisionNote: d.note },
  });
  if (n.count !== 1) throw stateChanged();
}

/**
 * Açık anlaşmazlığın kararı (yönetici ya da süresi dolunca sistem):
 *   - Reddedilen iade: alıcı haklıysa iade onaylanır, alıcı ürünü gönderir; satıcı haklıysa ret geçerli kalır.
 *   - İade edilen üründe sorun: alıcı haklıysa tutar ödenir; satıcı haklıysa iade kabul edilmez.
 *   - Ulaşmayan paket: alıcı haklıysa tutar ödenir; satıcı haklıysa paket teslim edilmiş sayılır, iade süresi karardan başlar.
 */
export async function decideDispute(tx: Prisma.TransactionClient, p: LockedPackage, d: Decision, actorId: string | null): Promise<void> {
  const dispute = openDispute(p);
  if (!dispute) throw stateChanged();
  await resolveDispute(tx, dispute.id, d);
  const by: Doer = { actor: d.by, actorId, at: d.at, decided: true };
  const buyerWins = d.outcome === 'BUYER';
  if (dispute.kind === 'NOT_DELIVERED') {
    if (buyerWins) return refundPackage(tx, p, { ...by, note: d.note });
    await closeIssue(tx, p, d.at);
    await transition(tx, p, { action: 'DELIVER', ...by, data: { deliveredAt: d.at } });
    return;
  }
  const r = p.returns.find((x) => x.id === dispute.returnId);
  if (!r) throw stateChanged();
  if (dispute.kind === 'RETURN_REJECTED') {
    if (buyerWins) return approveForSeller(tx, p, r, 'GRANT_RETURN', by);
    // Ret geçerli: paketin durumu değişmez, yalnız haber verilir
    for (const n of DECIDED_NOTICES) await notifyParty(tx, p, n.to, n.type, d.at, actorId);
    return;
  }
  if (buyerWins) return refundReturn(tx, p, r, by);
  await updateReturn(tx, r, { status: 'REJECTED', rejectedAt: d.at });
  await transition(tx, p, { action: 'DENY_RETURN', ...by });
}

/** Vakti gelmiş işlem: geçişin adı ya da "ESCALATE" (ulaşmayan paket Sepotto'ya geçti) */
export type DueWork = PackageAction | 'ESCALATE';

/**
 * Vakti gelmiş kendiliğinden geçişi uygular (süreler `package-status.ts`te). Tarama (`OrderSweeper`) ve kullanıcı işlemleri aynı kuralı
 * kullanır: kullanıcı işleminden ÖNCE ayrı bir işlemde çağrılır, böylece taramanın gecikmesi süreyi uzatmaz (süresi dolmuş iade
 * reddedilemez, geç basılan "Teslim aldım" iade süresini ileri taşımaz). Paket kilitli olmalı. Yapılan işi döner, yoksa null.
 */
export async function applyDueTransition(tx: Prisma.TransactionClient, p: LockedPackage, now: Date): Promise<DueWork | null> {
  const today = istanbulDay(now);
  const past = (day: CalendarDay) => dayAfter(today, day);
  const by: Doer = { actor: 'SYSTEM', actorId: null, at: now };

  const dispute = openDispute(p);
  if (dispute) {
    if (!past(autoDisputeDecideDay(dispute.openedAt))) return null;
    await decideDispute(tx, p, { outcome: 'BUYER', by: 'SYSTEM', note: null, at: now }, null);
    return dispute.kind === 'NOT_DELIVERED' ? 'REFUND_PACKAGE' : dispute.kind === 'RETURN_PROBLEM' ? 'REFUND_RETURN' : 'GRANT_RETURN';
  }

  const r = activeReturn(p);
  switch (p.status) {
    case 'SHIPPED':
      if (!p.shippedAt || autoDeliverAt(p.shippedAt) > now) return null;
      await deliverPackage(tx, p, { ...by, at: autoDeliverAt(p.shippedAt) });
      return 'DELIVER';
    case 'PLACED':
    case 'PREPARING':
      if (!past(autoCancelDay(dbDay(p.shipBy)))) return null;
      await transition(tx, p, {
        action: 'CANCEL',
        ...by,
        data: { cancelledAt: now, cancelledBy: 'SYSTEM', cancelReason: 'SELLER_LATE', cancelNote: null },
        event: { reason: 'SELLER_LATE' },
      });
      return 'CANCEL';
    case 'NOT_DELIVERED': {
      const issue = openIssue(p);
      if (!issue || !past(missingAnswerDay(issue.openedAt))) return null;
      await tx.dispute.create({
        data: { packageId: p.id, issueId: issue.id, kind: 'NOT_DELIVERED', openedBy: 'SYSTEM', openedAt: now },
        select: { id: true },
      });
      await notifyParty(tx, p, 'BUYER', 'PACKAGE_ESCALATED', now, null);
      return 'ESCALATE';
    }
    case 'RETURN_REQUESTED':
      if (!r || !past(autoReturnApproveDay(r.requestedAt))) return null;
      await approveForSeller(tx, p, r, 'APPROVE_RETURN', by);
      return 'APPROVE_RETURN';
    case 'RETURN_APPROVED':
      if (!r?.approvedAt || !past(returnShipDay(r.approvedAt))) return null;
      await updateReturn(tx, r, { status: 'WITHDRAWN', closedAt: now });
      await transition(tx, p, { action: 'WITHDRAW_RETURN', ...by });
      return 'WITHDRAW_RETURN';
    case 'RETURN_SHIPPED':
      if (!r?.shippedAt || !past(autoReturnRefundDay(r.shippedAt))) return null;
      await refundReturn(tx, p, r, by);
      return 'REFUND_RETURN';
    default:
      return null;
  }
}

/** Kullanıcı işleminden önce: paketi kilitleyip vakti gelmiş geçişi ayrı işlemde uygular (sonraki işlem hata verse de kalıcı) */
export async function catchUpPackage(prisma: { $transaction: <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T> }, id: string) {
  await prisma.$transaction(async (tx) => {
    const p = await lockPackage(tx, id);
    if (p) await applyDueTransition(tx, p, new Date());
  });
}
