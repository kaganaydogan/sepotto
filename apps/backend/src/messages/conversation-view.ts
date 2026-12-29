import {
  MESSAGE_PREVIEW_MAX,
  ORDER_MESSAGE_DAYS,
  type ConversationDetail,
  type ConversationListing,
  type ConversationPerson,
  type ConversationRole,
  type MessageLock,
  type MessageView,
  type RatingSummary,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { caseVariants } from '../common/like.js';
import { PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from '../listings/listing-visibility.js';
import { PHOTO_ORDER, photoUrl } from '../listings/listings.service.js';
import { shortName } from '../reviews/review-view.js';

const PERSON_SELECT = { firstName: true, lastName: true, status: true, createdAt: true, sellerHandle: true } satisfies Prisma.UserSelect;

export const CONVERSATION_LISTING_SELECT = {
  id: true,
  number: true,
  title: true,
  price: true,
  currency: true,
  stock: true,
  ownerId: true,
  ...PUBLIC_VISIBILITY_SELECT,
  photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } },
} satisfies Prisma.ListingSelect;

export const CONVERSATION_SELECT = {
  id: true,
  listingId: true,
  buyerId: true,
  sellerId: true,
  lastMessageAt: true,
  buyerClearedAt: true,
  sellerClearedAt: true,
  listing: { select: CONVERSATION_LISTING_SELECT },
  buyer: { select: PERSON_SELECT },
  seller: { select: PERSON_SELECT },
} satisfies Prisma.ConversationSelect;

export type ConversationRow = Prisma.ConversationGetPayload<{ select: typeof CONVERSATION_SELECT }>;
export type ListingRow = Prisma.ListingGetPayload<{ select: typeof CONVERSATION_LISTING_SELECT }>;
type PersonRow = Prisma.UserGetPayload<{ select: typeof PERSON_SELECT }>;

export const MESSAGE_SELECT = {
  id: true,
  body: true,
  senderId: true,
  createdAt: true,
  readAt: true,
  clientMessageId: true,
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof MESSAGE_SELECT }>;

export function roleOf(c: { buyerId: string }, me: string): ConversationRole {
  return c.buyerId === me ? 'buyer' : 'seller';
}

/** Görüntüleyenin "sil" anı: bundan önceki mesajlar ona gösterilmez */
export function clearedAtOf(c: { buyerId: string; buyerClearedAt: Date | null; sellerClearedAt: Date | null }, me: string) {
  return c.buyerId === me ? c.buyerClearedAt : c.sellerClearedAt;
}

export function initials(firstName: string, lastName: string): string {
  return (firstName.trim().charAt(0) + lastName.trim().charAt(0)).toLocaleUpperCase('tr');
}

export function toPerson(p: PersonRow): ConversationPerson {
  return { name: shortName(p.firstName, p.lastName), initials: initials(p.firstName, p.lastName) };
}

/**
 * Kişi araması yalnız ekranda görünen ada bakar ("Elif K."): ad ve soyadın baş harfi. Soyadın tamamında aransaydı, harf harf
 * deneyen biri karşı tarafın gizlenen soyadını bulabilirdi.
 */
export function personSearch(q: string): Prisma.UserWhereInput {
  const has = (s: string) => caseVariants(s).map((v) => ({ firstName: { contains: v, mode: 'insensitive' as const } }));
  const [, first, initial] = /^(.*\S)\s+(\p{L})\.?$/u.exec(q) ?? [];
  if (!first || !initial) return { OR: has(q) };
  const byInitial = caseVariants(initial).map((v) => ({ lastName: { startsWith: v, mode: 'insensitive' as const } }));
  return { OR: [...has(q), { AND: [{ OR: has(first) }, { OR: byInitial }] }] };
}

export function toListing(l: ListingRow, viewerId: string): ConversationListing {
  const open = isPubliclyVisible(l);
  const cover = l.photos[0];
  return {
    number: l.number,
    title: l.title,
    // Satışta olmayan ilanın fotoğrafı herkese kapanır (karar #53): adres verilmez, kutu boş görünür
    thumbUrl: cover && (open || l.ownerId === viewerId) ? photoUrl(cover.id, 'sm') : null,
    price: l.price === null ? null : l.price.toNumber(),
    open,
  };
}

export function toDetailListing(l: ListingRow, viewerId: string, role: ConversationRole): ConversationDetail['listing'] {
  const base = toListing(l, viewerId);
  return {
    ...base,
    stock: base.open ? l.stock : 0,
    canBuy: role === 'buyer' && base.open && l.stock > 0 && l.currency === 'TRY' && base.price !== null,
  };
}

export function toDetailPerson(p: PersonRow, isSeller: boolean, rating: RatingSummary | null): ConversationDetail['other'] {
  return {
    ...toPerson(p),
    memberSince: p.createdAt.toISOString(),
    sellerHandle: isSeller && p.status === 'ACTIVE' ? p.sellerHandle : null,
    rating: isSeller ? rating : null,
  };
}

export function toMessage(m: MessageRow, me: string): MessageView {
  const mine = m.senderId === me;
  return {
    id: m.id,
    body: m.body,
    mine,
    at: m.createdAt.toISOString(),
    readAt: mine && m.readAt ? m.readAt.toISOString() : null,
    clientMessageId: mine ? m.clientMessageId : null,
  };
}

/** Listede son mesaj: tek satır, kısaltılmış */
export function preview(body: string): string {
  const line = body.replace(/\s+/g, ' ').trim();
  return line.length > MESSAGE_PREVIEW_MAX ? `${line.slice(0, MESSAGE_PREVIEW_MAX - 1).trimEnd()}…` : line;
}

/**
 * Satıştan kalkmış ilanda alıcının (ve ona yanıt veren satıcının) yazabilmesini sağlayan sipariş: alıcının o ilanı içeren paketi
 * sürüyorsa (henüz teslim edilmedi, iptal ya da iade bitmedi) ya da son `ORDER_MESSAGE_DAYS` günde verildiyse.
 */
export function orderLinkWhere(buyerId: string, listingIds: string[]): Prisma.OrderItemWhereInput {
  const since = new Date(Date.now() - ORDER_MESSAGE_DAYS * 86_400_000);
  return {
    listingId: { in: listingIds },
    package: {
      order: { buyerId },
      OR: [{ status: { in: ['PLACED', 'PREPARING', 'SHIPPED', 'RETURN_REQUESTED'] } }, { createdAt: { gte: since } }],
    },
  };
}

export interface LockInput {
  me: string;
  other: { id: string; status: string };
  listing: ListingRow;
  /** ben onu engelledim */
  iBlocked: boolean;
  /** o beni engelledi */
  theyBlocked: boolean;
  /** satıştan kalkmış ilanda yazmaya izin veren sipariş var */
  orderLink: boolean;
}

/** Yeni mesajın neden gitmeyeceği (`null`: gider). Engelleyen önce kendi engelini görür; karşı tarafın engeli ve askısı ayırt edilmez. */
export function lockOf(i: LockInput): MessageLock | null {
  if (i.iBlocked) return 'BLOCKED';
  if (i.theyBlocked || i.other.status !== 'ACTIVE') return 'UNAVAILABLE';
  if (!isPubliclyVisible(i.listing) && !i.orderLink) return 'LISTING_CLOSED';
  return null;
}

export const LOCK_MESSAGES: Record<MessageLock, string> = {
  BLOCKED: 'Bu kişiyi engellediniz. Mesaj göndermek için engeli kaldırın.',
  UNAVAILABLE: 'Bu kişiye şu an mesaj gönderilemiyor.',
  LISTING_CLOSED: 'İlan satışta olmadığı için yeni mesaj gönderilemiyor.',
};
