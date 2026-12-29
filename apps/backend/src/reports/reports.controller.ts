import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  bulkCloseReportsSchema,
  createReportSchema,
  reportCasesQuerySchema,
  reportCaseQuerySchema,
  reportDecisionSchema,
  reportTargetIdSchema,
  reportTargetSlugSchema,
  type BulkCloseReportsInput,
  type BulkResult,
  type CreateReportBody,
  type CreateReportResult,
  type MyOpenReports,
  type ReportCaseDetail,
  type ReportCaseQuery,
  type ReportCasesPage,
  type ReportCasesQuery,
  type ReportDecisionInput,
  type ReportTarget,
} from '@sepotto/shared';
import { CurrentUser, Can, type AuthUser } from '../auth/decorators.js';
import { ReportsService } from './reports.service.js';

/** Şikâyet gönderme: adres başına (IP) dakikada 10. Üye başına günlük sınır ayrıca serviste. */
export const REPORT_THROTTLE = { limit: 10, ttl: 60_000 };

/** Karar #89 · üyenin şikâyeti (oturum ister) */
@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** POST /reports { type, listingNo | reviewId | questionId | conversationId, reason, description?, block? } */
  @Throttle({ default: REPORT_THROTTLE })
  @Post('reports')
  @HttpCode(200)
  create(@CurrentUser() user: AuthUser, @Body({ schema: createReportSchema }) body: CreateReportBody): Promise<CreateReportResult> {
    return this.reports.create(user, body);
  }

  @Header('Cache-Control', 'private, no-store')
  @Get('my/reports/open')
  myOpen(@CurrentUser() user: AuthUser): Promise<MyOpenReports> {
    return this.reports.myOpen(user);
  }
}

/** Karar #89 · Yönetim › Şikâyetler (`report.*`, karar #104); üye 403. Şikâyeti silen bir uç bilerek YOK. */
@Controller('admin/reports')
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** GET /admin/reports?status=OPEN&type=&q=&page= */
  @Header('Cache-Control', 'private, no-store')
  @Can('report.view')
  @Get()
  list(@CurrentUser() user: AuthUser, @Query({ schema: reportCasesQuerySchema }) query: ReportCasesQuery): Promise<ReportCasesPage> {
    return this.reports.list(user, query);
  }

  /** POST /admin/reports/bulk-close { items, reason } — seçilen açık vakaları aynı gerekçeyle kapatır (karar #129) */
  @Can('report.decide')
  @Post('bulk-close')
  @HttpCode(200)
  closeMany(@CurrentUser() viewer: AuthUser, @Body({ schema: bulkCloseReportsSchema }) body: BulkCloseReportsInput): Promise<BulkResult> {
    return this.reports.closeMany(viewer, body);
  }

  /** GET /admin/reports/ilan|degerlendirme|soru|mesaj/:id (konuşmada ?kisi=<şikâyet edilen>) */
  @Header('Cache-Control', 'private, no-store')
  @Can('report.view')
  @Get(':type/:id')
  detail(
    @CurrentUser() viewer: AuthUser,
    @Param('type', { schema: reportTargetSlugSchema }) type: ReportTarget,
    @Param('id', { schema: reportTargetIdSchema }) id: string,
    @Query({ schema: reportCaseQuerySchema }) query: ReportCaseQuery,
  ): Promise<ReportCaseDetail> {
    return this.reports.detail(viewer, type, id, query.kisi);
  }

  /** POST /admin/reports/:type/:id/decision { decision: CLOSE | ACTION, reason, upTo, version } */
  @Can('report.decide')
  @Post(':type/:id/decision')
  @HttpCode(200)
  decide(
    @CurrentUser() viewer: AuthUser,
    @Param('type', { schema: reportTargetSlugSchema }) type: ReportTarget,
    @Param('id', { schema: reportTargetIdSchema }) id: string,
    @Query({ schema: reportCaseQuerySchema }) query: ReportCaseQuery,
    @Body({ schema: reportDecisionSchema }) body: ReportDecisionInput,
  ): Promise<ReportCaseDetail> {
    return this.reports.decide(viewer, type, id, body, query.kisi);
  }
}
