import { Injectable } from '@nestjs/common';
import type { ActivityItem } from '@sepotto/shared';
import type { AuthUser } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Moderatörün göreceği işlem türleri (içerik): hesap, sipariş ve kategori işlemleri yalnız yöneticide */
const CONTENT_TARGETS = ['listing', 'report', 'Review', 'ListingQuestion'];

type Meta = Record<string, unknown> | null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * Karar #93 · Genel bakıştaki "Son işlemler": bütün yönetim işlemleri tek akışta, en yeni üstte. Konu ve yazan kişi işlem anındaki
 * hâliyle kayıttan (metadata) okunur; kayıtta yazan yoksa (sipariş müdahalesi) hesaptan. Gerekçe akışta gösterilmez.
 */
@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async recent(viewer: AuthUser, limit: number): Promise<ActivityItem[]> {
    const logs = await this.prisma.auditLog.findMany({
      where: viewer.role === 'ADMIN' ? {} : { targetType: { in: CONTENT_TARGETS } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { id: true, createdAt: true, actorId: true, action: true, targetType: true, targetId: true, metadata: true },
    });
    const missing = [...new Set(logs.filter((l) => !str(obj(obj(l.metadata as Meta)?.actor)?.name)).map((l) => l.actorId))];
    const people = missing.length
      ? await this.prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, firstName: true, lastName: true } })
      : [];
    const nameOf = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));

    return logs.map((l) => {
      const m = obj(l.metadata as Meta) ?? {};
      const actor = str(obj(m.actor)?.name) ?? nameOf.get(l.actorId) ?? 'Bir yetkili';
      const { subject, href } = subjectOf(l.targetType, l.targetId, m);
      return { id: l.id, at: l.createdAt.toISOString(), actor, action: l.action, subject, href };
    });
  }
}

function subjectOf(type: string, id: string, m: Record<string, unknown>): { subject: string | null; href: string | null } {
  switch (type) {
    case 'user':
      return { subject: str(obj(m.target)?.name), href: `/yonetim/kullanicilar/${id}` };
    case 'listing':
      return { subject: str(obj(m.listing)?.title), href: `/yonetim/ilanlar/${id}` };
    case 'report':
      return { subject: str(obj(m.listing)?.title) ?? str(obj(m.person)?.name), href: null };
    case 'order': {
      const number = str(m.number);
      return { subject: number, href: number ? `/yonetim/siparisler/${number}` : null };
    }
    case 'category':
      return { subject: str(m.name) ?? str(m.to) ?? str(m.from), href: `/yonetim/kategoriler/${id}` };
    case 'Review':
      return { subject: str(m.item), href: null };
    case 'ListingQuestion':
      return { subject: typeof m.listingNumber === 'number' ? `İlan no ${m.listingNumber}` : null, href: null };
    default:
      return { subject: null, href: null };
  }
}
