import { Controller, Get, Header, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { auditQuerySchema, type AuditPage, type AuditQuery } from '@sepotto/shared';
import { Can, CurrentUser, type AuthUser } from '../auth/decorators.js';
import { AuditService } from './audit.service.js';

/**
 * Karar #94 · Yönetim › İşlem geçmişi. `audit.view`, CSV için `audit.export`; yalnız okur (kayıt değiştiren ya da silen uç bilerek YOK, veritabanı da
 * reddeder). CSV indirme adres başına dakikada 10.
 */
@Controller('admin/audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Can('audit.view')
  @Get()
  @Header('Cache-Control', 'private, no-store')
  page(@CurrentUser() viewer: AuthUser, @Query({ schema: auditQuerySchema }) query: AuditQuery): Promise<AuditPage> {
    return this.audit.page(viewer, query);
  }

  @Can('audit.export')
  @Get('export')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async export(
    @CurrentUser() viewer: AuthUser,
    @Query({ schema: auditQuerySchema }) query: AuditQuery,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    const { body, truncated } = await this.audit.csv(viewer, query);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="islem-gecmisi-${today}.csv"`);
    res.setHeader('Cache-Control', 'private, no-store');
    // Sınıra takıldıysa ekran kullanıcıya söyler (tarih aralığını daraltsın)
    res.setHeader('X-Export-Truncated', truncated ? '1' : '0');
    return body;
  }
}
