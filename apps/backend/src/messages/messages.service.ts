import { Injectable } from '@nestjs/common';
import {
  CONVERSATIONS_PAGE_SIZE,
  DAILY_CONVERSATIONS,
  MESSAGES_PAGE_SIZE,
  NEW_ACCOUNT_DAILY_CONVERSATIONS,
  NEW_ACCOUNT_DAYS,
  type BlockedPerson,
  type ConversationDetail,
  type ConversationsPage,
  type ConversationsQuery,
  type ListingConversation,
  type MessageView,
  type MessagesPage,
  type SendMessageInput,
  type StartConversationInput,
  type StartConversationResult,
  type UnreadMessages,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { isPubliclyVisible } from '../listings/listing-visibility.js';
import { ratingSummary, shortName } from '../reviews/review-view.js';
import { notify, readConversationNotifications } from '../notifications/notify.js';
import {
  CONVERSATION_LISTING_SELECT,
  CONVERSATION_SELECT,
  LOCK_MESSAGES,
  MESSAGE_SELECT,
  clearedAtOf,
  initials,
  lockOf,
  orderLinkWhere,
  preview,
  roleOf,
  toDetailListing,
  toDetailPerson,
  toListing,
  toMessage,
  toPerson,
  type ConversationRow,
  type ListingRow,
} from './conversation-view.js';

type Tx = Prisma.TransactionClient;
type Db = PrismaService | Tx;

const DAY_MS = 86_400_000;

const notFound = () => new ApiException(404, 'CONVERSATION_NOT_FOUND', 'Konuşma bulunamadı');
const listingNotFound = () => new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
const ownListing = () => new ApiException(400, 'OWN_LISTING', 'Kendi ilanınıza mesaj gönderemezsiniz.');

/** Görüntüleyenin konuşmaları: taraf olduğu ve sildikten sonra yeni mesaj gelmiş olanlar */
function visibleFor(db: PrismaService, me: string, side: 'buyer' | 'seller' | 'both'): Prisma.ConversationWhereInput {
  const f = db.conversation.fields;
  const buyer: Prisma.ConversationWhereInput = {
    buyerId: me,
    OR: [{ buyerClearedAt: null }, { lastMessageAt: { gt: f.buyerClearedAt } }],
  };
  const seller: Prisma.ConversationWhereInput = {
    sellerId: me,
    OR: [{ sellerClearedAt: null }, { lastMessageAt: { gt: f.sellerClearedAt } }],
  };
  if (side === 'buyer') return buyer;
  if (side === 'seller') return seller;
  return { OR: [buyer, seller] };
}

/**
 * Karar #88 · Mesajlar. Kimlik her zaman oturumdan gelir. Konuşmanın iki tarafı dışındaki herkese (yetkili dahil) konuşma
 * hiç yokmuş gibi 404 döner. Gönderim tek transaction'da: konuşma satırı kilitlenir, kilit kuralları (engel, askı, ilanın durumu)
 * o an yeniden okunur; aynı `clientMessageId` ikinci mesaj açmaz (tekil indeks), önceki mesaj döner.
 */
@Injectable()
export class MessagesService {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────── Okuma ─────────────────────────

  async list(user: AuthUser, q: ConversationsQuery): Promise<ConversationsPage> {
    const me = user.id;
    const side = q.filtre === 'alirken' ? 'buyer' : q.filtre === 'satarken' ? 'seller' : 'both';
    const and: Prisma.ConversationWhereInput[] = [visibleFor(this.prisma, me, side)];
    if (q.filtre === 'okunmamis') and.push({ messages: { some: { senderId: { not: me }, readAt: null } } });
    if (q.q) {
      const has = { contains: q.q, mode: 'insensitive' } as const;
      const person = (rel: 'buyer' | 'seller'): Prisma.ConversationWhereInput => ({
        [rel]: { OR: [{ firstName: has }, { lastName: has }] },
      });
      and.push({
        OR: [{ listing: { title: has } }, { AND: [{ buyerId: me }, person('seller')] }, { AND: [{ sellerId: me }, person('buyer')] }],
      });
    }
    const where: Prisma.ConversationWhereInput = { AND: and };

    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * CONVERSATIONS_PAGE_SIZE,
        take: CONVERSATIONS_PAGE_SIZE,
        select: {
          ...CONVERSATION_SELECT,
          messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: MESSAGE_SELECT },
        },
      }),
      this.prisma.conversation.count({ where }),
    ]);

    const ids = rows.map((r) => r.id);
    const [unread, locks] = await Promise.all([
      ids.length
        ? this.prisma.message.groupBy({
            by: ['conversationId'],
            where: { conversationId: { in: ids }, senderId: { not: me }, readAt: null },
            _count: { _all: true },
          })
        : [],
      this.locks(this.prisma, me, rows),
    ]);
    const unreadBy = new Map(unread.map((u) => [u.conversationId, u._count._all]));

    return {
      items: rows.map((r) => {
        const last = r.messages[0];
        const role = roleOf(r, me);
        return {
          id: r.id,
          role,
          other: toPerson(role === 'buyer' ? r.seller : r.buyer),
          listing: toListing(r.listing, me),
          last: last
            ? { body: preview(last.body), mine: last.senderId === me, at: last.createdAt.toISOString(), read: last.readAt !== null }
            : null,
          unread: unreadBy.get(r.id) ?? 0,
          lock: locks.get(r.id) ?? null,
        };
      }),
      total,
      page: q.page,
      pageSize: CONVERSATIONS_PAGE_SIZE,
    };
  }

  async detail(user: AuthUser, id: string): Promise<ConversationDetail> {
    const c = await this.own(this.prisma, user.id, id);
    const lock = (await this.locks(this.prisma, user.id, [c])).get(c.id) ?? null;
    const role = roleOf(c, user.id);
    const other = role === 'buyer' ? c.seller : c.buyer;
    const rating = role === 'buyer' ? await ratingSummary(this.prisma, { sellerId: c.sellerId }) : null;
    const cleared = clearedAtOf(c, user.id);
    return {
      id: c.id,
      role,
      other: toDetailPerson(other, role === 'buyer', rating),
      listing: toDetailListing(c.listing, user.id, role),
      lock,
      clearedAt: cleared ? cleared.toISOString() : null,
    };
  }

  /** Mesajlar eskiden yeniye; `before` verilirse o mesajdan eskiler. Sildiğim andan öncekiler gelmez. */
  async messages(user: AuthUser, id: string, before: string | undefined): Promise<MessagesPage> {
    const c = await this.own(this.prisma, user.id, id);
    const cleared = clearedAtOf(c, user.id);
    const and: Prisma.MessageWhereInput[] = [{ conversationId: c.id }];
    if (cleared) and.push({ createdAt: { gt: cleared } });
    if (before) {
      const pivot = await this.prisma.message.findFirst({ where: { id: before, conversationId: c.id }, select: { createdAt: true } });
      if (!pivot) throw new ApiException(404, 'MESSAGE_NOT_FOUND', 'Mesaj bulunamadı');
      and.push({ OR: [{ createdAt: { lt: pivot.createdAt } }, { createdAt: pivot.createdAt, id: { lt: before } }] });
    }
    const rows = await this.prisma.message.findMany({
      where: { AND: and },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MESSAGES_PAGE_SIZE + 1,
      select: MESSAGE_SELECT,
    });
    const hasMore = rows.length > MESSAGES_PAGE_SIZE;
    return { items: rows.slice(0, MESSAGES_PAGE_SIZE).reverse().map((m) => toMessage(m, user.id)), hasMore };
  }

  /** Üst menü rozeti: bana gelen, okunmamış mesaj sayısı (sildiğim konuşmalarınki silerken okunmuş sayılır) */
  async unread(user: AuthUser): Promise<UnreadMessages> {
    const count = await this.prisma.message.count({
      where: {
        senderId: { not: user.id },
        readAt: null,
        conversation: { OR: [{ buyerId: user.id }, { sellerId: user.id }] },
      },
    });
    return { count };
  }

  /**
   * İlandan "Satıcıya yaz": bu ilan için konuşmam varsa kimliği, yoksa yazmaya başlamak için ilan ve satıcı. İlan satışta değilse
   * yalnız o ilandan siparişim varsa açılır (öteki durumlarda İlan Detay'la aynı 404: ilanın varlığı ele verilmez).
   */
  async forListing(user: AuthUser, number: number): Promise<ListingConversation> {
    const listing = await this.listingFor(this.prisma, user.id, number);
    const existing = await this.prisma.conversation.findUnique({
      where: { listingId_buyerId: { listingId: listing.id, buyerId: user.id } },
      select: { id: true },
    });
    const seller = await this.prisma.user.findUniqueOrThrow({
      where: { id: listing.ownerId },
      select: { id: true, firstName: true, lastName: true, status: true, createdAt: true, sellerHandle: true },
    });
    const [blocks, orderLink, rating] = await Promise.all([
      this.blocksBetween(this.prisma, user.id, [seller.id]),
      this.hasOrderLink(this.prisma, user.id, listing.id),
      ratingSummary(this.prisma, { sellerId: seller.id }),
    ]);
    return {
      conversationId: existing?.id ?? null,
      listing: toDetailListing(listing, user.id, 'buyer'),
      seller: toDetailPerson(seller, true, rating),
      lock: lockOf({
        me: user.id,
        other: seller,
        listing,
        iBlocked: blocks.iBlocked.has(seller.id),
        theyBlocked: blocks.theyBlocked.has(seller.id),
        orderLink,
      }),
    };
  }

  // ───────────────────────── Yazma ─────────────────────────

  /**
   * İlk mesaj: konuşma yoksa açılır. Aynı ilan için konuşma varsa (başka sekmede açılmış olabilir) mesaj ona gider. Yeni konuşma
   * günlük sınıra tabidir; kullanıcı satırı kilitlenir, aynı anda gelen istekler sınırı aşamaz.
   */
  async start(user: AuthUser, input: StartConversationInput): Promise<StartConversationResult> {
    try {
      return await this.prisma.$transaction((tx) => this.startTx(tx, user, input));
    } catch (e) {
      // Aynı ilan için iki sekmeden aynı anda: ikincisi açılan konuşmaya yazar
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return this.prisma.$transaction((tx) => this.startTx(tx, user, input));
      }
      throw e;
    }
  }

  private async startTx(tx: Tx, user: AuthUser, input: StartConversationInput): Promise<StartConversationResult> {
    const listing = await this.listingFor(tx, user.id, input.listingNo);
    const existing = await tx.conversation.findUnique({
      where: { listingId_buyerId: { listingId: listing.id, buyerId: user.id } },
      select: { id: true },
    });
    if (existing) {
      const message = await this.sendTx(tx, user, existing.id, input);
      return { conversationId: existing.id, message };
    }

    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;
    const seller = await tx.user.findUniqueOrThrow({ where: { id: listing.ownerId }, select: { id: true, status: true } });
    const [blocks, orderLink] = await Promise.all([
      this.blocksBetween(tx, user.id, [seller.id]),
      this.hasOrderLink(tx, user.id, listing.id),
    ]);
    const lock = lockOf({
      me: user.id,
      other: seller,
      listing,
      iBlocked: blocks.iBlocked.has(seller.id),
      theyBlocked: blocks.theyBlocked.has(seller.id),
      orderLink,
    });
    if (lock) throw new ApiException(409, 'MESSAGE_LOCKED', LOCK_MESSAGES[lock]);
    await this.checkDailyLimit(tx, user.id);

    const conversation = await tx.conversation.create({
      data: { listingId: listing.id, buyerId: user.id, sellerId: seller.id },
      select: { id: true },
    });
    const created = await tx.message.create({
      data: { conversationId: conversation.id, senderId: user.id, body: input.body, clientMessageId: input.clientMessageId },
      select: MESSAGE_SELECT,
    });
    await tx.conversation.update({ where: { id: conversation.id }, data: { lastMessageAt: created.createdAt } });
    await notify(tx, { userId: seller.id, type: 'NEW_MESSAGE', subject: listing.title, targetId: conversation.id, at: created.createdAt }, user.id);
    return { conversationId: conversation.id, message: toMessage(created, user.id) };
  }

  async send(user: AuthUser, id: string, input: SendMessageInput): Promise<MessageView> {
    try {
      return await this.prisma.$transaction((tx) => this.sendTx(tx, user, id, input));
    } catch (e) {
      // Aynı gönderim iki kez aynı anda geldi: ikincisi ilkinin mesajını döner
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const same = await this.sameMessage(this.prisma, user.id, id, input.clientMessageId);
        if (same) return same;
      }
      throw e;
    }
  }

  private async sendTx(tx: Tx, user: AuthUser, id: string, input: SendMessageInput): Promise<MessageView> {
    // Konuşma satırı kilitlenir: engel/ilan durumu okunduktan sonra araya giren gönderim sırayı bozmasın
    await tx.$queryRaw`SELECT 1 FROM "Conversation" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const c = await this.own(tx, user.id, id);
    const same = await this.sameMessage(tx, user.id, c.id, input.clientMessageId);
    if (same) return same;

    const lock = (await this.locks(tx, user.id, [c])).get(c.id);
    if (lock) throw new ApiException(409, 'MESSAGE_LOCKED', LOCK_MESSAGES[lock]);

    const created = await tx.message.create({
      data: { conversationId: c.id, senderId: user.id, body: input.body, clientMessageId: input.clientMessageId },
      select: MESSAGE_SELECT,
    });
    await tx.conversation.update({ where: { id: c.id }, data: { lastMessageAt: created.createdAt } });
    // Yanıt yazan, gelen mesajları görmüştür
    await tx.message.updateMany({
      where: { conversationId: c.id, senderId: { not: user.id }, readAt: null },
      data: { readAt: created.createdAt },
    });
    await readConversationNotifications(tx, user.id, c.id, created.createdAt);
    const other = c.buyerId === user.id ? c.sellerId : c.buyerId;
    await notify(tx, { userId: other, type: 'NEW_MESSAGE', subject: c.listing.title, targetId: c.id, at: created.createdAt }, user.id);
    return toMessage(created, user.id);
  }

  /** Bana gelen okunmamış mesajlar okundu olur */
  async markRead(user: AuthUser, id: string): Promise<void> {
    const c = await this.own(this.prisma, user.id, id);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.message.updateMany({
        where: { conversationId: c.id, senderId: { not: user.id }, readAt: null },
        data: { readAt: now },
      }),
      this.prisma.notification.updateMany({
        where: { userId: user.id, type: 'NEW_MESSAGE', targetId: c.id, readAt: null },
        data: { readAt: now },
      }),
    ]);
  }

  /** "Konuşmayı sil": yalnız benim ekranımdan; o ana kadar gelenler okunmuş sayılır */
  async clear(user: AuthUser, id: string): Promise<void> {
    const c = await this.own(this.prisma, user.id, id);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.conversation.update({
        where: { id: c.id },
        data: c.buyerId === user.id ? { buyerClearedAt: now } : { sellerClearedAt: now },
      }),
      this.prisma.message.updateMany({
        where: { conversationId: c.id, senderId: { not: user.id }, readAt: null },
        data: { readAt: now },
      }),
      this.prisma.notification.updateMany({
        where: { userId: user.id, type: 'NEW_MESSAGE', targetId: c.id, readAt: null },
        data: { readAt: now },
      }),
    ]);
  }

  /** Konuşmadaki kişiyi engeller (bütün konuşmalarda geçer); zaten engelliyse bir şey olmaz */
  async block(user: AuthUser, id: string): Promise<void> {
    const c = await this.own(this.prisma, user.id, id);
    const other = c.buyerId === user.id ? c.sellerId : c.buyerId;
    await this.prisma.block.createMany({ data: [{ blockerId: user.id, blockedId: other }], skipDuplicates: true });
  }

  async unblock(user: AuthUser, id: string): Promise<void> {
    const c = await this.own(this.prisma, user.id, id);
    const other = c.buyerId === user.id ? c.sellerId : c.buyerId;
    await this.prisma.block.deleteMany({ where: { blockerId: user.id, blockedId: other } });
  }

  /** Karar #91 · Engellediklerim: en son engellenen önce. Kişi yalnız kısa adı ve satıcı adresiyle anılır (kimliği dışarı çıkmaz). */
  async blocked(user: AuthUser): Promise<BlockedPerson[]> {
    const rows = await this.prisma.block.findMany({
      where: { blockerId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { createdAt: true, blocked: { select: { firstName: true, lastName: true, sellerHandle: true } } },
    });
    return rows.map((r) => ({
      handle: r.blocked.sellerHandle,
      name: shortName(r.blocked.firstName, r.blocked.lastName),
      initials: initials(r.blocked.firstName, r.blocked.lastName),
      since: r.createdAt.toISOString(),
    }));
  }

  /** Engeli kişiden kaldır (konuşmayı bulmadan). Engellenmemiş ya da olmayan adres: sessizce geçer (204) */
  async unblockPerson(user: AuthUser, handle: string): Promise<void> {
    const other = await this.prisma.user.findUnique({ where: { sellerHandle: handle }, select: { id: true } });
    if (other) await this.prisma.block.deleteMany({ where: { blockerId: user.id, blockedId: other.id } });
  }

  // ───────────────────────── Yardımcılar ─────────────────────────

  /** Taraf olduğum konuşma; değilse (ya da yoksa) 404 */
  private async own(db: Db, me: string, id: string): Promise<ConversationRow> {
    const c = await db.conversation.findFirst({
      where: { id, OR: [{ buyerId: me }, { sellerId: me }] },
      select: CONVERSATION_SELECT,
    });
    if (!c) throw notFound();
    return c;
  }

  /** "Satıcıya yaz" ve ilk mesaj için ilan: satışta ya da siparişimle bağlı; kendi ilanım 400; öteki durumlar 404 */
  private async listingFor(db: Db, me: string, number: number): Promise<ListingRow> {
    const listing = await db.listing.findUnique({ where: { number }, select: CONVERSATION_LISTING_SELECT });
    if (!listing || listing.status === 'DRAFT') throw listingNotFound();
    if (listing.ownerId === me) throw ownListing();
    if (!isPubliclyVisible(listing) && !(await this.hasOrderLink(db, me, listing.id))) throw listingNotFound();
    return listing;
  }

  private async sameMessage(db: Db, me: string, conversationId: string, clientMessageId: string): Promise<MessageView | null> {
    const m = await db.message.findUnique({
      where: { conversationId_senderId_clientMessageId: { conversationId, senderId: me, clientMessageId } },
      select: MESSAGE_SELECT,
    });
    return m ? toMessage(m, me) : null;
  }

  private async hasOrderLink(db: Db, buyerId: string, listingId: string): Promise<boolean> {
    return (await db.orderItem.count({ where: orderLinkWhere(buyerId, [listingId]), take: 1 })) > 0;
  }

  private async blocksBetween(db: Db, me: string, others: string[]) {
    const rows = others.length
      ? await db.block.findMany({
          where: { OR: [{ blockerId: me, blockedId: { in: others } }, { blockerId: { in: others }, blockedId: me }] },
          select: { blockerId: true, blockedId: true },
        })
      : [];
    return {
      iBlocked: new Set(rows.filter((r) => r.blockerId === me).map((r) => r.blockedId)),
      theyBlocked: new Set(rows.filter((r) => r.blockedId === me).map((r) => r.blockerId)),
    };
  }

  /** Konuşmaların kilitleri tek seferde: engeller ve (satışta olmayan ilanlar için) siparişler toplu okunur */
  private async locks(db: Db, me: string, rows: ConversationRow[]) {
    const others = [...new Set(rows.map((r) => (r.buyerId === me ? r.sellerId : r.buyerId)))];
    const blocks = await this.blocksBetween(db, me, others);
    const closed = rows.filter((r) => !isPubliclyVisible(r.listing));
    const linked = new Set<string>();
    for (const buyerId of new Set(closed.map((r) => r.buyerId))) {
      const items = await db.orderItem.findMany({
        where: orderLinkWhere(buyerId, closed.filter((r) => r.buyerId === buyerId).map((r) => r.listingId)),
        select: { listingId: true },
        distinct: ['listingId'],
      });
      for (const it of items) linked.add(`${it.listingId}:${buyerId}`);
    }
    const out = new Map<string, ReturnType<typeof lockOf>>();
    for (const r of rows) {
      const other = r.buyerId === me ? { id: r.sellerId, ...r.seller } : { id: r.buyerId, ...r.buyer };
      out.set(
        r.id,
        lockOf({
          me,
          other,
          listing: r.listing,
          iBlocked: blocks.iBlocked.has(other.id),
          theyBlocked: blocks.theyBlocked.has(other.id),
          orderLink: linked.has(`${r.listingId}:${r.buyerId}`),
        }),
      );
    }
    return out;
  }

  /** Yeni konuşma sınırı: son 24 saatte açılan konuşmalar (hesabın ilk günlerinde daha dar) */
  private async checkDailyLimit(tx: Tx, me: string): Promise<void> {
    const user = await tx.user.findUniqueOrThrow({ where: { id: me }, select: { createdAt: true } });
    const isNew = Date.now() - user.createdAt.getTime() < NEW_ACCOUNT_DAYS * DAY_MS;
    const limit = isNew ? NEW_ACCOUNT_DAILY_CONVERSATIONS : DAILY_CONVERSATIONS;
    const opened = await tx.conversation.count({ where: { buyerId: me, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
    if (opened >= limit) {
      throw new ApiException(
        429,
        'CONVERSATION_DAILY_LIMIT',
        `Bir günde en çok ${limit} yeni konuşma başlatabilirsiniz. Açık konuşmalarınıza yazmaya devam edebilirsiniz.`,
      );
    }
  }
}
