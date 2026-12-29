import { Injectable } from '@nestjs/common';
import {
  CART_LIMIT,
  cartInstallments,
  effectiveMaxInstallments,
  packageShipping,
  type CartChangeResponse,
  type CartCountResponse,
  type CartLine,
  type CartResponse,
  type GuestCartItem,
  type UnavailableCartLine,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { LISTED_WHERE, PUBLIC_LISTING_WHERE, PUBLIC_VISIBILITY_SELECT, isCategoryOpen, isPubliclyVisible } from '../listings/listing-visibility.js';
import { PHOTO_ORDER, photoUrl } from '../listings/listings.service.js';
import { FavoritesService } from '../favorites/favorites.service.js';
import { cartContentKey } from './cart-key.js';

const CART_SELECT = {
  quantity: true,
  priceAtAdd: true,
  titleAtAdd: true,
  createdAt: true,
  listing: {
    select: {
      ...PUBLIC_VISIBILITY_SELECT,
      // Görünürlük + taksit sınırı (karar #84: ödeme sayfasının seçenekleri sepetteki en dar kural)
      category: { select: { isActive: true, maxInstallments: true, parent: { select: { isActive: true, maxInstallments: true } } } },
      owner: { select: { status: true, id: true, firstName: true, lastName: true, sellerHandle: true } },
      number: true,
      title: true,
      price: true,
      currency: true,
      condition: true,
      city: true,
      stock: true,
      shippingPayer: true,
      shippingFee: true,
      categoryId: true,
      photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } },
    },
  },
} satisfies Prisma.CartItemSelect;

type CartRow = Prisma.CartItemGetPayload<{ select: typeof CART_SELECT }>;

/** Tutarlar kuruş olarak toplanır (ondalık toplama hatası olmasın), yanıtta TL'ye çevrilir */
const kurus = (d: Prisma.Decimal | null) => (d === null ? 0 : Math.round(d.toNumber() * 100));
const tl = (k: number) => k / 100;

/** Satın alınabilir mi: herkese açık, stokta, fiyatı TL ve belli (karar #69 liste kuralı + stok) */
const purchasable = (l: CartRow['listing']) => isPubliclyVisible(l) && l.currency === 'TRY' && l.price !== null && l.stock > 0;

/**
 * Sepet (karar #83). Her işlem oturumdaki kullanıcının kendi sepeti üzerindedir; kimlik oturumdan gelir. Fiyat, kargo ve
 * toplam her zaman burada, ilanın bugünkü hâlinden hesaplanır; istekte tutar yoktur. Yazan işlemler kullanıcının satırını kilitler
 * (`FOR UPDATE`): aynı anda gelen iki ekleme sırayla işlenir, üst sınır ve stok aşılamaz, tek satır kalır.
 */
@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly favorites: FavoritesService,
  ) {}

  async get(user: AuthUser): Promise<CartResponse> {
    const rows = await this.prisma.cartItem.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: 'asc' }, { listingId: 'asc' }],
      take: CART_LIMIT,
      select: CART_SELECT,
    });
    return this.build(rows, rows.filter((r) => !purchasable(r.listing)).map(toUnavailable));
  }

  /**
   * Misafir sepeti (oturumsuz): tarayıcıdaki numara + adet, üye sepetiyle aynı hesap. Herkese açık OLMAYAN ilan (taslak, kapanan,
   * hiç olmayan numara) için ilandan hiçbir şey okunmaz: tek tip "satın alınamıyor" satırı, başlık misafirin kendi kaydettiği.
   * Böylece numara taranarak taslağın varlığı, başlığı ya da kategorisi öğrenilemez. Eklenme fiyatı tutulmaz (uyarı yok).
   */
  async preview(items: GuestCartItem[]): Promise<CartResponse> {
    const listings = items.length
      ? await this.prisma.listing.findMany({ where: { number: { in: items.map((i) => i.number) } }, select: CART_SELECT.listing.select })
      : [];
    const byNumber = new Map(listings.map((l) => [l.number, l]));
    const rows: CartRow[] = [];
    const unavailable: UnavailableCartLine[] = [];
    for (const i of items) {
      const l = byNumber.get(i.number);
      if (l && isPubliclyVisible(l)) {
        const row: CartRow = { quantity: i.quantity, priceAtAdd: null, titleAtAdd: l.title, createdAt: new Date(0), listing: l };
        rows.push(row);
        if (!purchasable(l)) unavailable.push(toUnavailable(row));
      } else {
        unavailable.push({ number: i.number, title: i.title || `İlan no ${i.number}`, coverThumbUrl: null, reason: 'NOT_AVAILABLE', categoryId: null });
      }
    }
    return this.build(rows, unavailable);
  }

  /**
   * Girişte misafir sepetini hesaba aktarır. Her ürün tek tek ekleme kurallarından geçer (herkese açık, kendi ilanı değil, TL fiyatlı,
   * stokta); geçemeyen sessizce atlanır. Aynı ürün hesapta varsa büyük adet alınır (toplanmaz: iki cihazda eklenen ürün ikiye katlanmasın),
   * stokla sınırlı. Üst sınır dolunca kalanlar eklenmez. Kullanıcının satırı kilitlenir: aynı anda gelen eklemeyle karışmaz.
   */
  async merge(user: AuthUser, items: GuestCartItem[]): Promise<CartCountResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
      let rowCount = await tx.cartItem.count({ where: { userId: user.id } });
      for (const item of items) {
        const listing = await tx.listing.findFirst({
          where: { AND: [{ number: item.number }, PUBLIC_LISTING_WHERE] },
          select: { id: true, ownerId: true, title: true, price: true, currency: true, stock: true },
        });
        if (!listing || listing.ownerId === user.id || listing.currency !== 'TRY' || listing.price === null || listing.stock <= 0) continue;
        const key = { userId_listingId: { userId: user.id, listingId: listing.id } };
        const current = await tx.cartItem.findUnique({ where: key, select: { quantity: true } });
        const quantity = Math.min(Math.max(current?.quantity ?? 0, item.quantity), listing.stock);
        if (current) {
          if (quantity !== current.quantity) await tx.cartItem.update({ where: key, data: { quantity } });
        } else if (rowCount < CART_LIMIT) {
          await tx.cartItem.create({ data: { userId: user.id, listingId: listing.id, quantity, priceAtAdd: listing.price, titleAtAdd: listing.title } });
          rowCount++;
        }
      }
      return { count: await this.countIn(tx, user.id) };
    });
  }

  /** Satırlardan yanıt: satın alınabilenler, verilen satın alınamayanlar ve kuruşla toplanan tutarlar */
  private async build(rows: CartRow[], unavailable: UnavailableCartLine[]): Promise<CartResponse> {
    const ok = rows.filter((r) => purchasable(r.listing));

    // "Diğer ilanları (N)": satıcının listelenen ilanları, bu sepette olanlar hariç
    const sellerIds = [...new Set(ok.map((r) => r.listing.owner.id))];
    const listed = sellerIds.length
      ? await this.prisma.listing.groupBy({ by: ['ownerId'], where: { ...LISTED_WHERE, ownerId: { in: sellerIds } }, _count: { _all: true } })
      : [];
    const inCart = new Map<string, number>();
    ok.forEach((r) => inCart.set(r.listing.owner.id, (inCart.get(r.listing.owner.id) ?? 0) + 1));
    const others = new Map(listed.map((g) => [g.ownerId, Math.max(0, g._count._all - (inCart.get(g.ownerId) ?? 0))]));

    const lines = ok.map((r) => toLine(r, others.get(r.listing.owner.id) ?? 0));
    const feeOf = (l: CartRow['listing']) => (l.shippingPayer === 'BUYER' ? kurus(l.shippingFee) : 0);
    const items = ok.reduce((sum, r) => sum + kurus(r.listing.price) * Math.min(r.quantity, r.listing.stock), 0);
    // Satıcının ürünleri tek pakette gider: kargo satıcı başına bir kez, en yüksek ücret (karar #126)
    const fees = new Map<string, number[]>();
    for (const { listing: l } of ok) fees.set(l.owner.sellerHandle, [...(fees.get(l.owner.sellerHandle) ?? []), feeOf(l)]);
    const shipping = [...fees].map(([handle, list]) => [handle, packageShipping(list)] as const);
    const ship = shipping.reduce((sum, [, fee]) => sum + fee, 0);
    return {
      lines,
      unavailable,
      summary: {
        itemCount: lines.reduce((a, l) => a + l.quantity, 0),
        itemsTotal: tl(items),
        shippingTotal: tl(ship),
        shippingBySeller: Object.fromEntries(shipping.map(([handle, fee]) => [handle, tl(fee)])),
        total: tl(items + ship),
        sellerCount: sellerIds.length,
        contentKey: cartContentKey(
          ok.map((r) => ({
            listingNo: r.listing.number,
            quantity: Math.min(r.quantity, r.listing.stock),
            unitKurus: kurus(r.listing.price),
            shippingKurus: feeOf(r.listing),
          })),
        ),
        installments: cartInstallments(
          ok.map((r) => ({
            condition: r.listing.condition,
            maxInstallments: effectiveMaxInstallments(r.listing.category?.maxInstallments, r.listing.category?.parent?.maxInstallments),
          })),
          tl(items + ship),
        ),
      },
      limit: CART_LIMIT,
    };
  }

  async count(user: AuthUser): Promise<CartCountResponse> {
    return { count: await this.countIn(this.prisma, user.id) };
  }

  /** Sepettekine ekler (aynı ilan ikinci kez eklenince adet artar). Toplam adet stoğu aşamaz. */
  async add(user: AuthUser, number: number, quantity: number): Promise<CartChangeResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
      const listing = await this.buyable(tx, user, number);
      const key = { userId_listingId: { userId: user.id, listingId: listing.id } };
      const current = await tx.cartItem.findUnique({ where: key, select: { quantity: true } });
      const next = (current?.quantity ?? 0) + quantity;
      if (next > listing.stock) throw stockLimit(listing.stock, current?.quantity ?? 0);
      if (!current && (await tx.cartItem.count({ where: { userId: user.id } })) >= CART_LIMIT) {
        throw new ApiException(409, 'CART_LIMIT', `Sepete en çok ${CART_LIMIT} farklı ürün ekleyebilirsiniz.`);
      }
      if (current) {
        await tx.cartItem.update({ where: key, data: { quantity: next } });
      } else {
        await tx.cartItem.create({
          // Eklenme fiyatı yalnız "fiyatı değişti" uyarısı içindir; ilan TL olduğu için hep TL
          data: { userId: user.id, listingId: listing.id, quantity: next, priceAtAdd: listing.price, titleAtAdd: listing.title },
        });
      }
      return { quantity: next, count: await this.countIn(tx, user.id) };
    });
  }

  /** Adedi verilen sayı yapar (1 ile stok arası). Ürün sepette değilse 404. */
  async setQuantity(user: AuthUser, number: number, quantity: number): Promise<CartChangeResponse> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
      const item = await tx.cartItem.findFirst({ where: { userId: user.id, listing: { number } }, select: { listingId: true } });
      if (!item) throw new ApiException(404, 'CART_ITEM_NOT_FOUND', 'Bu ürün sepetinizde yok.');
      const listing = await this.buyable(tx, user, number);
      if (quantity > listing.stock) throw stockLimit(listing.stock);
      await tx.cartItem.update({ where: { userId_listingId: { userId: user.id, listingId: item.listingId } }, data: { quantity } });
      return { quantity, count: await this.countIn(tx, user.id) };
    });
  }

  async remove(user: AuthUser, number: number): Promise<void> {
    await this.prisma.cartItem.deleteMany({ where: { userId: user.id, listing: { number } } });
  }

  /** Satın alınamayanların hepsini çıkarır (tükenen, kapanan, TL dışı) */
  async removeUnavailable(user: AuthUser): Promise<void> {
    const rows = await this.prisma.cartItem.findMany({ where: { userId: user.id }, select: { listingId: true, listing: { select: CART_SELECT.listing.select } } });
    const ids = rows.filter((r) => !purchasable(r.listing)).map((r) => r.listingId);
    if (ids.length) await this.prisma.cartItem.deleteMany({ where: { userId: user.id, listingId: { in: ids } } });
  }

  /**
   * "Favorilere taşı": önce favoriye eklenir (kuralları Favoriler'in: herkese açık ilan, üst sınır), sonra sepetten çıkar. Favoriye
   * eklenemezse sepette kalır (kaybolmaz). Ürün sepette değilse 404.
   */
  async saveForLater(user: AuthUser, number: number): Promise<void> {
    const inCart = await this.prisma.cartItem.findFirst({ where: { userId: user.id, listing: { number } }, select: { listingId: true } });
    if (!inCart) throw new ApiException(404, 'CART_ITEM_NOT_FOUND', 'Bu ürün sepetinizde yok.');
    await this.favorites.add(user, number);
    await this.prisma.cartItem.deleteMany({ where: { userId: user.id, listingId: inCart.listingId } });
  }

  /** Sepete girebilecek ilan: herkese açık, kendisinin değil, TL fiyatlı ve stokta */
  private async buyable(tx: Prisma.TransactionClient, user: AuthUser, number: number) {
    const listing = await tx.listing.findFirst({
      where: { AND: [{ number }, PUBLIC_LISTING_WHERE] },
      select: { id: true, ownerId: true, title: true, price: true, currency: true, stock: true },
    });
    if (!listing) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
    if (listing.ownerId === user.id) throw new ApiException(403, 'OWN_LISTING', 'Kendi ilanınızı sepete ekleyemezsiniz.');
    if (listing.currency !== 'TRY' || listing.price === null) {
      throw new ApiException(409, 'LISTING_NOT_PURCHASABLE', 'Bu ilan şu an satın alınamıyor.');
    }
    if (listing.stock <= 0) throw new ApiException(409, 'LISTING_SOLD_OUT', 'Bu ürün tükendi.');
    return listing as typeof listing & { price: Prisma.Decimal };
  }

  /** Rozet: satın alınabilir ürünlerin adedi (stoktan fazla kayıtlı adet stokla sınırlanır) */
  private async countIn(db: Prisma.TransactionClient | PrismaService, userId: string): Promise<number> {
    const rows = await db.cartItem.findMany({ where: { userId, listing: LISTED_WHERE }, select: { quantity: true, listing: { select: { stock: true, price: true } } } });
    return rows.reduce((a, r) => a + (r.listing.price === null ? 0 : Math.min(r.quantity, r.listing.stock)), 0);
  }
}

function stockLimit(stock: number, have?: number) {
  const msg = have ? `Stokta ${stock} adet var; ${have} tanesi zaten sepetinizde.` : `Stokta ${stock} adet var.`;
  return new ApiException(409, 'CART_STOCK_LIMIT', msg);
}

function toLine(r: CartRow, otherListings: number): CartLine {
  const l = r.listing;
  const cover = l.photos[0];
  const first = l.owner.firstName.trim();
  const lastInitial = l.owner.lastName.trim().charAt(0).toLocaleUpperCase('tr');
  return {
    number: l.number,
    title: l.title,
    coverThumbUrl: cover ? photoUrl(cover.id, 'sm') : null,
    condition: l.condition,
    city: l.city,
    price: (l.price as Prisma.Decimal).toNumber(),
    priceAtAdd: r.priceAtAdd === null ? null : r.priceAtAdd.toNumber(),
    quantity: Math.min(r.quantity, l.stock),
    savedQuantity: r.quantity,
    stock: l.stock,
    shippingPayer: l.shippingPayer,
    shippingFee: l.shippingPayer === 'BUYER' && l.shippingFee !== null ? l.shippingFee.toNumber() : null,
    categoryId: l.categoryId,
    seller: { handle: l.owner.sellerHandle, displayName: lastInitial ? `${first} ${lastInitial}.` : first, otherListings },
  };
}

function toUnavailable(r: CartRow): UnavailableCartLine {
  const l = r.listing;
  const visible = isPubliclyVisible(l);
  // Kapanan ilanın bugünkü başlığı ve fotoğrafı gönderilmez (Favoriler'deki kural); tükenen ilan hâlâ açık
  return {
    number: l.number,
    title: visible ? l.title : r.titleAtAdd,
    coverThumbUrl: visible && l.photos[0] ? photoUrl(l.photos[0].id, 'sm') : null,
    reason: visible && l.currency === 'TRY' && l.price !== null && l.stock <= 0 ? 'SOLD_OUT' : 'NOT_AVAILABLE',
    categoryId: isCategoryOpen(l.category) ? l.categoryId : null,
  };
}
