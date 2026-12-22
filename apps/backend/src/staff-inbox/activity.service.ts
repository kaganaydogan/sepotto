import { Injectable } from '@nestjs/common';
import type { ActivityItem } from '@sepotto/shared';
import type { AuthUser } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { obj, str, subjectOf, type Meta } from './audit-subject.js';

/** Moderatörün göreceği işlem türleri (içerik): hesap, sipariş ve kategori işlemleri yalnız yöneticide */
const CONTENT_TARGETS = ['listing', 'report', 'Review', 'ListingQuestion'];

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
