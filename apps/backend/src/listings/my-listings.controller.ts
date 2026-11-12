import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  createListingSchema,
  listingDraftSchema,
  listingIdSchema,
  photoIdSchema,
  reorderPhotosSchema,
  type ListingDraftData,
  type ListingLimits,
  type MyListing,
  type ReorderPhotosInput,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { PHOTO_SIZE_HARD_LIMIT_MB, SettingsService } from '../settings/settings.service.js';
import { ListingsService, type UploadedPhoto } from './listings.service.js';

/**
 * İlan Ver — oturumdaki kullanıcının KENDİ ilanları. Her uç ilan sahipliğini serviste denetler;
 * başkasının ilanı 404 döner. (İlanlarım listesi sonra bu controller'a eklenir.)
 */
@Controller('my/listings')
export class MyListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly settings: SettingsService,
  ) {}

  /** Formun ihtiyaç duyduğu sınırlar: fotoğraf adedi/boyutu/türü, açıklama uzunluğu (sistem ayarı). */
  @Get('limits')
  limits(): Promise<ListingLimits> {
    return this.settings.listingLimits();
  }

  /** Yeni taslak. Gövdede `createKey` (formun tek seferlik anahtarı) zorunlu. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createListingSchema }) body: ListingDraftData & { createKey: string },
  ): Promise<MyListing> {
    return this.listings.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', { schema: listingIdSchema }) id: string): Promise<MyListing> {
    return this.listings.mine(user, id);
  }

  /** Taslak kaydet */
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: listingDraftSchema }) body: ListingDraftData,
  ): Promise<MyListing> {
    return this.listings.update(user, id, body);
  }

  /** Onaya gönder */
  @Post(':id/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Param('id', { schema: listingIdSchema }) id: string): Promise<MyListing> {
    return this.listings.submit(user, id);
  }

  /**
   * Fotoğraf ekle: multipart/form-data, alan adı "photo", tek dosya. Dosya bellekte tutulur, diske ancak
   * doğrulanıp yeniden kodlandıktan sonra yazılır. Asıl boyut sınırı ayardan gelir (serviste);
   * buradaki sınır yalnız sunucu belleğini koruyan üst sınırdır.
   */
  @Post(':id/photos')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: PHOTO_SIZE_HARD_LIMIT_MB * 1024 * 1024, files: 1 } }))
  addPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @UploadedFile() file: UploadedPhoto | undefined,
  ): Promise<MyListing> {
    return this.listings.addPhoto(user, id, file);
  }

  /** Sıra ve kapak */
  @Put(':id/photos/order')
  reorderPhotos(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: reorderPhotosSchema }) body: ReorderPhotosInput,
  ): Promise<MyListing> {
    return this.listings.reorderPhotos(user, id, body);
  }

  @Delete(':id/photos/:photoId')
  removePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Param('photoId', { schema: photoIdSchema }) photoId: string,
  ): Promise<MyListing> {
    return this.listings.removePhoto(user, id, photoId);
  }
}
