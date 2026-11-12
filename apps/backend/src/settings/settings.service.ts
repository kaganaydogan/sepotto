import { Injectable } from '@nestjs/common';
import { LISTING_DESCRIPTION_HARD_MAX, type ListingLimits } from '@sepotto/shared';
import { PrismaService } from '../prisma/prisma.service.js';

/** Sunucunun işleyebildiği fotoğraf türleri. Ayar bunların dışında bir tür içerse bile o tür kabul edilmez. */
export const SUPPORTED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/**
 * Yüklemede belleğe alınacak dosyanın mutlak üst sınırı (MB). Asıl sınır ayardaki `maxPhotoSizeMb`;
 * ayar bundan büyük girilse bile sunucu belleğini korumak için bu sınır geçerlidir.
 */
export const PHOTO_SIZE_HARD_LIMIT_MB = 20;

/** Ayar tablosunda kayıt yoksa (ör. seed çalıştırılmamış) kullanılan değerler — karar #14 ile aynı. */
const DEFAULTS: ListingLimits = {
  maxPhotos: 8,
  maxPhotoSizeMb: 5,
  allowedPhotoTypes: [...SUPPORTED_PHOTO_TYPES],
  maxDescriptionLength: 3000,
};

/**
 * Sistem ayarları (`SystemSetting` tablosu). Sınırlar koda gömülmez, buradan okunur;
 * yönetici ekrandan değiştirir. Bozuk veya aralık dışı değer gelirse güvenli varsayılan kullanılır.
 */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async listingLimits(): Promise<ListingLimits> {
    const rows = await this.prisma.systemSetting.findMany({
      where: { key: { in: Object.keys(DEFAULTS) } },
      select: { key: true, value: true },
    });
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;

    const types = Array.isArray(v.allowedPhotoTypes)
      ? SUPPORTED_PHOTO_TYPES.filter((t) => (v.allowedPhotoTypes as unknown[]).includes(t))
      : [];

    return {
      maxPhotos: intIn(v.maxPhotos, 1, 30, DEFAULTS.maxPhotos),
      maxPhotoSizeMb: intIn(v.maxPhotoSizeMb, 1, PHOTO_SIZE_HARD_LIMIT_MB, DEFAULTS.maxPhotoSizeMb),
      allowedPhotoTypes: types.length > 0 ? types : DEFAULTS.allowedPhotoTypes,
      maxDescriptionLength: intIn(v.maxDescriptionLength, 100, LISTING_DESCRIPTION_HARD_MAX, DEFAULTS.maxDescriptionLength),
    };
  }
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}
