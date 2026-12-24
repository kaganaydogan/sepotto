import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  LISTING_STATUS_LABELS,
  OWNER_EDITABLE_STATUSES,
  brandKeyOf,
  shippingFeeFor,
  canTransition,
  listingSearchText,
  checkAttributes,
  checkListingForSubmit,
  can,
  type AttributeValue,
  type CategoryFieldOption,
  type Currency,
  type FieldErrors,
  type ListingContentPatch,
  type ListingDraftData,
  type UpdateListingData,
  type ListingPhotoView,
  type ListingStatus,
  type MyListing,
  type ReorderPhotosInput,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { CATEGORY_WRITE_LOCK, CategoriesService } from '../categories/categories.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { PhotoStorage, type PhotoSize } from './photo-storage.js';
import { PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from './listing-visibility.js';
import { CONTENT_SELECT, asRecord, completeContent, type FullContent, type SavedContent } from './complete-content.js';

export type Tx = Prisma.TransactionClient;

/** Stoğu değiştirilebilen durumlar: satışa çıkmış ya da çıkabilecek ilan (karar #69) */
const STOCK_EDITABLE_STATUSES: readonly ListingStatus[] = ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'INACTIVE'];

/** Yüklenen dosya (multer, bellekte). Tarayıcının bildirdiği tür ve ad KULLANILMAZ; içerik sharp ile okunur. */
export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

/**
 * Karar #108 · Bir hesap diski ve onay kuyruğunu dolduramasın. Açık: hiç yayına çıkmamış, sahibinin elindeki ilan
 * (yayındaki ilanın düzenlemesi onay beklerken sayılmaz). Günlük: son 24 saatte
 * açılıp hiç yayımlanmamış ilan (silinenin fotoğrafları diskte kaldığı için silinen de sayılır). Yayımlanan ilan ikisine de girmez.
 */
export const OPEN_LISTINGS_MAX = 50;
export const NEW_LISTINGS_PER_DAY = 100;
const OPEN_STATUSES: readonly ListingStatus[] = ['DRAFT', 'PENDING_REVIEW', 'REJECTED'];

export const PHOTO_ORDER: Prisma.ListingPhotoOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { id: 'asc' }];

const MY_LISTING_SELECT = {
  id: true,
  number: true,
  status: true,
  statusReason: true,
  title: true,
  description: true,
  price: true,
  currency: true,
  condition: true,
  brand: true,
  city: true,
  shippingPayer: true,
  shippingFee: true,
  hasInvoice: true,
  warranty: true,
  stock: true,
  attributes: true,
  createdAt: true,
  updatedAt: true,
  contentVersion: true,
  category: { select: { id: true, name: true, parentId: true, parent: { select: { name: true } } } },
  photos: { orderBy: PHOTO_ORDER, select: { id: true, width: true, height: true, isCover: true } },
} satisfies Prisma.ListingSelect;
type MyListingRow = Prisma.ListingGetPayload<{ select: typeof MY_LISTING_SELECT }>;

/**
 * İlan Ver. Sahibinin kendi ilanı üzerindeki işlemler: taslak oluştur/kaydet, fotoğraflar, onaya gönder.
 *
 * Kurallar (karar #37–#40):
 * - Her işlem yalnız ilanın SAHİBİ için çalışır; başkasının ilanı "bulunamadı" (404) döner, varlığı ele verilmez.
 * - Serbest düzenleme yalnız Taslak, Reddedildi ve Pasif durumunda (OWNER_EDITABLE_STATUSES). Onay bekleyen ilan
 *   değiştirilemez. Yayındaki ilanın düzenlemesi ayrı akıştır: `PublishedEditService` (karar #49).
 * - Kategori sunucuda denetlenir: aktif bir ana kategorinin aktif ALT kategorisi olmalı (karar #31, #32).
 * - Özel alanlar o alt kategorinin AKTİF alanlarına göre denetlenir; başka anahtarlar atılır (karar #33).
 * - Askıdaki kullanıcı buraya hiç ulaşamaz: oturumu silinir ve SessionGuard yalnız aktif hesabı kabul eder (karar #23).
 */
@Injectable()
export class ListingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: CategoriesService,
    private readonly settings: SettingsService,
    private readonly storage: PhotoStorage,
  ) {}

  // ───────────────────────── Taslak ─────────────────────────

  /**
   * Yeni taslak. Aynı `createKey` ile gelen ikinci istek (çift tıklama, ağ hatasında yeniden deneme)
   * yeni ilan açmaz; ilk oluşturulanı döndürür. Hesap satırı kilitlenir: aynı anda gelen istekler sıraya girer, ikincisi ilkinin
   * ilanını görür ve sınırlar aşılamaz. (Aynı anahtarla iki ilanı veritabanındaki tekil indeks de engeller.)
   */
  async create(user: AuthUser, input: ListingDraftData & { createKey: string }): Promise<MyListing> {
    const existing = await this.findByCreateKey(user.id, input.createKey);
    if (existing) return this.mine(user, existing);

    const data = await this.prepareContent(input);
    const id = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
      const same = await this.findByCreateKey(user.id, input.createKey, tx);
      if (same) return same;
      await assertCanOpenListing(tx, user.id);
      const created = await tx.listing.create({
        data: {
          ...data,
          stock: input.stock,
          ownerId: user.id,
          createKey: input.createKey,
          statusHistory: { create: { toStatus: 'DRAFT', actorId: user.id } },
        },
        select: { id: true },
      });
      return created.id;
    });
    return this.mine(user, id);
  }

  /**
   * Taslak kaydet (eksik alan serbest). Yalnız düzenlenebilir durumdaki kendi ilanı. Gönderilmeyen alan kayıtlı hâliyle kalır
   * (karar #108): kayıtlı hâl, istekteki sürümle okunur; UPDATE de aynı sürümü şart koştuğu için arada değişmiş olamaz. Stok
   * gönderilmediyse yazılmaz (Prisma `undefined`ı atlar): açık formun kaydı başka yerden değiştirilmiş stoğu ezmez.
   * İçerik sürümü (`contentVersion`, zorunlu) aynı UPDATE'in koşuludur (yarış olmaz) ve kayıtla bir artar: ilan bu arada başka
   * sekmede kaydedildiyse hiçbir alan yazılmaz, 409. Fotoğraf ve stok işlemleri sürümü değiştirmez (karar #73).
   * Yanıt, AYNI transaction'da okunur: UPDATE'in tuttuğu satır kilidi commit'e kadar sürer, başka bir kayıt araya giremez. Yanıt
   * bu isteğin yazdığı içerik ve sürümdür (ayrı okumada başka sekmenin içeriği ve sürümü dönebilir, form onunla devam edip
   * o içeriği ezerdi).
   */
  async update(user: AuthUser, id: string, input: UpdateListingData): Promise<MyListing> {
    const editable = {
      id,
      ownerId: user.id,
      status: { in: [...OWNER_EDITABLE_STATUSES] },
      contentVersion: input.contentVersion,
    } satisfies Prisma.ListingWhereInput;
    const current = await this.prisma.listing.findFirst({ where: editable, select: CONTENT_SELECT });
    const data = current && (await this.prepareSaved(current, input)).data;
    const saved = !data ? null : await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.listing.updateMany({
        where: editable,
        data: { ...data, stock: input.stock, contentVersion: { increment: 1 } },
      });
      return count === 0 ? null : tx.listing.findUniqueOrThrow({ where: { id }, select: MY_LISTING_SELECT });
    });
    if (!saved) {
      await this.throwNotEditable(user, id, OWNER_EDITABLE_STATUSES);
      // Sahibin, düzenlenebilir ilanı: kalan tek sebep sürüm
      throw new ApiException(
        409,
        'LISTING_CHANGED',
        'Bu ilan başka bir sekmede ya da cihazda değişti. Sayfayı yenileyip güncel hâli üzerinden devam edin.',
      );
    }
    return toMyListing(saved);
  }

  // ───────────────────────── Stok (karar #69) ─────────────────────────

  /**
   * Satılabilir adet. Stok içerik değildir: yayındaki ilan yeniden onaya düşmez.
   * Ham SQL ile yazılır, çünkü Prisma'nın `update`'i `updatedAt`'i değiştirirdi. `updatedAt` ilanın SÜRÜMÜDÜR:
   * moderatörün kararı (karar #42) ve sahibinin açık düzenleme formu (karar #49) ona bakar; stok değişti diye
   * "ilan değişti" uyarısı almasınlar. Sahiplik ve durum koşulu aynı UPDATE'in içindedir (yarış olmaz).
   * Tamamlanan, kaldırılan ve silinen ilanın stoğu değişmez: o ilan bir daha satışa çıkmaz.
   */
  async updateStock(user: AuthUser, id: string, stock: number): Promise<MyListing> {
    const count = await this.prisma.$executeRaw`
      UPDATE "Listing" SET "stock" = ${stock}
      WHERE "id" = ${id}::uuid AND "ownerId" = ${user.id}::uuid
        AND "status" = ANY(${[...STOCK_EDITABLE_STATUSES]}::"ListingStatus"[])`;
    if (count === 0) {
      const row = await this.prisma.listing.findFirst({ where: { id, ownerId: user.id }, select: { status: true } });
      if (!row || row.status === 'DELETED') throw listingNotFound();
      throw stateConflict(row.status);
    }
    return this.mine(user, id);
  }

  /** Sahibinin gördüğü ilan (taslak dahil, silinmiş hariç). */
  async mine(user: AuthUser, id: string): Promise<MyListing> {
    const row = await this.prisma.listing.findFirst({
      where: { id, ownerId: user.id, status: { not: 'DELETED' } },
      select: MY_LISTING_SELECT,
    });
    if (!row) throw listingNotFound();
    return toMyListing(row);
  }

  // ───────────────────────── Onaya gönder ─────────────────────────

  /**
   * Onaya gönder: bütün zorunlu alanlar sunucuda yeniden denetlenir, durum "Onay bekliyor" olur.
   * Çift tıklama / iki sekme: durum değişikliği `updateMany(where: status = okunan durum)` ile yapılır;
   * ikinci istek satır kilidini bekler, sonra durumu değişmiş bulur ve 409 alır. Geçmişe tek kayıt yazılır.
   */
  async submit(user: AuthUser, id: string): Promise<MyListing> {
    const limits = await this.settings.listingLimits();
    await this.prisma.$transaction(async (tx) => {
      // Gönderim sürerken yönetici kategoriyi pasife alamasın (kategori yazmaları bu kilidi özel alır)
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock_shared(${CATEGORY_WRITE_LOCK})`;
      // Satır kilidi DOĞRULAMADAN ÖNCE (okunan hâl ile yazılan hâl aynı kalsın): aynı anda gelen taslak kaydı (başka sekme) ya da
      // fotoğraf silme bu işlem bitene kadar bekler. Yoksa okunan tam hâl onaylanırken ilan eksik hâliyle kuyruğa girebilirdi.
      // Çift gönderimde ikinci istek burada bekler, sonra durumu değişmiş bulur: geçmişe tek kayıt yazılır.
      await tx.$queryRaw`SELECT 1 AS locked FROM "Listing" WHERE id = ${id}::uuid AND "ownerId" = ${user.id}::uuid FOR UPDATE`;

      const l = await tx.listing.findFirst({
        where: { id, ownerId: user.id, status: { not: 'DELETED' } },
        select: {
          status: true,
          categoryId: true,
          title: true,
          description: true,
          price: true,
          currency: true,
          condition: true,
          city: true,
          shippingPayer: true,
          shippingFee: true,
          stock: true,
          attributes: true,
          _count: { select: { photos: true } },
        },
      });
      if (!l) throw listingNotFound();
      if (!canTransition('SUBMIT', l.status)) throw stateConflict(l.status);

      const fields = l.categoryId ? await this.categories.selectableFields(l.categoryId, tx) : null;
      const errors = checkListingForSubmit(
        {
          categoryId: l.categoryId,
          title: l.title,
          description: l.description,
          price: l.price === null ? null : l.price.toNumber(),
          // Kayıtlı taslak formdan geçmeden de gönderilebilir (İlanlarım): para birimi ve şehir kayıttaki hâlinden denetlenir
          currency: l.currency,
          condition: l.condition,
          city: l.city,
          shippingPayer: l.shippingPayer,
          shippingFee: l.shippingFee === null ? null : l.shippingFee.toNumber(),
          stock: l.stock,
          attributes: asRecord(l.attributes),
          photoCount: l._count.photos,
        },
        fields,
        limits,
      );
      if (Object.keys(errors).length > 0) {
        throw new ApiException(400, 'LISTING_INCOMPLETE', 'İlan onaya gönderilemedi: eksik veya hatalı alanlar var', errors);
      }

      const { count } = await tx.listing.updateMany({
        where: { id, status: l.status },
        data: { status: 'PENDING_REVIEW' },
      });
      if (count === 0) throw stateConflict();
      await tx.listingStatusHistory.create({
        data: { listingId: id, fromStatus: l.status, toStatus: 'PENDING_REVIEW', actorId: user.id },
      });
    });
    return this.mine(user, id);
  }

  // ───────────────────────── Fotoğraflar ─────────────────────────

  /**
   * Fotoğraf ekle. Sıra: boyut → sahiplik/durum → içerik doğrulama ve yeniden kodlama → diske yaz →
   * veritabanı (ilan satırı kilitli: aynı anda gelen yüklemeler adet sınırını aşamaz). Hata olursa yazılan dosya silinir.
   */
  async addPhoto(user: AuthUser, id: string, file: UploadedPhoto | undefined): Promise<MyListing> {
    if (!file || file.size === 0) throw new ApiException(400, 'PHOTO_REQUIRED', 'Bir fotoğraf seçin');
    const limits = await this.settings.listingLimits();
    if (file.size > limits.maxPhotoSizeMb * 1024 * 1024) {
      throw new ApiException(400, 'PHOTO_TOO_LARGE', `Fotoğraf en fazla ${limits.maxPhotoSizeMb} MB olabilir`);
    }
    // Ağır işlemden önce hızlı kontrol (asıl kontrol aşağıda kilit altında tekrarlanır)
    await lockOwnListing(this.prisma, user, id, false, OWNER_EDITABLE_STATUSES);
    const photo = await this.storage.process(file.buffer, limits.allowedPhotoTypes);

    const photoId = randomUUID();
    const keys = { lg: this.storage.key(id, photoId, 'lg'), sm: this.storage.key(id, photoId, 'sm') };
    await this.storage.savePhoto(keys, photo);
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockOwnListing(tx, user, id, true, OWNER_EDITABLE_STATUSES);
        const existing = await tx.listingPhoto.findMany({ where: { listingId: id }, select: { sortOrder: true } });
        if (existing.length >= limits.maxPhotos) {
          throw new ApiException(400, 'PHOTO_LIMIT', `En fazla ${limits.maxPhotos} fotoğraf eklenebilir`);
        }
        await tx.listingPhoto.create({
          data: {
            id: photoId,
            listingId: id,
            storageKey: keys.lg,
            thumbKey: keys.sm,
            width: photo.width,
            height: photo.height,
            sortOrder: Math.max(-1, ...existing.map((p) => p.sortOrder)) + 1,
            isCover: existing.length === 0, // ilk fotoğraf kapak olur
          },
        });
        await touch(tx, id);
      });
    } catch (e) {
      await this.storage.remove([keys.lg, keys.sm]);
      throw e;
    }
    return this.mine(user, id);
  }

  /** Fotoğrafı kaldır. Kapak (ilk fotoğraf) kaldırılırsa sıradaki ilk fotoğraf kapak olur. */
  async removePhoto(user: AuthUser, id: string, photoId: string): Promise<MyListing> {
    const removed = await this.prisma.$transaction(async (tx) => {
      await lockOwnListing(tx, user, id, true, OWNER_EDITABLE_STATUSES);
      const photo = await tx.listingPhoto.findFirst({
        where: { id: photoId, listingId: id },
        select: { storageKey: true, thumbKey: true, isCover: true },
      });
      if (!photo) throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı, sayfayı yenileyin');
      await tx.listingPhoto.delete({ where: { id: photoId } });
      if (photo.isCover) {
        const next = await tx.listingPhoto.findFirst({ where: { listingId: id }, orderBy: PHOTO_ORDER, select: { id: true } });
        if (next) await tx.listingPhoto.update({ where: { id: next.id }, data: { isCover: true } });
      }
      await touch(tx, id);
      return photo;
    });
    // Dosyalar veritabanı kaydı silindikten SONRA silinir: işlem yarıda kalırsa kayıt dosyasız kalmaz
    await this.storage.remove([removed.storageKey, removed.thumbKey]);
    return this.mine(user, id);
  }

  /**
   * Yeni sıra. İlk sıradaki fotoğraf kapak olur (karar #39). Gönderilen liste ilanın fotoğraflarının tamamı
   * olmalı (başka sekmede değiştiyse 409).
   */
  async reorderPhotos(user: AuthUser, id: string, input: ReorderPhotosInput): Promise<MyListing> {
    await this.prisma.$transaction(async (tx) => {
      await lockOwnListing(tx, user, id, true, OWNER_EDITABLE_STATUSES);
      const current = await tx.listingPhoto.findMany({ where: { listingId: id }, select: { id: true } });
      const ids = new Set(current.map((p) => p.id));
      const sameSet =
        input.order.length === ids.size && new Set(input.order).size === ids.size && input.order.every((p) => ids.has(p));
      if (!sameSet) {
        throw new ApiException(409, 'PHOTOS_CHANGED', 'Fotoğraflar başka bir yerde değişmiş, sayfayı yenileyin');
      }
      for (const [i, photoId] of input.order.entries()) {
        await tx.listingPhoto.update({ where: { id: photoId }, data: { sortOrder: i, isCover: i === 0 } });
      }
      await touch(tx, id);
    });
    return this.mine(user, id);
  }

  /**
   * Fotoğraf dosyasına erişim (karar #40). İzin: ilanın sahibi; moderatör/yönetici yalnız TASLAK OLMAYAN ilanda
   * (taslak sahibinin özel çalışmasıdır; inceleme ayrı uçlarda); ilan YAYINDA ve sahibi aktifse herkes.
   * Diğer her durumda "bulunamadı": fotoğrafın varlığı ele verilmez.
   * Yayındaki ilanın düzenlemesinde yüklenen, henüz kaydedilmemiş fotoğrafı YALNIZ ilan sahibi açabilir.
   */
  async photoPath(viewer: AuthUser | undefined, photoId: string, size: PhotoSize): Promise<string> {
    const staged = await this.prisma.stagedListingPhoto.findUnique({
      where: { id: photoId },
      select: { storageKey: true, thumbKey: true, listing: { select: { ownerId: true, status: true } } },
    });
    if (staged) {
      if (staged.listing.ownerId !== viewer?.id || staged.listing.status === 'DELETED') {
        throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı');
      }
      return this.storage.absolute(size === 'lg' ? staged.storageKey : staged.thumbKey);
    }
    const photo = await this.prisma.listingPhoto.findUnique({
      where: { id: photoId },
      select: {
        listingId: true,
        storageKey: true,
        thumbKey: true,
        listing: { select: { ownerId: true, ...PUBLIC_VISIBILITY_SELECT } },
      },
    });
    const l = photo?.listing;
    // Herkes için kural İlan Detay ile aynıdır (kategorisi kapatılan ilanın fotoğrafı da açılmaz, karar #69)
    const allowed =
      !!l &&
      l.status !== 'DELETED' &&
      (l.ownerId === viewer?.id || ((can(viewer, 'listing.view') || can(viewer, 'report.view')) && l.status !== 'DRAFT') || isPubliclyVisible(l));
    if (!photo || (!allowed && !(size === 'sm' && viewer && (await this.orderedWithCover(viewer, photo.listingId, photoId))))) {
      throw new ApiException(404, 'PHOTO_NOT_FOUND', 'Fotoğraf bulunamadı');
    }
    return this.storage.absolute(size === 'lg' ? photo.storageKey : photo.thumbKey);
  }

  /**
   * Alıcı, ilan sonradan kapansa da kendi siparişindeki ürünün fotoğrafını görür (karar #101): yalnız sipariş anındaki kapak, yalnız
   * sipariş ekranlarının kullandığı küçük boy. İlanın öteki fotoğrafları ona da kapanır. Siparişlere bakan yetkili de aynı resmi görür.
   */
  private async orderedWithCover(viewer: AuthUser, listingId: string, photoId: string): Promise<boolean> {
    const item = await this.prisma.orderItem.findFirst({
      where: { listingId, coverPhotoId: photoId, ...(!can(viewer, 'order.view') && { package: { order: { buyerId: viewer.id } } }) },
      select: { id: true },
    });
    return item !== null;
  }

  // ───────────────────────── Yardımcılar ─────────────────────────

  /**
   * Formdaki İÇERİĞİ veritabanına hazırlar: kategori seçilebilir mi, özel alanlar türüne uygun mu,
   * açıklama ayardaki sınırı aşıyor mu. Hata varsa alan adlarıyla 400 döner. Kategoride olmayan özel alanlar
   * (ör. kategori değiştiyse eskisinin alanları) atılır.
   * Stok içerik değildir, burada yoktur: taslak kaydı ayrıca yazar, yayındaki ilanın düzenlemesi hiç yazmaz (karar #69).
   */
  async prepareContent(input: FullContent) {
    const errors: FieldErrors = {};
    let fields: CategoryFieldOption[] = [];
    if (input.categoryId) {
      const selectable = await this.categories.selectableFields(input.categoryId);
      if (selectable) fields = selectable;
      else errors.categoryId = ['Bu kategori seçilemez. Listeden bir alt kategori seçin.'];
    }
    const limits = await this.settings.listingLimits();
    if (input.description.length > limits.maxDescriptionLength) {
      errors.description = [`Açıklama en fazla ${limits.maxDescriptionLength} karakter olabilir`];
    }
    const attributes = checkAttributes(fields, input.attributes, { requireAll: false });
    Object.assign(errors, attributes.errors);
    if (Object.keys(errors).length > 0) {
      throw new ApiException(400, 'VALIDATION_ERROR', 'Formda hatalı alanlar var', errors);
    }
    return {
      categoryId: input.categoryId,
      title: input.title,
      description: input.description,
      // Ondalık sayı veritabanına metinden çevrilir: 0.1 + 0.2 gibi kayan nokta hataları fiyata yansımaz
      price: input.price === null ? null : new Prisma.Decimal(input.price.toFixed(2)),
      currency: input.currency,
      condition: input.condition,
      // Şema markayı sadeleştirdi (boşluklar); anahtar süzgeçte "Apple" ile "apple"ı aynı sayar
      brand: input.brand,
      brandKey: input.brand === null ? null : brandKeyOf(input.brand),
      city: input.city,
      shippingPayer: input.shippingPayer,
      // Satıcı öderse ücret yazılmaz (veritabanındaki CHECK de bunu ister); fiyat gibi metinden ondalığa çevrilir
      shippingFee: decimalOrNull(shippingFeeFor(input.shippingPayer, input.shippingFee)),
      hasInvoice: input.hasInvoice,
      warranty: input.warranty,
      attributes: attributes.values,
      // Marka da aranır ("iphone apple" yazan bulur); harfler katlanır ("BISIKLET" = "bisiklet")
      searchText: listingSearchText(input),
    };
  }

  /** Var olan ilanın kaydı: gönderilmeyen alanlar kayıtlı hâlinden tamamlanır, sonuç `prepareContent` ile denetlenir (karar #108) */
  async prepareSaved(saved: SavedContent, sent: ListingContentPatch) {
    const content = completeContent(saved, sent);
    return { content, data: await this.prepareContent(content) };
  }

  /**
   * Güncelleme hiçbir satıra uymadıysa sebebi: başkasının/silinmiş ilan 404, durum uygun değil 409. `editable` verildiyse ve
   * durum ona uyuyorsa hata atılmaz (çağıran başka sebebi, ör. sürüm farkını bildirir).
   */
  private async throwNotEditable(user: AuthUser, id: string, editable?: readonly ListingStatus[]): Promise<void> {
    const row = await this.prisma.listing.findFirst({ where: { id, ownerId: user.id }, select: { status: true } });
    if (!row || row.status === 'DELETED') throw listingNotFound();
    if (!editable?.includes(row.status)) throw stateConflict(row.status);
  }

  private async findByCreateKey(ownerId: string, createKey: string, db: Tx = this.prisma): Promise<string | null> {
    const row = await db.listing.findUnique({
      where: { ownerId_createKey: { ownerId, createKey } },
      select: { id: true },
    });
    return row?.id ?? null;
  }
}

/** Hesap satırı kilitliyken çağrılır (yoksa aynı anda gelen istekler sınırı aşar) */
async function assertCanOpenListing(tx: Tx, ownerId: string): Promise<void> {
  const open = await tx.listing.count({ where: { ownerId, publishedAt: null, status: { in: [...OPEN_STATUSES] } } });
  if (open >= OPEN_LISTINGS_MAX) {
    throw new ApiException(
      409,
      'OPEN_LISTINGS_LIMIT',
      `Yayına çıkmamış en fazla ${OPEN_LISTINGS_MAX} ilanınız olabilir. Yeni ilan için taslaklarınızdan birini silin ya da onaya gidenlerin yayımlanmasını bekleyin.`,
    );
  }
  const today = await tx.listing.count({
    where: { ownerId, publishedAt: null, createdAt: { gt: new Date(Date.now() - 24 * 3_600_000) } },
  });
  if (today >= NEW_LISTINGS_PER_DAY) {
    throw new ApiException(409, 'NEW_LISTINGS_LIMIT', 'Bugün çok sayıda yeni ilan açtınız. Yarın yeniden deneyin.');
  }
}

/**
 * İlan sahibin mi ve `allowed` durumlardan birinde mi? Değilse 404 (başkasının / silinmiş) veya 409 (durum uygun değil).
 * `forUpdate`: satırı transaction sonuna kadar kilitler (aynı ilana aynı anda gelen fotoğraf işlemleri sıraya girer).
 */
export async function lockOwnListing(
  tx: Tx,
  user: AuthUser,
  id: string,
  forUpdate: boolean,
  allowed: readonly ListingStatus[],
): Promise<ListingStatus> {
  const rows = forUpdate
    ? await tx.$queryRaw<{ status: ListingStatus }[]>`
        SELECT status FROM "Listing" WHERE id = ${id}::uuid AND "ownerId" = ${user.id}::uuid FOR UPDATE`
    : await tx.listing.findMany({ where: { id, ownerId: user.id }, select: { status: true } });
  const status = rows[0]?.status;
  if (!status || status === 'DELETED') throw listingNotFound();
  if (!allowed.includes(status)) throw stateConflict(status);
  return status;
}

/**
 * Fotoğraf işlemleri ilanın "son güncellenme" zamanını da değiştirir (taslak listesinde sıralama için). İçerik sürümünü
 * (`contentVersion`) DEĞİŞTİRMEZ: açık formun taslak kaydı fotoğraf işlemi yüzünden "başka yerde değişti" almaz (karar #73).
 */
export function touch(tx: Tx, id: string) {
  return tx.listing.update({ where: { id }, data: { updatedAt: new Date() }, select: { id: true } });
}

/** Para tutarı veritabanına metinden çevrilir: 0.1 + 0.2 gibi kayan nokta hataları tutara yansımaz */
function decimalOrNull(n: number | null) {
  return n === null ? null : new Prisma.Decimal(n.toFixed(2));
}

export function listingNotFound() {
  return new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
}

export function stateConflict(status?: ListingStatus) {
  const message = status
    ? `Bu ilan "${LISTING_STATUS_LABELS[status]}" durumunda; bu işlem yapılamaz`
    : 'İlan başka bir işlemle değişti, sayfayı yenileyin';
  return new ApiException(409, 'LISTING_STATE_CONFLICT', message);
}

export function photoUrl(photoId: string, size: PhotoSize) {
  return `/api/v1/listing-photos/${photoId}/${size}`;
}

export function toPhotoView(p: { id: string; width: number; height: number; isCover: boolean }): ListingPhotoView {
  return { id: p.id, url: photoUrl(p.id, 'lg'), thumbUrl: photoUrl(p.id, 'sm'), width: p.width, height: p.height, isCover: p.isCover };
}

function toMyListing(row: MyListingRow): MyListing {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    statusReason: row.statusReason,
    category: row.category && {
      id: row.category.id,
      name: row.category.name,
      parentId: row.category.parentId,
      parentName: row.category.parent?.name ?? null,
    },
    title: row.title,
    description: row.description,
    price: row.price === null ? null : row.price.toNumber(),
    currency: row.currency as Currency,
    condition: row.condition,
    brand: row.brand,
    city: row.city,
    shippingPayer: row.shippingPayer,
    shippingFee: row.shippingFee === null ? null : row.shippingFee.toNumber(),
    hasInvoice: row.hasInvoice,
    warranty: row.warranty,
    stock: row.stock,
    attributes: asRecord(row.attributes) as Record<string, AttributeValue>,
    photos: row.photos.map(toPhotoView),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    contentVersion: row.contentVersion,
  };
}
