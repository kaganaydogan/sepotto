import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { createValidationPipe } from './common/validation.js';

/**
 * Uygulama ayarları tek yerde: hem main.ts hem e2e testleri bunu kullanır,
 * böylece testler gerçek uygulamayla birebir aynı davranır.
 */
export function configureApp(app: INestApplication) {
  // Ters proxy (nginx vb.) arkasında gerçek istemci IP'si X-Forwarded-For'dan okunur. Ayarlanmazsa
  // herkes proxy'nin IP'si görünür ve IP başına istek sınırı (giriş, kayıt) bütün kullanıcıları birlikte keser.
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  if (trustProxy !== undefined) app.getHttpAdapter().getInstance().set('trust proxy', trustProxy);

  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  return app;
}

/** "" → ayarlanmaz · "1" → 1 (önündeki proxy sayısı) · "loopback" / "10.0.0.5" → olduğu gibi */
function parseTrustProxy(value: string | undefined): number | string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  return /^\d+$/.test(v) ? Number(v) : v;
}
