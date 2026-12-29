import { Injectable } from '@nestjs/common';
import {
  ADMIN_ORDER_STAGES,
  MODERATION_STATUSES,
  RECENT_DAYS,
  REPORT_DEFAULT_PRESET,
  REPORT_MAX_DAYS,
  REPORT_STATUSES,
  STATISTICS_METRICS,
  STATISTICS_METRIC_LABELS,
  addDays,
  daysInRange,
  isoDayOf,
  presetRange,
  previousRange,
  type AdminOrderStage,
  type DayRange,
  type ModerationStatus,
  type PackageStatus,
  type RecentStatistics,
  type ReportReason,
  type ReportStatus,
  type Statistics,
  type StatisticsDay,
  type StatisticsMetric,
  type StatisticsQuery,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { dayEnd, dayStart } from '../common/istanbul-day.js';
import { OrderSweeper } from '../orders/order-sweeper.service.js';
import { countSpeeds } from './review-speed.js';

/** Sorgulanan zaman dilimi: başlangıç dahil, bitiş hariç */
interface Span {
  start: Date;
  end: Date;
}

/** Zaman damgası (veritabanında UTC) → Türkiye günü, "YYYY-AA-GG" */
const dayOf = (column: Prisma.Sql) =>
  Prisma.sql`to_char((${column} AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul', 'YYYY-MM-DD')`;
const within = (column: Prisma.Sql, s: Span) => Prisma.sql`${column} >= ${s.start} AND ${column} < ${s.end}`;

/** Yönetim listesinde görünen ilanlar (taslak ve silinen yok) */
const VISIBLE = Prisma.join(MODERATION_STATUSES.map((s) => Prisma.sql`${s}::"ListingStatus"`));

/**
 * Yeni ilan = bu dilimde İLK kez onaya gelen. İlanlar listesinin tarih süzgeciyle (`ModerationService.list`) aynı kural: biri değişirse
 * diğeri de değişir (rapordaki sayı açılan listeyle aynı kalsın).
 */
const newListings = (s: Span) => Prisma.sql`
  SELECT h."listingId", min(h."createdAt") AS "at"
  FROM "ListingStatusHistory" h JOIN "Listing" l ON l."id" = h."listingId"
  WHERE h."toStatus" = 'PENDING_REVIEW' AND ${within(Prisma.sql`h."createdAt"`, s)} AND l."status" IN (${VISIBLE})
    AND NOT EXISTS (
      SELECT 1 FROM "ListingStatusHistory" e
      WHERE e."listingId" = h."listingId" AND e."toStatus" = 'PENDING_REVIEW' AND e."createdAt" < ${s.start})
  GROUP BY h."listingId"`;

/** Bu dilimde verilen kararlar: karardan önceki son onaya geliş ile karar anı */
const decisions = (s: Span) => Prisma.sql`
  SELECT d."createdAt" AS "decidedAt", (
    SELECT max(p."createdAt") FROM "ListingStatusHistory" p
    WHERE p."listingId" = d."listingId" AND p."toStatus" = 'PENDING_REVIEW' AND p."createdAt" <= d."createdAt") AS "submittedAt"
  FROM "ListingStatusHistory" d
  WHERE d."fromStatus" = 'PENDING_REVIEW' AND d."toStatus" IN ('PUBLISHED', 'REJECTED', 'REMOVED')
    AND ${within(Prisma.sql`d."createdAt"`, s)}`;

/**
 * Karar #94 · Yönetim › Raporlar. Bütün sayılar kayıtlardan anında hesaplanır (ayrı sayaç tablosu yok) ve tek anlık görüntüden okunur:
 * özet, grafik ve dağılımlar birbirini tutar.
 */
@Injectable()
export class StatisticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sweeper: OrderSweeper,
  ) {}

  async report(query: StatisticsQuery, now = new Date()): Promise<Statistics> {
    // Süresi dolan paketler önce ilerletilir: aşama sayıları Siparişler listesiyle aynı olsun
    await this.sweeper.sweepIfDue();
    const { today, range, preset, span } = resolveRange(query, now);
    const before = previousRange(range, preset);
    // Bugün henüz bitmedi: önceki dönem de aynı saate kadar sayılır
    const elapsed = now.getTime() - daysInRange(before.from, range.from) * DAY_MS + DAY_MS;
    const beforeEnd = range.to === today ? Math.min(elapsed, dayEnd(before.to).getTime()) : dayEnd(before.to).getTime();
    const beforeSpan: Span = { start: dayStart(before.from), end: new Date(beforeEnd) };

    const [daily, beforeDaily, firstUser, listings, packages, cases, reasons, speeds, steps] =
      await this.prisma.$transaction(
        [
          this.daily(span),
          this.daily(beforeSpan),
          this.prisma.$queryRaw<{ day: string | null }[]>`SELECT ${dayOf(Prisma.sql`min(u."createdAt")`)} AS "day" FROM "User" u`,
          // Durum ve ana kategori dağılımı tek taramada (karar #117): satır ya durum ya kategori toplamıdır
          this.prisma.$queryRaw<{ status: ModerationStatus | null; id: string | null; name: string | null; count: number }[]>`
            SELECT l."status"::text AS "status", root."id", root."name", count(*)::int AS "count"
            FROM (${newListings(span)}) n JOIN "Listing" l ON l."id" = n."listingId"
              LEFT JOIN "Category" c ON c."id" = l."categoryId" LEFT JOIN "Category" root ON root."id" = COALESCE(c."parentId", c."id")
            GROUP BY GROUPING SETS ((l."status"), (root."id", root."name")) ORDER BY "count" DESC, root."name"`,
          this.prisma.$queryRaw<{ status: PackageStatus; count: number }[]>`
            SELECT p."status"::text AS "status", count(*)::int AS "count"
            FROM "OrderPackage" p JOIN "Order" o ON o."id" = p."orderId"
            WHERE ${within(Prisma.sql`o."createdAt"`, span)} GROUP BY 1`,
          // Vaka = hedef + kişi + karar: Şikâyetler listesiyle (`ReportsService.list`) aynı gruplama
          this.prisma.$queryRaw<{ status: ReportStatus; count: number }[]>`
            SELECT r."status"::text AS "status", count(DISTINCT (r."targetType", COALESCE(r."reviewId", r."conversationId", r."questionId", r."listingId"),
              COALESCE(r."resolvedAt", 'epoch'::timestamp), r."reportedUserId"))::int AS "count"
            FROM "Report" r WHERE ${within(Prisma.sql`r."createdAt"`, span)} GROUP BY 1`,
          this.prisma.$queryRaw<{ reason: ReportReason; count: number }[]>`
            SELECT r."reason"::text AS "reason", count(*)::int AS "count"
            FROM "Report" r WHERE ${within(Prisma.sql`r."createdAt"`, span)} GROUP BY 1 ORDER BY 2 DESC, 1`,
          // Ortanca süre her satırda aynıdır: kararlar bir kez okunsun diye gün dağılımıyla birlikte gelir (karar #117)
          this.prisma.$queryRaw<{ submitted: string; decided: string; count: number; minutes: number }[]>`
            WITH d AS MATERIALIZED (${decisions(span)})
            SELECT ${dayOf(Prisma.sql`d."submittedAt"`)} AS "submitted", ${dayOf(Prisma.sql`d."decidedAt"`)} AS "decided", count(*)::int AS "count",
              (SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM m."decidedAt" - m."submittedAt")) / 60)::float8
                FROM d m WHERE m."submittedAt" IS NOT NULL) AS "minutes"
            FROM d WHERE d."submittedAt" IS NOT NULL GROUP BY 1, 2`,
          // Silinmiş hesabın doğrulama tarihi de silinir (karar #91): silinebilmesi için doğrulanmış olması gerekirdi
          this.prisma.$queryRaw<Statistics['memberSteps'][]>`
            SELECT count(*)::int AS "registered",
              count(*) FILTER (WHERE u."emailVerifiedAt" IS NOT NULL OR u."status" = 'DELETED')::int AS "verified",
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "Order" o WHERE o."buyerId" = u."id"))::int AS "ordered",
              count(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM "Listing" l JOIN "ListingStatusHistory" h ON h."listingId" = l."id"
                WHERE l."ownerId" = u."id" AND h."toStatus" = 'PENDING_REVIEW'))::int AS "listed"
            FROM "User" u WHERE ${within(Prisma.sql`u."createdAt"`, span)}`,
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );

    const byStatus = countsOf(packages);
    return {
      today,
      range: { ...range, preset },
      previous: { ...before, complete: !!firstUser[0]?.day && before.from >= firstUser[0].day },
      days: fillDays(range, daily),
      previousDays: fillDays(before, beforeDaily),
      listings: withZeros(MODERATION_STATUSES, listings.flatMap((r) => (r.status ? [{ status: r.status, count: r.count }] : []))),
      categories: listings.flatMap((r) => (r.id && r.name ? [{ id: r.id, name: r.name, count: r.count }] : [])),
      packages: Object.fromEntries(
        Object.entries(ADMIN_ORDER_STAGES).map(([stage, statuses]) => [stage, statuses.reduce((sum, s) => sum + (byStatus.get(s) ?? 0), 0)]),
      ) as Record<AdminOrderStage, number>,
      cases: withZeros(REPORT_STATUSES, cases),
      reasons,
      review: { ...countSpeeds(speeds), medianMinutes: speeds[0]?.minutes ?? null },
      memberSteps: steps[0]!,
    };
  }

  async recent(now = new Date()): Promise<RecentStatistics> {
    const today = isoDayOf(now);
    const range = { from: addDays(today, 1 - RECENT_DAYS), to: today };
    return { days: fillDays(range, await this.daily({ start: dayStart(range.from), end: dayEnd(range.to) })) };
  }

  /** Gün gün sayılar. Ayırıcı `;` ve ondalık virgül: Türkçe Excel doğrudan sütunlara böler (BOM ile Türkçe harfler doğru). */
  async csv(query: StatisticsQuery, now = new Date()): Promise<DayRange & { body: string }> {
    const { range, span } = resolveRange(query, now);
    const days = fillDays(range, await this.daily(span));
    const lines = [
      ['Gün', ...STATISTICS_METRICS.map((m) => STATISTICS_METRIC_LABELS[m])],
      ...days.map((d) => [d.day, ...STATISTICS_METRICS.map((m) => (m === 'revenue' ? d[m].toFixed(2).replace('.', ',') : String(d[m])))]),
    ];
    return { ...range, body: '\uFEFF' + lines.map((l) => l.join(';')).join('\r\n') + '\r\n' };
  }

  /** Gün gün sayılar tek sorguda; kaydı olmayan gün satır döndürmez (`fillDays` tamamlar) */
  private daily(s: Span) {
    const createdAt = Prisma.sql`t."createdAt"`;
    return this.prisma.$queryRaw<DailyRow[]>`
      SELECT 'members' AS "metric", ${dayOf(createdAt)} AS "day", count(*)::float8 AS "value" FROM "User" t WHERE ${within(createdAt, s)} GROUP BY 2
      UNION ALL
      SELECT 'listings', ${dayOf(Prisma.sql`n."at"`)}, count(*)::float8 FROM (${newListings(s)}) n GROUP BY 2
      UNION ALL
      SELECT 'orders', ${dayOf(createdAt)}, count(*)::float8 FROM "Order" t WHERE ${within(createdAt, s)} GROUP BY 2
      UNION ALL
      SELECT 'revenue', ${dayOf(createdAt)}, sum(t."installmentTotal")::float8 FROM "Order" t WHERE ${within(createdAt, s)} GROUP BY 2
      UNION ALL
      SELECT 'reports', ${dayOf(createdAt)}, count(*)::float8 FROM "Report" t WHERE ${within(createdAt, s)} GROUP BY 2`;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface DailyRow {
  metric: StatisticsMetric;
  day: string;
  value: number;
}

/** İstenen aralık: ilerideki günler bugüne çekilir, en çok `REPORT_MAX_DAYS` gün (sondan geriye) */
function resolveRange(query: StatisticsQuery, now: Date) {
  const today = isoDayOf(now);
  let preset: Statistics['range']['preset'] = null;
  let range: DayRange;
  if (query.from && query.to) {
    const to = query.to < today ? query.to : today;
    const from = query.from < to ? query.from : to;
    range = { from: daysInRange(from, to) > REPORT_MAX_DAYS ? addDays(to, 1 - REPORT_MAX_DAYS) : from, to };
  } else {
    preset = query.aralik ?? REPORT_DEFAULT_PRESET;
    range = presetRange(preset, today);
  }
  return { today, preset, range, span: { start: dayStart(range.from), end: dayEnd(range.to) } };
}

/** Aralığın her günü için bir satır */
function fillDays(range: DayRange, rows: DailyRow[]): StatisticsDay[] {
  const days = Array.from({ length: daysInRange(range.from, range.to) }, (_, i) => ({
    day: addDays(range.from, i),
    members: 0,
    listings: 0,
    orders: 0,
    revenue: 0,
    reports: 0,
  }));
  const byDay = new Map(days.map((d) => [d.day, d]));
  for (const r of rows) {
    const day = byDay.get(r.day);
    if (day) day[r.metric] = r.value;
  }
  return days;
}

const countsOf = <T extends string>(rows: { status: T; count: number }[]) => new Map(rows.map((r) => [r.status, r.count]));
function withZeros<T extends string>(all: readonly T[], rows: { status: T; count: number }[]): Record<T, number> {
  const counts = countsOf(rows);
  return Object.fromEntries(all.map((s) => [s, counts.get(s) ?? 0])) as Record<T, number>;
}
