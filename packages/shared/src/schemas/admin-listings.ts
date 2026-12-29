import { z } from 'zod';
import type { Paginated } from '../api.js';
import type { ListingAction, ListingStatus } from '../listing-status.js';
import type { UserStatus } from '../roles.js';
import { reasonRequiredSchema } from './admin-users.js';
import type { AttributeValue, Currency, ItemCondition, ListingPhotoView, ShippingPayer, WarrantyStatus } from './listings.js';
import { DAY_ORDER_ERROR, dayOrder, dayRangeFields } from './day.js';

/**
 * Yönetim › İlanlar ve İlan İnceleme — istek şemaları ve yanıt tipleri (karar #41–#44).
 * Moderatör ve Sistem Yöneticisi kullanır. Taslak ve silinmiş ilanlar yönetimde HİÇ görünmez.
 */

export const ADMIN_LISTINGS_PAGE_SIZE = 20;

/** Yönetimde görünen durumlar. Taslak sahibinin özel çalışmasıdır (karar #40), silinen ilan görünümden kalkmıştır. */
export const MODERATION_STATUSES = [
  'PENDING_REVIEW',
  'PUBLISHED',
  'REJECTED',
  'REMOVED',
  'INACTIVE',
  'COMPLETED',
] as const satisfies readonly ListingStatus[];
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

/** Moderatörün yapabildiği işlemler. */
export const MODERATION_ACTIONS = ['APPROVE', 'REJECT', 'REMOVE'] as const satisfies readonly ListingAction[];
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export const MODERATION_ACTION_LABELS: Record<ModerationAction, string> = {
  APPROVE: 'Onayla',
  REJECT: 'Düzeltme iste',
  REMOVE: 'Yayından kaldır',
};

/** İşlem geçmişine yazılan işlem adları (AuditLog.action). */
export const LISTING_AUDIT_ACTIONS: Record<ModerationAction, string> = {
  APPROVE: 'listing.approve',
  REJECT: 'listing.reject',
  REMOVE: 'listing.remove',
};

/** Sorgu metnindeki sayfa numarası: "2" → 2. Bozuk değer 400 döner. */
const pageParam = z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1);

/** Seçilmezse onay bekleyende en eski, ötekilerde en yeni üstte */
export const ADMIN_LISTING_SORTS = ['yeni', 'eski', 'ucuz', 'pahali'] as const;
export type AdminListingSort = (typeof ADMIN_LISTING_SORTS)[number];
export const defaultListingSort = (status: ModerationStatus | undefined): AdminListingSort => (status === 'PENDING_REVIEW' ? 'eski' : 'yeni');

/**
 * GET /admin/listings?q=&status=&categoryId=&ownerId=&sirala=&page=
 * q: başlık/açıklama, ilan no veya ilan sahibinin adı/e-postası · categoryId: ana kategori (altındakiler dahil) veya alt kategori
 * ownerId: yalnız o hesabın ilanları (kullanıcı detayındaki "İlanları"; e-posta araması başka hesapları da bulurdu, karar #78)
 * from / to: ilanın İLK kez onaya geldiği gün (Raporlar'daki "Yeni ilan", karar #94)
 */
export const adminListingListQuerySchema = z.object({
  q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
  status: z.enum(MODERATION_STATUSES).optional(),
  categoryId: z.uuid({ error: 'Geçersiz kategori' }).optional(),
  ownerId: z.uuid({ error: 'Geçersiz hesap' }).optional(),
  sirala: z.enum(ADMIN_LISTING_SORTS, { error: 'Geçersiz sıralama' }).optional(),
  ...dayRangeFields,
  page: pageParam,
}).refine(dayOrder, DAY_ORDER_ERROR);
export type AdminListingListQuery = z.infer<typeof adminListingListQuerySchema>;

/**
 * Karardan sonra "sıradaki ilan" (karar #75, #76): bütün onay kuyruğunda, kuyruk sırasıyla, moderatörün KENDİ ilanları ve
 * `exclude` (az önce karar verilen ilan) dışındaki ilk ilan. Sayfalamaya bağlı değildir; kuyruk boşsa `id: null`.
 */
export const adminNextPendingQuerySchema = z.object({
  exclude: z.uuid({ error: 'Geçersiz ilan' }).optional(),
});
export type AdminNextPendingQuery = z.infer<typeof adminNextPendingQuerySchema>;
export interface AdminNextPendingResponse {
  id: string | null;
}

/**
 * Karar isteğinin gövdesi. `version`: moderatörün incelediği ilanın son güncellenme zamanı (detay yanıtındaki
 * `updatedAt`). İlan bu arada değiştiyse (başka moderatör karar verdi, sahibi sildi/düzenledi) sunucu 409 döner:
 * moderatör görmediği bir içeriği onaylayamaz (karar #42).
 */
const version = z.iso.datetime({ offset: true, error: 'Geçersiz sürüm bilgisi, sayfayı yenileyin' });

/** Ret ve kaldırma gerekçesi: kullanıcı kararlarıyla aynı kural (karar #22: 5–500 karakter, zorunlu). */
const requiredReason = reasonRequiredSchema.shape.reason;

export const approveListingSchema = z.object({ version });
export const rejectListingSchema = z.object({ version, reason: requiredReason });
export type ApproveListingInput = z.infer<typeof approveListingSchema>;
export type RejectListingInput = z.infer<typeof rejectListingSchema>;

/** Bir seferde en çok bir sayfa ilan */
export const BULK_LISTINGS_MAX = ADMIN_LISTINGS_PAGE_SIZE;

/**
 * POST /admin/listings/bulk (karar #129): seçilen ilanlara aynı karar. Her ilan kendi sürümüyle ve kendi işleminde kaydedilir: biri
 * değişmişse ya da karar verilemiyorsa ötekiler yine kaydedilir, yanıt kalanları nedeniyle döner.
 */
export const bulkListingsSchema = z
  .strictObject({
    action: z.enum(MODERATION_ACTIONS, { error: 'Geçersiz karar' }),
    items: z
      .array(z.strictObject({ id: z.uuid({ error: 'Geçersiz ilan' }), version }))
      .min(1, 'En az bir ilan seçin')
      .max(BULK_LISTINGS_MAX, `Bir seferde en çok ${BULK_LISTINGS_MAX} ilan seçilebilir`),
    reason: requiredReason.optional(),
  })
  .refine((v) => v.action === 'APPROVE' || v.reason !== undefined, { path: ['reason'], message: 'Gerekçe zorunlu' });
export type BulkListingsInput = z.infer<typeof bulkListingsSchema>;

/** Toplu işlemin sonucu: kaydedilen sayısı ve kaydedilemeyenler (`key`: ilanın ya da vakanın kimliği) */
export interface BulkResult {
  done: number;
  failed: { key: string; message: string }[];
}

/** Karar penceresindeki form (sürüm bilgisini pencere kendisi ekler). */
export const moderationReasonFormSchema = z.object({ reason: requiredReason });

// ───────────────────────── Yanıt tipleri ─────────────────────────

export interface ModerationPerson {
  id: string;
  name: string;
  email: string;
}

/**
 * Satıcının geçmişi (karar #75): durum geçmişinden HİÇ reddedilmiş / yayından kaldırılmış farklı ilan sayısı. İlanın bugünkü
 * durumuna bakılmaz: düzeltilip yeniden gönderilen ya da sonradan silinen ilanın eski reddi de sayılır (tekrarlayan ihlal gizlenmesin).
 */
export interface OwnerPast {
  rejected: number;
  removed: number;
}

export interface AdminListingListItem {
  id: string;
  number: number;
  title: string;
  status: ListingStatus;
  price: number | null;
  currency: Currency;
  /** Ürün bilgisi: listede "İkinci el · Lenovo · Ankara" */
  condition: ItemCondition | null;
  brand: string | null;
  city: string | null;
  /** "Vasıta › Otomobil" */
  categoryPath: string | null;
  coverThumbUrl: string | null;
  photoCount: number;
  /** `past`: satıcının hiç reddedilmiş ve yayından kaldırılmış ilan sayısı (tekrarlayan ihlal listede görünsün, karar #75) */
  /** `handle`: herkese açık satıcı sayfasının adresi (karar #93: yönetimden siteye ↗) */
  owner: ModerationPerson & { handle: string; status: UserStatus; past: OwnerPast };
  /** Son durum değişikliği / güncelleme. Onay bekleyende: gönderilme zamanı. */
  updatedAt: string;
}

export interface AdminListingListResponse extends Paginated<AdminListingListItem> {
  /** Aramaya uyan ilanların duruma göre sayısı (sekmelerdeki rakamlar) */
  counts: Record<ModerationStatus, number>;
}

/** Durum geçmişi satırı: eski/yeni durum, karar veren, gerekçe, zaman. */
export interface ListingHistoryEntry {
  id: string;
  fromStatus: ListingStatus | null;
  toStatus: ListingStatus;
  actor: { id: string; name: string; role: 'OWNER' | 'STAFF' };
  reason: string | null;
  createdAt: string;
}

export interface AdminListingDetail {
  id: string;
  number: number;
  status: ListingStatus;
  /** Son ret/kaldırma gerekçesi */
  statusReason: string | null;
  title: string;
  description: string;
  price: number | null;
  currency: Currency;
  /** Ürün bilgisi (karar #69) */
  condition: ItemCondition | null;
  brand: string | null;
  city: string | null;
  /** Kargo, fatura, garanti (karar #81): moderatör kargo ücretini fiyatla birlikte değerlendirir */
  shippingPayer: ShippingPayer;
  shippingFee: number | null;
  hasInvoice: boolean | null;
  warranty: WarrantyStatus | null;
  stock: number;
  /**
   * `isActive`: kategori ve ana kategorisi açık. Kapalıysa ilan onaylanamaz (onaylansa kimse göremezdi, karar #69):
   * moderatör reddeder, sahibi yeni kategori seçip yeniden gönderir.
   */
  category: { id: string; name: string; parentName: string | null; isActive: boolean } | null;
  /** Özel alanlar etiketleriyle, kategorideki sırayla. Pasife alınmış alanın değeri de gösterilir. */
  attributes: { key: string; label: string; value: AttributeValue }[];
  photos: ListingPhotoView[];
  owner: ModerationPerson & {
    handle: string;
    status: UserStatus;
    memberSince: string;
    /** Sahibin yönetimde görünen ilanlarının duruma göre sayısı (bu ilan dahil): tekrar eden ihlali görmek için */
    listingCounts: Record<ModerationStatus, number>;
    /** Satıcının geçmişi (listedekiyle aynı hesap): Otomatik denetim kartı */
    past: OwnerPast;
  };
  /** Onay bekleyen ilanda kuyruktaki yeri (ilk gönderilen 1.); diğer durumlarda null */
  queue: { position: number; total: number; prevId: string | null; nextId: string | null } | null;
  publishedAt: string | null;
  createdAt: string;
  /** Karar isteğinde `version` olarak geri gönderilir */
  updatedAt: string;
  history: ListingHistoryEntry[];
  /** Oturumdaki yetkilinin şu an yapabileceği işlemler (kendi ilanında boş) */
  allowedActions: ModerationAction[];
  /** Oturumdaki yetkilinin kendi ilanı mı? (karar #41: kendi ilanına karar veremez) */
  isOwnListing: boolean;
}

/** GET /admin/listings/summary — panel sayacı, yan menü rozeti ve bildirim zili. */
export interface AdminListingSummary {
  pending: number;
  /** En eski bekleyen ilanın gönderilme zamanı */
  oldestPendingAt: string | null;
  published: number;
}
