import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  can,
  PENDING_REVIEWS_LIMIT,
  REVIEW_MAX_PHOTOS,
  REVIEWS_PAGE_SIZE,
  type CreateReviewInput,
  type MyReview,
  type WrittenReviewsPage,
  WRITTEN_REVIEWS_PAGE_SIZE,
  type PendingReviews,
  type ReplyReviewInput,
  type ReviewsPage,
  type ReviewsQuery,
  type UpdateReviewInput,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { PUBLIC_LISTING_WHERE } from '../listings/listing-visibility.js';
import { photoUrl, type UploadedPhoto } from '../listings/listings.service.js';
import { PhotoStorage, type PhotoSize, type ProcessedPhoto } from '../listings/photo-storage.js';
import { resolveOpenReports } from '../reports/report-closing.js';
import { notify } from '../notifications/notify.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  MY_REVIEW_SELECT,
  PUBLIC_REVIEW_SELECT,
  PUBLIC_REVIEW_WHERE,
  WITH_CONTENT_WHERE,
  isStaleReply,
  reviewStats,
  shortName,
  toMyReview,
  toPublicReview,
} from './review-view.js';

const AUDIT_TARGET = 'Review';

const notFound = () => new ApiException(404, 'REVIEW_NOT_FOUND', 'Değerlendirme bulunamadı');
const removedError = () => new ApiException(409, 'REVIEW_REMOVED', 'Bu değerlendirme yayından kaldırıldı; değiştirilemez.');
const photoLimit = () => new ApiException(400, 'REVIEW_PHOTO_LIMIT', `En çok ${REVIEW_MAX_PHOTOS} fotoğraf ekleyebilirsiniz.`);

type Tx = Prisma.TransactionClient;

interface NewPhoto {
  id: string;
  keys: { lg: string; sm: string };
  photo: ProcessedPhoto;
}

const SORTS: Record<ReviewsQuery['sirala'], Prisma.ReviewOrderByWithRelationInput[]> = {
  yeni: [{ createdAt: 'desc' }, { id: 'desc' }],
  yuksek: [{ rating: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  dusuk: [{ rating: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
};

/**
 * Karar #87 · Değerlendirme. Kimlik her zaman oturumdan gelir. Alıcının işlemlerinde başkasının sipariş satırı ya da değerlendirmesi
 * hiç yokmuş gibi 404 döner. Satır başına tek değerlendirmeyi veritabanındaki tekil indeks korur (aynı anda gelen iki istekten ikincisi
 * 409). Fotoğraflar önce doğrulanıp diske yazılır, sonra kayıt açılır; kayıt açılamazsa yazılan dosyalar silinir; kayıttan çıkan
 * fotoğrafların dosyaları işlem bittikten SONRA silinir (asıl kayıt veritabanıdır).
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PhotoStorage,
    private readonly settings: SettingsService,
  ) {}

  // ───────────────────────── Herkese açık listeler ─────────────────────────

  /** İlan sayfası: bu ilanın (ürünün) değerlendirmeleri. İlan herkese kapalıysa İlan Detay'la aynı 404. */
  async forListing(viewer: AuthUser | undefined, number: number, q: ReviewsQuery): Promise<ReviewsPage> {
    const listing = await this.prisma.listing.findFirst({ where: { AND: [{ number }, PUBLIC_LISTING_WHERE] }, select: { id: true } });
    if (!listing) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
    return this.page(viewer, { listingId: listing.id }, q, false);
  }

  /** Satıcı sayfası ve ikinci el ilanın Satıcı bölümü: satıcının bütün değerlendirmeleri, alınan ürünün adıyla */
  async forSeller(viewer: AuthUser | undefined, handle: string, q: ReviewsQuery): Promise<ReviewsPage> {
    const seller = await this.prisma.user.findFirst({ where: { sellerHandle: handle, status: 'ACTIVE' }, select: { id: true } });
    if (!seller) throw new ApiException(404, 'SELLER_NOT_FOUND', 'Satıcı bulunamadı');
    return this.page(viewer, { sellerId: seller.id }, q, true);
  }

  private async page(viewer: AuthUser | undefined, scope: Prisma.ReviewWhereInput, q: ReviewsQuery, withItem: boolean): Promise<ReviewsPage> {
    const where = {
      AND: [
        scope,
        PUBLIC_REVIEW_WHERE,
        WITH_CONTENT_WHERE,
        ...(q.puan ? [{ rating: q.puan }] : []),
        ...(q.foto ? [{ photos: { some: {} } }] : []),
      ],
    } satisfies Prisma.ReviewWhereInput;
    const [stats, rows, total] = await Promise.all([
      reviewStats(this.prisma, scope),
      this.prisma.review.findMany({
        where,
        orderBy: SORTS[q.sirala],
        skip: (q.page - 1) * REVIEWS_PAGE_SIZE,
        take: REVIEWS_PAGE_SIZE,
        select: PUBLIC_REVIEW_SELECT,
      }),
      this.prisma.review.count({ where }),
    ]);
    return {
      stats,
      reviews: { items: rows.map((r) => toPublicReview(r, viewer?.id, withItem)), total, page: q.page, pageSize: REVIEWS_PAGE_SIZE },
      canModerate: can(viewer, 'review.remove'),
    };
  }

  // ───────────────────────── Alıcı ─────────────────────────

  /** Teslim alınmış, henüz değerlendirilmemiş ürünler (Siparişlerim'in şeridi); kendi satışı zaten olamaz */
  async pending(user: AuthUser): Promise<PendingReviews> {
    const where = {
      review: null,
      package: { deliveredAt: { not: null }, order: { buyerId: user.id } },
    } satisfies Prisma.OrderItemWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.orderItem.findMany({
        where,
        orderBy: [{ package: { deliveredAt: 'desc' } }, { id: 'asc' }],
        take: PENDING_REVIEWS_LIMIT,
        select: {
          id: true,
          listingNo: true,
          title: true,
          condition: true,
          unitPrice: true,
          quantity: true,
          coverPhotoId: true,
          package: { select: { deliveredAt: true, seller: { select: { firstName: true, lastName: true } }, order: { select: { number: true } } } },
        },
      }),
      this.prisma.orderItem.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        item: {
          id: r.id,
          listingNo: r.listingNo,
          title: r.title,
          condition: r.condition,
          unitPrice: r.unitPrice.toNumber(),
          quantity: r.quantity,
          coverThumbUrl: r.coverPhotoId ? photoUrl(r.coverPhotoId, 'sm') : null,
          review: null,
        },
        sellerName: shortName(r.package.seller.firstName, r.package.seller.lastName),
        orderNumber: r.package.order.number,
        deliveredAt: (r.package.deliveredAt as Date).toISOString(),
      })),
      total,
    };
  }

  /**
   * Karar #91 · GET /my/reviews — kişinin yazdığı değerlendirmeler (en yeni önce). Ürün Siparişlerim'deki biçimde (aynı pencere açılır);
   * kaldırılanın içeriği yazarına da gösterilmez (`toMyReview`).
   */
  async written(user: AuthUser, page: number): Promise<WrittenReviewsPage> {
    const pageSize = WRITTEN_REVIEWS_PAGE_SIZE;
    const where = { authorId: user.id } satisfies Prisma.ReviewWhereInput;
    const [rows, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          ...MY_REVIEW_SELECT,
          createdAt: true,
          orderItem: {
            select: {
              id: true,
              listingNo: true,
              title: true,
              condition: true,
              unitPrice: true,
              quantity: true,
              coverPhotoId: true,
              package: { select: { seller: { select: { firstName: true, lastName: true } }, order: { select: { number: true } } } },
            },
          },
        },
      }),
      this.prisma.review.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        item: {
          id: r.orderItem.id,
          listingNo: r.orderItem.listingNo,
          title: r.orderItem.title,
          condition: r.orderItem.condition,
          unitPrice: r.orderItem.unitPrice.toNumber(),
          quantity: r.orderItem.quantity,
          coverThumbUrl: r.orderItem.coverPhotoId ? photoUrl(r.orderItem.coverPhotoId, 'sm') : null,
          review: toMyReview(r),
        },
        sellerName: shortName(r.orderItem.package.seller.firstName, r.orderItem.package.seller.lastName),
        orderNumber: r.orderItem.package.order.number,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page,
      pageSize,
    };
  }

  async create(user: AuthUser, input: CreateReviewInput, files: UploadedPhoto[]): Promise<MyReview> {
    if (files.length > REVIEW_MAX_PHOTOS) throw photoLimit();
    // Ağır işlemden (fotoğraf) önce hızlı denetim; asıl denetim aşağıda işlem içinde yinelenir
    await this.reviewableItem(this.prisma, user, input.orderItemId);
    const reviewId = randomUUID();
    const added = await this.processPhotos(reviewId, files);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const item = await this.reviewableItem(tx, user, input.orderItemId);
        const created = await tx.review.create({
          data: {
            id: reviewId,
            orderItemId: item.id,
            listingId: item.listingId,
            sellerId: item.package.sellerId,
            authorId: user.id,
            itemTitle: item.title.slice(0, 200),
            itemCondition: item.condition,
            rating: input.rating,
            comment: input.comment,
            photos: { create: added.map((p, i) => photoRow(p, i)) },
          },
          select: MY_REVIEW_SELECT,
        });
        await notify(
          tx,
          { userId: item.package.sellerId, type: 'REVIEW_RECEIVED', subject: item.title, targetId: reviewId },
          user.id,
        );
        return toMyReview(created);
      });
    } catch (e) {
      await this.storage.remove(added.flatMap((p) => [p.keys.lg, p.keys.sm]));
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ApiException(409, 'REVIEW_EXISTS', 'Bu ürünü zaten değerlendirdiniz.');
      }
      throw e;
    }
  }

  /**
   * Puan, yorum ve fotoğraflar değişir. Satıcının yanıtı kalır; satıcıya bildirim gider, yanıtını yenileyebilir.
   * Kaldırılmış değerlendirme değiştirilemez (409).
   */
  async update(user: AuthUser, id: string, input: UpdateReviewInput, files: UploadedPhoto[]): Promise<MyReview> {
    const current = await this.ownReview(this.prisma, user, id);
    const keep = new Set(input.keepPhotoIds);
    for (const k of keep) if (!current.photos.some((p) => p.id === k)) throw notFound(); // başka değerlendirmenin fotoğrafı
    if (keep.size + files.length > REVIEW_MAX_PHOTOS) throw photoLimit();
    const added = await this.processPhotos(id, files);
    let dropped: { id: string; storageKey: string; thumbKey: string }[] = [];
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "Review" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const r = await this.ownReview(tx, user, id);
        const before = await tx.review.findUniqueOrThrow({
          where: { id },
          select: { reply: true, repliedAt: true, editedAt: true, sellerId: true, itemTitle: true },
        });
        dropped = r.photos.filter((p) => !keep.has(p.id));
        const kept = r.photos.filter((p) => keep.has(p.id));
        if (kept.length + added.length > REVIEW_MAX_PHOTOS) throw photoLimit();
        if (dropped.length) await tx.reviewPhoto.deleteMany({ where: { reviewId: id, id: { in: dropped.map((p) => p.id) } } });
        // Kalanlar sırasını korur, yeniler sona eklenir
        for (const [i, p] of kept.entries()) await tx.reviewPhoto.update({ where: { id: p.id }, data: { sortOrder: i } });
        const updated = await tx.review.update({
          where: { id },
          data: {
            rating: input.rating,
            comment: input.comment,
            editedAt: new Date(),
            photos: { create: added.map((p, i) => photoRow(p, kept.length + i)) },
          },
          select: MY_REVIEW_SELECT,
        });
        // Yanıtlanmış değerlendirme değişti: satıcı bir kez haberdar edilir (yanıtını yenileyene kadar yinelenmez)
        if (before.reply && !isStaleReply(before)) {
          await notify(tx, { userId: before.sellerId, type: 'REVIEW_RECEIVED', subject: before.itemTitle, targetId: id }, user.id);
        }
        return toMyReview(updated);
      });
      await this.storage.remove(dropped.flatMap((p) => [p.storageKey, p.thumbKey]));
      return result;
    } catch (e) {
      await this.storage.remove(added.flatMap((p) => [p.keys.lg, p.keys.sm]));
      throw e;
    }
  }

  /** Yazarı kendi değerlendirmesini siler (ürünü yeniden değerlendirebilir). Kaldırılmış ya da açık şikâyeti olan değerlendirme silinemez (409). */
  async delete(user: AuthUser, id: string): Promise<void> {
    const photos = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Review" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const r = await this.ownReview(tx, user, id);
      // Açık şikâyeti olan değerlendirme silinemez: silme şikâyet kayıtlarını da götürürdü (yabancı anahtar), yetkili göremezdi
      //. Karar verilince (kapatma) silinebilir; kaldırılan zaten silinemez.
      if (await tx.report.count({ where: { reviewId: id, status: 'OPEN' } })) {
        throw new ApiException(409, 'REVIEW_UNDER_REVIEW', 'Bu değerlendirme şu an inceleniyor; inceleme bitince silebilirsiniz.');
      }
      await tx.review.delete({ where: { id } });
      return r.photos;
    });
    await this.storage.remove(photos.flatMap((p) => [p.storageKey, p.thumbKey]));
  }

  // ───────────────────────── Satıcı ve moderatör ─────────────────────────

  /** Satıcının yanıtı: yalnız değerlendirmenin satıcısı, yalnız yayındaki değerlendirmeye, bir kez (sonradan değiştiyse yeniden). Herkese açık. */
  async reply(user: AuthUser, id: string, input: ReplyReviewInput): Promise<{ text: string; at: string }> {
    const at = new Date();
    const count = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.review.updateMany({
        where: {
          id,
          sellerId: user.id,
          OR: [{ reply: null }, { repliedAt: { lt: tx.review.fields.editedAt } }],
          ...PUBLIC_REVIEW_WHERE,
        },
        data: { reply: input.text, repliedAt: at },
      });
      if (count === 1) {
        const r = await tx.review.findUniqueOrThrow({ where: { id }, select: { authorId: true, itemTitle: true } });
        await notify(tx, { userId: r.authorId, type: 'REVIEW_REPLIED', subject: r.itemTitle, targetId: id, at }, user.id);
      }
      return count;
    });
    if (count === 0) {
      const now = await this.prisma.review.findUnique({
        where: { id },
        select: { sellerId: true, status: true, reply: true, author: { select: { status: true } } },
      });
      // Başkasının değerlendirmesi ya da yazarı askıda: varlığı ve durumu ele verilmez
      if (!now || now.sellerId !== user.id || now.author.status !== 'ACTIVE') throw notFound();
      if (now.status === 'REMOVED') throw removedError();
      throw new ApiException(409, 'REVIEW_ALREADY_REPLIED', 'Bu değerlendirmeye zaten yanıt verdiniz.');
    }
    return { text: input.text, at: at.toISOString() };
  }

  /**
   * Moderatör ve yönetici gerekçeyle kaldırır: ortalamadan düşer, herkese kapanır. İşlem geçmişine o anki puan, yorum ve yanıt
   * yazılır. Zaten kaldırılmışsa bir şey olmaz (kayıt da yazılmaz).
   */
  async remove(staff: AuthUser, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction((tx) => this.removeTx(tx, staff, id, reason));
  }

  /**
   * Kaldırma, çağıranın işleminde. Şikâyet kararı (karar #89) bunu `version` ile çağırır: moderatör baktıktan sonra yazarı
   * değerlendirmeyi düzenlediyse 409 (görmediği içeriği kaldırmasın). Kaldırılan değerlendirmenin açık şikâyetleri kapanır.
   */
  async removeTx(tx: Tx, staff: AuthUser, id: string, reason: string, version?: string): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM "Review" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const r = await tx.review.findUnique({
      where: { id },
      select: {
        status: true,
        createdAt: true,
        editedAt: true,
        rating: true,
        comment: true,
        reply: true,
        itemTitle: true,
        authorId: true,
        sellerId: true,
        listing: { select: { number: true } },
        author: { select: { firstName: true, lastName: true } },
        _count: { select: { photos: true } },
      },
    });
    if (!r) throw notFound();
    // Kendi sattığı ürünün değerlendirmesini kaldıramaz (ilan kararındaki OWN_LISTING kuralı gibi)
    if (r.sellerId === staff.id) {
      throw new ApiException(403, 'OWN_LISTING', 'Kendi ürününüzün değerlendirmesini kaldıramazsınız; başka bir yetkili incelemeli');
    }
    if (version !== undefined && (r.editedAt ?? r.createdAt).getTime() !== new Date(version).getTime()) {
      throw new ApiException(409, 'REVIEW_CHANGED', 'Değerlendirme siz bakarken değişti. Sayfayı yenileyip yeniden bakın.');
    }
    if (r.status === 'REMOVED') return;
    const now = new Date();
    await tx.review.update({
      where: { id },
      data: { status: 'REMOVED', removedById: staff.id, removedAt: now, removeReason: reason },
    });
    await tx.auditLog.create({
      data: {
        actorId: staff.id,
        action: 'review.remove',
        targetType: AUDIT_TARGET,
        targetId: id,
        reason,
        metadata: {
          actor: { name: `${staff.firstName} ${staff.lastName}`, email: staff.email },
          listingNumber: r.listing.number,
          item: r.itemTitle,
          author: shortName(r.author.firstName, r.author.lastName),
          rating: r.rating,
          comment: r.comment,
          reply: r.reply,
          photoCount: r._count.photos,
        } satisfies Prisma.InputJsonValue,
      },
    });
    await resolveOpenReports(tx, { targetType: 'REVIEW', reviewId: id }, 'ACTIONED', reason, staff.id, now);
    // Karar #90: yazarına bildirim (gerekçe bildirimde yok)
    await notify(tx, { userId: r.authorId, type: 'REVIEW_REMOVED', subject: r.itemTitle, targetId: id, at: now }, staff.id);
  }

  /**
   * Fotoğraf dosyasının yolu, erişim izni denetlenerek: yayındaki ve yazarı aktif değerlendirmenin fotoğrafı herkese; ötekiler
   * (kaldırılan, yazarı askıda) yalnız yazarına ve bu işe bakan yetkiliye. İzin yoksa fotoğraf hiç yokmuş gibi 404.
   */
  async photoPath(viewer: AuthUser | undefined, photoId: string, size: PhotoSize): Promise<string> {
    const p = await this.prisma.reviewPhoto.findUnique({
      where: { id: photoId },
      select: { storageKey: true, thumbKey: true, review: { select: { status: true, authorId: true, author: { select: { status: true } } } } },
    });
    const open = p && p.review.status === 'PUBLISHED' && p.review.author.status === 'ACTIVE';
    const allowed = p && (open || viewer?.id === p.review.authorId || can(viewer, 'review.remove') || can(viewer, 'report.view'));
    if (!p || !allowed) throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı');
    return this.storage.absolute(size === 'lg' ? p.storageKey : p.thumbKey);
  }

  // ───────────────────────── Yardımcılar ─────────────────────────

  /**
   * Alıcının değerlendirebileceği sipariş satırı: siparişin alıcısı o ve paket teslim alınmış (teslimden sonra iade istense ya da
   * iade edilse de). Başkasının satırı 404; teslim alınmamış 409.
   */
  private async reviewableItem(db: Tx | PrismaService, user: AuthUser, orderItemId: string) {
    const item = await db.orderItem.findUnique({
      where: { id: orderItemId },
      select: {
        id: true,
        listingId: true,
        title: true,
        condition: true,
        package: { select: { sellerId: true, deliveredAt: true, order: { select: { buyerId: true } } } },
      },
    });
    if (!item || item.package.order.buyerId !== user.id) throw new ApiException(404, 'ORDER_ITEM_NOT_FOUND', 'Ürün bulunamadı');
    if (item.package.sellerId === user.id) throw new ApiException(403, 'OWN_LISTING', 'Kendi ürününüzü değerlendiremezsiniz.');
    if (!item.package.deliveredAt) {
      throw new ApiException(409, 'REVIEW_NOT_DELIVERED', 'Ürünü teslim aldıktan sonra değerlendirebilirsiniz.');
    }
    return item;
  }

  /** Yazarın kendi değerlendirmesi; başkasınınki 404, kaldırılmışı 409 */
  private async ownReview(db: Tx | PrismaService, user: AuthUser, id: string) {
    const r = await db.review.findUnique({
      where: { id },
      select: { authorId: true, status: true, photos: { select: { id: true, storageKey: true, thumbKey: true } } },
    });
    if (!r || r.authorId !== user.id) throw notFound();
    if (r.status === 'REMOVED') throw removedError();
    return r;
  }

  /** Boyut ve içerik denetimi, iki boy, diske yazma. Biri bozuksa hiçbiri yazılmaz (yazılanlar silinir). */
  private async processPhotos(reviewId: string, files: UploadedPhoto[]): Promise<NewPhoto[]> {
    if (files.length === 0) return [];
    const limits = await this.settings.listingLimits();
    for (const f of files) {
      if (f.size === 0) throw new ApiException(400, 'PHOTO_REQUIRED', 'Boş dosya yüklenemez');
      if (f.size > limits.maxPhotoSizeMb * 1024 * 1024) {
        throw new ApiException(400, 'PHOTO_TOO_LARGE', `Fotoğraf en fazla ${limits.maxPhotoSizeMb} MB olabilir`);
      }
    }
    const processed = await Promise.all(files.map((f) => this.storage.process(f.buffer, limits.allowedPhotoTypes)));
    const out: NewPhoto[] = processed.map((photo) => {
      const id = randomUUID();
      return { id, photo, keys: { lg: `reviews/${reviewId}/${id}-lg.webp`, sm: `reviews/${reviewId}/${id}-sm.webp` } };
    });
    const written: NewPhoto[] = [];
    try {
      for (const p of out) {
        await this.storage.savePhoto(p.keys, p.photo);
        written.push(p);
      }
    } catch (e) {
      await this.storage.remove(written.flatMap((p) => [p.keys.lg, p.keys.sm]));
      throw e;
    }
    return out;
  }
}

function photoRow(p: NewPhoto, sortOrder: number) {
  return { id: p.id, storageKey: p.keys.lg, thumbKey: p.keys.sm, width: p.photo.width, height: p.photo.height, sortOrder };
}
