import { z } from 'zod';
import type { Paginated } from '../api.js';
import type { RatingSummary } from './reviews.js';

/*
 * Karar #88 · Mesajlar.
 *   - Konuşma bir ilana ve iki kişiye bağlıdır: aynı ilan + aynı alıcı için tek konuşma. İlk mesajla açılır (boş konuşma olmaz).
 *     Konuşmayı yalnız alıcı başlatır; satıcı kendi ilanına yazamaz.
 *   - Yeni mesaj gitmez: ilan satışta değilse (alıcının o ilandan süren ya da son `ORDER_MESSAGE_DAYS` günde verilmiş siparişi
 *     varsa gider: sipariş sonrası soru), iki taraftan biri engellediyse, karşı taraf askıdaysa (karar #23). Eski mesajlar okunur.
 *   - Engelleme kişiye yapılır: o kişiyle bütün konuşmalarda geçer. Engellenen, engellendiğini görmez ("mesaj gönderilemiyor").
 *   - "Konuşmayı sil" yalnız silenin ekranından kaldırır (o ana kadarki mesajlar); karşı taraf yeni mesaj yazarsa konuşma geri gelir.
 *   - Yeni hesap (ilk `NEW_ACCOUNT_DAYS` gün) 24 saatte en çok `NEW_ACCOUNT_DAILY_CONVERSATIONS`, öteki hesaplar
 *     `DAILY_CONVERSATIONS` yeni konuşma açar; açık konuşmalarda sınır yoktur (adres başına istek sınırı dışında).
 *   - Telefon, e-posta ve IBAN yazılabilir; arayüz yazarken uyarır (karar vermez).
 */

export const MESSAGE_MAX = 1000;
export const MESSAGES_PAGE_SIZE = 30;
export const CONVERSATIONS_PAGE_SIZE = 20;
export const CONVERSATIONS_PAGE_MAX = 100;
/** Açık konuşma ve okunmamış sayısı bu aralıkla yenilenir (sn) */
export const MESSAGE_POLL_SECONDS = 15;
export const NEW_ACCOUNT_DAYS = 30;
export const NEW_ACCOUNT_DAILY_CONVERSATIONS = 20;
export const DAILY_CONVERSATIONS = 60;
/** Satıştan kalkmış ilanda alıcının yazabilmesi için siparişin en çok bu kadar gün önce verilmiş olması (ya da sürüyor olması) */
export const ORDER_MESSAGE_DAYS = 60;
/** Listede son mesajdan gösterilen en çok karakter */
export const MESSAGE_PREVIEW_MAX = 140;

export const MESSAGE_FILTERS = ['tumu', 'alirken', 'satarken', 'okunmamis'] as const;
export type MessageFilter = (typeof MESSAGE_FILTERS)[number];

export const conversationIdSchema = z.uuid({ error: 'Geçersiz konuşma' });
export const messageIdSchema = z.uuid({ error: 'Geçersiz mesaj' });

/** Satır sonları tekleşir, üçten çok boş satır ikiye iner, baştaki ve sondaki boşluk atılır */
const tidy = (s: string) => s.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

const bodyField = z
  .string({ error: 'Geçersiz mesaj' })
  .transform(tidy)
  .pipe(z.string().min(1, 'Mesaj boş olamaz').max(MESSAGE_MAX, `Mesaj en fazla ${MESSAGE_MAX} karakter olabilir`));

/** Aynı gönderimin tekrarı (bağlantı kopup yeniden denendi) ikinci mesaj açmaz: tarayıcının verdiği kimlik */
const clientMessageIdField = z.uuid({ error: 'Geçersiz mesaj kimliği' });

export const sendMessageSchema = z.object({ body: bodyField, clientMessageId: clientMessageIdField });
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const startConversationSchema = z.object({
  listingNo: z.number({ error: 'Geçersiz ilan numarası' }).int().min(1).max(9_999_999_999),
  body: bodyField,
  clientMessageId: clientMessageIdField,
});
export type StartConversationInput = z.infer<typeof startConversationSchema>;

export const conversationsQuerySchema = z.object({
  filtre: z.enum(MESSAGE_FILTERS, { error: 'Geçersiz süzgeç' }).prefault('tumu'),
  q: z
    .string()
    .trim()
    .max(80, 'Arama en fazla 80 karakter olabilir')
    .transform((s) => s || undefined)
    .optional(),
  page: z.coerce.number({ error: 'Geçersiz sayfa' }).int().min(1).max(CONVERSATIONS_PAGE_MAX).prefault(1),
});
export type ConversationsQuery = z.infer<typeof conversationsQuerySchema>;

export const messagesQuerySchema = z.object({ before: messageIdSchema.optional() });
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

/**
 * Yeni mesajın neden gitmediği; `null` ise yazılabilir.
 *   - `BLOCKED`: ben engelledim (Engeli kaldır sunulur)
 *   - `UNAVAILABLE`: karşı taraf beni engelledi ya da hesabı askıda (hangisi olduğu söylenmez)
 *   - `LISTING_CLOSED`: ilan satışta değil (ve yazmaya izin veren sipariş yok)
 */
export type MessageLock = 'BLOCKED' | 'UNAVAILABLE' | 'LISTING_CLOSED';

export type ConversationRole = 'buyer' | 'seller';

export interface ConversationListing {
  number: number;
  title: string;
  /** Satışta değilse ve görüntüleyen sahibi değilse `null` (fotoğraf herkese kapanmıştır) */
  thumbUrl: string | null;
  price: number | null;
  /** İlan sayfası herkese açık mı (değilse bağlantı verilmez, "Satışta değil" yazılır) */
  open: boolean;
}

export interface ConversationPerson {
  /** "Ayşe K." */
  name: string;
  /** "AK" */
  initials: string;
}

export interface ConversationSummary {
  id: string;
  role: ConversationRole;
  other: ConversationPerson;
  listing: ConversationListing;
  last: { body: string; mine: boolean; at: string; read: boolean } | null;
  unread: number;
  lock: MessageLock | null;
}

export type ConversationsPage = Paginated<ConversationSummary>;

export interface ConversationDetail {
  id: string;
  role: ConversationRole;
  other: ConversationPerson & {
    /** Üyelik başlangıcı (ISO); ay ve yıl gösterilir */
    memberSince: string;
    /** Karşı taraf satıcıysa ve sayfası açıksa satıcı sayfası adresi (`/satici/<handle>`) */
    sellerHandle: string | null;
    /** Karşı taraf satıcıysa satıcı puanı */
    rating: RatingSummary | null;
  };
  listing: ConversationListing & {
    /** Alıcı için konuşmanın içinden sepete eklenebilir mi (satışta, stokta, fiyatı TL) */
    canBuy: boolean;
    stock: number;
  };
  lock: MessageLock | null;
  /** Mesajları sildiğim an (bu andan önceki mesajlar bana gösterilmez) */
  clearedAt: string | null;
}

export interface MessageView {
  id: string;
  body: string;
  mine: boolean;
  at: string;
  /** Yalnız kendi mesajımda: karşı taraf okuduysa okunduğu an */
  readAt: string | null;
  /** Yalnız kendi mesajımda: gönderirken verdiğim kimlik (iyimser gösterimle eşleşir) */
  clientMessageId: string | null;
}

export interface MessagesPage {
  /** Eskiden yeniye */
  items: MessageView[];
  /** Daha eski mesaj var mı (`before` = ilk mesajın kimliği) */
  hasMore: boolean;
}

/** İlandan "Satıcıya yaz": konuşma varsa kimliği, yoksa yazmaya başlamak için gereken bilgiler */
export interface ListingConversation {
  conversationId: string | null;
  listing: ConversationDetail['listing'];
  seller: ConversationDetail['other'];
  lock: MessageLock | null;
}

export interface StartConversationResult {
  conversationId: string;
  message: MessageView;
}

export interface UnreadMessages {
  count: number;
}
