import { Injectable } from '@nestjs/common';
import {
  LISTING_LIMIT_DEFAULTS,
  SETTING_BOUNDS,
  SUPPORTED_PHOTO_TYPES,
  type AdminSettings,
  type ListingLimits,
  type ListingLimitsUpdate,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';

export { SUPPORTED_PHOTO_TYPES };

/**
 * Yüklemede belleğe alınacak dosyanın mutlak üst sınırı (MB). Asıl sınır ayardaki `maxPhotoSizeMb`;
 * ayar bundan büyük olamaz (aralık `SETTING_BOUNDS`), sunucu belleğini korumak için bu sınır yüklemede de geçerlidir.
 */
export const PHOTO_SIZE_HARD_LIMIT_MB = SETTING_BOUNDS.maxPhotoSizeMb.max;

/**
 * Fotoğraf yükleme isteğinin sınırları (karar #120): dosya sayısı ve boyutu gibi metin alanlarının sayısı ve boyutu da sınırlıdır, yoksa
 * çok parçalı tek istek belleği doldurup sunucuyu düşürebilir. En çok alanı değerlendirme düzenlemesi gönderir (5).
 */
export const uploadLimits = (files: number) => ({
  fileSize: PHOTO_SIZE_HARD_LIMIT_MB * 1024 * 1024,
  files,
  fields: 10,
  fieldSize: 64 * 1024,
  parts: files + 10,
});

const KEYS = Object.keys(LISTING_LIMIT_DEFAULTS) as (keyof ListingLimits)[];
/** İşlem geçmişinde ayar değişikliğinin hedefi */
export const SETTINGS_AUDIT = { action: 'setting.update', targetType: 'setting', targetId: 'listing-limits' } as const;
const INITIAL_VERSION = 'ilk';

/**
 * Sistem ayarları (`SystemSetting` tablosu). Sınırlar koda gömülmez, buradan okunur; yönetici Yönetim › Ayarlar'dan değiştirir
 * (karar #94). Bozuk veya aralık dışı değer gelirse güvenli varsayılan kullanılır.
 */
@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async listingLimits(): Promise<ListingLimits> {
    return limitsFrom(await this.rows(this.prisma));
  }

  /** GET /admin/settings: sınırlar, sürüm ve son değişiklik */
  async admin(): Promise<AdminSettings> {
    const rows = await this.rows(this.prisma);
    const last = await this.prisma.auditLog.findFirst({
      where: { action: SETTINGS_AUDIT.action, targetType: SETTINGS_AUDIT.targetType },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { createdAt: true, metadata: true },
    });
    const by = ((last?.metadata ?? {}) as { actor?: { name?: string } }).actor?.name;
    return {
      limits: limitsFrom(rows),
      version: versionOf(rows),
      updated: last ? { at: last.createdAt.toISOString(), by: by ?? 'Bir yönetici' } : null,
    };
  }

  /**
   * PUT /admin/settings. Ayar yazımları tek kilit altında sıralanır (`pg_advisory_xact_lock`): ekranın okuduğu sürüm hâlâ geçerliyse
   * değişen anahtarlar yazılır ve tek işlem geçmişi kaydına eski → yeni değerleriyle düşer; arada başka bir yönetici kaydettiyse 409
   * `SETTINGS_CHANGED` (öbürünün kaydı ezilmez). Değişiklik yoksa hiçbir şey yazılmaz.
   */
  async update(actor: AuthUser, input: ListingLimitsUpdate): Promise<AdminSettings> {
    const next: ListingLimits = {
      maxPhotos: input.maxPhotos,
      maxPhotoSizeMb: input.maxPhotoSizeMb,
      maxDescriptionLength: input.maxDescriptionLength,
      // Sıra kayda girmesin: her zaman desteklenen türlerin sırasıyla
      allowedPhotoTypes: SUPPORTED_PHOTO_TYPES.filter((t) => input.allowedPhotoTypes.includes(t)),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('system-settings'))`;
      const rows = await this.rows(tx);
      if (versionOf(rows) !== input.version) {
        throw new ApiException(409, 'SETTINGS_CHANGED', 'Ayarlar bu arada başka bir yönetici tarafından değiştirildi');
      }
      const current = limitsFrom(rows);
      const changes = KEYS.filter((k) => JSON.stringify(current[k]) !== JSON.stringify(next[k])).map((key) => ({
        key,
        from: current[key],
        to: next[key],
      }));
      if (changes.length === 0) return;
      for (const { key, to } of changes) {
        const value = to as Prisma.InputJsonValue;
        await tx.systemSetting.upsert({
          where: { key },
          create: { key, value, updatedById: actor.id },
          update: { value, updatedById: actor.id },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          action: SETTINGS_AUDIT.action,
          targetType: SETTINGS_AUDIT.targetType,
          targetId: SETTINGS_AUDIT.targetId,
          reason: null,
          metadata: {
            changes,
            actor: { name: `${actor.firstName} ${actor.lastName}`, email: actor.email },
          } as unknown as Prisma.InputJsonObject,
        },
      });
    });
    return this.admin();
  }

  private rows(db: Pick<Prisma.TransactionClient, 'systemSetting'>) {
    return db.systemSetting.findMany({ where: { key: { in: KEYS } }, select: { key: true, value: true, updatedAt: true } });
  }
}

type Row = { key: string; value: Prisma.JsonValue; updatedAt: Date };

function limitsFrom(rows: Row[]): ListingLimits {
  const v = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  const types = Array.isArray(v.allowedPhotoTypes)
    ? SUPPORTED_PHOTO_TYPES.filter((t) => (v.allowedPhotoTypes as unknown[]).includes(t))
    : [];
  const b = SETTING_BOUNDS;
  const d = LISTING_LIMIT_DEFAULTS;
  return {
    maxPhotos: intIn(v.maxPhotos, b.maxPhotos.min, b.maxPhotos.max, d.maxPhotos),
    maxPhotoSizeMb: intIn(v.maxPhotoSizeMb, b.maxPhotoSizeMb.min, b.maxPhotoSizeMb.max, d.maxPhotoSizeMb),
    allowedPhotoTypes: types.length > 0 ? types : d.allowedPhotoTypes,
    maxDescriptionLength: intIn(v.maxDescriptionLength, b.maxDescriptionLength.min, b.maxDescriptionLength.max, d.maxDescriptionLength),
  };
}

/** Sürüm: ayar satırlarının en son değiştiği an (milisaniye). Hiç satır yoksa "ilk". */
function versionOf(rows: Row[]): string {
  const last = rows.reduce((m, r) => Math.max(m, r.updatedAt.getTime()), 0);
  return last === 0 ? INITIAL_VERSION : String(last);
}

function intIn(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}
