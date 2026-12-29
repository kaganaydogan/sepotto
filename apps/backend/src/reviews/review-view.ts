import type { MyReview, PublicReview, RatingSummary, ReviewPhotoView, ReviewStats, SellerReviewSummary } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from '../listings/listing-visibility.js';
import type { PhotoSize } from '../listings/photo-storage.js';

/**
 * Karar #87 · herkese açık değerlendirme: yayında ve yazarı aktif (askıya alınan üyenin değerlendirmeleri gizlenir, askı kalkınca
 * geri gelir). Ortalama, dağılım ve liste aynı kuralı kullanır.
 */
export const PUBLIC_REVIEW_WHERE = {
  status: 'PUBLISHED',
  author: { status: 'ACTIVE' },
} satisfies Prisma.ReviewWhereInput;

/** Listede görünen: yazılı ya da fotoğraflı (yalnız yıldız veren ortalamaya girer, listede yok) */
export const WITH_CONTENT_WHERE = {
  OR: [{ comment: { not: null } }, { photos: { some: {} } }],
} satisfies Prisma.ReviewWhereInput;

export const REVIEW_PHOTO_ORDER: Prisma.ReviewPhotoOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { id: 'asc' }];

export function reviewPhotoUrl(photoId: string, size: PhotoSize) {
  return `/api/v1/review-photos/${photoId}/${size}`;
}

const photoView = (p: { id: string }): ReviewPhotoView => ({
  id: p.id,
  url: reviewPhotoUrl(p.id, 'lg'),
  thumbUrl: reviewPhotoUrl(p.id, 'sm'),
});

/** "Elif Kaya" → "Elif K." (satıcı adıyla aynı kural, karar #12) */
export function shortName(firstName: string, lastName: string): string {
  const first = firstName.trim();
  const initial = lastName.trim().charAt(0).toLocaleUpperCase('tr');
  return initial ? `${first} ${initial}.` : first;
}

/** Bir ondalık, yarım yukarı (4,55 → 4,6) */
export const roundRating = (n: number) => Math.round(n * 10 + 1e-9) / 10;

/** Yanıttan sonra değerlendirme düzenlendiyse yanıt eski metne aittir: satıcı bir kez daha yanıtlayabilir */
export const isStaleReply = (r: { repliedAt: Date | null; editedAt: Date | null }) =>
  r.repliedAt !== null && r.editedAt !== null && r.editedAt > r.repliedAt;

export const PUBLIC_REVIEW_SELECT = {
  id: true,
  rating: true,
  comment: true,
  createdAt: true,
  editedAt: true,
  reply: true,
  repliedAt: true,
  sellerId: true,
  authorId: true,
  itemTitle: true,
  author: { select: { firstName: true, lastName: true } },
  photos: { orderBy: REVIEW_PHOTO_ORDER, select: { id: true } },
  listing: { select: { number: true, ...PUBLIC_VISIBILITY_SELECT } },
} satisfies Prisma.ReviewSelect;
type PublicReviewRow = Prisma.ReviewGetPayload<{ select: typeof PUBLIC_REVIEW_SELECT }>;

export function toPublicReview(r: PublicReviewRow, viewerId: string | undefined, withItem: boolean): PublicReview {
  return {
    id: r.id,
    rating: r.rating,
    comment: r.comment,
    author: shortName(r.author.firstName, r.author.lastName),
    createdAt: r.createdAt.toISOString(),
    editedAt: r.editedAt ? r.editedAt.toISOString() : null,
    photos: r.photos.map(photoView),
    reply: r.reply && r.repliedAt ? { text: r.reply, at: r.repliedAt.toISOString(), stale: isStaleReply(r) } : null,
    // İlan bugün kapalıysa numarası verilmez (bağlantı 404'e gitmesin, kapalı ilanın numarası da sızmasın)
    item: withItem ? { title: r.itemTitle, listingNo: isPubliclyVisible(r.listing) ? r.listing.number : null } : null,
    canReply: viewerId !== undefined && viewerId === r.sellerId && (r.reply === null || isStaleReply(r)),
    // Kendi değerlendirmesinde "Şikâyet et" çıkmaz (karar #89)
    isMine: viewerId !== undefined && viewerId === r.authorId,
  };
}

export const MY_REVIEW_SELECT = {
  id: true,
  rating: true,
  comment: true,
  status: true,
  reply: true,
  repliedAt: true,
  photos: { orderBy: REVIEW_PHOTO_ORDER, select: { id: true } },
} satisfies Prisma.ReviewSelect;
type MyReviewRow = Prisma.ReviewGetPayload<{ select: typeof MY_REVIEW_SELECT }>;

export function toMyReview(r: MyReviewRow): MyReview {
  const removed = r.status === 'REMOVED';
  return {
    id: r.id,
    rating: r.rating,
    // Kaldırılan değerlendirmenin içeriği yazarına da gösterilmez: yalnız "kaldırıldı" bilgisi
    comment: removed ? null : r.comment,
    photos: removed ? [] : r.photos.map(photoView),
    removed,
    reply: !removed && r.reply && r.repliedAt ? { text: r.reply, at: r.repliedAt.toISOString() } : null,
  };
}

type Db = Pick<Prisma.TransactionClient, 'review'>;

/**
 * İlan kartlarına puan (karar #87): yalnız sıfır ürünlerin, tek sorguda (kart başına sorgu yok). İkinci elde kart puan göstermez
 * (ürün tek parça; satıcının puanı ilan sayfasında).
 */
export async function withCardRatings<T extends { id: string; condition: string | null; rating: RatingSummary | null }>(
  db: Db,
  items: T[],
): Promise<T[]> {
  const ids = items.filter((i) => i.condition === 'NEW').map((i) => i.id);
  if (ids.length === 0) return items;
  const rows = await db.review.groupBy({
    by: ['listingId'],
    where: { AND: [{ listingId: { in: ids } }, PUBLIC_REVIEW_WHERE] },
    _avg: { rating: true },
    _count: { _all: true },
  });
  const byId = new Map(rows.map((r) => [r.listingId, r]));
  return items.map((i) => {
    const r = byId.get(i.id);
    return r && r._avg.rating !== null ? { ...i, rating: { average: roundRating(r._avg.rating), count: r._count._all } } : i;
  });
}

/** Ortalama ve sayı; hiç değerlendirme yoksa `null` (ilan sayfasının başlık altı satırı, satıcı kartı) */
export async function ratingSummary(db: Db, where: Prisma.ReviewWhereInput): Promise<RatingSummary | null> {
  const a = await db.review.aggregate({ where: { AND: [where, PUBLIC_REVIEW_WHERE] }, _avg: { rating: true }, _count: { _all: true } });
  return a._count._all > 0 && a._avg.rating !== null ? { average: roundRating(a._avg.rating), count: a._count._all } : null;
}

/** Satışlarım'ın satıcı özeti: puan ve yanıt bekleyen yazılı / fotoğraflı değerlendirme sayısı */
export async function sellerReviewSummary(
  db: Pick<Prisma.TransactionClient, 'review' | 'user'>,
  sellerId: string,
): Promise<SellerReviewSummary> {
  const [rating, awaitingReply, user] = await Promise.all([
    ratingSummary(db, { sellerId }),
    db.review.count({ where: { AND: [{ sellerId, OR: [{ reply: null }, { repliedAt: { lt: db.review.fields.editedAt } }] }, PUBLIC_REVIEW_WHERE, WITH_CONTENT_WHERE] } }),
    db.user.findUniqueOrThrow({ where: { id: sellerId }, select: { sellerHandle: true } }),
  ]);
  return { handle: user.sellerHandle, rating, awaitingReply };
}

/** Bölümün üstü: dağılım, ortalama, yazılı ve fotoğraflı sayısı; hiç değerlendirme yoksa `null` */
export async function reviewStats(db: Db, where: Prisma.ReviewWhereInput): Promise<ReviewStats | null> {
  const base = { AND: [where, PUBLIC_REVIEW_WHERE] } satisfies Prisma.ReviewWhereInput;
  const [groups, withContent, withPhotos] = await Promise.all([
    db.review.groupBy({ by: ['rating'], where: base, _count: { _all: true } }),
    db.review.count({ where: { AND: [base, WITH_CONTENT_WHERE] } }),
    db.review.count({ where: { AND: [base, { photos: { some: {} } }] } }),
  ]);
  const distribution: ReviewStats['distribution'] = [0, 0, 0, 0, 0];
  for (const g of groups) if (g.rating >= 1 && g.rating <= 5) distribution[g.rating - 1] = g._count._all;
  const count = distribution.reduce((a, b) => a + b, 0);
  if (count === 0) return null;
  const sum = distribution.reduce((a, n, i) => a + n * (i + 1), 0);
  return { average: roundRating(sum / count), count, distribution, withContent, withPhotos };
}
