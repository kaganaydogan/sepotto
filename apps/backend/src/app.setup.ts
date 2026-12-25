import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { isHttpsSite } from './auth/session.js';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { createErrorAlert } from './common/error-alert.js';
import { createValidationPipe } from './common/validation.js';
import { Mailer } from './mail/mailer-base.js';

/**
 * Uygulama ayarları tek yerde: hem main.ts hem e2e testleri bunu kullanır,
 * böylece testler gerçek uygulamayla birebir aynı davranır.
 */
export function configureApp(app: INestApplication) {
  // Ters proxy (nginx vb.) arkasında gerçek istemci IP'si X-Forwarded-For'dan okunur. Ayarlanmazsa
  // herkes proxy'nin IP'si görünür ve IP başına istek sınırı (giriş, kayıt) bütün kullanıcıları birlikte keser.
  const server = app.getHttpAdapter().getInstance();
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  if (trustProxy !== undefined) server.set('trust proxy', trustProxy);
  server.disable('x-powered-by');
  app.use(securityHeaders(process.env.WEB_URL));

  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ApiExceptionFilter(createErrorAlert(app.get(Mailer))));
  return app;
}

/**
 * Her API yanıtının başlıkları (karar #106). Sitenin kendi başlıkları: `apps/frontend/security-headers.ts`.
 * - Önbellek: varsayılan "hiç saklama". Saklanabilen uç bunu kendi başlığıyla gevşetir (`@Header`, fotoğraflar); yeni eklenen
 *   kişisel bir uçta başlık unutulsa da yanıt saklanmaz.
 * - İçerik kuralı: API sayfa sunmaz; adres tarayıcıda açılsa da betik çalışmaz. Fotoğraf tek başına sekmede açılabilir.
 * - HSTS yalnız site HTTPS ile yayındaysa.
 */
export function securityHeaders(webUrl: string | undefined) {
  const headers: Record<string, string> = {
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...(isHttpsSite(webUrl) ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
  };
  return (_req: Request, res: Response, next: NextFunction) => {
    res.set(headers);
    next();
  };
}

/**
 * "" → ayarlanmaz · "1" → 1 (önündeki proxy sayısı) · "loopback" / "10.0.0.5" / "10.0.0.0/8" → olduğu gibi.
 * "false" ve "0": önünde proxy yok (ayarlanmaz). "Herkese güven" (true, *, all) KABUL EDİLMEZ: o zaman istemci X-Forwarded-For'u
 * kendisi yazıp IP başına istek sınırını (giriş, kayıt) atlatabilirdi. Yanlış değerde uygulama açıklamalı bir hatayla başlamaz (sessizce yanlış IP kullanılmaz).
 */
export function parseTrustProxy(value: string | undefined): number | string | undefined {
  const v = value?.trim();
  if (!v || /^false$/i.test(v)) return undefined; // false: önünde proxy yok
  if (/^\d+$/.test(v)) {
    const hops = Number(v);
    return hops >= 1 ? hops : undefined; // 0: önünde proxy yok
  } else if (!/^(true|all|\*)$/i.test(v)) {
    return v;
  }
  throw new Error(
    `TRUST_PROXY="${v}" geçersiz: önündeki ters proxy sayısını (ör. 1) ya da proxy adresini (ör. loopback, 10.0.0.5) yazın. ` +
      'Herkese güvenmek istek sınırlarını etkisiz bırakır.',
  );
}
