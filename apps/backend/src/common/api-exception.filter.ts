import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Response } from 'express';
import type { ApiError } from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { ApiException } from './api-exception.js';
import type { ErrorAlert } from './error-alert.js';
import { safeErrorLog } from './log-redaction.js';

const DEFAULT_CODES: Record<number, [string, string]> = {
  400: ['BAD_REQUEST', 'İstek geçersiz'],
  401: ['UNAUTHENTICATED', 'Oturum açmanız gerekiyor'],
  403: ['FORBIDDEN', 'Bu işlem için yetkiniz yok'],
  404: ['NOT_FOUND', 'Kayıt bulunamadı'],
  409: ['CONFLICT', 'Kayıt başka bir işlemle değişti, sayfayı yenileyin'],
  413: ['PAYLOAD_TOO_LARGE', 'Gönderilen veri çok büyük'],
  429: ['TOO_MANY_REQUESTS', 'Çok fazla deneme yaptınız, biraz bekleyin'],
};

/** Bütün hataları tek biçime çevirir: { code, message, fieldErrors?, requestId } */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('API');

  constructor(private readonly alert?: ErrorAlert) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const requestId = randomUUID();
    const [status, body] = this.toResponse(exception, requestId);
    res.status(status).json(body);
  }

  private toResponse(exception: unknown, requestId: string): [number, ApiError] {
    if (exception instanceof ApiException) {
      return [
        exception.getStatus(),
        { code: exception.code, message: exception.message, fieldErrors: exception.fieldErrors, requestId },
      ];
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const [code, message] = DEFAULT_CODES[status] ?? ['HTTP_ERROR', exception.message];
      return [status, { code, message, requestId }];
    }

    // Veritabanı kuralları: servis kontrolü kaçırsa bile kullanıcıya anlamlı yanıt dönsün.
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return [409, { code: 'DUPLICATE', message: 'Bu kayıt zaten mevcut', requestId }];
      }
      if (exception.code === 'P2025') {
        return [404, { code: 'NOT_FOUND', message: 'Kayıt bulunamadı', requestId }];
      }
    }

    // Beklenmeyen hata: ayrıntı yalnız sunucu loguna yazılır, kullanıcıya gösterilmez. Gizli değerler maskelenir (Prisma
    // hatasının mesajı hiç yazılmaz: sorgudaki e-posta, parola özeti gibi değerleri içerebilir; bkz. log-redaction.ts)
    this.alert?.record(exception, requestId);
    this.logger.error(`[${requestId}] ${safeErrorLog(exception)}`);
    return [500, { code: 'INTERNAL_ERROR', message: 'Beklenmeyen bir hata oluştu', requestId }];
  }
}
