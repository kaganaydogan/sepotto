import { Injectable } from '@nestjs/common';
import {
  can,
  type MyQuestionsPage,
  type MyQuestionsQuery,
  OWN_QUESTIONS_LIMIT,
  QUESTION_HOURLY_LIMIT,
  QUESTION_INBOX_LIMIT,
  QUESTION_PENDING_LIMIT,
  QUESTIONS_PAGE_SIZE,
  type AnswerQuestionInput,
  type AskQuestionInput,
  type ListingQuestions,
  type OwnQuestion,
  type PublicQuestion,
} from '@sepotto/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from '../auth/decorators.js';
import { PUBLIC_LISTING_WHERE, PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from '../listings/listing-visibility.js';
import { OWN_QUESTION_WHERE, PENDING_QUESTION_WHERE, PUBLIC_QUESTION_WHERE } from './question-visibility.js';
import { resolveOpenReports } from '../reports/report-closing.js';
import { notify } from '../notifications/notify.js';
import { PHOTO_ORDER, photoUrl } from '../listings/listings.service.js';

const AUDIT_TARGET = 'ListingQuestion';

const notFound = () => new ApiException(404, 'QUESTION_NOT_FOUND', 'Soru bulunamadı');
const alreadyAnswered = () => new ApiException(409, 'QUESTION_ALREADY_ANSWERED', 'Bu soru zaten cevaplandı.');
const removed = () => new ApiException(409, 'QUESTION_REMOVED', 'Bu soru kaldırıldı.');
const withdrawn = () => new ApiException(409, 'QUESTION_WITHDRAWN', 'Soran bu soruyu geri çekti.');

/** Satıcının işlemi için okunan soru: ilanın sahibi ve bugünkü görünürlüğü, soranın durumu */
const SELLER_QUESTION_SELECT = {
  id: true,
  text: true,
  status: true,
  createdAt: true,
  askerId: true,
  asker: { select: { status: true } },
  listing: { select: { ownerId: true, title: true, ...PUBLIC_VISIBILITY_SELECT } },
} satisfies Prisma.ListingQuestionSelect;

/**
 * Karar #82 · Soru ve cevap. Kimlik her zaman oturumdan gelir; satıcının işlemlerinde soru, ilanın sahibi değilse ya da ilan
 * herkese kapalıysa hiç yokmuş gibi 404 döner (başkasının sorusunun varlığı ele verilmez). Durum geçişleri koşullu yazılır
 * (`updateMany ... status: PENDING`): aynı anda gelen iki cevap ya da cevap + kaldırma, ikinci işlemi 409 ile durdurur.
 */
@Injectable()
export class QuestionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Karar #91 · Sorularım: kişinin sorduğu sorular (en yeni önce). Bekleyen ve yayımlanmayan da görünür (yalnız sorana); ilan bugün
   * herkese açıksa bağlantı verilir. "Cevap bekleyen" sekmesi PENDING olanlar.
   */
  async mine(user: AuthUser, query: MyQuestionsQuery): Promise<MyQuestionsPage> {
    const pageSize = 20;
    const base = { askerId: user.id, ...OWN_QUESTION_WHERE } satisfies Prisma.ListingQuestionWhereInput;
    const where = query.tab === 'waiting' ? { ...base, status: 'PENDING' as const } : base;
    const [rows, all, waiting] = await Promise.all([
      this.prisma.listingQuestion.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          text: true,
          status: true,
          answer: true,
          answeredAt: true,
          createdAt: true,
          listing: { select: { number: true, title: true, ...PUBLIC_VISIBILITY_SELECT, photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } } } },
        },
      }),
      this.prisma.listingQuestion.count({ where: base }),
      this.prisma.listingQuestion.count({ where: { ...base, status: 'PENDING' } }),
    ]);
    return {
      items: rows.map((q) => ({
        id: q.id,
        text: q.text,
        status: q.status as MyQuestionsPage['items'][number]['status'], // geri çekilen `base` ile elendi
        answer: q.status === 'ANSWERED' ? q.answer : null,
        answeredAt: q.status === 'ANSWERED' ? (q.answeredAt?.toISOString() ?? null) : null,
        createdAt: q.createdAt.toISOString(),
        listing: {
          number: q.listing.number,
          title: q.listing.title,
          thumbUrl: q.listing.photos[0] ? photoUrl(q.listing.photos[0].id, 'sm') : null,
          open: isPubliclyVisible(q.listing),
        },
      })),
      total: query.tab === 'waiting' ? waiting : all,
      page: query.page,
      pageSize,
      counts: { all, waiting },
    };
  }

  async list(viewer: AuthUser | undefined, number: number, page: number): Promise<ListingQuestions> {
    const listing = await this.prisma.listing.findFirst({
      where: { AND: [{ number }, PUBLIC_LISTING_WHERE] },
      select: { id: true, ownerId: true, stock: true },
    });
    if (!listing) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');

    const isOwner = viewer?.id === listing.ownerId;
    const where = { listingId: listing.id, ...PUBLIC_QUESTION_WHERE } satisfies Prisma.ListingQuestionWhereInput;
    const [rows, total, mine, inbox] = await Promise.all([
      this.prisma.listingQuestion.findMany({
        where,
        orderBy: [{ answeredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * QUESTIONS_PAGE_SIZE,
        take: QUESTIONS_PAGE_SIZE,
        select: { id: true, text: true, answer: true, createdAt: true, answeredAt: true, askerId: true },
      }),
      this.prisma.listingQuestion.count({ where }),
      // Soranın yayımlanmamış soruları ve satıcının bekleyenleri yalnız ilk sayfada (sonraki sayfalar yalnız listeyi uzatır)
      viewer && !isOwner && page === 1
        ? this.prisma.listingQuestion.findMany({
            where: { listingId: listing.id, askerId: viewer.id, status: { in: ['PENDING', 'REMOVED'] } },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: OWN_QUESTIONS_LIMIT,
            select: { id: true, text: true, status: true, createdAt: true },
          })
        : [],
      isOwner && page === 1
        ? this.prisma.listingQuestion.findMany({
            where: { listingId: listing.id, ...PENDING_QUESTION_WHERE },
            // En eski önce: en uzun bekleyen önce cevaplansın
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: QUESTION_INBOX_LIMIT,
            select: { id: true, text: true, createdAt: true },
          })
        : [],
    ]);

    const askBlocked = isOwner ? 'OWN_LISTING' : listing.stock <= 0 ? 'SOLD_OUT' : null;
    return {
      answered: {
        items: rows.map((r) => toPublic(r, viewer)),
        total,
        page,
        pageSize: QUESTIONS_PAGE_SIZE,
      },
      mine: mine.map((q) => ({ id: q.id, text: q.text, status: q.status as OwnQuestion['status'], askedAt: q.createdAt.toISOString() })),
      inbox: inbox.map((q) => ({ id: q.id, text: q.text, askedAt: q.createdAt.toISOString() })),
      canAsk: askBlocked === null,
      askBlocked,
      canModerate: !isOwner && can(viewer, 'question.remove'),
    };
  }

  /**
   * Soru sorma. Sınırlar (soranın satırı kilitlenerek: aynı anda gelen istekler sırayla sayılır, sınır aşılamaz): aynı ilanda en
   * çok `QUESTION_PENDING_LIMIT` bekleyen soru, bütün ilanlarda saatte en çok `QUESTION_HOURLY_LIMIT` soru. Aynı metin aynı ilanda
   * zaten bekliyorsa yenisi açılmaz, o döner (çift tıklama).
   */
  async ask(user: AuthUser, number: number, input: AskQuestionInput): Promise<OwnQuestion> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${user.id}::uuid FOR UPDATE`;

      const listing = await tx.listing.findFirst({
        where: { AND: [{ number }, PUBLIC_LISTING_WHERE] },
        select: { id: true, ownerId: true, stock: true, title: true },
      });
      if (!listing) throw new ApiException(404, 'LISTING_NOT_FOUND', 'İlan bulunamadı');
      if (listing.ownerId === user.id) throw new ApiException(403, 'OWN_LISTING', 'Kendi ilanınıza soru soramazsınız.');
      if (listing.stock <= 0) throw new ApiException(409, 'LISTING_SOLD_OUT', 'Stoğu biten ilana soru sorulamaz.');

      const mine = { listingId: listing.id, askerId: user.id, status: 'PENDING' } as const;
      const same = await tx.listingQuestion.findFirst({
        where: { ...mine, text: input.text },
        select: { id: true, text: true, createdAt: true },
      });
      if (same) return toOwn(same);

      const hourAgo = new Date(Date.now() - 60 * 60_000);
      if ((await tx.listingQuestion.count({ where: { askerId: user.id, createdAt: { gte: hourAgo } } })) >= QUESTION_HOURLY_LIMIT) {
        throw new ApiException(
          429,
          'QUESTION_RATE_LIMIT',
          `Bir saatte en çok ${QUESTION_HOURLY_LIMIT} soru sorabilirsiniz. Biraz sonra yeniden deneyin.`,
        );
      }
      if ((await tx.listingQuestion.count({ where: mine })) >= QUESTION_PENDING_LIMIT) {
        throw new ApiException(
          409,
          'QUESTION_PENDING_LIMIT',
          `Bu ilanda cevap bekleyen ${QUESTION_PENDING_LIMIT} sorunuz var. Satıcı cevaplayınca ya da birini geri çekince yeni soru sorabilirsiniz.`,
        );
      }
      const created = await tx.listingQuestion.create({
        data: { listingId: listing.id, askerId: user.id, text: input.text },
        select: { id: true, text: true, createdAt: true },
      });
      await notify(
        tx,
        { userId: listing.ownerId, type: 'QUESTION_RECEIVED', subject: listing.title, targetId: created.id, at: created.createdAt },
        user.id,
      );
      return toOwn(created);
    });
  }

  /** Satıcının cevabı: yalnız ilan sahibi, yalnız bekleyen soruya, bir kez. Cevap soruyu herkese açar. */
  async answer(user: AuthUser, id: string, input: AnswerQuestionInput): Promise<PublicQuestion> {
    const q = await this.sellerQuestion(user, id);
    const answeredAt = new Date();
    const count = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.listingQuestion.updateMany({
        // Okuma ile yazma arasında ilan kapanmış ya da soran askıya alınmış olabilir: koşul yazımın kendisinde de aranır
        where: { id, status: 'PENDING', asker: { status: 'ACTIVE' }, listing: { ownerId: user.id, ...PUBLIC_LISTING_WHERE } },
        data: { status: 'ANSWERED', answer: input.text, answeredAt },
      });
      if (count === 1) {
        await notify(tx, { userId: q.askerId, type: 'QUESTION_ANSWERED', subject: q.listing.title, targetId: id, at: answeredAt }, user.id);
      }
      return count;
    });
    if (count === 0) throw await this.conflict(id);
    return { id, text: q.text, answer: input.text, askedAt: q.createdAt.toISOString(), answeredAt: answeredAt.toISOString(), mine: false };
  }

  /** Satıcı cevaplanmamış soruyu yayımlamaz (spam, yersiz soru). Zaten kaldırılmışsa bir şey olmaz. */
  async reject(user: AuthUser, id: string): Promise<void> {
    const q = await this.sellerQuestion(user, id, { allowRemoved: true });
    if (q.status === 'REMOVED') return;
    const { count } = await this.prisma.listingQuestion.updateMany({
      where: { id, status: 'PENDING', listing: { ownerId: user.id, ...PUBLIC_LISTING_WHERE } },
      data: { status: 'REMOVED', removedById: user.id, removedAt: new Date() },
    });
    if (count === 0) {
      const now = await this.prisma.listingQuestion.findUnique({ where: { id }, select: { status: true } });
      if (now?.status === 'ANSWERED') throw alreadyAnswered();
      if (now?.status === 'WITHDRAWN') throw withdrawn();
      if (now?.status !== 'REMOVED') throw notFound(); // bu arada ilan kapandı
    }
  }

  /**
   * Karar #127 · soran, cevaplanmamış sorusunu geri çeker; satıcının okumadığı bildirimi de kalkar. Kayıt silinmez: saatlik sınır
   * sor / geri çek ile aşılamasın. Başkasının sorusu 404; cevaplanan ya da kaldırılan soru 409.
   */
  async withdraw(user: AuthUser, id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.listingQuestion.updateMany({
        where: { id, askerId: user.id, status: 'PENDING' },
        data: { status: 'WITHDRAWN', removedById: user.id, removedAt: new Date() },
      });
      if (count === 0) {
        const now = await tx.listingQuestion.findUnique({ where: { id }, select: { status: true, askerId: true } });
        if (now?.askerId !== user.id) throw notFound();
        if (now.status === 'WITHDRAWN') return;
        throw now.status === 'ANSWERED' ? alreadyAnswered() : removed();
      }
      await tx.notification.deleteMany({ where: { type: 'QUESTION_RECEIVED', targetId: id, readAt: null } });
    });
  }

  /**
   * Moderatör ve yönetici her soruyu (cevaplanmış ya da bekleyen) gerekçeyle kaldırır; ilanın durumu fark etmez. İşlem geçmişine
   * yazılır: soru ve cevabın o anki metni, ilan numarası, yapan. Zaten kaldırılmışsa bir şey olmaz (kayıt da yazılmaz).
   */
  async remove(staff: AuthUser, id: string, reason: string): Promise<void> {
    await this.prisma.$transaction((tx) => this.removeTx(tx, staff, id, reason));
  }

  /** Kaldırma, çağıranın işleminde (şikâyet kararı, karar #128). Sorunun açık şikâyetleri "işlem yapıldı" olarak kapanır. */
  async removeTx(tx: Prisma.TransactionClient, staff: AuthUser, id: string, reason: string): Promise<void> {
    // Satır kilitlenir: aynı anda gelen cevap beklesin, işlem geçmişine yazılan önceki durum ve cevap kaldırılanla aynı olsun
    await tx.$queryRaw`SELECT 1 FROM "ListingQuestion" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const q = await tx.listingQuestion.findUnique({
      where: { id },
      select: { status: true, text: true, answer: true, listing: { select: { number: true, ownerId: true } } },
    });
    if (!q) throw notFound();
    // Cevabı kendisi yazdı: kendi ürününün değerlendirmesinde olduğu gibi başka bir yetkili karar verir (karar #128)
    if (q.listing.ownerId === staff.id) {
      throw new ApiException(403, 'OWN_LISTING', 'Kendi ilanınızdaki soruyu kaldıramazsınız; başka bir yetkili incelemeli');
    }
    if (q.status === 'REMOVED' || q.status === 'WITHDRAWN') return;
    const now = new Date();
    await tx.listingQuestion.update({
      where: { id },
      data: { status: 'REMOVED', removedById: staff.id, removedAt: now, removeReason: reason },
    });
    await tx.auditLog.create({
      data: {
        actorId: staff.id,
        action: 'question.remove',
        targetType: AUDIT_TARGET,
        targetId: id,
        reason,
        metadata: {
          actor: { name: `${staff.firstName} ${staff.lastName}`, email: staff.email },
          listingNumber: q.listing.number,
          previousStatus: q.status,
          question: q.text,
          answer: q.answer,
        } satisfies Prisma.InputJsonValue,
      },
    });
    await resolveOpenReports(tx, { targetType: 'QUESTION', questionId: id }, 'ACTIONED', reason, staff.id, now);
  }

  /**
   * Satıcının sorusu: ilan onun ve herkese açık; değilse 404. Soranı askıdaki soru da 404: satıcının kutusunda görünmez, askı kalkınca
   * geri gelir ("kaldırıldı" denmez). Kaldırılmış soru 409 (reddetmede serbest).
   */
  private async sellerQuestion(user: AuthUser, id: string, { allowRemoved = false } = {}) {
    const q = await this.prisma.listingQuestion.findUnique({ where: { id }, select: SELLER_QUESTION_SELECT });
    // Soranı askıdaki soru, durumu ne olursa olsun yokmuş gibi (durumu da ele verilmez)
    if (!q || q.listing.ownerId !== user.id || !isPubliclyVisible(q.listing) || q.asker.status !== 'ACTIVE') throw notFound();
    if (q.status === 'ANSWERED') throw alreadyAnswered();
    if (q.status === 'WITHDRAWN') throw withdrawn();
    if (q.status === 'REMOVED') {
      if (allowRemoved) return q;
      throw removed();
    }
    return q;
  }

  /** Koşullu yazım tutmadıysa (başka bir işlem önce davrandı) nedenini söyler */
  private async conflict(id: string): Promise<ApiException> {
    const now = await this.prisma.listingQuestion.findUnique({ where: { id }, select: { status: true } });
    if (now?.status === 'ANSWERED') return alreadyAnswered();
    if (now?.status === 'REMOVED') return removed();
    if (now?.status === 'WITHDRAWN') return withdrawn();
    // Hâlâ bekliyor: bu arada ilan kapandı ya da soran askıya alındı
    return notFound();
  }
}

function toPublic(
  r: { id: string; text: string; answer: string | null; createdAt: Date; answeredAt: Date | null; askerId: string },
  viewer: AuthUser | undefined,
): PublicQuestion {
  return {
    id: r.id,
    text: r.text,
    // PUBLIC_QUESTION_WHERE cevaplanmış soruyu getirir; CHECK kısıtı cevabı ve tarihini birlikte zorunlu tutar
    answer: r.answer as string,
    askedAt: r.createdAt.toISOString(),
    answeredAt: (r.answeredAt as Date).toISOString(),
    mine: r.askerId === viewer?.id,
  };
}

function toOwn(q: { id: string; text: string; createdAt: Date }): OwnQuestion {
  return { id: q.id, text: q.text, status: 'PENDING', askedAt: q.createdAt.toISOString() };
}
