import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  LISTING_STATUSES,
  canTransition,
  checkListingForSubmit,
  describeListingChanges,
  type ListingPhotoView,
  type ListingStatus,
  type MyListing,
  type PublishedEditData,
} from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { CATEGORY_WRITE_LOCK, CategoriesService } from '../categories/categories.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { PhotoStorage } from './photo-storage.js';
import {
  ListingsService,
  PHOTO_ORDER,
  asRecord,
  lockOwnListing,
  stateConflict,
  toPhotoView,
  type UploadedPhoto,
} from './listings.service.js';

/** Bekleyen fotoğraf yalnız yayındaki ilana yüklenir (diğer durumlarda fotoğraf doğrudan ilana eklenir). */
const PUBLISHED_ONLY: readonly ListingStatus[] = ['PUBLISHED'];
const NOT_DELETED: readonly ListingStatus[] = LISTING_STATUSES.filter((s) => s !== 'DELETED');

/**
 * Yayındaki ilanı düzenleme (karar #6, #49).
 *
 * Sorun: yayındaki ilanı herkes görüyor. Düzenleme yarıda bırakılırsa ilan değişmemeli; kaydedilince her içerik
 * değişikliği (fiyat dahil) yeniden onaya gitmeli. Bu yüzden:
 * - Formdaki yazılar tarayıcıda durur; fotoğraf kaldırma/sıralama/kapak da tarayıcıda tutulur.
 * - Yeni fotoğraf "bekleyen fotoğraf" olarak yüklenir (`StagedListingPhoto`): ilana ait değildir, ilanı gösteren
 *   hiçbir yerde çıkmaz, yalnız sahibi açabilir.
 * - "Kaydet ve onaya gönder" HEPSİNİ tek transaction'da uygular: içerik + fotoğraflar + durum (Yayında → Onay
 *   bekliyor) + durum geçmişi (neyin değiştiği yazılır, moderatör görür). Ya hepsi olur ya hiçbiri.
 */
@Injectable()
export class PublishedEditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly listings: ListingsService,
    private readonly categories: CategoriesService,
    private readonly settings: SettingsService,
    private readonly storage: PhotoStorage,
  ) {}

  /**
   * Yayındaki ilanın yeni hâlini kaydeder ve yeniden onaya gönderir.
   * Hatalar: başkasının/silinmiş ilan 404 · ilan artık yayında değil 409 · siz düzenlerken değişti 409 ·
   * fotoğraf listesi güncel değil 409 · değişiklik yok 400 · eksik/hatalı alan 400 (alan adlarıyla).
   */
  async save(user: AuthUser, id: string, input: PublishedEditData): Promise<MyListing> {
    const data = await this.listings.prepareContent(input);
    const limits = await this.settings.listingLimits();
    const filesToRemove: string[] = [];

    await this.prisma.$transaction(async (tx) => {
      // Kaydederken yönetici kategoriyi pasife alamasın (onaya göndermedeki gibi)
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(${CATEGORY_WRITE_LOCK})`;
      // Satır kilidi: aynı anda gelen ikinci kayıt (çift tıklama, iki sekme) bunun bitmesini bekler, sonra 409 alır
      const status = await lockOwnListing(tx, user, id, true, PUBLISHED_ONLY);
      if (!canTransition('EDIT_PUBLISHED', status)) throw stateConflict(status);

      const current = await tx.listing.findUniqueOrThrow({
        where: { id },
        select: {
          updatedAt: true,
          categoryId: true,
          title: true,
          description: true,
          price: true,
          currency: true,
          condition: true,
          brand: true,
          city: true,
          attributes: true,
          photos: { orderBy: PHOTO_ORDER, select: { id: true, storageKey: true, thumbKey: true } },
          stagedPhotos: { select: { id: true, storageKey: true, thumbKey: true, width: true, height: true } },
        },
      });
      // Form açıldıktan sonra ilan değiştiyse (ör. başka sekmede pasife alınıp düzenlenip yeniden onaylandı)
      // eski hâlin üstüne yazılmaz
      if (current.updatedAt.getTime() !== new Date(input.version).getTime()) {
        throw new ApiException(
          409,
          'LISTING_CHANGED',
          'İlan siz düzenlerken değişti. Sayfayı yenileyip güncel hâli üzerinden düzenleyin.',
        );
      }

      // Fotoğraf listesi: yalnız bu ilanın mevcut ve bekleyen fotoğrafları, her biri bir kez
      const order = input.photoOrder;
      const known = new Set([...current.photos.map((p) => p.id), ...current.stagedPhotos.map((p) => p.id)]);
      if (new Set(order).size !== order.length || !order.every((p) => known.has(p))) {
        throw new ApiException(409, 'PHOTOS_CHANGED', 'Fotoğraflar başka bir yerde değişmiş, sayfayı yenileyin');
      }

      // Seçili kategorinin aktif alanları (kategori pasifse null: aşağıdaki kontrol hata verir)
      const fields = data.categoryId ? await this.categories.selectableFields(data.categoryId, tx) : null;
      const changes = describeListingChanges(
        {
          ...current,
          price: current.price === null ? null : current.price.toNumber(),
          attributes: asRecord(current.attributes),
          photoIds: current.photos.map((p) => p.id),
        },
        { ...data, price: input.price, photoIds: order },
        (fields ?? []).map((f) => f.key),
      );
      if (changes.length === 0) {
        throw new ApiException(400, 'NO_CHANGES', 'Değişiklik yapmadınız. İlan olduğu gibi yayında kalıyor.');
      }

      // Onaya gönderilen ilanın bütün kuralları: eksik ilan yeniden onaya gidemez
      const errors = checkListingForSubmit(
        { ...data, price: input.price, photoCount: order.length },
        fields,
        limits,
      );
      if (Object.keys(errors).length > 0) {
        throw new ApiException(400, 'LISTING_INCOMPLETE', 'Değişiklikler kaydedilemedi: eksik veya hatalı alanlar var', errors);
      }

      // Fotoğraflar: listede olmayan mevcut fotoğraf silinir, listedeki bekleyen fotoğraf aynı kimlikle ilana taşınır
      const keep = new Set(order);
      const removed = current.photos.filter((p) => !keep.has(p.id));
      if (removed.length > 0) {
        await tx.listingPhoto.deleteMany({ where: { listingId: id, id: { in: removed.map((p) => p.id) } } });
      }
      const staged = new Map(current.stagedPhotos.map((p) => [p.id, p]));
      for (const [i, photoId] of order.entries()) {
        const s = staged.get(photoId);
        const position = { sortOrder: i, isCover: i === 0 };
        if (s) {
          await tx.listingPhoto.create({
            data: { id: s.id, listingId: id, storageKey: s.storageKey, thumbKey: s.thumbKey, width: s.width, height: s.height, ...position },
          });
        } else {
          await tx.listingPhoto.update({ where: { id: photoId }, data: position });
        }
      }
      await tx.stagedListingPhoto.deleteMany({ where: { listingId: id } });

      // Durum: Yayında → Onay bekliyor. İlk yayın tarihi (publishedAt) korunur; kuyrukta en sona girer (updatedAt).
      await tx.listing.update({ where: { id }, data: { ...data, status: 'PENDING_REVIEW' }, select: { id: true } });
      await tx.listingStatusHistory.create({
        data: {
          listingId: id,
          fromStatus: status,
          toStatus: 'PENDING_REVIEW',
          actorId: user.id,
          // Sahibin işleminde gerekçe yerine "neler değişti" yazılır: moderatör nereye bakacağını bilir
          reason: changes.join(', '),
        },
      });

      for (const p of removed) filesToRemove.push(p.storageKey, p.thumbKey);
      for (const p of current.stagedPhotos) if (!keep.has(p.id)) filesToRemove.push(p.storageKey, p.thumbKey);
    });

    // Dosyalar veritabanı işlemi başarıyla bittikten SONRA silinir: işlem geri alınırsa fotoğraflar yerinde kalır
    await this.storage.remove(filesToRemove);
    return this.listings.mine(user, id);
  }

  /**
   * Bekleyen fotoğraf yükle (yalnız yayındaki ilan). İçerik doğrulama ve yeniden kodlama ilan fotoğraflarıyla
   * aynıdır (karar #39). Bekleyen fotoğraf sayısı da fotoğraf sınırını aşamaz: disk kötüye kullanılamaz.
   */
  async addStagedPhoto(user: AuthUser, id: string, file: UploadedPhoto | undefined): Promise<ListingPhotoView> {
    if (!file || file.size === 0) throw new ApiException(400, 'PHOTO_REQUIRED', 'Bir fotoğraf seçin');
    const limits = await this.settings.listingLimits();
    if (file.size > limits.maxPhotoSizeMb * 1024 * 1024) {
      throw new ApiException(400, 'PHOTO_TOO_LARGE', `Fotoğraf en fazla ${limits.maxPhotoSizeMb} MB olabilir`);
    }
    await lockOwnListing(this.prisma, user, id, false, PUBLISHED_ONLY);
    const photo = await this.storage.process(file.buffer, limits.allowedPhotoTypes);

    const photoId = randomUUID();
    const keys = { lg: this.storage.key(id, photoId, 'lg'), sm: this.storage.key(id, photoId, 'sm') };
    await this.storage.savePhoto(keys, photo);
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockOwnListing(tx, user, id, true, PUBLISHED_ONLY);
        const count = await tx.stagedListingPhoto.count({ where: { listingId: id } });
        if (count >= limits.maxPhotos) {
          throw new ApiException(400, 'PHOTO_LIMIT', `En fazla ${limits.maxPhotos} fotoğraf eklenebilir`);
        }
        await tx.stagedListingPhoto.create({
          data: { id: photoId, listingId: id, storageKey: keys.lg, thumbKey: keys.sm, width: photo.width, height: photo.height },
        });
      });
    } catch (e) {
      await this.storage.remove([keys.lg, keys.sm]);
      throw e;
    }
    return toPhotoView({ id: photoId, width: photo.width, height: photo.height, isCover: false });
  }

  /**
   * Bekleyen fotoğrafları at: düzenleme ekranı açılırken (önceki yarım kalmış düzenlemenin artıkları) ve
   * "Kaydetmeden çık"ta hepsi; formda yeni eklenen bir fotoğraf kaldırılınca yalnız o (`photoId`).
   * İlanın kendisine dokunmaz. Durumu ne olursa olsun sahibi temizleyebilir.
   */
  async discardStagedPhotos(user: AuthUser, id: string, photoId?: string): Promise<void> {
    const removed = await this.prisma.$transaction(async (tx) => {
      // Satır kilidi: aynı anda süren "Kaydet ve onaya gönder" ile sıraya girer. Yoksa kayıt bekleyen fotoğrafı
      // ilana taşırken bu istek dosyasını silebilirdi (ilanda dosyası olmayan fotoğraf kalırdı).
      await lockOwnListing(tx, user, id, true, NOT_DELETED);
      const where = { listingId: id, ...(photoId && { id: photoId }) };
      const rows = await tx.stagedListingPhoto.findMany({ where, select: { storageKey: true, thumbKey: true } });
      await tx.stagedListingPhoto.deleteMany({ where });
      return rows;
    });
    await this.storage.remove(removed.flatMap((p) => [p.storageKey, p.thumbKey]));
  }
}
