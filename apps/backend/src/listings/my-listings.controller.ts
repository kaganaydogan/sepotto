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
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  createListingSchema,
  editSessionSchema,
  listingIdSchema,
  myListingListQuerySchema,
  photoIdSchema,
  priceHintQuerySchema,
  publishedEditSchema,
  reorderPhotosSchema,
  updateListingSchema,
  updateStockSchema,
  type EditSessionStatus,
  type ListingDraftData,
  type UpdateListingData,
  type ListingLimits,
  type ListingPhotoView,
  type MyListing,
  type MyListingListQuery,
  type MyListingListResponse,
  type PriceHintQuery,
  type PriceHintResponse,
  type PublishedEditData,
  type ReorderPhotosInput,
  type UpdateStockInput,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { PHOTO_SIZE_HARD_LIMIT_MB, SettingsService } from '../settings/settings.service.js';
import { ListingsService, type UploadedPhoto } from './listings.service.js';
import { MyListingsService } from './my-listings.service.js';
import { PublishedEditService } from './published-edit.service.js';
import { PriceHintService } from './price-hint.js';

/**
 * Fotoğraf yükleme (karar #108): her yükleme sunucuda yeniden kodlanır (işlemci) ve diske yazılır. On ilanın 30'ar fotoğrafı 15
 * dakikaya sığar; betikle sürekli yükleme sığmaz.
 */
export const PHOTO_UPLOAD_THROTTLE = { limit: 300, ttl: 15 * 60_000 };

/**
 * Oturumdaki kullanıcının KENDİ ilanları: İlan Ver, İlanlarım, İlan Düzenle. Her uç ilan sahipliğini
 * serviste denetler; başkasının ilanı 404 döner.
 */
@Controller('my/listings')
export class MyListingsController {
  constructor(
    private readonly listings: ListingsService,
    private readonly settings: SettingsService,
    private readonly myListings: MyListingsService,
    private readonly publishedEdit: PublishedEditService,
    private readonly priceHints: PriceHintService,
  ) {}

  /** İlanlarım: GET /my/listings?status=PUBLISHED&page=1 (status yoksa silinmiş dışındaki hepsi) */
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query({ schema: myListingListQuerySchema }) query: MyListingListQuery,
  ): Promise<MyListingListResponse> {
    return this.myListings.list(user, query);
  }

  /** Formun ihtiyaç duyduğu sınırlar: fotoğraf adedi/boyutu/türü, açıklama uzunluğu (sistem ayarı). */
  @Get('limits')
  limits(): Promise<ListingLimits> {
    return this.settings.listingLimits();
  }

  /**
   * Fiyat yardımcısı: aynı alt kategorideki başka satıcıların listelenen ilanlarının fiyat aralığı.
   * `:id` uçlarından önce durmalı (yoksa "price-hint" ilan kimliği sanılır).
   */
  @Get('price-hint')
  priceHint(@CurrentUser() user: AuthUser, @Query({ schema: priceHintQuerySchema }) query: PriceHintQuery): Promise<PriceHintResponse> {
    return this.priceHints.hint(user, query);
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

  /** Taslak kaydet (taslak, reddedilen ve pasif ilan; eksik alan serbest) */
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: updateListingSchema }) body: UpdateListingData,
  ): Promise<MyListing> {
    return this.listings.update(user, id, body);
  }

  /** Stok (karar #69): yeniden onaya düşmez, ilanın sürümünü değiştirmez. Gövde yalnız `{ stock }` (fazlası 400). */
  @Patch(':id/stock')
  updateStock(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: updateStockSchema }) body: UpdateStockInput,
  ): Promise<MyListing> {
    return this.listings.updateStock(user, id, body.stock);
  }

  /** Onaya gönder. İlanlarım'daki "Yeniden Onaya Gönder" ve "Yeniden yayına al" (pasif ilan) da bunu kullanır. */
  @Post(':id/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Param('id', { schema: listingIdSchema }) id: string): Promise<MyListing> {
    return this.listings.submit(user, id);
  }

  /**
   * Yayındaki ilanı düzenle: yeni hâl tek istekte kaydedilir ve ilan yeniden onaya gider (karar #6, #49).
   * Gövde: form alanları + `version` (formun açıldığı andaki updatedAt) + `photoOrder` (son fotoğraflar, sırayla).
   */
  @Post(':id/edit')
  @HttpCode(200)
  editPublished(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Body({ schema: publishedEditSchema }) body: PublishedEditData,
  ): Promise<MyListing> {
    return this.publishedEdit.save(user, id, body);
  }

  /**
   * Yayındaki ilanın düzenlemesinde fotoğraf yükle: kaydedilene kadar ilana eklenmez, yalnız sahibi görür.
   * `:session`: düzenleme ekranının (sekmenin) oturumu; fotoğraf ona bağlanır, başka sekme silemez.
   */
  @Post(':id/edit-photos/:session')
  @Throttle({ default: PHOTO_UPLOAD_THROTTLE })
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: PHOTO_SIZE_HARD_LIMIT_MB * 1024 * 1024, files: 1 } }))
  addStagedPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Param('session', { schema: editSessionSchema }) session: string,
    @UploadedFile() file: UploadedPhoto | undefined,
  ): Promise<ListingPhotoView> {
    return this.publishedEdit.addStagedPhoto(user, id, session, file);
  }

  /**
   * Açık düzenleme ekranının "buradayım" bildirimi (düzenli aralıkla ve sekme yeniden görünür olunca): bu oturumun bekleyen
   * fotoğrafları bırakılmış sayılmaz. Yanıt: oturumun sunucuda duran bekleyen fotoğrafları (silinenleri ekran bildirir).
   */
  @Post(':id/edit-photos/:session/keepalive')
  @HttpCode(200)
  touchEditSession(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Param('session', { schema: editSessionSchema }) session: string,
  ): Promise<EditSessionStatus> {
    return this.publishedEdit.touchEditSession(user, id, session);
  }

  /** Düzenleme ekranı açılırken: bırakılmış (eski) düzenlemelerin bekleyen fotoğraflarını at; süren başka sekmeninkine dokunmaz. */
  @Delete(':id/edit-photos')
  @HttpCode(204)
  async discardAbandonedStagedPhotos(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
  ): Promise<void> {
    await this.publishedEdit.discardAbandonedStagedPhotos(user, id);
  }

  /** "Kaydetmeden çık": bu düzenleme oturumunun bekleyen fotoğraflarını at */
  @Delete(':id/edit-photos/:session')
  @HttpCode(204)
  async discardStagedPhotos(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Param('session', { schema: editSessionSchema }) session: string,
  ): Promise<void> {
    await this.publishedEdit.discardStagedPhotos(user, id, session);
  }

  /** Formda yeni eklenen (henüz kaydedilmemiş) bir fotoğrafı kaldır: yalnız bu oturumunsa */
  @Delete(':id/edit-photos/:session/:photoId')
  @HttpCode(204)
  async discardStagedPhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: listingIdSchema }) id: string,
    @Param('session', { schema: editSessionSchema }) session: string,
    @Param('photoId', { schema: photoIdSchema }) photoId: string,
  ): Promise<void> {
    await this.publishedEdit.discardStagedPhotos(user, id, session, photoId);
  }

  /** Pasife Al: yayındaki ilan listelerden çıkar; yeniden yayına almak onaydan geçer (karar #46). */
  @Post(':id/deactivate')
  @HttpCode(200)
  async deactivate(@CurrentUser() user: AuthUser, @Param('id', { schema: listingIdSchema }) id: string): Promise<MyListing> {
    await this.myListings.changeStatus(user, id, 'DEACTIVATE');
    return this.listings.mine(user, id);
  }

  /** Tamamlandı: ilan kapanır (satıldı, verildi...), listelerden çıkar; geri alınamaz (karar #46). */
  @Post(':id/complete')
  @HttpCode(200)
  async complete(@CurrentUser() user: AuthUser, @Param('id', { schema: listingIdSchema }) id: string): Promise<MyListing> {
    await this.myListings.changeStatus(user, id, 'COMPLETE');
    return this.listings.mine(user, id);
  }

  /** Sil: görünümden kaldırır (soft delete; kayıt ve durum geçmişi saklanır, karar #47). */
  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', { schema: listingIdSchema }) id: string): Promise<void> {
    await this.myListings.changeStatus(user, id, 'DELETE');
  }

  /**
   * Fotoğraf ekle: multipart/form-data, alan adı "photo", tek dosya. Dosya bellekte tutulur, diske ancak
   * doğrulanıp yeniden kodlandıktan sonra yazılır. Asıl boyut sınırı ayardan gelir (serviste);
   * buradaki sınır yalnız sunucu belleğini koruyan üst sınırdır.
   */
  @Post(':id/photos')
  @Throttle({ default: PHOTO_UPLOAD_THROTTLE })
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
