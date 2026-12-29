import { Injectable } from '@nestjs/common';
import {
  can,
  LISTING_TRANSITIONS,
  checkUserAction,
  REPORT_AUDIT_ACTIONS,
  REPORT_CASES_PAGE_SIZE,
  REPORT_DAILY_LIMIT,
  REPORT_MESSAGES_MAX,
  REPORT_PRIORITY_REPORTERS,
  REPORT_STATUSES,
  type BulkCloseReportsInput,
  type BulkResult,
  type CreateReportBody,
  type CreateReportResult,
  type MyOpenReports,
  foldForSearch,
  type ReportCaseDetail,
  type ReportCaseItem,
  type ReportCasesPage,
  type ReportCasesQuery,
  type ReportDecisionEntry,
  type ReportDecisionInput,
  type ReportEntry,
  type ReportReason,
  type ReportStatus,
  type ReportTarget,
  type Permission,
  type Role,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { runBulk } from '../common/run-bulk.js';
import { searchTerms } from '../common/like.js';
import { foldedSql, likePattern } from '../orders/package-view.js';
import { dayEnd, dayStart } from '../common/istanbul-day.js';
import type { AuthUser } from '../auth/decorators.js';
import { requireRecentAuth } from '../auth/roles.guard.js';
import { AdminUsersService } from '../admin-users/admin-users.service.js';
import { ModerationService } from '../moderation/moderation.service.js';
import { QuestionsService } from '../questions/questions.service.js';
import { ReviewsService } from '../reviews/reviews.service.js';
import { reviewPhotoUrl } from '../reviews/review-view.js';
import { PHOTO_ORDER, listingNotFound, photoUrl } from '../listings/listings.service.js';
import { PUBLIC_VISIBILITY_SELECT, isPubliclyVisible } from '../listings/listing-visibility.js';
import { PUBLIC_QUESTION_WHERE } from '../questions/question-visibility.js';
import { resolveOpenReports } from './report-closing.js';

type Tx = Prisma.TransactionClient;

const DAY_MS = 24 * 60 * 60 * 1000;
const AUDIT_TARGET = 'report';

/** Karar #104 · "işlem yap" kararı içeriği kaldırır ya da hesabı askıya alır: şikâyet yetkisinin yanında o işin yetkisi de gerekir */
const ACTION_PERMISSION: Record<ReportTarget, Permission> = {
  LISTING: 'listing.remove',
  REVIEW: 'review.remove',
  QUESTION: 'question.remove',
  CONVERSATION: 'user.suspend',
};
/** Karar verilirken kilitlenen içerik (konuşmada karar kişiyle ilgilidir, konuşma değişmez) */
const CONTENT_TABLE: Record<ReportTarget, Prisma.Sql | null> = {
  LISTING: Prisma.sql`"Listing"`,
  REVIEW: Prisma.sql`"Review"`,
  QUESTION: Prisma.sql`"ListingQuestion"`,
  CONVERSATION: null,
};
const ACTION_FORBIDDEN: Record<ReportTarget, string> = {
  LISTING: 'İlanı yayından kaldırma yetkiniz yok',
  REVIEW: 'Yorumu kaldırma yetkiniz yok',
  QUESTION: 'Soruyu kaldırma yetkiniz yok',
  CONVERSATION: 'Hesabı askıya alma yetkiniz yok',
};
/** Ekip üyesinin hesabına yalnız Sistem Yöneticisi işlem yapar */
const staffOnly = (viewer: AuthUser, person: { role: Role }) => person.role !== 'MEMBER' && viewer.role !== 'ADMIN';
const DETAIL_PHOTOS = 8;

const reviewNotFound = () => new ApiException(404, 'REVIEW_NOT_FOUND', 'Değerlendirme bulunamadı');
const questionNotFound = () => new ApiException(404, 'QUESTION_NOT_FOUND', 'Soru bulunamadı');
const conversationNotFound = () => new ApiException(404, 'CONVERSATION_NOT_FOUND', 'Konuşma bulunamadı');
const caseNotFound = () => new ApiException(404, 'REPORT_CASE_NOT_FOUND', 'Şikâyet bulunamadı');

const PERSON_SELECT = { id: true, firstName: true, lastName: true, email: true } as const;
const personView = (u: { id: string; firstName: string; lastName: string; email: string }) => ({
  id: u.id,
  name: `${u.firstName} ${u.lastName}`,
  email: u.email,
});

/** Hedefin şikâyetleri: ilan şikâyeti ilanın kimliğiyle, ötekiler kendi kimlikleriyle */
/**
 * Vakanın şikâyetleri. Konuşma vakası kişi kişidir: iki taraf birbirini şikâyet ederse iki ayrı vaka olur (karar ve askı yalnız o kişi
 * hakkındakilere uygulanır); kişi verilmezse 400. İlan ve değerlendirmede şikâyet edilen zaten tektir (sahibi / yazarı).
 */
function targetWhere(type: ReportTarget, targetId: string, personId?: string): Prisma.ReportWhereInput {
  if (type === 'LISTING') return { targetType: 'LISTING', listingId: targetId };
  if (type === 'REVIEW') return { targetType: 'REVIEW', reviewId: targetId };
  if (type === 'QUESTION') return { targetType: 'QUESTION', questionId: targetId };
  if (!personId) throw new ApiException(400, 'VALIDATION_ERROR', 'Kişi eksik', { kisi: ['Kişi eksik'] });
  return { targetType: 'CONVERSATION', conversationId: targetId, reportedUserId: personId };
}

/** Nedenleri sayıya göre (eşitlikte ilk görülen önce) */
function countReasons(reasons: ReportReason[]): { reason: ReportReason; count: number }[] {
  const m = new Map<ReportReason, number>();
  for (const r of reasons) m.set(r, (m.get(r) ?? 0) + 1);
  return [...m.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

/** Gönderilen gövdenin hedefi (yarışta var olan şikâyeti bulmak için) */
function bodyWhere(body: CreateReportBody): Prisma.ReportWhereInput {
  if (body.type === 'LISTING') return { targetType: 'LISTING', listing: { number: body.listingNo } };
  if (body.type === 'REVIEW') return { targetType: 'REVIEW', reviewId: body.reviewId };
  if (body.type === 'QUESTION') return { targetType: 'QUESTION', questionId: body.questionId };
  return { targetType: 'CONVERSATION', conversationId: body.conversationId };
}

interface CaseRow {
  status: ReportStatus;
  type: ReportTarget;
  targetId: string;
  resolvedAt: Date | null;
  reports: number;
  reporters: number;
  firstAt: Date;
  lastAt: Date;
  resolvedById: string | null;
  resolution: string | null;
  personId: string;
  listingId: string;
  reasons: ReportReason[];
}

/**
 * Karar #89 · Şikâyetler. Üye ilanı, değerlendirmeyi ya da konuşmadaki karşı tarafı şikâyet eder; yetkili şikâyetleri hedef hedef
 * ("vaka") görür ve tek kararla kapatır. İşlem (kaldırma, askı) ilgili ekranın kendi kodu ile AYNI işlemde yapılır: kurallar
 * (sürüm, durum, kendi ilanı) tek yerde kalır.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly moderation: ModerationService,
    private readonly reviews: ReviewsService,
    private readonly questions: QuestionsService,
    private readonly users: AdminUsersService,
  ) {}

  // ───────────────────────── Üye ─────────────────────────

  async create(user: AuthUser, body: CreateReportBody): Promise<CreateReportResult> {
    try {
      return await this.prisma.$transaction((tx) => this.createTx(tx, user, body));
    } catch (e) {
      // Aynı şikâyet aynı anda iki kez geldi: ikincisi ilkini döner
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const same = await this.prisma.report.findFirst({
          where: { reporterId: user.id, status: 'OPEN', ...bodyWhere(body) },
          select: { id: true },
        });
        if (same) return { id: same.id, created: false };
      }
      throw e;
    }
  }

  private async createTx(tx: Tx, user: AuthUser, body: CreateReportBody): Promise<CreateReportResult> {
    const me = user.id;
    // Kullanıcı satırı kilitlenir: aynı anda gelen şikâyetler günlük sınırı birlikte aşamasın
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${me}::uuid FOR UPDATE`;

    const target = await this.resolveTarget(tx, me, body);
    if (body.type === 'CONVERSATION' && body.block) {
      await tx.block.createMany({ data: [{ blockerId: me, blockedId: target.reportedUserId }], skipDuplicates: true });
    }

    const existing = await tx.report.findFirst({
      where: { ...targetWhere(target.type, target.targetId, target.reportedUserId), reporterId: me, status: 'OPEN' },
      select: { id: true },
    });
    if (existing) return { id: existing.id, created: false };

    const today = await tx.report.count({ where: { reporterId: me, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
    if (today >= REPORT_DAILY_LIMIT) {
      throw new ApiException(429, 'REPORT_DAILY_LIMIT', `Bir günde en çok ${REPORT_DAILY_LIMIT} şikâyet gönderebilirsiniz.`);
    }

    const created = await tx.report.create({
      data: {
        targetType: target.type,
        listingId: target.listingId,
        reviewId: target.type === 'REVIEW' ? target.targetId : null,
        conversationId: target.type === 'CONVERSATION' ? target.targetId : null,
        questionId: target.type === 'QUESTION' ? target.targetId : null,
        reporterId: me,
        reportedUserId: target.reportedUserId,
        reason: body.reason,
        description: body.description ?? null,
      },
      select: { id: true },
    });
    return { id: created.id, created: true };
  }

  /**
   * Şikâyet edilebilir hedef. Görünmeyen hedef, yoksa aynı 404 (varlığı ele verilmez):
   * ilan herkese açık olmalı, değerlendirme yayında ve yazarı aktif olmalı, soru yayımlanmış ve ilanı açık olmalı, konuşmada taraf olunmalı.
   */
  private async resolveTarget(
    tx: Tx,
    me: string,
    body: CreateReportBody,
  ): Promise<{ type: ReportTarget; targetId: string; listingId: string; reportedUserId: string }> {
    if (body.type === 'LISTING') {
      const l = await tx.listing.findUnique({
        where: { number: body.listingNo },
        select: { id: true, ownerId: true, ...PUBLIC_VISIBILITY_SELECT },
      });
      if (!l || !isPubliclyVisible(l)) throw listingNotFound();
      if (l.ownerId === me) throw new ApiException(400, 'OWN_LISTING', 'Kendi ilanınızı şikâyet edemezsiniz');
      return { type: 'LISTING', targetId: l.id, listingId: l.id, reportedUserId: l.ownerId };
    }
    if (body.type === 'REVIEW') {
      const r = await tx.review.findUnique({
        where: { id: body.reviewId },
        select: { id: true, listingId: true, authorId: true, status: true, author: { select: { status: true } } },
      });
      if (!r || r.status !== 'PUBLISHED' || r.author.status !== 'ACTIVE') throw reviewNotFound();
      if (r.authorId === me) throw new ApiException(400, 'OWN_REVIEW', 'Kendi değerlendirmenizi şikâyet edemezsiniz');
      return { type: 'REVIEW', targetId: r.id, listingId: r.listingId, reportedUserId: r.authorId };
    }
    if (body.type === 'QUESTION') {
      const q = await tx.listingQuestion.findFirst({
        where: { id: body.questionId, ...PUBLIC_QUESTION_WHERE },
        select: { id: true, listingId: true, askerId: true, listing: { select: PUBLIC_VISIBILITY_SELECT } },
      });
      if (!q || !isPubliclyVisible(q.listing)) throw questionNotFound();
      if (q.askerId === me) throw new ApiException(400, 'OWN_QUESTION', 'Kendi sorunuzu şikâyet edemezsiniz');
      return { type: 'QUESTION', targetId: q.id, listingId: q.listingId, reportedUserId: q.askerId };
    }
    const c = await tx.conversation.findFirst({
      where: { id: body.conversationId, OR: [{ buyerId: me }, { sellerId: me }] },
      select: { id: true, listingId: true, buyerId: true, sellerId: true },
    });
    if (!c) throw conversationNotFound();
    const other = c.buyerId === me ? c.sellerId : c.buyerId;
    const wrote = await tx.message.count({ where: { conversationId: c.id, senderId: other }, take: 1 });
    if (!wrote) {
      throw new ApiException(409, 'NOTHING_TO_REPORT', 'Bu kişi size henüz mesaj yazmadı; şikâyet edilecek bir mesaj yok.');
    }
    return { type: 'CONVERSATION', targetId: c.id, listingId: c.listingId, reportedUserId: other };
  }

  /** Üyenin açık şikâyetleri (düğmede "Şikâyet ettin"). Günlük sınır yüzünden sayı küçüktür; yine de en yeni 500 ile sınırlı. */
  async myOpen(user: AuthUser): Promise<MyOpenReports> {
    const rows = await this.prisma.report.findMany({
      where: { reporterId: user.id, status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: { targetType: true, reviewId: true, conversationId: true, questionId: true, listing: { select: { number: true } } },
    });
    const out: MyOpenReports = { listings: [], reviews: [], questions: [], conversations: [] };
    for (const r of rows) {
      if (r.targetType === 'LISTING') out.listings.push(r.listing.number);
      else if (r.targetType === 'REVIEW' && r.reviewId) out.reviews.push(r.reviewId);
      else if (r.questionId) out.questions.push(r.questionId);
      else if (r.conversationId) out.conversations.push(r.conversationId);
    }
    return out;
  }

  // ───────────────────────── Yönetim ─────────────────────────

  /** Tarih süzgeci (karar #94): bu günlerde gelen şikâyet */
  private inRangeSql(q: ReportCasesQuery): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (q.from) parts.push(Prisma.sql`r."createdAt" >= ${dayStart(q.from)}`);
    if (q.to) parts.push(Prisma.sql`r."createdAt" < ${dayEnd(q.to)}`);
    return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
  }

  /** Aramaya ve türe uyan şikâyetler (SQL parçası, "r" şikâyet, "l" ilan, "u" şikâyet edilen) */
  private filterSql(viewer: AuthUser, q: ReportCasesQuery): Prisma.Sql {
    // Konuşmada şikâyet eden karşı taraftır: vakanın varlığı onu ele verir, bu yüzden şikâyet edilen yetkiliye hiç gösterilmez (karar #96)
    const parts: Prisma.Sql[] = [Prisma.sql`NOT (r."targetType" = 'CONVERSATION' AND r."reportedUserId" = ${viewer.id}::uuid)`];
    if (q.type) parts.push(Prisma.sql`r."targetType" = ${q.type}::"ReportTarget"`);
    for (const term of searchTerms(q.q)) {
      const like = likePattern(foldForSearch(term));
      const number = /^\d{1,9}$/.test(term) ? Number(term) : null;
      parts.push(Prisma.sql`(${foldedSql(Prisma.sql`l."title"`)} LIKE ${like} OR ${foldedSql(Prisma.sql`u."firstName"`)} LIKE ${like}
        OR ${foldedSql(Prisma.sql`u."lastName"`)} LIKE ${like} OR ${foldedSql(Prisma.sql`u."email"`)} LIKE ${like}${number !== null ? Prisma.sql` OR l."number" = ${number}` : Prisma.empty})`);
    }
    return Prisma.sql`AND ${Prisma.join(parts, ' AND ')}`;
  }

  /**
   * Kuyruk: şikâyetler hedef hedef toplanır. Açık vakada `REPORT_PRIORITY_REPORTERS` ve üstü farklı kişinin şikâyet ettiği önce,
   * sonra en eski şikâyet önce. Kapanan vakalar (bir kararla birlikte kapanan şikâyetler) en yeni karar önce.
   */
  async list(viewer: AuthUser, q: ReportCasesQuery): Promise<ReportCasesPage> {
    const filter = this.filterSql(viewer, q);
    // Tarih vakayı seçer, kısaltmaz: aralıkta en az bir şikâyeti olan vaka bütün şikâyetleriyle gösterilir
    const inRange = this.inRangeSql(q);
    const from = Prisma.sql`FROM "Report" r JOIN "Listing" l ON l."id" = r."listingId" JOIN "User" u ON u."id" = r."reportedUserId"`;
    const order =
      q.status === 'OPEN'
        ? Prisma.sql`(count(DISTINCT r."reporterId") >= ${REPORT_PRIORITY_REPORTERS}) DESC, min(r."createdAt") ASC, 2`
        : q.status === 'ALL'
          ? Prisma.sql`(r."status" = 'OPEN') DESC, max(r."createdAt") DESC, 2, r."reportedUserId"`
          : Prisma.sql`r."resolvedAt" DESC, 2`;

    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<CaseRow[]>`
        SELECT r."targetType" AS "type", COALESCE(r."reviewId", r."conversationId", r."questionId", r."listingId") AS "targetId", r."resolvedAt",
          count(*)::int AS "reports", count(DISTINCT r."reporterId")::int AS "reporters",
          min(r."createdAt") AS "firstAt", max(r."createdAt") AS "lastAt",
          (array_agg(r."resolvedById"))[1] AS "resolvedById", (array_agg(r."resolution"))[1] AS "resolution",
          r."reportedUserId" AS "personId", r."status"::text AS "status",
          (array_agg(r."listingId"))[1] AS "listingId",
          array_agg(r."reason"::text ORDER BY r."createdAt") AS "reasons"
        ${from}
        WHERE ${q.status === 'ALL' ? Prisma.sql`TRUE` : Prisma.sql`r."status" = ${q.status}::"ReportStatus"`} ${filter}
        GROUP BY 1, 2, 3, r."reportedUserId", r."status"
        HAVING bool_or(${inRange})
        ORDER BY ${order}
        LIMIT ${REPORT_CASES_PAGE_SIZE} OFFSET ${(q.page - 1) * REPORT_CASES_PAGE_SIZE}`,
      this.prisma.$queryRaw<{ status: ReportStatus; cases: number }[]>`
        SELECT r."status", count(DISTINCT (r."targetType", COALESCE(r."reviewId", r."conversationId", r."questionId", r."listingId"),
          COALESCE(r."resolvedAt", 'epoch'::timestamp), r."reportedUserId"))::int AS "cases"
        ${from}
        WHERE ${inRange} ${filter}
        GROUP BY 1`,
    ]);

    const counts = Object.fromEntries(REPORT_STATUSES.map((s) => [s, 0])) as Record<ReportStatus, number>;
    for (const c of countRows) counts[c.status] = c.cases;

    const listingIds = [...new Set(rows.map((r) => r.listingId))];
    const reviewIds = rows.filter((r) => r.type === 'REVIEW').map((r) => r.targetId);
    const questionIds = rows.filter((r) => r.type === 'QUESTION').map((r) => r.targetId);
    const userIds = [...new Set(rows.flatMap((r) => [r.personId, ...(r.resolvedById ? [r.resolvedById] : [])]))];
    const [listings, reviews, questions, users] = await Promise.all([
      this.prisma.listing.findMany({
        where: { id: { in: listingIds } },
        select: { id: true, number: true, title: true, photos: { orderBy: PHOTO_ORDER, take: 1, select: { id: true } } },
      }),
      this.prisma.review.findMany({ where: { id: { in: reviewIds } }, select: { id: true, itemTitle: true, comment: true, rating: true } }),
      this.prisma.listingQuestion.findMany({ where: { id: { in: questionIds } }, select: { id: true, text: true } }),
      this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { ...PERSON_SELECT, status: true } }),
    ]);
    const listingBy = new Map(listings.map((l) => [l.id, l]));
    const reviewBy = new Map(reviews.map((r) => [r.id, r]));
    const questionBy = new Map(questions.map((q) => [q.id, q.text]));
    const userBy = new Map(users.map((u) => [u.id, u]));

    const items: ReportCaseItem[] = rows.map((r) => {
      const l = listingBy.get(r.listingId)!;
      const review = r.type === 'REVIEW' ? reviewBy.get(r.targetId) : undefined;
      const person = userBy.get(r.personId)!;
      const resolver = r.resolvedById ? userBy.get(r.resolvedById) : undefined;
      return {
        type: r.type,
        targetId: r.targetId,
        status: r.status,
        reports: r.reports,
        reporters: r.reporters,
        priority: r.status === 'OPEN' && r.reporters >= REPORT_PRIORITY_REPORTERS,
        reasons: countReasons(r.reasons),
        firstAt: r.firstAt.toISOString(),
        lastAt: r.lastAt.toISOString(),
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        resolvedBy: resolver ? `${resolver.firstName} ${resolver.lastName}` : null,
        resolution: r.resolution,
        subject: {
          title: review?.itemTitle ?? l.title,
          listingNumber: l.number,
          thumbUrl: l.photos[0] ? photoUrl(l.photos[0].id, 'sm') : null,
          excerpt: review?.comment ?? (r.type === 'QUESTION' ? questionBy.get(r.targetId) : null) ?? null,
          rating: review?.rating ?? null,
          person: { ...personView(person), status: person.status },
        },
      };
    });

    const total = q.status === 'ALL' ? Object.values(counts).reduce((a, b) => a + b, 0) : counts[q.status];
    return { items, total, page: q.page, pageSize: REPORT_CASES_PAGE_SIZE, counts };
  }

  async detail(viewer: AuthUser, type: ReportTarget, targetId: string, personParam?: string): Promise<ReportCaseDetail> {
    if (type === 'CONVERSATION' && personParam === viewer.id) throw caseNotFound(); // listede de yok (filterSql)
    const reports = await this.prisma.report.findMany({
      where: targetWhere(type, targetId, personParam),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        reason: true,
        description: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        createdAt: true,
        listingId: true,
        reportedUserId: true,
        reporterId: true,
        reporter: { select: PERSON_SELECT },
        resolvedBy: { select: { firstName: true, lastName: true } },
      },
    });
    if (!reports.length) throw caseNotFound();
    const last = reports[reports.length - 1]!;
    const listingId = last.listingId;
    const personId = last.reportedUserId;

    const [listing, person, review, question, conversation, past] = await Promise.all([
      this.prisma.listing.findUniqueOrThrow({
        where: { id: listingId },
        select: {
          id: true,
          number: true,
          title: true,
          status: true,
          price: true,
          description: true,
          city: true,
          ownerId: true,
          updatedAt: true,
          owner: { select: PERSON_SELECT },
          category: { select: { name: true, parent: { select: { name: true } } } },
          photos: { orderBy: PHOTO_ORDER, take: DETAIL_PHOTOS, select: { id: true } },
        },
      }),
      this.prisma.user.findUniqueOrThrow({ where: { id: personId }, select: { ...PERSON_SELECT, status: true, role: true, createdAt: true } }),
      type === 'REVIEW'
        ? this.prisma.review.findUnique({
            where: { id: targetId },
            select: {
              id: true,
              rating: true,
              comment: true,
              status: true,
              itemTitle: true,
              reply: true,
              createdAt: true,
              editedAt: true,
              photos: { orderBy: { sortOrder: 'asc' }, select: { id: true } },
            },
          })
        : null,
      type === 'QUESTION'
        ? this.prisma.listingQuestion.findUnique({
            where: { id: targetId },
            select: { id: true, text: true, answer: true, status: true, createdAt: true, answeredAt: true },
          })
        : null,
      type === 'CONVERSATION' ? this.conversationView(targetId, last.createdAt) : null,
      this.prisma.$queryRaw<{ cases: number; actioned: number }[]>`
        SELECT count(DISTINCT ("targetType", COALESCE("reviewId", "conversationId", "questionId", "listingId"), COALESCE("resolvedAt", 'epoch'::timestamp)))::int AS "cases",
          count(DISTINCT ("targetType", COALESCE("reviewId", "conversationId", "questionId", "listingId"), "resolvedAt"))
            FILTER (WHERE "status" = 'ACTIONED')::int AS "actioned"
        FROM "Report" WHERE "reportedUserId" = ${personId}::uuid`,
    ]);
    if ((type === 'REVIEW' && !review) || (type === 'QUESTION' && !question)) throw caseNotFound();

    // Şikâyet edilen, kimin şikâyet ettiğini görmez; açıklama da onu ele verebilir (karar #96)
    const aboutViewer = personId === viewer.id;
    const entry = (r: (typeof reports)[number]): ReportEntry => ({
      id: r.id,
      reason: r.reason,
      description: aboutViewer ? null : r.description,
      reporter: aboutViewer ? null : personView(r.reporter),
      createdAt: r.createdAt.toISOString(),
    });
    const open = reports.filter((r) => r.status === 'OPEN');
    const batches = new Map<number, ReportDecisionEntry>();
    for (const r of reports) {
      if (r.status === 'OPEN' || !r.resolvedAt) continue;
      const key = r.resolvedAt.getTime();
      let b = batches.get(key);
      if (!b) {
        b = {
          status: r.status,
          resolvedAt: r.resolvedAt.toISOString(),
          resolvedBy: r.resolvedBy ? `${r.resolvedBy.firstName} ${r.resolvedBy.lastName}` : null,
          resolution: r.resolution,
          reports: [],
        };
        batches.set(key, b);
      }
      b.reports.push(entry(r));
    }

    // Kendisi hakkında, kendi açık şikâyeti olan ya da tarafı olduğu konuşmadaki vakaya karar veremez (çıkar çatışması)
    const own =
      personId === viewer.id ||
      open.some((r) => r.reporterId === viewer.id) ||
      (type === 'QUESTION' && listing.ownerId === viewer.id) || // cevabı yazan kendisi
      (conversation !== null && (conversation.buyer.id === viewer.id || conversation.seller.id === viewer.id));
    const version =
      type === 'LISTING' ? listing.updatedAt : type === 'REVIEW' ? (review!.editedAt ?? review!.createdAt) : last.createdAt; // yayımlanmış soru ve cevabı değişmez
    let actionBlock: ReportCaseDetail['actionBlock'] = null;
    if (own) actionBlock = 'OWN';
    else if (!can(viewer, ACTION_PERMISSION[type]) || (type === 'CONVERSATION' && staffOnly(viewer, person))) actionBlock = 'ROLE';
    else if (type === 'LISTING' && !LISTING_TRANSITIONS.REMOVE.from.includes(listing.status)) actionBlock = 'STATE';
    else if (type === 'REVIEW' && review!.status !== 'PUBLISHED') actionBlock = 'STATE';
    else if (type === 'QUESTION' && question!.status !== 'ANSWERED') actionBlock = 'STATE';
    else if (type === 'CONVERSATION' && checkUserAction('SUSPEND', person, viewer) !== null) actionBlock = 'STATE';

    return {
      type,
      targetId,
      upTo: open.length ? open[open.length - 1]!.createdAt.toISOString() : null,
      version: version.toISOString(),
      actionBlock,
      canDecide: !own && can(viewer, 'report.decide'),
      person: {
        ...personView(person),
        status: person.status,
        memberSince: person.createdAt.toISOString(),
        past: past[0] ?? { cases: 0, actioned: 0 },
      },
      listing: {
        id: listing.id,
        number: listing.number,
        title: listing.title,
        status: listing.status,
        price: listing.price === null ? null : listing.price.toNumber(),
        description: listing.description,
        categoryPath: listing.category ? [listing.category.parent?.name, listing.category.name].filter(Boolean).join(' › ') : null,
        city: listing.city,
        photos: listing.photos.map((p) => ({ id: p.id, url: photoUrl(p.id, 'lg'), thumbUrl: photoUrl(p.id, 'sm') })),
        seller: personView(listing.owner),
      },
      review: review && {
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        status: review.status,
        itemTitle: review.itemTitle,
        reply: review.reply,
        photos: review.photos.map((p) => ({ id: p.id, url: reviewPhotoUrl(p.id, 'lg'), thumbUrl: reviewPhotoUrl(p.id, 'sm') })),
        createdAt: review.createdAt.toISOString(),
        editedAt: review.editedAt?.toISOString() ?? null,
      },
      question: question && {
        id: question.id,
        text: question.text,
        answer: question.answer,
        status: question.status,
        askedAt: question.createdAt.toISOString(),
        answeredAt: question.answeredAt?.toISOString() ?? null,
      },
      conversation,
      open: open.map(entry),
      history: [...batches.values()].sort((a, b) => b.resolvedAt.localeCompare(a.resolvedAt)),
    };
  }

  /**
   * Şikâyet edilen konuşma: yalnız son şikâyetin anına kadar yazılan mesajlar (şikâyetten sonraki yazışma yetkiliye açılmaz),
   * en yeni `REPORT_MESSAGES_MAX` tanesi. Taraflardan birinin "Konuşmayı sil"i yetkilinin görünümünü etkilemez.
   */
  private async conversationView(id: string, until: Date): Promise<ReportCaseDetail['conversation']> {
    const c = await this.prisma.conversation.findUnique({
      where: { id },
      select: { id: true, buyerId: true, buyer: { select: PERSON_SELECT }, seller: { select: PERSON_SELECT } },
    });
    if (!c) throw caseNotFound();
    const rows = await this.prisma.message.findMany({
      where: { conversationId: id, createdAt: { lte: until } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: REPORT_MESSAGES_MAX + 1,
      select: { id: true, senderId: true, body: true, createdAt: true },
    });
    return {
      id: c.id,
      buyer: personView(c.buyer),
      seller: personView(c.seller),
      messages: rows
        .slice(0, REPORT_MESSAGES_MAX)
        .reverse()
        .map((m) => ({ id: m.id, from: m.senderId === c.buyerId ? 'buyer' : 'seller', body: m.body, createdAt: m.createdAt.toISOString() })),
      truncated: rows.length > REPORT_MESSAGES_MAX,
    };
  }

  /**
   * Karar. Hedefin açık şikâyetleri kilitlenir; yalnız moderatörün gördüğü ana (`upTo`) kadar gelenler kapanır. İşlemde içerik
   * ilgili servisin kendi kuralıyla kaldırılır / hesap askıya alınır (aynı işlemde; o servis hedefin bütün açık şikâyetlerini
   * "işlem yapıldı" olarak kapatır: içerik kalktıktan sonra açık kalan şikâyetin anlamı yok).
   */
  async decide(
    viewer: AuthUser,
    type: ReportTarget,
    targetId: string,
    input: ReportDecisionInput,
    personParam?: string,
  ): Promise<ReportCaseDetail> {
    await this.prisma.$transaction((tx) => this.decideTx(tx, viewer, type, targetId, input, personParam));
    return this.detail(viewer, type, targetId, personParam);
  }

  /** Karar #129 · seçilen açık vakaları aynı gerekçeyle kapatır; her vaka kendi işleminde, tek tek kapatmakla aynı kural ve kayıt */
  async closeMany(viewer: AuthUser, input: BulkCloseReportsInput): Promise<BulkResult> {
    return runBulk(
      input.items,
      (i) => `${i.type}:${i.targetId}:${i.personId}`,
      (i) =>
        this.prisma.$transaction((tx) =>
          this.decideTx(tx, viewer, i.type, i.targetId, { decision: 'CLOSE', reason: input.reason, upTo: i.upTo, version: i.upTo }, i.personId),
        ),
    );
  }

  private async decideTx(
    tx: Tx,
    viewer: AuthUser,
    type: ReportTarget,
    targetId: string,
    input: ReportDecisionInput,
    personParam?: string,
  ): Promise<void> {
    if (type === 'CONVERSATION' && personParam === viewer.id) throw caseNotFound();
    const where = targetWhere(type, targetId, personParam);
    // Kilit sırası her ekranda aynı: önce içerik, sonra şikâyetleri. İçeriği kendi ekranından kaldıran yetkiliyle karşılıklı beklenmez
    const target = CONTENT_TABLE[type];
    if (target) await tx.$queryRaw`SELECT 1 FROM ${target} WHERE "id" = ${targetId}::uuid FOR UPDATE`;
    const lockCol =
      type === 'LISTING'
        ? Prisma.sql`"listingId"`
        : type === 'REVIEW'
          ? Prisma.sql`"reviewId"`
          : type === 'QUESTION'
            ? Prisma.sql`"questionId"`
            : Prisma.sql`"conversationId"`;
    await tx.$queryRaw`SELECT 1 FROM "Report" WHERE ${lockCol} = ${targetId}::uuid AND "targetType" = ${type}::"ReportTarget"
      AND "status" = 'OPEN' ${type === 'CONVERSATION' ? Prisma.sql`AND "reportedUserId" = ${personParam}::uuid` : Prisma.empty} FOR UPDATE`;
    const open = await tx.report.findMany({
      where: { ...where, status: 'OPEN' },
      select: { id: true, createdAt: true, listingId: true, reportedUserId: true, reporterId: true },
    });
    if (!open.length) {
      const any = await tx.report.count({ where, take: 1 });
      if (!any) throw caseNotFound();
      throw new ApiException(409, 'REPORT_RESOLVED', 'Bu şikâyetler az önce karara bağlandı. Sayfayı yenileyin.');
    }
    // Vakanın kişisi tektir (konuşmada adresteki kişi, ötekilerde sahibi / yazarı); çıkar çatışmasında karar yok
    const personId = open[0]!.reportedUserId;
    if (personId === viewer.id) {
      throw new ApiException(403, 'OWN_REPORT', 'Kendi hakkınızdaki şikâyete karar veremezsiniz; başka bir yetkili incelemeli');
    }
    if (open.some((r) => r.reporterId === viewer.id)) {
      throw new ApiException(403, 'OWN_REPORT', 'Kendi şikâyet ettiğiniz vakaya karar veremezsiniz; başka bir yetkili incelemeli');
    }
    if (type === 'CONVERSATION') {
      const party = await tx.conversation.count({ where: { id: targetId, OR: [{ buyerId: viewer.id }, { sellerId: viewer.id }] } });
      if (party) throw new ApiException(403, 'OWN_REPORT', 'Tarafı olduğunuz konuşmaya karar veremezsiniz; başka bir yetkili incelemeli');
    }
    if (type === 'QUESTION') {
      const mine = await tx.listing.count({ where: { id: open[0]!.listingId, ownerId: viewer.id } });
      if (mine) throw new ApiException(403, 'OWN_REPORT', 'Kendi ilanınızdaki soruya karar veremezsiniz; başka bir yetkili incelemeli');
    }
    const upTo = new Date(input.upTo);
    const seen = open.filter((r) => r.createdAt.getTime() <= upTo.getTime());
    if (!seen.length) {
      throw new ApiException(409, 'REPORT_CHANGED', 'Siz bakarken yeni şikâyet geldi. Sayfayı yenileyip yeniden bakın.');
    }

    const now = new Date();
    if (input.decision === 'ACTION') {
      // Karar #104 · kararın yanında içeriği kaldırma / hesabı askıya alma yetkisi de gerekir
      if (!can(viewer, ACTION_PERMISSION[type])) {
        throw new ApiException(403, 'FORBIDDEN_ACTION', ACTION_FORBIDDEN[type]);
      }
      if (type === 'LISTING') {
        await this.moderation.decideTx(tx, viewer, targetId, 'REMOVE', { version: input.version, reason: input.reason });
      } else if (type === 'REVIEW') {
        await this.reviews.removeTx(tx, viewer, targetId, input.reason, input.version);
      } else if (type === 'QUESTION') {
        await this.questions.removeTx(tx, viewer, targetId, input.reason);
      } else {
        requireRecentAuth(viewer); // askı hangi ekrandan yapılırsa yapılsın şifre ister (karar #93)
        await this.users.decideTx(tx, viewer, personId, 'SUSPEND', input.reason);
      }
    }
    // İşlem servisleri hedefin açık şikâyetlerini zaten kapattı; kalan (kapatma kararı) gördüklerimiz kapanır
    await resolveOpenReports(
      tx,
      { id: { in: seen.map((r) => r.id) } },
      input.decision === 'ACTION' ? 'ACTIONED' : 'CLOSED',
      input.reason,
      viewer.id,
      now,
    );

    const l = await tx.listing.findUniqueOrThrow({ where: { id: open[0]!.listingId }, select: { number: true, title: true } });
    const person = await tx.user.findUniqueOrThrow({ where: { id: personId }, select: PERSON_SELECT });
    await tx.auditLog.create({
      data: {
        actorId: viewer.id,
        action: REPORT_AUDIT_ACTIONS[input.decision],
        targetType: AUDIT_TARGET,
        targetId,
        reason: input.reason,
        metadata: {
          type,
          reports: seen.length,
          actor: { name: `${viewer.firstName} ${viewer.lastName}`, email: viewer.email },
          listing: { number: l.number, title: l.title },
          person: personView(person),
        } satisfies Prisma.InputJsonValue,
      },
    });
  }
}
