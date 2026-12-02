import { Injectable } from '@nestjs/common';
import {
  FAVORITES_LIMIT,
  type Currency,
  type FavoriteItem,
  type FavoriteListResponse,
  type FavoriteNumbersResponse,
  type RemoveFavoritesInput,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import {
  PUBLIC_LISTING_WHERE,
  PUBLIC_VISIBILITY_SELECT,
  isCategoryOpen,
  isPubliclyVisible,
} from '../listings/listing-visibility.js';
import { PHOTO_ORDER, photoUrl } from '../listings/listings.service.js';

const FAVORITE_SELECT = {
  createdAt: true,
  priceAtAdd: true,
  titleAtAdd: true,
  listing: {
    select: {
      ...PUBLIC_VISIBILITY_SELECT,
      number: true,
      title: true,
      price: true,
      currency: true,
      condition: true,
      city: true,
      brand: true,
      stock: true,
      categoryId: true,
      // Görünürlük için gereken alanlara ek olarak ad: Favorilerim'deki kategori süzgeci
      category: { select: { ...PUBLIC_VISIBILITY_SELECT.category.select, name: true } },
      photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } },
    },
  },
} satisfies Prisma.FavoriteSelect;

type FavoriteRow = Prisma.FavoriteGetPayload<{ select: typeof FAVORITE_SELECT }>;

/**
 * Favorilerim (karar #79). Her işlem yalnız oturumdaki kullanıcının kendi favorileri üzerindedir (kimlik
 * oturumdan gelir, istekten alınmaz). Kurallar:
 * - Yalnız herkese açık ilan (`PUBLIC_LISTING_WHERE`) eklenir; stoğu biten de eklenebilir (geri gelince görmek isteyebilir).
 *   Açık olmayan ilan, hiç olmayan ilanla aynı 404'ü alır (varlığı ele verilmez, İlan Detay ile aynı).
 * - Kendi ilanı eklenemez (403). En çok `FAVORITES_LIMIT` favori (409).
 * - Ekleme ve çıkarma tekrarlansa da sonuç aynıdır: art arda tıklamada tek kayıt kalır, eklenme anı ve fiyatı değişmez.
 * - Çıkarma her zaman serbesttir (ilan yayından kalkmış olsa da).
 */
@Injectable()
export class FavoritesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(user: AuthUser): Promise<FavoriteListResponse> {
    const rows = await this.prisma.favorite.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: 'desc' }, { listingId: 'desc' }],
      take: FAVORITES_LIMIT,
      select: FAVORITE_SELECT,
    });
    return { items: rows.map(toItem), limit: FAVORITES_LIMIT };
  }

  async numbers(user: AuthUser): Promise<FavoriteNumbersResponse> {
    const rows = await this.prisma.favorite.findMany({
      where: { userId: user.id },
      take: FAVORITES_LIMIT,
      select: { listing: { select: { number: true } } },
    });
    return { numbers: rows.map((r) => r.listing.number) };
  }

  async add(user: AuthUser, number: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Kullanıcının satırı kilitlenir: aynı kullanıcının aynı anda gelen eklemeleri sırayla işlenir, sayım ile ekleme
      // arasında başka ekleme giremez (üst sınır aşılamaz, aynı ilan iki kez eklenmeye çalışılmaz).
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;

      const listing = await tx.listing.findFirst({
        where: { AND: [{ number }, PUBLIC_LISTING_WHERE] },
        select: { id: true, ownerId: true, title: true, price: true, currency: true },
      });
      if (!listing) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
      if (listing.ownerId === user.id) {
        throw new ApiException(403, 'OWN_LISTING', 'Kendi ilanınızı favorilere ekleyemezsiniz');
      }

      const key = { userId_listingId: { userId: user.id, listingId: listing.id } };
      if (await tx.favorite.findUnique({ where: key, select: { userId: true } })) return;

      if ((await tx.favorite.count({ where: { userId: user.id } })) >= FAVORITES_LIMIT) {
        throw new ApiException(
          409,
          'FAVORITES_LIMIT',
          `En çok ${FAVORITES_LIMIT} ilanı favorilere ekleyebilirsiniz. Yer açmak için Favorilerim'den birkaç ilanı çıkarın.`,
        );
      }
      await tx.favorite.create({
        // Eklenme fiyatı yalnız TL ise yazılır (fiyat değişimi tek para biriminde karşılaştırılır; karar #69 öncesinin dolar/euro
        // ilanı düzenlenince TL'ye geçer, eski tutar TL sanılırdı)
        data: {
          userId: user.id,
          listingId: listing.id,
          priceAtAdd: listing.currency === 'TRY' ? listing.price : null,
          titleAtAdd: listing.title,
        },
      });
    });
  }

  async remove(user: AuthUser, number: number): Promise<void> {
    await this.prisma.favorite.deleteMany({ where: { userId: user.id, listing: { number } } });
  }

  /**
   * Favorilerim'in bekletilmiş çıkarması (`removeFavoritesSchema`). İşlem başlatıldığı hesaba bağlıdır: o arada aynı tarayıcıda
   * başka hesaba geçildiyse (çerez artık başka kullanıcının) hiçbir şey silinmez. Favoride olmayan numara sessizce geçilir.
   */
  async removeMany(user: AuthUser, { numbers, userId }: RemoveFavoritesInput): Promise<void> {
    if (userId !== user.id) {
      throw new ApiException(409, 'SESSION_CHANGED', 'Bu sekmede açık olan hesap değişti; çıkarma yapılmadı. Sayfayı yenileyin.');
    }
    await this.prisma.favorite.deleteMany({ where: { userId: user.id, listing: { number: { in: numbers } } } });
  }
}

function toItem(row: FavoriteRow): FavoriteItem {
  const l = row.listing;
  const addedAt = row.createdAt.toISOString();
  if (!isPubliclyVisible(l)) {
    // İlanın bugünkü hâli (yayında olmayan yeni başlık, fotoğraf, fiyat) gönderilmez
    return {
      available: false,
      number: l.number,
      title: row.titleAtAdd,
      categoryId: isCategoryOpen(l.category) ? l.categoryId : null,
      addedAt,
    };
  }
  const cover = l.photos[0];
  return {
    available: true,
    number: l.number,
    title: l.title,
    price: l.price === null ? null : l.price.toNumber(),
    currency: l.currency as Currency,
    // Bugünkü fiyat TL değilse karşılaştırılacak bir şey yok (eklenme fiyatı hep TL'dir)
    priceAtAdd: row.priceAtAdd === null || l.currency !== 'TRY' ? null : row.priceAtAdd.toNumber(),
    condition: l.condition,
    city: l.city,
    brand: l.brand,
    stock: l.stock,
    coverThumbUrl: cover ? photoUrl(cover.id, 'sm') : null,
    categoryId: l.categoryId,
    categoryName: l.category?.name ?? null,
    addedAt,
  };
}
