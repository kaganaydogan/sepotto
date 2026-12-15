import {
  STOCK_RETURNING_STATUSES,
  canPackageTransition,
  packageTargetStatus,
  returnPolicyOf,
  type PackageAction,
  type PackageActor,
  type PackageStatus,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { ApiException } from '../common/api-exception.js';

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
  items: { select: { listingId: true, quantity: true, condition: true } },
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
  return to;
}
