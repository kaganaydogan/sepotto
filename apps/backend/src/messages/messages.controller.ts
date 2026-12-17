import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  conversationIdSchema,
  conversationsQuerySchema,
  listingNumberSchema,
  messagesQuerySchema,
  sendMessageSchema,
  startConversationSchema,
  type ConversationDetail,
  type ConversationsPage,
  type ConversationsQuery,
  type ListingConversation,
  type MessageView,
  type MessagesPage,
  type MessagesQuery,
  type SendMessageInput,
  type StartConversationInput,
  type StartConversationResult,
  type UnreadMessages,
  sellerHandleSchema,
  type BlockedPerson,
} from '@sepotto/shared';
import { CurrentUser, type AuthUser } from '../auth/decorators.js';
import { MessagesService } from './messages.service.js';

/** Mesaj gönderme: adres başına (IP) dakikada 40. Yeni konuşma ayrıca üye başına günlük sınırda (servis). */
export const MESSAGE_SEND_THROTTLE = { limit: 40, ttl: 60_000 };

/**
 * Karar #88 · Mesajlar. Hepsi oturum ister; yanıtlar kişiye özeldir, ara sunucular saklamaz (`private, no-store`).
 * Açık konuşma ve okunmamış sayısı arayüzde `MESSAGE_POLL_SECONDS` aralıkla yenilenir.
 */
@Controller()
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  /** GET /my/conversations?filtre=tumu|alirken|satarken|okunmamis&q=&page= */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/conversations')
  list(@CurrentUser() user: AuthUser, @Query({ schema: conversationsQuerySchema }) query: ConversationsQuery): Promise<ConversationsPage> {
    return this.messages.list(user, query);
  }

  /** GET /my/messages/unread — üst menü rozeti */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/messages/unread')
  unread(@CurrentUser() user: AuthUser): Promise<UnreadMessages> {
    return this.messages.unread(user);
  }

  /** GET /my/conversations/listing/1234 — ilandan "Satıcıya yaz": konuşma varsa kimliği, yoksa yazmaya başlama bilgisi */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/conversations/listing/:no')
  forListing(@CurrentUser() user: AuthUser, @Param('no', { schema: listingNumberSchema }) no: number): Promise<ListingConversation> {
    return this.messages.forListing(user, no);
  }

  /** POST /my/conversations { listingNo, body, clientMessageId } — ilk mesaj (konuşma varsa ona yazar) */
  @Throttle({ default: MESSAGE_SEND_THROTTLE })
  @Post('my/conversations')
  @HttpCode(200)
  start(@CurrentUser() user: AuthUser, @Body({ schema: startConversationSchema }) body: StartConversationInput): Promise<StartConversationResult> {
    return this.messages.start(user, body);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('my/conversations/:id')
  detail(@CurrentUser() user: AuthUser, @Param('id', { schema: conversationIdSchema }) id: string): Promise<ConversationDetail> {
    return this.messages.detail(user, id);
  }

  /** GET /my/conversations/:id/messages?before=<mesaj> — son 30 mesaj, eskiden yeniye */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/conversations/:id/messages')
  history(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: conversationIdSchema }) id: string,
    @Query({ schema: messagesQuerySchema }) query: MessagesQuery,
  ): Promise<MessagesPage> {
    return this.messages.messages(user, id, query.before);
  }

  /** POST /my/conversations/:id/messages { body, clientMessageId } */
  @Throttle({ default: MESSAGE_SEND_THROTTLE })
  @Post('my/conversations/:id/messages')
  @HttpCode(200)
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: conversationIdSchema }) id: string,
    @Body({ schema: sendMessageSchema }) body: SendMessageInput,
  ): Promise<MessageView> {
    return this.messages.send(user, id, body);
  }

  @Post('my/conversations/:id/read')
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser, @Param('id', { schema: conversationIdSchema }) id: string): Promise<void> {
    await this.messages.markRead(user, id);
  }

  /** DELETE /my/conversations/:id — yalnız benim ekranımdan siler */
  @Delete('my/conversations/:id')
  @HttpCode(204)
  async clear(@CurrentUser() user: AuthUser, @Param('id', { schema: conversationIdSchema }) id: string): Promise<void> {
    await this.messages.clear(user, id);
  }

  /** GET /my/blocks — Engellediklerim (karar #91) */
  @Header('Cache-Control', 'private, no-store')
  @Get('my/blocks')
  blocked(@CurrentUser() user: AuthUser): Promise<BlockedPerson[]> {
    return this.messages.blocked(user);
  }

  /** DELETE /my/blocks/:handle — engeli kişiden kaldır */
  @Delete('my/blocks/:handle')
  @HttpCode(204)
  async unblockPerson(@CurrentUser() user: AuthUser, @Param('handle', { schema: sellerHandleSchema }) handle: string): Promise<void> {
    await this.messages.unblockPerson(user, handle);
  }

  @Post('my/conversations/:id/block')
  @HttpCode(204)
  async block(@CurrentUser() user: AuthUser, @Param('id', { schema: conversationIdSchema }) id: string): Promise<void> {
    await this.messages.block(user, id);
  }

  @Delete('my/conversations/:id/block')
  @HttpCode(204)
  async unblock(@CurrentUser() user: AuthUser, @Param('id', { schema: conversationIdSchema }) id: string): Promise<void> {
    await this.messages.unblock(user, id);
  }
}
