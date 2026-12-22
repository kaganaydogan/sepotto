import { z } from 'zod';
import { LISTING_DESCRIPTION_HARD_MAX, LISTING_PHOTOS_HARD_MAX, type ListingLimits } from './listings.js';

/**
 * Karar #94 · Sistem ayarları (Yönetim › Ayarlar, yalnız Sistem Yöneticisi). Aralıklar tek yerde: ekran bu sınırlarla doğrular,
 * sunucu aynı şemayla reddeder, okurken de aralık dışı kayıt yerine varsayılanı kullanır (`SettingsService`).
 */

/** Sunucunun işleyebildiği fotoğraf türleri: ayar yalnız bunlardan seçer */
export const SUPPORTED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type SupportedPhotoType = (typeof SUPPORTED_PHOTO_TYPES)[number];
export const PHOTO_TYPE_LABELS: Record<SupportedPhotoType, string> = {
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
};

/** Sınırların aralıkları. Fotoğraf boyutunun üstü sunucu belleğini korur (yüklemede ayrıca mutlak sınır). */
export const SETTING_BOUNDS = {
  maxPhotos: { min: 1, max: LISTING_PHOTOS_HARD_MAX },
  maxPhotoSizeMb: { min: 1, max: 20 },
  maxDescriptionLength: { min: 100, max: LISTING_DESCRIPTION_HARD_MAX },
} as const;

/** Ayar yokken (ör. seed çalıştırılmamış) geçerli değerler — karar #14 */
export const LISTING_LIMIT_DEFAULTS: ListingLimits = {
  maxPhotos: 8,
  maxPhotoSizeMb: 5,
  allowedPhotoTypes: [...SUPPORTED_PHOTO_TYPES],
  maxDescriptionLength: 3000,
};

const bounded = (b: { min: number; max: number }, label: string) =>
  z
    .number({ error: `${label} girin` })
    .int(`${label} tam sayı olmalı`)
    .min(b.min, `${label} en az ${b.min} olabilir`)
    .max(b.max, `${label} en fazla ${b.max} olabilir`);

/**
 * PUT /admin/settings. `version`: ekranın okuduğu ayar sürümü; arada başka bir yönetici değiştirdiyse 409 `SETTINGS_CHANGED` (kayıt
 * ezilmez). Bilinmeyen alan 400 (yönetici ayar gövdesi: katı).
 */
export const listingLimitsUpdateSchema = z.strictObject({
  maxPhotos: bounded(SETTING_BOUNDS.maxPhotos, 'Fotoğraf sayısı'),
  maxPhotoSizeMb: bounded(SETTING_BOUNDS.maxPhotoSizeMb, 'Fotoğraf boyutu'),
  maxDescriptionLength: bounded(SETTING_BOUNDS.maxDescriptionLength, 'Açıklama uzunluğu'),
  allowedPhotoTypes: z
    .array(z.enum(SUPPORTED_PHOTO_TYPES, { error: 'Desteklenmeyen fotoğraf türü' }))
    .min(1, 'En az bir fotoğraf türü seçin')
    .refine((a) => new Set(a).size === a.length, 'Aynı tür iki kez seçilemez'),
  version: z.string().max(40),
});
export type ListingLimitsUpdate = z.infer<typeof listingLimitsUpdateSchema>;

/** GET /admin/settings */
export interface AdminSettings {
  limits: ListingLimits;
  /** Eşzamanlılık için sürüm (son değişikliğin anı; hiç değişmediyse "ilk") */
  version: string;
  /** Son değişiklik: an ve yapan (işlem anındaki adıyla) */
  updated: { at: string; by: string } | null;
}

/** İşlem geçmişinde ayar adı */
export const SETTING_LABELS: Record<keyof ListingLimits, string> = {
  maxPhotos: 'Fotoğraf sayısı',
  maxPhotoSizeMb: 'Fotoğraf boyutu (MB)',
  allowedPhotoTypes: 'Fotoğraf türleri',
  maxDescriptionLength: 'Açıklama uzunluğu',
};
