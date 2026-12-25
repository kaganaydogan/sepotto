import { can, longDay, permissionLabel, isPermission, type Permission } from '@sepotto/shared';

/** İşlem kaydının türü → konusunu görmek için gereken yetki (son işlemler akışı ve sayfa bağlantıları, karar #104) */
const TARGET_PERMISSION: Record<string, Permission> = {
  user: 'user.view',
  listing: 'listing.view',
  report: 'report.view',
  order: 'order.view',
  category: 'category.view',
  Review: 'review.remove',
  ListingQuestion: 'question.remove',
  setting: 'setting.update',
};

type Viewer = { role: string; permissions: readonly Permission[] };

/** Kişinin son işlemler akışında göreceği türler; rol ve yetki işlemleri yalnız Sistem Yöneticisinde */
export const visibleTargets = (viewer: Viewer): string[] =>
  Object.keys(TARGET_PERMISSION).filter((t) => can(viewer, TARGET_PERMISSION[t]!));

/** Rol, yetki ve iki adımlı giriş işlemleri: ekip üyelerinin yetkileri yalnız Sistem Yöneticisine ve İşlem geçmişi yetkilisine görünür */
export const STAFF_ACTIONS = ['user.role', 'permission.grant', 'permission.revoke', 'permission.request-reject', 'user.two-factor-reset'];

/** Sayfa bağlantısı yalnız kişi o sayfayı açabiliyorsa verilir (yoksa yetkisiz sayfaya giden bağlantı olur) */
export const hrefFor = (viewer: Viewer, targetType: string, href: string | null): string | null => {
  if (targetType === 'role') return viewer.role === 'ADMIN' ? href : null;
  const key = TARGET_PERMISSION[targetType];
  return key && can(viewer, key) ? href : null;
};

const names = (v: unknown): string =>
  (Array.isArray(v) ? v : [])
    .filter((k): k is string => typeof k === 'string')
    .map((k) => (isPermission(k) ? permissionLabel(k) : k))
    .join(', ');

/** Rol ve yetki işlemlerinin özeti: "Moderatör → Destek", "Raporları gör (31 Aralık 2026 gününe kadar)", "+ CSV indir − İç not yaz" */
export function staffChange(action: string, m: Record<string, unknown>): string | null {
  switch (action) {
    case 'role.create':
      return names(m.permissions) || null;
    case 'role.permissions':
      return [names(m.added) && `Eklendi: ${names(m.added)}`, names(m.removed) && `Çıkarıldı: ${names(m.removed)}`].filter(Boolean).join('; ') || null;
    case 'role.update':
      return str(m.from) && str(m.to) && m.from !== m.to ? `${str(m.from)} → ${str(m.to)}` : null;
    case 'role.delete': {
      const n = typeof m.members === 'number' ? m.members : 0;
      return n && str(m.movedTo) ? `${n} kişi "${str(m.movedTo)}" rolüne taşındı` : null;
    }
    case 'permission.grant':
      return (
        (Array.isArray(m.grants) ? m.grants : [])
          .map((g) => obj(g))
          .filter((g) => g !== null)
          .map((g) => `${names([g.permission])} (${str(g.until) ? `${longDay(str(g.until)!)} gününe kadar` : 'süresiz'})`)
          .join(', ') || null
      );
    case 'permission.revoke':
    case 'permission.request-reject':
      return names(m.permissions) || null;
    default:
      return null;
  }
}

/**
 * İşlem geçmişi kaydının konusu (kişi, ilan, sipariş, kategori, ayar) ve yönetimdeki sayfası. Adlar kayıttaki (işlem anındaki) hâliyle.
 * Son işlemler akışı (karar #93) ve Yönetim › İşlem geçmişi (karar #94) aynı kuralı kullanır.
 */
export type Meta = Record<string, unknown> | null;
export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
export const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

export function subjectOf(type: string, id: string, m: Record<string, unknown>): { subject: string | null; href: string | null } {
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
    case 'role':
      return { subject: str(m.name) ?? str(m.to), href: '/yonetim/roller' };
    case 'setting':
      return { subject: 'İlan sınırları', href: '/yonetim/ayarlar' };
    case 'ListingQuestion':
      return { subject: typeof m.listingNumber === 'number' ? `İlan no ${m.listingNumber}` : null, href: null };
    default:
      return { subject: null, href: null };
  }
}
