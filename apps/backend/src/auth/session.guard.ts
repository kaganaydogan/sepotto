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
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();

    if (STATE_CHANGING.has(req.method)) assertSameOrigin(req);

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

function assertSameOrigin(req: Request) {
  const origin = req.headers.origin;
  if (!origin) return; // tarayıcı dışı istemciler (testler, curl)
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  if (new URL(origin).host !== host) {
    throw new ApiException(403, 'BAD_ORIGIN', 'İstek kaynağı doğrulanamadı');
  }
}
