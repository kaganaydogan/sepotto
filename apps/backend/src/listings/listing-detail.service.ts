import { Injectable } from '@nestjs/common';
import {
  SIMILAR_LISTINGS_LIMIT,
  type AttributeValue,
  type Currency,
  type ListingDetail,
  type ListingSeller,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { LISTED_WHERE, PUBLIC_LISTING_WHERE } from './listing-visibility.js';
import { PHOTO_ORDER, toPhotoView } from './listings.service.js';
import { SEARCH_ITEM_SELECT, toSearchItem } from './search.service.js';

const DETAIL_SELECT = {
  id: true,
  number: true,
  ownerId: true, // yalnız "kendi ilanı" için okunur, yanıta konmaz
  title: true,
  description: true,
  price: true,
  currency: true,
  condition: true,
  brand: true,
  city: true,
  stock: true,
  attributes: true,
  publishedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      parent: { select: { id: true, name: true } },
      // Yalnız aktif alanlar: pasife alınan alan yanlış tanımlanmıştır, yerine yenisi açılır (karar #33)
      fields: {
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { key: true, label: true },
      },
    },
  },
  photos: { orderBy: PHOTO_ORDER, select: { id: true, width: true, height: true, isCover: true } },
  // Satıcı özeti için gereken en az bilgi (karar #12); e-posta, rol, durum okunmaz
  owner: { select: { firstName: true, lastName: true, phone: true, showPhone: true, createdAt: true } },
} satisfies Prisma.ListingSelect;

type DetailRow = Prisma.ListingGetPayload<{ select: typeof DETAIL_SELECT }>;

/**
 * İlan Detay (karar #53). Görünürlük `PUBLIC_LISTING_WHERE`: Yayında, sahibi aktif, kategorisi açık ilan
 * açılır (karar #69). Stoğu biten ilan da açılır ("Tükendi"); listelerde ise çıkmaz (`LISTED_WHERE`). Taslak, onay
 * bekleyen, reddedilen, pasif, tamamlanan, kaldırılan, silinen ilan, askıdaki kullanıcının ve kapalı kategorideki ilan,
 * hiç olmayan ilanla **aynı** 404'ü döner (ilanın varlığı ele verilmez); sahibi ve yetkililer için de kural aynıdır
 * (kendi ilanını İlanlarım'da, yetkili yönetim ekranında görür).
 */
@Injectable()
export class ListingDetailService {
  constructor(private readonly prisma: PrismaService) {}

  async get(viewer: AuthUser | undefined, number: number): Promise<ListingDetail> {
    // `number` tekil indeksli: tek satır okunur
    const row = await this.prisma.listing.findFirst({
      where: { AND: [{ number }, PUBLIC_LISTING_WHERE] },
      select: DETAIL_SELECT,
    });
    if (!row) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');

    const similar = row.category
      ? await this.prisma.listing.findMany({
          where: { AND: [LISTED_WHERE, { categoryId: row.category.id }, { id: { not: row.id } }] },
          select: SEARCH_ITEM_SELECT,
          orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
          take: SIMILAR_LISTINGS_LIMIT,
        })
      : [];

    return {
      id: row.id,
      number: row.number,
      title: row.title,
      description: row.description,
      price: row.price === null ? null : row.price.toNumber(),
      currency: row.currency as Currency,
      condition: row.condition,
      brand: row.brand,
      city: row.city,
      stock: row.stock,
      category: row.category && {
        id: row.category.id,
        name: row.category.name,
        parent: row.category.parent && { id: row.category.parent.id, name: row.category.parent.name },
      },
      attributes: labelAttributes(row.attributes, row.category?.fields ?? []),
      photos: row.photos.map(toPhotoView),
      // PUBLIC_LISTING_WHERE yayın tarihi olmayanı zaten dışarıda bırakır
      publishedAt: (row.publishedAt as Date).toISOString(),
      seller: toSeller(row.owner, !!viewer),
      isOwn: row.ownerId === viewer?.id,
      similar: similar.map((s) => toSearchItem(s, viewer)),
    };
  }
}

/** Dolu özel alanlar, kategorideki sırayla. Kategoride tanımı olmayan (eski/pasif) anahtarlar gösterilmez. */
function labelAttributes(raw: Prisma.JsonValue, fields: { key: string; label: string }[]): ListingDetail['attributes'] {
  const values = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const isValue = (v: unknown): v is AttributeValue =>
    typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.trim() !== '');
  return fields.flatMap((f) => {
    const value = values[f.key];
    return isValue(value) ? [{ key: f.key, label: f.label, value }] : [];
  });
}

/**
 * "Ayşe Kaya" → "Ayşe K." (karar #12). Telefon yalnız sahibi "göster" dediyse VE görüntüleyen giriş yapmışsa gönderilir:
 * herkese açık sayfadan numara toplanamasın (karar #63). Misafire yalnız "numara var" bilgisi gider.
 */
export function toSeller(o: DetailRow['owner'], member: boolean): ListingSeller {
  const first = o.firstName.trim();
  const lastInitial = o.lastName.trim().charAt(0).toLocaleUpperCase('tr');
  const phone = o.showPhone && o.phone?.trim() ? o.phone.trim() : null;
  return {
    displayName: lastInitial ? `${first} ${lastInitial}.` : first,
    initials: `${first.charAt(0)}${lastInitial}`.toLocaleUpperCase('tr'),
    memberSince: o.createdAt.toISOString(),
    phone: member ? phone : null,
    phoneForMembers: !member && phone !== null,
  };
}
