import { Injectable } from '@nestjs/common';
import type { StaffInbox } from '@sepotto/shared';
import type { AuthUser } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Yetkilinin bildirim zili (karar #78). "Bekleyen" iş bitince, "yeni" zil açılınca azalır.
 * Onay bekleyen ilanın gönderilme anı `updatedAt`tır: onay bekleyen ilan düzenlenemez, stok değişikliği `updatedAt`a dokunmaz
 * (karar #69); yönetim özetindeki "en eski bekleyen" de aynı alandan hesaplanır, sayılar birbirini tutar.
 */
@Injectable()
export class StaffInboxService {
  constructor(private readonly prisma: PrismaService) {}

  async get(viewer: AuthUser): Promise<StaffInbox> {
    // Sayım anı sorgulardan ÖNCE alınır: sayım sürerken gelen iş bir sonraki yoklamada "yeni" görünür.
    // Bilinen sınır: gönderim işlemi `updatedAt`ı yazıp sayımdan SONRA kesinleşirse (milisaniyelik pencere) o ilan "yeni" sayılmadan
    // görülmüş olabilir; bekleyen sayısında (yan menü, Genel bakış) yine görünür, iş kaybolmaz.
    const asOf = new Date();
    const me = await this.prisma.user.findUnique({ where: { id: viewer.id }, select: { staffInboxSeenAt: true } });
    const seenAt = me?.staffInboxSeenAt ?? null;
    const after = seenAt ? { gt: seenAt } : undefined;
    const isAdmin = viewer.role === 'ADMIN';

    const [pending, newListings, oldest, open, newRequests] = await Promise.all([
      this.prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }),
      this.prisma.listing.count({ where: { status: 'PENDING_REVIEW', ...(after && { updatedAt: after }) } }),
      this.prisma.listing.findFirst({
        where: { status: 'PENDING_REVIEW' },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        select: { updatedAt: true },
      }),
      isAdmin ? this.prisma.user.count({ where: { accountRequests: { some: { status: 'OPEN' } } } }) : 0,
      isAdmin
        ? this.prisma.user.count({ where: { accountRequests: { some: { status: 'OPEN', ...(after && { createdAt: after }) } } } })
        : 0,
    ]);

    return {
      asOf: asOf.toISOString(),
      seenAt: seenAt?.toISOString() ?? null,
      listings: { pending, new: newListings, oldestPendingAt: oldest?.updatedAt.toISOString() ?? null },
      requests: isAdmin ? { open, new: newRequests } : null,
    };
  }

  /**
   * Zil açıldı: `asOf` anına kadar gelen işler görülmüş sayılır. Zaman yalnız İLERİ gider (eski sekmeden gelen geç istek
   * görülmüş işi yeniden "yeni" yapmaz) ve sunucu saatini geçemez (istemci geleceği gönderip yeni işleri gizleyemez).
   * Ham SQL: Prisma `update` hesabın `updatedAt`ını da yazar; zili açmak hesapta değişiklik değildir ("Son güncelleme" oynamasın).
   * Sütun saat dilimsiz (UTC) tutulur: değer UTC'ye çevrilerek yazılır, oturumun saat dilimi sonucu değiştirmez.
   */
  async markSeen(viewer: AuthUser, asOf: string): Promise<void> {
    const at = new Date(Math.min(new Date(asOf).getTime(), Date.now())).toISOString();
    await this.prisma.$executeRaw`
      UPDATE "User" SET "staffInboxSeenAt" = (${at}::timestamptz AT TIME ZONE 'UTC')
      WHERE "id" = ${viewer.id}::uuid
        AND ("staffInboxSeenAt" IS NULL OR "staffInboxSeenAt" < (${at}::timestamptz AT TIME ZONE 'UTC'))`;
  }
}
