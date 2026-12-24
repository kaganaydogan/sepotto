import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  LISTING_STATUSES,
  STAGED_PHOTO_ABANDONED_HOURS,
  canTransition,
  checkListingForSubmit,
  describeListingChanges,
  type EditSessionStatus,
  type ListingPhotoView,
  type ListingStatus,
  type MyListing,
  type PublishedEditData,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { CATEGORY_WRITE_LOCK, CategoriesService } from '../categories/categories.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { PhotoStorage } from './photo-storage.js';
import {
  ListingsService,
  PHOTO_ORDER,
  listingNotFound,
  lockOwnListing,
  stateConflict,
  toPhotoView,
  type UploadedPhoto,
} from './listings.service.js';
import { CONTENT_SELECT, asRecord } from './complete-content.js';

/** Bekleyen fotoğraf yalnız yayındaki ilana yüklenir (diğer durumlarda fotoğraf doğrudan ilana eklenir). */
const PUBLISHED_ONLY: readonly ListingStatus[] = ['PUBLISHED'];
const NOT_DELETED: readonly ListingStatus[] = LISTING_STATUSES.filter((s) => s !== 'DELETED');

/*
 * Bırakılmış düzenleme (sekme kapatıldı, bilgisayar uyudu, "Kaydetmeden çık" denmedi): `STAGED_PHOTO_ABANDONED_HOURS` (shared)
 * saattir ekranından ses gelmeyen (ne yükleme ne de "buradayım" bildirimi, `touchEditSession`) oturumun bekleyen fotoğrafları
 * silinir: ilanın düzenleme ekranı yeniden açılınca ya da ilan kaydedilince. Açık ve çalışan ekran düzenli bildirim gönderdiği
 * için ne kadar uzun açık kalırsa kalsın fotoğrafını kaybetmez. Ürün kararı (karar #73), disk sınırı olarak kodda sabit; silinirse
 * ekran bunu kullanıcıya söyler.
 */
/** Bir ilanın bütün oturumlarındaki bekleyen fotoğraf üst sınırı (oturum başına sınırın katı): yeni sekme açarak disk doldurulamaz */
const STAGED_SESSIONS_FACTOR = 3;

/**
 * Yayındaki ilanı düzenleme (karar #6, #49).
 *
 * Sorun: yayındaki ilanı herkes görüyor. Düzenleme yarıda bırakılırsa ilan değişmemeli; kaydedilince her içerik
 * değişikliği (fiyat dahil) yeniden onaya gitmeli. Bu yüzden:
 * - Formdaki yazılar tarayıcıda durur; fotoğraf kaldırma/sıralama/kapak da tarayıcıda tutulur.
 * - Yeni fotoğraf "bekleyen fotoğraf" olarak yüklenir (`StagedListingPhoto`): ilana ait değildir, ilanı gösteren
 *   hiçbir yerde çıkmaz, yalnız sahibi açabilir. Düzenleme ekranının oturumuna (`editSession`, sekme başına) bağlıdır:
 *   bir sekmenin açılışı, kaydı ya da vazgeçmesi başka sekmenin bekleyen fotoğrafını silemez.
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
    // Gönderilmeyen alan yayındaki hâliyle kalır (karar #108). Okunan hâl istekteki sürümdür; kilit altında sürüme yeniden bakılır
    const saved = await this.prisma.listing.findFirst({
      where: { id, ownerId: user.id, status: { not: 'DELETED' } },
      select: { ...CONTENT_SELECT, status: true, updatedAt: true },
    });
    if (!saved) throw listingNotFound();
    if (!canTransition('EDIT_PUBLISHED', saved.status)) throw stateConflict(saved.status);
    if (saved.updatedAt.getTime() !== new Date(input.version).getTime()) throw changedMeanwhile();
    // Karşılaştırma ve onay kontrolü sayıyla yapılır: `content` sayıları, `data` veritabanına giden ondalığı taşır
    const { content, data } = await this.listings.prepareSaved(saved, input);
    const { price, shippingFee } = content;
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
          ...CONTENT_SELECT,
          photos: { orderBy: PHOTO_ORDER, select: { id: true, storageKey: true, thumbKey: true } },
          // Yalnız BU düzenleme oturumunun bekleyen fotoğrafları: başka sekmenin yüklediği bu kayda giremez, silinmez de
          stagedPhotos: {
            where: { editSession: input.editSession },
            select: { id: true, storageKey: true, thumbKey: true, width: true, height: true },
          },
        },
      });
      // Form açıldıktan sonra ilan değiştiyse (ör. başka sekmede pasife alınıp düzenlenip yeniden onaylandı)
      // eski hâlin üstüne yazılmaz
      if (current.updatedAt.getTime() !== new Date(input.version).getTime()) throw changedMeanwhile();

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
          shippingFee: current.shippingFee === null ? null : current.shippingFee.toNumber(),
          attributes: asRecord(current.attributes),
          photoIds: current.photos.map((p) => p.id),
        },
        { ...data, price, shippingFee, photoIds: order },
        (fields ?? []).map((f) => f.key),
      );
      if (changes.length === 0) {
        throw new ApiException(400, 'NO_CHANGES', 'Değişiklik yapmadınız. İlan olduğu gibi yayında kalıyor.');
      }

      // Onaya gönderilen ilanın bütün kuralları: eksik ilan yeniden onaya gidemez
      const errors = checkListingForSubmit(
        { ...data, price, shippingFee, photoCount: order.length },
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
      await tx.stagedListingPhoto.deleteMany({ where: { listingId: id, editSession: input.editSession } });

      // Durum: Yayında → Onay bekliyor. İlk yayın tarihi (publishedAt) korunur; kuyrukta en sona girer (updatedAt).
      // İçerik yazıldı: içerik sürümü de artar (karar #73; başka sekmede açık kalmış eski bir taslak formu bunun üstüne yazamaz)
      await tx.listing.update({
        where: { id },
        data: { ...data, status: 'PENDING_REVIEW', contentVersion: { increment: 1 } },
        select: { id: true },
      });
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
    // İlan artık yayından çıktı: bırakılmış (24 saatten eski) başka oturumların artıkları da gider. Süren başka sekmeninkine
    // dokunulmaz; o sekme kayıtta durum hatası alır ve kapanınca kendi fotoğraflarını atar.
    await this.discardAbandonedStagedPhotos(user, id);
    return this.listings.mine(user, id);
  }

  /**
   * Bekleyen fotoğraf yükle (yalnız yayındaki ilan). İçerik doğrulama ve yeniden kodlama ilan fotoğraflarıyla
   * aynıdır (karar #39). Bekleyen fotoğraf sayısı da fotoğraf sınırını aşamaz: disk kötüye kullanılamaz.
   */
  async addStagedPhoto(
    user: AuthUser,
    id: string,
    editSession: string,
    file: UploadedPhoto | undefined,
  ): Promise<ListingPhotoView> {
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
        const mine = await tx.stagedListingPhoto.count({ where: { listingId: id, editSession } });
        if (mine >= limits.maxPhotos) {
          throw new ApiException(400, 'PHOTO_LIMIT', `En fazla ${limits.maxPhotos} fotoğraf eklenebilir`);
        }
        const all = await tx.stagedListingPhoto.count({ where: { listingId: id } });
        if (all >= limits.maxPhotos * STAGED_SESSIONS_FACTOR) {
          throw new ApiException(
            400,
            'PHOTO_LIMIT',
            'Bu ilan başka sekmelerde de düzenleniyor. Onları kaydedin ya da "Kaydetmeden çık" ile kapatın, sonra yeniden deneyin.',
          );
        }
        await tx.stagedListingPhoto.create({
          data: {
            id: photoId,
            listingId: id,
            editSession,
            storageKey: keys.lg,
            thumbKey: keys.sm,
            width: photo.width,
            height: photo.height,
          },
        });
        // Yükleme de "buradayım" demektir: oturumun önceki fotoğrafları da tazelenir
        await tx.stagedListingPhoto.updateMany({ where: { listingId: id, editSession }, data: { lastSeenAt: new Date() } });
      });
    } catch (e) {
      await this.storage.remove([keys.lg, keys.sm]);
      throw e;
    }
    return toPhotoView({ id: photoId, width: photo.width, height: photo.height, isCover: false });
  }

  /**
   * Açık düzenleme ekranının "buradayım" bildirimi: bu oturumun bekleyen fotoğraflarının son görülme zamanı yenilenir (bırakılmış
   * sayılmasın). Yanıt bu oturumun sunucuda HÂLÂ duran bekleyen fotoğraflarıdır: ekran uzun süre uyuduysa ve fotoğraflar
   * temizlendiyse ekran bunu bu yanıttan öğrenir ve kullanıcıya söyler (kayıtta sessizce eksik kalmaz). Satır kilidi: aynı anda
   * süren temizlikle sıraya girer; ya temizlik bildirimden önce biter (fotoğraf listede yoktur) ya da bildirimi görür (silmez).
   */
  async touchEditSession(user: AuthUser, id: string, editSession: string): Promise<EditSessionStatus> {
    return this.prisma.$transaction(async (tx) => {
      await lockOwnListing(tx, user, id, true, NOT_DELETED);
      await tx.stagedListingPhoto.updateMany({ where: { listingId: id, editSession }, data: { lastSeenAt: new Date() } });
      const rows = await tx.stagedListingPhoto.findMany({ where: { listingId: id, editSession }, select: { id: true } });
      return { photoIds: rows.map((r) => r.id) };
    });
  }

  /**
   * Bir düzenleme oturumunun bekleyen fotoğraflarını at: "Kaydetmeden çık"ta hepsi; formda yeni eklenen bir fotoğraf
   * kaldırılınca yalnız o (`photoId`). Başka oturumun fotoğrafına dokunmaz. İlanın kendisine dokunmaz.
   * Durumu ne olursa olsun sahibi temizleyebilir.
   */
  async discardStagedPhotos(user: AuthUser, id: string, editSession: string, photoId?: string): Promise<void> {
    await this.removeStaged(user, id, { editSession, ...(photoId && { id: photoId }) });
  }

  /**
   * Düzenleme ekranı açılırken ve kayıttan sonra: BIRAKILMIŞ oturumların bekleyen fotoğrafları (`STAGED_PHOTO_ABANDONED_HOURS`
   * saattir ekranından ses gelmeyen oturumlar ve oturumu yazılmamış eski kayıtlar). Açık duran başka sekmenin fotoğrafları kalır:
   * o ekran düzenli "buradayım" bildirir (yükleme zamanına değil son görülmeye bakılır).
   */
  async discardAbandonedStagedPhotos(user: AuthUser, id: string): Promise<void> {
    const cutoff = new Date(Date.now() - STAGED_PHOTO_ABANDONED_HOURS * 60 * 60 * 1000);
    await this.removeStaged(user, id, { OR: [{ editSession: null }, { lastSeenAt: { lt: cutoff } }] }, cutoff);
  }

  /**
   * `activeSince`: bu andan sonra görülmüş (yükleme ya da "buradayım") oturumların HİÇBİR fotoğrafı silinmez (oturumun eski
   * fotoğrafı da): sürmekte olan düzenleme yarım kalmasın. Satır kilidinin içinde hesaplanır (aynı anda gelen yükleme ve
   * bildirimle yarışmaz).
   */
  private async removeStaged(
    user: AuthUser,
    id: string,
    where: Prisma.StagedListingPhotoWhereInput,
    activeSince?: Date,
  ): Promise<void> {
    const removed = await this.prisma.$transaction(async (tx) => {
      // Satır kilidi: aynı anda süren "Kaydet ve onaya gönder" ve yüklemelerle sıraya girer. Yoksa kayıt bekleyen
      // fotoğrafı ilana taşırken bu istek dosyasını silebilirdi (ilanda dosyası olmayan fotoğraf kalırdı).
      await lockOwnListing(tx, user, id, true, NOT_DELETED);
      let scoped: Prisma.StagedListingPhotoWhereInput = { ...where, listingId: id };
      if (activeSince) {
        const active = await tx.stagedListingPhoto.findMany({
          where: { listingId: id, editSession: { not: null }, lastSeenAt: { gte: activeSince } },
          distinct: ['editSession'],
          select: { editSession: true },
        });
        const keep = active.map((a) => a.editSession).filter((s): s is string => s !== null);
        if (keep.length > 0) scoped = { AND: [scoped, { OR: [{ editSession: null }, { editSession: { notIn: keep } }] }] };
      }
      const rows = await tx.stagedListingPhoto.findMany({ where: scoped, select: { storageKey: true, thumbKey: true } });
      await tx.stagedListingPhoto.deleteMany({ where: scoped });
      return rows;
    });
    await this.storage.remove(removed.flatMap((p) => [p.storageKey, p.thumbKey]));
  }
}

function changedMeanwhile() {
  return new ApiException(409, 'LISTING_CHANGED', 'İlan siz düzenlerken değişti. Sayfayı yenileyip güncel hâli üzerinden düzenleyin.');
}
