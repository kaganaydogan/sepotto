import { LISTING_CURRENCY, shippingFeeFor, type Currency, type ListingContentPatch } from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';

/** Kayıtlı ilanın içerik alanları (fotoğraf, stok ve durum hariç) */
export const CONTENT_SELECT = {
  categoryId: true,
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
  attributes: true,
} satisfies Prisma.ListingSelect;
export type SavedContent = Prisma.ListingGetPayload<{ select: typeof CONTENT_SELECT }>;

export type FullContent = ReturnType<typeof completeContent>;

/**
 * Karar #108 · İstekte GÖNDERİLMEYEN alan kayıtlı hâliyle kalır. Site güncellendiğinde açık kalmış eski sekme yeni eklenen alanı
 * bilmez; varsayılanla doldurulsaydı satıcının yazdığı bilgi sessizce silinirdi. Boşaltmak için alan açıkça boş (`null`, "")
 * gönderilir; form böyle yapar.
 *
 * - Özel alanlar tek tek tamamlanır; kategori değişiyorsa eskisinin değerleri taşınmaz.
 * - Fiyat gönderilip para birimi gönderilmediyse tutar TL'dir (karar #69); ikisi de yoksa kayıtlı ikili birlikte kalır.
 * - Kargo ücreti yalnız alıcı öderken anlamlıdır.
 */
export function completeContent(saved: SavedContent, sent: ListingContentPatch) {
  const keep = <T>(value: T | undefined, current: T): T => (value === undefined ? current : value);
  const categoryId = keep(sent.categoryId, saved.categoryId);
  const shippingPayer = keep(sent.shippingPayer, saved.shippingPayer);
  const currency: Currency = sent.currency ?? (sent.price === undefined ? (saved.currency as Currency) : LISTING_CURRENCY);
  return {
    categoryId,
    title: keep(sent.title, saved.title),
    description: keep(sent.description, saved.description),
    price: keep(sent.price, saved.price?.toNumber() ?? null),
    currency,
    condition: keep(sent.condition, saved.condition),
    brand: keep(sent.brand, saved.brand),
    city: keep(sent.city, saved.city),
    shippingPayer,
    shippingFee: shippingFeeFor(shippingPayer, keep(sent.shippingFee, saved.shippingFee?.toNumber() ?? null)),
    hasInvoice: keep(sent.hasInvoice, saved.hasInvoice),
    warranty: keep(sent.warranty, saved.warranty),
    attributes: { ...(categoryId === saved.categoryId && asRecord(saved.attributes)), ...sent.attributes } as Record<string, unknown>,
  };
}

export function asRecord(value: Prisma.JsonValue): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}
