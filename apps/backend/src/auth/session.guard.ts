import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { IS_PUBLIC, type AuthUser } from './decorators.js';
import { staffAccess } from './permissions.js';
import { hashToken, SESSION_COOKIE } from './session.js';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const LAST_SEEN_STEP_MS = 5 * 60_000;

/**
 * Her istekte çalışır (global guard).
 * - Oturum cookie'sini veritabanındaki oturumla eşleştirir.
 * - Hesap ACTIVE değilse (askıya alındıysa) isteği reddeder → askı açık oturumu da durdurur.
 * - Durum değiştiren isteklerde Origin kontrolü yapar (CSRF koruması).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  /**
   * Web uygulamasının adresleri (.env → WEB_URL), ör. "http://localhost:5173". Adres bu bilgisayarı gösteriyorsa (localhost,
   * 127.0.0.1, [::1]) aynı port ve şemayla üç yazımı da kabul edilir: geliştirme sunucusu hem localhost hem 127.0.0.1 ile açılır.
   */
  private readonly webOrigins = webOriginsOf(process.env.WEB_URL);

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();

    if (STATE_CHANGING.has(req.method)) assertSameOrigin(req, this.webOrigins);

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const token: string | undefined = req.cookies?.[SESSION_COOKIE];

    if (token) {
      const session = await this.prisma.session.findUnique({
        where: { tokenHash: hashToken(token) },
        include: { user: true },
      });
      if (session && session.expiresAt > new Date() && session.user.status === 'ACTIVE') {
        const u = session.user;
        req.user = {
          id: u.id,
          sessionId: session.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          role: u.role,
          ...(await staffAccess(this.prisma, u)),
          reauthUntil: session.reauthUntil,
        };
        // Karar #91 · "Açık oturumlar"daki son etkinlik: en çok beş dakikada bir yazılır (her istekte yazmak gereksiz yük)
        const now = Date.now();
        if (now - session.lastSeenAt.getTime() > LAST_SEEN_STEP_MS) {
          this.prisma.session
            .updateMany({ where: { id: session.id, lastSeenAt: session.lastSeenAt }, data: { lastSeenAt: new Date(now) } })
            .catch(() => undefined);
        }
      }
    }

    if (!req.user && !isPublic) {
      throw new ApiException(401, 'UNAUTHENTICATED', 'Oturum açmanız gerekiyor');
    }
    return true;
  }
}

/**
 * İstek bizim web sayfamızdan mı geldi? Kabul edilenler:
 * - WEB_URL'nin kendisi (geliştirmede Vite proxy'si, canlıda ters proxy Host başlığını değiştirebilir)
 * - API ile aynı adres (Origin'in host'u = isteğin host'u). İsteğin host'u Express'ten (`req.host`): ters proxy ayarlıysa
 *   (TRUST_PROXY) X-Forwarded-Host, değilse Host başlığı. Proxy'ye güvenilmeyen kurulumda istemcinin kendi yazdığı
 *   X-Forwarded-Host kaynak doğrulamasında KULLANILMAZ.
 * Origin'i olmayan istek: tarayıcı dışı istemci (testler, curl) kabul edilir. Tarayıcı durum değiştiren istekte Origin gönderir;
 * göndermeyip `Sec-Fetch-Site` gönderen (başka siteden) istek reddedilir. Çerez SameSite=Lax ayrıca korur.
 */
function webOriginsOf(webUrl: string | undefined): Set<string> {
  if (!webUrl) return new Set();
  const url = new URL(webUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'];
  if (!loopback.includes(url.hostname)) return new Set([url.origin]);
  return new Set(loopback.map((host) => `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`));
}

function assertSameOrigin(req: Request, webOrigins: Set<string>) {
  const origin = req.headers.origin;
  if (!origin) {
    const site = req.headers['sec-fetch-site'];
    if (site !== undefined && site !== 'same-origin' && site !== 'none') throw badOrigin();
    return;
  }
  if (webOrigins.has(origin)) return;
  // Aynı adres: şema da aynı olmalı (http://site ile https://site ayrı kaynaktır). Şema Express'ten (`req.protocol`): ters proxy
  // ayarlıysa X-Forwarded-Proto, değilse bağlantının kendisi
  const parsed = parseOrigin(origin);
  if (!parsed || parsed.host !== req.host || parsed.protocol !== `${req.protocol}:`) throw badOrigin();
}

const badOrigin = () => new ApiException(403, 'BAD_ORIGIN', 'İstek kaynağı doğrulanamadı');

/** "http://site:5173" → URL. Bozuk değerde (ör. sandbox iframe'in gönderdiği "null") null döner. */
function parseOrigin(origin: string): URL | null {
  try {
    return new URL(origin);
  } catch {
    return null;
  }
}
