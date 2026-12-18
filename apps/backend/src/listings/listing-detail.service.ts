import { Injectable } from '@nestjs/common';
import {
  SELLER_SHELF_LIMIT,
  effectiveMaxInstallments,
  SIMILAR_LISTINGS_LIMIT,
  type AttributeValue,
  type Currency,
  type ListingDetail,
  type ListingSeller,
  type RatingSummary,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { LISTED_WHERE, PUBLIC_LISTING_WHERE } from './listing-visibility.js';
import { PHOTO_ORDER, toPhotoView } from './listings.service.js';
import { SEARCH_ITEM_SELECT, toSearchItem } from './search.service.js';
import { PUBLIC_QUESTION_WHERE } from '../questions/question-visibility.js';
import { ratingSummary, withCardRatings } from '../reviews/review-view.js';

/**
 * Satıcı özeti için gereken en az bilgi (karar #12, #81): e-posta, kimlik, rol, durum okunmaz. Satıcı sayfası da bunu kullanır.
 */
export const SELLER_SELECT = {
  firstName: true,
  lastName: true,
  phone: true,
  showPhone: true,
  createdAt: true,
  sellerHandle: true,
  emailVerifiedAt: true, // yalnız "doğrulandı mı" olarak gönderilir, tarih çıkmaz
} satisfies Prisma.UserSelect;
type SellerRow = Prisma.UserGetPayload<{ select: typeof SELLER_SELECT }>;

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
  shippingPayer: true,
  shippingFee: true,
  hasInvoice: true,
  warranty: true,
  attributes: true,
  publishedAt: true,
  category: {
    select: {
      id: true,
      name: true,
      maxInstallments: true,
      parent: { select: { id: true, name: true, maxInstallments: true } },
      // Yalnız aktif alanlar: pasife alınan alan yanlış tanımlanmıştır, yerine yenisi açılır (karar #33)
      fields: {
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        select: { key: true, label: true },
      },
    },
  },
  photos: { orderBy: PHOTO_ORDER, select: { id: true, width: true, height: true, isCover: true } },
  owner: { select: SELLER_SELECT },
} satisfies Prisma.ListingSelect;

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
    return this.build(row, viewer, false);
  }

  /**
   * Karar #93 · yönetimde "Sitede nasıl görünecek": ilanın herkese açık sayfasının verisi, durumu ne olursa olsun (onay bekleyen de).
   * Yalnız yetkiliye (denetleyicide). Benzer ilanlar ve satıcının diğer ilanları boş; görüntüleyen üye sayılır (sahibi telefonu
   * göstermeyi seçtiyse görünür, sitede üyelerin gördüğü gibi).
   */
  async preview(id: string): Promise<ListingDetail> {
    // Yönetimin görmediği taslak ve silinmiş ilan önizlenmez (yokmuş gibi 404)
    const row = await this.prisma.listing.findFirst({ where: { id, status: { notIn: ['DRAFT', 'DELETED'] } }, select: DETAIL_SELECT });
    if (!row) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
    return this.build(row, undefined, true);
  }

  private async build(
    row: Prisma.ListingGetPayload<{ select: typeof DETAIL_SELECT }>,
    viewer: AuthUser | undefined,
    preview: boolean,
  ): Promise<ListingDetail> {
    // Benzer ilanlar (aynı alt kategori), satıcının diğer ilanları ve listelenen ilan sayısı (karar #81) birlikte okunur.
    // Benzerlerde satıcının kendi ilanları da çıkabilir: iki raf ayrı soruyu yanıtlar ("buna benzer" / "bu satıcıdan").
    const newest = [{ publishedAt: 'desc' }, { id: 'desc' }] satisfies Prisma.ListingOrderByWithRelationInput[];
    const [similar, sellerListings, listingCount, questionCount, rating, sellerRating] = await Promise.all([
      row.category && !preview
        ? this.prisma.listing.findMany({
            where: { AND: [LISTED_WHERE, { categoryId: row.category.id }, { id: { not: row.id } }] },
            select: SEARCH_ITEM_SELECT,
            orderBy: newest,
            take: SIMILAR_LISTINGS_LIMIT,
          })
        : [],
      preview
        ? []
        : this.prisma.listing.findMany({
            where: { AND: [LISTED_WHERE, { ownerId: row.ownerId }, { id: { not: row.id } }] },
            select: SEARCH_ITEM_SELECT,
            orderBy: newest,
            take: SELLER_SHELF_LIMIT,
          }),
      this.prisma.listing.count({ where: { AND: [LISTED_WHERE, { ownerId: row.ownerId }] } }),
      // Bölüm çubuğundaki "Soru ve cevap (N)": herkese açık (cevaplanmış) sorular (karar #82)
      this.prisma.listingQuestion.count({ where: { listingId: row.id, ...PUBLIC_QUESTION_WHERE } }),
      // Karar #87: ürünün (bu ilanın) ve satıcının bütün ürünlerinin puanı
      ratingSummary(this.prisma, { listingId: row.id }),
      ratingSummary(this.prisma, { sellerId: row.ownerId }),
    ]);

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
      shippingPayer: row.shippingPayer,
      shippingFee: row.shippingFee === null ? null : row.shippingFee.toNumber(),
      hasInvoice: row.hasInvoice,
      warranty: row.warranty,
      maxInstallments: effectiveMaxInstallments(row.category?.maxInstallments, row.category?.parent?.maxInstallments),
      category: row.category && {
        id: row.category.id,
        name: row.category.name,
        parent: row.category.parent && { id: row.category.parent.id, name: row.category.parent.name },
      },
      attributes: labelAttributes(row.attributes, row.category?.fields ?? []),
      photos: row.photos.map(toPhotoView),
      // PUBLIC_LISTING_WHERE yayın tarihi olmayanı zaten dışarıda bırakır; önizlemede henüz yayımlanmamışsa "şimdi"
      publishedAt: (row.publishedAt ?? new Date()).toISOString(),
      seller: toSeller(row.owner, !!viewer || preview, listingCount, sellerRating),
      isOwn: row.ownerId === viewer?.id,
      similar: await withCardRatings(this.prisma, similar.map((s) => toSearchItem(s, viewer))),
      sellerListings: await withCardRatings(this.prisma, sellerListings.map((s) => toSearchItem(s, viewer))),
      questionCount,
      rating,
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
export function toSeller(o: SellerRow, member: boolean, listingCount: number, rating: RatingSummary | null): ListingSeller {
  const first = o.firstName.trim();
  const lastInitial = o.lastName.trim().charAt(0).toLocaleUpperCase('tr');
  const phone = o.showPhone && o.phone?.trim() ? o.phone.trim() : null;
  return {
    handle: o.sellerHandle,
    listingCount,
    emailVerified: o.emailVerifiedAt !== null,
    displayName: lastInitial ? `${first} ${lastInitial}.` : first,
    initials: `${first.charAt(0)}${lastInitial}`.toLocaleUpperCase('tr'),
    memberSince: o.createdAt.toISOString(),
    rating,
    phone: member ? phone : null,
    phoneForMembers: !member && phone !== null,
  };
}
