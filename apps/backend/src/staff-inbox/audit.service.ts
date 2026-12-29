import { Injectable } from '@nestjs/common';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_AREA_LABELS,
  AUDIT_EXPORT_MAX,
  AUDIT_PAGE_SIZE,
  LISTING_STATUS_LABELS,
  PHOTO_TYPE_LABELS,
  SETTING_LABELS,
  USER_STATUS_LABELS,
  type AuditArea,
  type AuditItem,
  type AuditPage,
  type AuditQuery,
  type ListingStatus,
  type UserStatus,
} from '@sepotto/shared';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { caseVariants } from '../common/like.js';
import { dayEnd, dayStart } from '../common/istanbul-day.js';
import type { AuthUser } from '../auth/decorators.js';
import { hrefFor, obj, staffChange, str, subjectOf, type Meta } from './audit-subject.js';
import { roleChangeText, sessionsText } from '../admin-users/role-text.js';

type Row = {
  id: string;
  createdAt: Date;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  metadata: Prisma.JsonValue;
};

/** Alan → işlem koşulu */
const AREA_SQL: Record<AuditArea, Prisma.Sql> = {
  hesap: Prisma.sql`a.action LIKE 'user.%' AND a.action <> 'user.role'`,
  rol: Prisma.sql`(a.action = 'user.role' OR a.action LIKE 'role.%' OR a.action LIKE 'permission.%')`,
  ilan: Prisma.sql`a.action LIKE 'listing.%'`,
  sikayet: Prisma.sql`a.action LIKE 'report.%'`,
  siparis: Prisma.sql`a.action LIKE 'order.%'`,
  kategori: Prisma.sql`a.action LIKE 'category.%'`,
  icerik: Prisma.sql`a.action IN ('review.remove', 'question.remove')`,
  ayar: Prisma.sql`a.action LIKE 'setting.%'`,
};

const areaOf = (action: string): AuditArea | null =>
  action === 'user.role' || action.startsWith('role.') || action.startsWith('permission.')
    ? 'rol'
    : action.startsWith('user.')
      ? 'hesap'
      : action.startsWith('listing.')
        ? 'ilan'
        : action.startsWith('report.')
          ? 'sikayet'
          : action.startsWith('order.')
            ? 'siparis'
            : action.startsWith('category.')
              ? 'kategori'
              : action === 'review.remove' || action === 'question.remove'
                ? 'icerik'
                : action.startsWith('setting.')
                  ? 'ayar'
                  : null;

/**
 * Karar #94 · Yönetim › İşlem geçmişi (`audit.view`). Yalnız okur; kayıtlar değişmez (veritabanı tetikleyicisi).
 * Süzgeçler: alan, yapan, tarih aralığı (İstanbul günleri), metin (kayıttaki ad, e-posta, sipariş / ilan no, gerekçe).
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async page(viewer: AuthUser, query: AuditQuery): Promise<AuditPage> {
    const where = this.where(query);
    const [{ total }] = await this.prisma.$queryRaw<{ total: number }[]>`
      SELECT COUNT(*)::int AS total FROM "AuditLog" a WHERE ${where}`;
    // Önce yalnız sayfanın kimlikleri, sonra o satırların ayrıntısı: eski sayfalarda atlanan yüz binlerce satırın içeriği okunmaz (karar #117)
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT a.id, a."createdAt", a."actorId", a.action, a."targetType", a."targetId", a.reason, a.metadata
      FROM "AuditLog" a JOIN (
        SELECT a.id FROM "AuditLog" a WHERE ${where}
        ORDER BY a."createdAt" DESC, a.id DESC
        LIMIT ${AUDIT_PAGE_SIZE} OFFSET ${(query.page - 1) * AUDIT_PAGE_SIZE}
      ) page ON page.id = a.id
      ORDER BY a."createdAt" DESC, a.id DESC`;
    const [items, actors] = await Promise.all([this.items(viewer, rows), this.actors()]);
    return { items, total, page: query.page, pageSize: AUDIT_PAGE_SIZE, actors };
  }

  /**
   * CSV (aynı süzgeçlerle, en çok `AUDIT_EXPORT_MAX` satır, en yeni üstte). Excel'in hücreyi formül sanmaması için `= + - @` ve sekme ile
   * başlayan değerlerin başına tek tırnak konur; Türkçe harfler için başta BOM.
   */
  async csv(viewer: AuthUser, query: AuditQuery): Promise<{ body: string; truncated: boolean }> {
    const where = this.where(query);
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT a.id, a."createdAt", a."actorId", a.action, a."targetType", a."targetId", a.reason, a.metadata
      FROM "AuditLog" a WHERE ${where}
      ORDER BY a."createdAt" DESC, a.id DESC
      LIMIT ${AUDIT_EXPORT_MAX + 1}`;
    const truncated = rows.length > AUDIT_EXPORT_MAX;
    const items = await this.items(viewer, rows.slice(0, AUDIT_EXPORT_MAX));
    const time = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Europe/Istanbul' });
    const lines = [
      ['Zaman', 'Alan', 'İşlem', 'Yapan', 'Konu', 'Ayrıntı', 'Gerekçe'],
      ...items.map((i) => [
        time.format(new Date(i.at)),
        i.area ? AUDIT_AREA_LABELS[i.area] : '',
        AUDIT_ACTION_LABELS[i.action] ?? i.action,
        i.actor.name,
        i.subject.label ?? '',
        i.detail ?? '',
        i.reason ?? '',
      ]),
    ];
    return { body: '﻿' + lines.map((l) => l.map(cell).join(';')).join('\r\n') + '\r\n', truncated };
  }

  private where(q: AuditQuery): Prisma.Sql {
    const parts: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (q.alan) parts.push(AREA_SQL[q.alan]);
    if (q.yapan) parts.push(Prisma.sql`a."actorId" = ${q.yapan}::uuid`);
    if (q.hedef) parts.push(Prisma.sql`a."targetId" = ${q.hedef}`);
    if (q.from) parts.push(Prisma.sql`a."createdAt" >= ${dayStart(q.from)}`);
    if (q.to) parts.push(Prisma.sql`a."createdAt" < ${dayEnd(q.to)}`);
    if (q.q) {
      // `ILIKE` kalır: trigram indeksleri kullanılır
      const text = caseVariants(q.q).map((v) => Prisma.sql`a.metadata::text ILIKE ${`%${v}%`} OR a.reason ILIKE ${`%${v}%`}`);
      parts.push(Prisma.sql`(${Prisma.join(text, ' OR ')} OR a."targetId" = ${q.q})`);
    }
    return Prisma.join(parts, ' AND ');
  }

  private async items(viewer: AuthUser, rows: Row[]): Promise<AuditItem[]> {
    const missing = [...new Set(rows.filter((r) => !str(obj(obj(r.metadata as Meta)?.actor)?.name)).map((r) => r.actorId))];
    const people = missing.length
      ? await this.prisma.user.findMany({ where: { id: { in: missing } }, select: { id: true, firstName: true, lastName: true } })
      : [];
    const nameOf = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
    return rows.map((r) => {
      const m = obj(r.metadata as Meta) ?? {};
      const { subject, href } = subjectOf(r.targetType, r.targetId, m);
      return {
        id: r.id,
        at: r.createdAt.toISOString(),
        action: r.action,
        area: areaOf(r.action),
        actor: { id: r.actorId, name: str(obj(m.actor)?.name) ?? nameOf.get(r.actorId) ?? 'Bir yetkili' },
        subject: { label: subject, href: hrefFor(viewer, r.targetType, href) },
        detail: detailOf(r.action, m),
        reason: r.reason,
      };
    });
  }

  /** Süzgeçteki "yapan" seçenekleri: kayıtta işlemi olan herkes (bugünkü adıyla; silinmiş hesap "Silinmiş üye") */
  private async actors(): Promise<{ id: string; name: string }[]> {
    // İndekste kişiden kişiye atlar: `SELECT DISTINCT` her sayfada bütün kayıtları tarardı (karar #117)
    const ids = await this.prisma.$queryRaw<{ actorId: string }[]>`
      WITH RECURSIVE actor AS (
        (SELECT "actorId" FROM "AuditLog" ORDER BY "actorId" LIMIT 1)
        UNION ALL
        SELECT (SELECT n."actorId" FROM "AuditLog" n WHERE n."actorId" > actor."actorId" ORDER BY n."actorId" LIMIT 1)
        FROM actor WHERE actor."actorId" IS NOT NULL
      )
      SELECT "actorId" FROM actor WHERE "actorId" IS NOT NULL`;
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids.map((i) => i.actorId) } },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
    return users.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName}` }));
  }
}

/** "Ne değişti": durum, rol, ayar ve kategori değişiklikleri kayıttaki eski → yeni değerden */
function detailOf(action: string, m: Record<string, unknown>): string | null {
  if (action === 'user.role') return roleChangeText(m);
  if (action.startsWith('role.') || action.startsWith('permission.')) return staffChange(action, m);
  if (action === 'user.sessions-close') return sessionsText(action, m);
  if (action.startsWith('user.')) {
    const from = str(m.fromStatus) as UserStatus | null;
    const to = str(m.toStatus) as UserStatus | null;
    return from && to ? `${USER_STATUS_LABELS[from] ?? from} → ${USER_STATUS_LABELS[to] ?? to}` : null;
  }
  if (action.startsWith('listing.')) {
    const from = str(m.fromStatus) as ListingStatus | null;
    const to = str(m.toStatus) as ListingStatus | null;
    return from && to ? `${LISTING_STATUS_LABELS[from] ?? from} → ${LISTING_STATUS_LABELS[to] ?? to}` : null;
  }
  if (action === 'setting.update' && Array.isArray(m.changes)) {
    return (m.changes as { key: keyof typeof SETTING_LABELS; from: unknown; to: unknown }[])
      .map((c) => `${SETTING_LABELS[c.key] ?? c.key} ${settingValue(c.from)} → ${settingValue(c.to)}`)
      .join('; ');
  }
  const changes = obj(m.changes);
  if (changes) {
    return Object.entries(changes)
      .map(([key, v]) => {
        const c = obj(v);
        if (!c) return null;
        const label = key === 'maxInstallments' ? 'Taksit' : key === 'name' ? 'Ad' : key === 'parent' ? 'Ana kategori' : key;
        const show = (x: unknown) => (key === 'maxInstallments' ? installments(x) : x === null || x === undefined ? '—' : String(x));
        return `${label}: ${show(c.from)} → ${show(c.to)}`;
      })
      .filter(Boolean)
      .join('; ');
  }
  return null;
}

const settingValue = (v: unknown) =>
  Array.isArray(v) ? v.map((t) => PHOTO_TYPE_LABELS[t as keyof typeof PHOTO_TYPE_LABELS] ?? String(t)).join(', ') : String(v);
const installments = (v: unknown) => (v === null || v === undefined ? 'sınır yok' : Number(v) <= 1 ? 'taksit yok' : `en çok ${String(v)}`);

/** CSV hücresi: her zaman tırnak içinde; formül sayılabilecek başlangıç etkisizleştirilir */
function cell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}
