import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { IS_PUBLIC, type AuthUser } from './decorators.js';
import { hashToken, SESSION_COOKIE } from './session.js';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Her istekte çalışır (global guard).
 * - Oturum cookie'sini veritabanındaki oturumla eşleştirir.
 * - Hesap ACTIVE değilse (askıya alındıysa) isteği reddeder → askı açık oturumu da durdurur.
 * - Durum değiştiren isteklerde Origin kontrolü yapar (CSRF koruması).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  /** Web uygulamasının adresi (.env → WEB_URL), ör. "http://localhost:5173". */
  private readonly webOrigin = process.env.WEB_URL ? new URL(process.env.WEB_URL).origin : undefined;

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();

    if (STATE_CHANGING.has(req.method)) assertSameOrigin(req, this.webOrigin);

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
        };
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
 * - API ile aynı adres (Origin'in host'u = isteğin Host'u)
 */
function assertSameOrigin(req: Request, webOrigin: string | undefined) {
  const origin = req.headers.origin;
  if (!origin) return; // tarayıcı dışı istemciler (testler, curl); tarayıcılar POST'ta Origin'i hep gönderir
  if (origin === webOrigin) return;

  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  if (originHost(origin) !== host) {
    throw new ApiException(403, 'BAD_ORIGIN', 'İstek kaynağı doğrulanamadı');
  }
}

/** "http://site:5173" → "site:5173". Bozuk değerde (ör. sandbox iframe'in gönderdiği "null") null döner. */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}
