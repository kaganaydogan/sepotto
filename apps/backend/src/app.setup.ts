import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { createValidationPipe } from './common/validation.js';

/**
 * Uygulama ayarları tek yerde: hem main.ts hem e2e testleri bunu kullanır,
 * böylece testler gerçek uygulamayla birebir aynı davranır.
 */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter());
  return app;
}
