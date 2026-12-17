import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Query, Req, Res, StreamableFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { createReadStream } from 'node:fs';
import { access } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  REVIEW_MAX_PHOTOS,
  createReviewSchema,
  listingNumberSchema,
  reasonRequiredSchema,
  replyReviewSchema,
  reviewIdSchema,
  reviewPhotoIdSchema,
  reviewsQuerySchema,
  sellerHandleSchema,
  updateReviewSchema,
  type CreateReviewInput,
  type MyReview,
  type WrittenReviewsPage,
  writtenReviewsQuerySchema,
  type PendingReviews,
  type ReplyReviewInput,
  type ReviewsPage,
  type ReviewsQuery,
  type UpdateReviewInput,
} from '@sepotto/shared';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/decorators.js';
import { ApiException } from '../common/api-exception.js';
import { PHOTO_THROTTLE, matchesEtag } from '../listings/listing-photos.controller.js';
import type { UploadedPhoto } from '../listings/listings.service.js';
import type { PhotoSize } from '../listings/photo-storage.js';
import { PHOTO_SIZE_HARD_LIMIT_MB } from '../settings/settings.service.js';
import { ReviewsService } from './reviews.service.js';

/** Değerlendirme yazma ve düzenleme: adres başına (IP) 15 dakikada 30 (fotoğraf işleme ağır; kötüye kullanımı keser) */
export const REVIEW_WRITE_THROTTLE = { limit: 30, ttl: 15 * 60_000 };

const UPLOAD = FilesInterceptor('photos', REVIEW_MAX_PHOTOS, {
  limits: { fileSize: PHOTO_SIZE_HARD_LIMIT_MB * 1024 * 1024, files: REVIEW_MAX_PHOTOS },
});

const sizeSchema = z.enum(['lg', 'sm'], { error: 'Boyut "lg" veya "sm" olmalı' });

/**
 * Karar #87 · Değerlendirme. Listeler görüntüleyene göre değişir (satıcıya "Yanıtla", yetkiliye "Kaldır"): ara sunucular saklamasın.
 * Yazma çok parçalı formla (alanlar + `photos` dosyaları) tek istekte yapılır: değerlendirme ve fotoğrafları birlikte kaydolur.
 */
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  /** GET /listings/1234/reviews?page=&puan=&foto=1&sirala= — girişsiz de açılır */
  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get('listings/:no/reviews')
  forListing(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('no', { schema: listingNumberSchema }) no: number,
    @Query({ schema: reviewsQuerySchema }) query: ReviewsQuery,
  ): Promise<ReviewsPage> {
    return this.reviews.forListing(viewer, no, query);
  }

  /** GET /sellers/:handle/reviews — satıcının bütün değerlendirmeleri */
  @Public()
  @Header('Cache-Control', 'private, no-cache')
  @Get('sellers/:handle/reviews')
  forSeller(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('handle', { schema: sellerHandleSchema }) handle: string,
    @Query({ schema: reviewsQuerySchema }) query: ReviewsQuery,
  ): Promise<ReviewsPage> {
    return this.reviews.forSeller(viewer, handle, query);
  }

  /** GET /my/reviews/pending — Siparişlerim'in "Değerlendirmeni bekleyenler" şeridi */
  @Get('my/reviews/pending')
  pending(@CurrentUser() user: AuthUser): Promise<PendingReviews> {
    return this.reviews.pending(user);
  }

  /** GET /my/reviews?page= — Değerlendirmelerim › Yazdıklarım (karar #91) */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/reviews')
  written(@CurrentUser() user: AuthUser, @Query({ schema: writtenReviewsQuerySchema }) query: { page: number }): Promise<WrittenReviewsPage> {
    return this.reviews.written(user, query.page);
  }

  /** POST /my/reviews (multipart: orderItemId, rating, comment, photos[]) */
  @Throttle({ default: REVIEW_WRITE_THROTTLE })
  @Post('my/reviews')
  @UseInterceptors(UPLOAD)
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createReviewSchema }) body: CreateReviewInput,
    @UploadedFiles() files: UploadedPhoto[] | undefined,
  ): Promise<MyReview> {
    return this.reviews.create(user, body, files ?? []);
  }

  /** PATCH /my/reviews/:id (multipart: rating, comment, keepPhotoIds[], photos[]) */
  @Throttle({ default: REVIEW_WRITE_THROTTLE })
  @Patch('my/reviews/:id')
  @UseInterceptors(UPLOAD)
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: reviewIdSchema }) id: string,
    @Body({ schema: updateReviewSchema }) body: UpdateReviewInput,
    @UploadedFiles() files: UploadedPhoto[] | undefined,
  ): Promise<MyReview> {
    return this.reviews.update(user, id, body, files ?? []);
  }

  @Delete('my/reviews/:id')
  @HttpCode(204)
  async delete(@CurrentUser() user: AuthUser, @Param('id', { schema: reviewIdSchema }) id: string): Promise<void> {
    await this.reviews.delete(user, id);
  }

  /** POST /reviews/:id/reply { text } — satıcı bir kez yanıtlar */
  @Post('reviews/:id/reply')
  @HttpCode(200)
  reply(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: reviewIdSchema }) id: string,
    @Body({ schema: replyReviewSchema }) body: ReplyReviewInput,
  ): Promise<{ text: string; at: string }> {
    return this.reviews.reply(user, id, body);
  }

  /** POST /admin/reviews/:id/remove { reason } — moderatör ve yönetici kaldırır (işlem geçmişine yazılır) */
  @Roles('MODERATOR', 'ADMIN')
  @Post('admin/reviews/:id/remove')
  @HttpCode(204)
  async remove(
    @CurrentUser() staff: AuthUser,
    @Param('id', { schema: reviewIdSchema }) id: string,
    @Body({ schema: reasonRequiredSchema }) body: { reason: string },
  ): Promise<void> {
    await this.reviews.remove(staff, id, body.reason);
  }

  /** Fotoğraf: ilan fotoğrafı gibi her istekte izin denetlenir (`private, no-cache` + ETag, karar #53) */
  @Public()
  @Throttle({ default: PHOTO_THROTTLE })
  @Get('review-photos/:photoId/:size')
  async photo(
    @CurrentUser() viewer: AuthUser | undefined,
    @Param('photoId', { schema: reviewPhotoIdSchema }) photoId: string,
    @Param('size', { schema: sizeSchema }) size: PhotoSize,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile | undefined> {
    const file = await this.reviews.photoPath(viewer, photoId, size);
    try {
      await access(file);
    } catch {
      throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı');
    }
    const etag = `"${photoId}-${size}"`;
    res.set({ 'Cache-Control': 'private, no-cache', ETag: etag, 'X-Content-Type-Options': 'nosniff' });
    if (matchesEtag(req.headers['if-none-match'], etag)) {
      res.status(304);
      return undefined;
    }
    res.set('Content-Type', 'image/webp');
    return new StreamableFile(createReadStream(file));
  }
}
