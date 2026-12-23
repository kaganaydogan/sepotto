import { Controller, Get, Header, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { statisticsQuerySchema, type RecentStatistics, type Statistics, type StatisticsQuery } from '@sepotto/shared';
import { Can } from '../auth/decorators.js';
import { StatisticsService } from './statistics.service.js';

/**
 * Karar #94 · Yönetim › Raporlar. Yalnız Sistem Yöneticisi; yalnız okur. Yanıtta ve CSV'de kişisel veri yoktur (yalnız sayı ve tutar).
 * CSV indirme adres başına dakikada 10.
 */
@Controller('admin/statistics')
export class StatisticsController {
  constructor(private readonly statistics: StatisticsService) {}

  @Can('statistics.view')
  @Get()
  @Header('Cache-Control', 'private, no-store')
  report(@Query({ schema: statisticsQuerySchema }) query: StatisticsQuery): Promise<Statistics> {
    return this.statistics.report(query);
  }

  /** Genel bakış › Son 14 gün */
  @Can('statistics.view')
  @Get('recent')
  @Header('Cache-Control', 'private, no-store')
  recent(): Promise<RecentStatistics> {
    return this.statistics.recent();
  }

  @Can('statistics.export')
  @Get('export')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async export(@Query({ schema: statisticsQuerySchema }) query: StatisticsQuery, @Res({ passthrough: true }) res: Response): Promise<string> {
    const { body, from, to } = await this.statistics.csv(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="sepotto-rapor-${from}_${to}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return body;
  }
}
