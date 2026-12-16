import {
  STOCK_RETURNING_STATUSES,
  autoDeliverAt,
  autoReturnApproveDay,
  dayAfter,
  istanbulDay,
  canPackageTransition,
  packageTargetStatus,
  returnPolicyOf,
  type PackageAction,
  type PackageActor,
  type NotificationType,
  type PackageStatus,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiException } from '../common/api-exception.js';
import { notify } from '../notifications/notify.js';

/**
 * Karar #86 · paket durum geçişlerinin TEK yolu. Alıcı ve satıcı işlemleri ile kendiliğinden geçişler (sistem) hep
 * buradan geçer:
 *   1. `lockPackage`: paket satırı kilitlenir (`FOR UPDATE`), durum kilitten SONRA okunur. Aynı pakete aynı anda gelen iki işlemden
 *      ikincisi birincinin sonucunu görür (ör. alıcı iptal ederken satıcı kargoya verdi: biri 409 alır).
 *   2. `transition`: durum makinesi (`canPackageTransition`) denetlenir, paket güncellenir, geçmişe satır yazılır; iptal ve onaylanan
 *      iadede stok ilana geri eklenir (ham SQL: ilanın içerik sürümü ve updatedAt değişmez, karar #73).
 * Yetki (paket kimin?) çağıranın işidir: kilitli kayıttaki `buyerId` / `sellerId`'ye bakar, başkasınınkine 404 döner.
 */

export const LOCKED_PACKAGE_SELECT = {
  id: true,
  status: true,
  sellerId: true,
  shipBy: true,
  shippedAt: true,
  deliveredAt: true,
  returnRequestedAt: true,
  returnRejectedAt: true,
  order: { select: { buyerId: true } },
  items: { select: { listingId: true, quantity: true, condition: true, title: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.OrderPackageSelect;

export type LockedPackage = Prisma.OrderPackageGetPayload<{ select: typeof LOCKED_PACKAGE_SELECT }>;

export async function lockPackage(tx: Prisma.TransactionClient, id: string): Promise<LockedPackage | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OrderPackage" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (!rows.length) return null;
  return tx.orderPackage.findUnique({ where: { id }, select: LOCKED_PACKAGE_SELECT });
}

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
}

export async function transition(tx: Prisma.TransactionClient, p: LockedPackage, input: TransitionInput): Promise<PackageStatus> {
  const from = p.status as PackageStatus;
  if (!canPackageTransition(input.action, from, input.actor)) throw stateChanged();
  const to = packageTargetStatus(input.action);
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

  // İptal ve onaylanan iade: adet ilana geri döner. Stok sınırı 999 (CHECK): üstüne çıkmaz.
  if (STOCK_RETURNING_STATUSES.includes(to)) {
    for (const i of p.items) {
      await tx.$executeRaw`UPDATE "Listing" SET "stock" = LEAST("stock" + ${i.quantity}, 999) WHERE "id" = ${i.listingId}::uuid`;
    }
  }

  // Karar #90: karşı tarafa bildirim (kargodayken takip no düzeltmesi yeni olay değildir)
  const notice = packageNotice(input.action, input.actor, from);
  if (notice) {
    await notify(
      tx,
      { userId: notice.to === 'SELLER' ? p.sellerId : p.order.buyerId, type: notice.type, subject: packageSubject(p.items), targetId: p.id, at },
      input.actorId,
    );
  }
  return to;
}

/** Hangi geçişte kime hangi bildirim gider (yoksa null) */
function packageNotice(action: PackageAction, actor: PackageActor, from: PackageStatus): { to: 'BUYER' | 'SELLER'; type: NotificationType } | null {
  switch (action) {
    case 'SHIP':
      return from === 'SHIPPED' ? null : { to: 'BUYER', type: 'ORDER_SHIPPED' };
    case 'CANCEL':
      if (actor === 'BUYER') return { to: 'SELLER', type: 'ORDER_CANCELLED_BY_BUYER' };
      return actor === 'SELLER' ? { to: 'BUYER', type: 'ORDER_CANCELLED_BY_SELLER' } : null;
    case 'REQUEST_RETURN':
      return { to: 'SELLER', type: 'RETURN_REQUESTED' };
    case 'APPROVE_RETURN':
      return { to: 'BUYER', type: 'RETURN_APPROVED' };
    case 'REJECT_RETURN':
      return { to: 'BUYER', type: 'RETURN_REJECTED' };
    default:
      return null;
  }
}

/** Paketin konusu: tek ürünse adı, çoksa "ad ve N ürün daha" */
export function packageSubject(items: readonly { title: string }[]): string {
  const first = items[0]?.title ?? 'Sipariş';
  return items.length > 1 ? `${first} ve ${items.length - 1} ürün daha` : first;
}

/**
 * Vakti gelmiş kendiliğinden geçişi uygular: kargodan 14 gün geçtiyse Teslim edildi (teslim anı kargo + 14 gün),
 * iade isteğine 3 iş günü yanıt verilmediyse İade edildi. Tarama (`OrderSweeper`) ve kullanıcı işlemleri aynı kuralı kullanır: kullanıcı
 * işleminden ÖNCE ayrı bir işlemde çağrılır, böylece taramanın gecikmesi süreyi uzatmaz (süresi dolmuş iade reddedilemez, geç basılan
 * "Teslim aldım" iade süresini ileri taşımaz). Paket kilitli olmalı. Geçiş olduysa true.
 */
export async function applyDueTransition(tx: Prisma.TransactionClient, p: LockedPackage, now: Date): Promise<boolean> {
  if (p.status === 'SHIPPED' && p.shippedAt && autoDeliverAt(p.shippedAt) <= now) {
    const at = autoDeliverAt(p.shippedAt);
    await transition(tx, p, { action: 'DELIVER', actor: 'SYSTEM', actorId: null, at, data: { deliveredAt: at } });
    return true;
  }
  if (p.status === 'RETURN_REQUESTED' && p.returnRequestedAt && dayAfter(istanbulDay(now), autoReturnApproveDay(p.returnRequestedAt))) {
    await transition(tx, p, { action: 'APPROVE_RETURN', actor: 'SYSTEM', actorId: null, at: now, data: { returnedAt: now } });
    return true;
  }
  return false;
}

/** Kullanıcı işleminden önce: paketi kilitleyip vakti gelmiş geçişi ayrı işlemde uygular (sonraki işlem hata verse de kalıcı) */
export async function catchUpPackage(prisma: { $transaction: <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T> }, id: string) {
  await prisma.$transaction(async (tx) => {
    const p = await lockPackage(tx, id);
    if (p) await applyDueTransition(tx, p, new Date());
  });
}
