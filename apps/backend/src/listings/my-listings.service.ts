import { Injectable } from '@nestjs/common';
import {
  LISTING_TRANSITIONS,
  MY_LISTINGS_PAGE_SIZE,
  OWNER_TABS,
  REASON_VISIBLE_STATUSES,
  canTransition,
  type Currency,
  type ListingAction,
  type MyListingListItem,
  type MyListingListQuery,
  type MyListingListResponse,
  type OwnerTabStatus,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from '../auth/decorators.js';
import { isCategoryOpen, listingTextWhere } from './listing-visibility.js';
import { PENDING_QUESTION_WHERE } from '../questions/question-visibility.js';
import { AUTO_RESOLUTIONS, resolveOpenReports } from '../reports/report-closing.js';
import { listingNotFound, photoUrl, stateConflict } from './listings.service.js';

const LIST_SELECT = {
  id: true,
  number: true,
  title: true,
  status: true,
  statusReason: true,
  price: true,
  currency: true,
  stock: true,
  createdAt: true,
  updatedAt: true,
  publishedAt: true,
  category: { select: { name: true, isActive: true, parent: { select: { name: true, isActive: true } } } },
  photos: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: 1, select: { id: true } },
  // İlan kartındaki "N soru cevap bekliyor" (karar #82; bildirim sonra)
  _count: { select: { photos: true, questions: { where: PENDING_QUESTION_WHERE } } },
  // İlanın şu anki durumuna geçtiği an (karttaki "Pasife alındı 2 gün önce"): içerik düzenlemesi bunu değiştirmez
  statusHistory: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { createdAt: true } },
} satisfies Prisma.ListingSelect;

/** İlanlarım'dan yapılan durum değişiklikleri. Onaya gönderme (SUBMIT) içerik denetimi gerektirdiği için ListingsService'te. */
export type OwnerStatusAction = Extract<ListingAction, 'DEACTIVATE' | 'COMPLETE' | 'DELETE'>;

/**
 * İlanlarım (karar #45–#48). Yalnız oturumdaki kullanıcının KENDİ ilanları.
 *
 * Güvenlik kuralları:
 * - Her sorgu `ownerId = oturumdaki kullanıcı` koşuluyla yapılır: başkasının ilanı listede hiç yoktur,
 *   doğrudan istekte "bulunamadı" (404) döner, varlığı ele verilmez.
 * - Silinmiş ilan (DELETED) hiçbir uçta görünmez; silme geri alınamaz.
 * - Durum değişikliği `canTransition` ile denetlenir, sonra `updateMany(where: id, sahip, okunan durum)` ile yapılır:
 *   aynı anda gelen ikinci istek (çift tıklama, iki sekme, moderatör kararı) satır kilidini bekler, durumu değişmiş
 *   bulur ve 409 alır. Durum ve durum geçmişi tek transaction'dadır.
 */
@Injectable()
export class MyListingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Liste: arama + durum sekmesi + sayfalama, en son değişen en üstte. Sekme sayıları aramaya uyanlardan hesaplanır. */
  async list(user: AuthUser, query: MyListingListQuery): Promise<MyListingListResponse> {
    const base: Prisma.ListingWhereInput = {
      AND: [{ ownerId: user.id, status: { in: [...OWNER_TABS] } }, listingTextWhere(query.q)],
    };
    const where: Prisma.ListingWhereInput = query.status ? { AND: [base, { status: query.status }] } : base;
    const pageSize = MY_LISTINGS_PAGE_SIZE;

    const [groups, rows] = await Promise.all([
      this.prisma.listing.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
      this.prisma.listing.findMany({
        where,
        select: LIST_SELECT,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const counts = Object.fromEntries(OWNER_TABS.map((s) => [s, 0])) as Record<OwnerTabStatus, number>;
    for (const g of groups) if (g.status !== 'DELETED') counts[g.status] = g._count._all;
    const total = query.status ? counts[query.status] : Object.values(counts).reduce((a, b) => a + b, 0);

    const sales = await this.salesOf(user.id, rows.map((r) => r.id));
    return {
      items: rows.map((r) => ({ ...toListItem(r), sales: sales.get(r.id) ?? { sold: 0, openOrders: 0 } })),
      total,
      page: query.page,
      pageSize,
      counts,
    };
  }

  /** Sayfadaki ilanların satış özeti (yalnız bu satıcının paketleri; iptal ve iade satılmış sayılmaz) */
  private async salesOf(sellerId: string, ids: string[]): Promise<Map<string, { sold: number; openOrders: number }>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.$queryRaw<{ listingId: string; sold: number; openOrders: number }[]>`
      SELECT i."listingId",
        COALESCE(sum(i."quantity" - i."returnedQuantity") FILTER (WHERE p."status" <> 'CANCELLED'), 0)::int AS "sold",
        count(DISTINCT p."id") FILTER (WHERE p."status" IN ('PLACED', 'PREPARING', 'NOT_DELIVERED', 'RETURN_REQUESTED', 'RETURN_SHIPPED')
          AND NOT EXISTS (SELECT 1 FROM "Dispute" d WHERE d."packageId" = p."id" AND d."resolvedAt" IS NULL))::int AS "openOrders"
      FROM "OrderItem" i JOIN "OrderPackage" p ON p."id" = i."packageId"
      WHERE i."listingId" = ANY(${ids}::uuid[]) AND p."sellerId" = ${sellerId}::uuid
      GROUP BY i."listingId"`;
    return new Map(rows.map((r) => [r.listingId, { sold: r.sold, openOrders: r.openOrders }]));
  }

  /** Pasife Al / Tamamlandı / Sil. Geçiş kuralları durum makinesinden gelir (packages/shared/listing-status.ts). */
  async changeStatus(user: AuthUser, id: string, action: OwnerStatusAction): Promise<void> {
    const to = LISTING_TRANSITIONS[action].to;
    await this.prisma.$transaction(async (tx) => {
      const l = await tx.listing.findFirst({
        where: { id, ownerId: user.id, status: { not: 'DELETED' } },
        select: { status: true },
      });
      if (!l) throw listingNotFound();
      if (!canTransition(action, l.status)) throw stateConflict(l.status);

      const { count } = await tx.listing.updateMany({
        where: { id, ownerId: user.id, status: l.status },
        data: { status: to },
      });
      if (count === 0) throw stateConflict();
      await tx.listingStatusHistory.create({
        data: { listingId: id, fromStatus: l.status, toStatus: to, actorId: user.id },
      });
      // Silinen ya da satışı tamamlanan ilan bir daha yayına dönmez: açık şikâyetleri kapanır (karar #89). Pasife alınan geri dönebilir, açık kalır.
      if (action === 'DELETE' || action === 'COMPLETE') {
        const resolution = action === 'DELETE' ? AUTO_RESOLUTIONS.LISTING_DELETED : AUTO_RESOLUTIONS.LISTING_COMPLETED;
        await resolveOpenReports(tx, { targetType: 'LISTING', listingId: id }, 'CLOSED', resolution, null);
      }
    });
  }
}

function toListItem(row: Prisma.ListingGetPayload<{ select: typeof LIST_SELECT }>): Omit<MyListingListItem, 'sales'> {
  const cover = row.photos[0];
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    status: row.status as OwnerTabStatus,
    statusReason: REASON_VISIBLE_STATUSES.includes(row.status) ? row.statusReason : null,
    price: row.price === null ? null : row.price.toNumber(),
    currency: row.currency as Currency,
    stock: row.stock,
    // Taslakta kategori yoksa uyarı yok; varsa herkese açık kuralla aynı (listing-visibility.ts)
    categoryActive: !row.category || isCategoryOpen(row.category),
    categoryPath: row.category ? [row.category.parent?.name, row.category.name].filter(Boolean).join(' › ') : null,
    coverThumbUrl: cover ? photoUrl(cover.id, 'sm') : null,
    photoCount: row._count.photos,
    pendingQuestions: row._count.questions,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    statusChangedAt: (row.statusHistory[0]?.createdAt ?? row.updatedAt).toISOString(),
  };
}
