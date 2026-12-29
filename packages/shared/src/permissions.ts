import { ROLE_LABELS, type Role } from './roles.js';
import type { UserAction } from './user-status.js';

/**
 * YÖNETİM YETKİLERİ (karar #104) — tek kaynak. Sunucu her yönetim ucunu buradaki bir yetkiyle korur (`@Can('order.cancel')`), arayüz
 * aynı listeyle menüyü ve düğmeleri gösterir.
 *
 * Etkin yetki = rolün yetkileri + kişiye özel ek yetkiler (süresi dolmamış). Ek yetki yalnız EKLER; birinden yetki almak için rolü değişir.
 * Sistem Yöneticisi hepsine sahiptir. Rol ve yetki dağıtmak bu listede YOKTUR: yalnız Sistem Yöneticisi yapar, kimseye devredilmez.
 */
export const PERMISSIONS = [
  'listing.view',
  'listing.review',
  'listing.remove',
  'report.view',
  'report.decide',
  'question.remove',
  'review.remove',
  'order.view',
  'order.note',
  'order.cancel',
  'order.deliver',
  'order.dispute',
  'user.view',
  'user.registration',
  'user.suspend',
  'user.deletion',
  'category.view',
  'category.edit',
  'category.toggle',
  'category.installments',
  'statistics.view',
  'statistics.export',
  'audit.view',
  'audit.export',
  'setting.update',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_AREA_KEYS = ['listing', 'report', 'content', 'order', 'user', 'category', 'statistics', 'audit', 'setting'] as const;
export type PermissionAreaKey = (typeof PERMISSION_AREA_KEYS)[number];

export interface PermissionItem {
  key: Permission;
  label: string;
  /** Kişisel veri gösterir (ad, adres, telefon, e-posta): ekranda işaretlenir */
  personal?: true;
}

export interface PermissionArea {
  key: PermissionAreaKey;
  label: string;
  /** Alanın ön koşulu ("… gör"): öteki yetkiler onsuz işe yaramaz, verilince o da verilir */
  base: Permission | null;
  items: readonly PermissionItem[];
}

export const PERMISSION_AREAS: readonly PermissionArea[] = [
  {
    key: 'listing',
    label: 'İlanlar',
    base: 'listing.view',
    items: [
      { key: 'listing.view', label: 'İlanları gör' },
      { key: 'listing.review', label: 'Onayla ve reddet' },
      { key: 'listing.remove', label: 'Yayından kaldır' },
    ],
  },
  {
    key: 'report',
    label: 'Şikâyetler',
    base: 'report.view',
    items: [
      { key: 'report.view', label: 'Şikâyetleri gör' },
      { key: 'report.decide', label: 'Karara bağla' },
    ],
  },
  {
    key: 'content',
    label: 'Soru ve yorumlar',
    base: null,
    items: [
      { key: 'question.remove', label: 'Soruyu kaldır' },
      { key: 'review.remove', label: 'Yorumu kaldır' },
    ],
  },
  {
    key: 'order',
    label: 'Siparişler',
    base: 'order.view',
    items: [
      { key: 'order.view', label: 'Siparişleri gör', personal: true },
      { key: 'order.note', label: 'İç not yaz' },
      { key: 'order.cancel', label: 'Paketi iptal et' },
      { key: 'order.deliver', label: 'Teslim edildi say' },
      { key: 'order.dispute', label: 'Anlaşmazlığı karara bağla' },
    ],
  },
  {
    key: 'user',
    label: 'Kullanıcılar',
    base: 'user.view',
    items: [
      { key: 'user.view', label: 'Kullanıcıları gör', personal: true },
      { key: 'user.registration', label: 'Kaydı onayla ve reddet' },
      { key: 'user.suspend', label: 'Askıya al, oturumunu kapat' },
      { key: 'user.deletion', label: 'Silme talebine karar ver' },
    ],
  },
  {
    key: 'category',
    label: 'Kategoriler',
    base: 'category.view',
    items: [
      { key: 'category.view', label: 'Kategorileri gör' },
      { key: 'category.edit', label: 'Ekle ve düzenle' },
      { key: 'category.toggle', label: 'Pasife al ve aç' },
      { key: 'category.installments', label: 'Taksit sınırını değiştir' },
    ],
  },
  {
    key: 'statistics',
    label: 'Raporlar',
    base: 'statistics.view',
    items: [
      { key: 'statistics.view', label: 'Raporları gör' },
      { key: 'statistics.export', label: 'CSV indir' },
    ],
  },
  {
    key: 'audit',
    label: 'İşlem geçmişi',
    base: 'audit.view',
    items: [
      { key: 'audit.view', label: 'Geçmişi gör', personal: true },
      { key: 'audit.export', label: 'CSV indir', personal: true },
    ],
  },
  {
    key: 'setting',
    label: 'Ayarlar',
    base: null,
    items: [{ key: 'setting.update', label: 'İlan sınırlarını değiştir' }],
  },
];

const AREA_OF = new Map(PERMISSION_AREAS.flatMap((a) => a.items.map((i) => [i.key, a] as const)));
const LABEL_OF = new Map(PERMISSION_AREAS.flatMap((a) => a.items.map((i) => [i.key, i.label] as const)));

export const isPermission = (value: string): value is Permission => (PERMISSIONS as readonly string[]).includes(value);
export const permissionArea = (key: Permission): PermissionArea => AREA_OF.get(key)!;

/** Tek başına okununca anlaşılan ad: iki alanda da olan "CSV indir" alanıyla yazılır ("Raporlar: CSV indir") */
export function permissionLabel(key: Permission): string {
  const label = LABEL_OF.get(key)!;
  return label === 'CSV indir' ? `${permissionArea(key).label}: ${label}` : label;
}

const inOrder = (set: ReadonlySet<string>): Permission[] => PERMISSIONS.filter((p) => set.has(p));

/** Verilen yetkiler + ön koşulları ("… gör"); tekrarsız, listenin sırasıyla */
export function withBasePermissions(keys: readonly Permission[]): Permission[] {
  return inOrder(new Set(keys.flatMap((k) => [permissionArea(k).base ?? k, k])));
}

/** Yetki kalkınca onsuz işe yaramayan ötekiler: "İlanları gör" kalkarsa onay ve kaldırma da kalkar */
export function dependentPermissions(key: Permission): Permission[] {
  const area = permissionArea(key);
  return area.base === key ? area.items.map((i) => i.key) : [key];
}

/**
 * Kişinin etkin yetkileri. Bilinmeyen anahtar (eski kayıt) ve ön koşulu eksik yetki sayılmaz: rolden "Siparişleri gör" alınırsa kişide
 * kalan "Paketi iptal et" de çalışmaz.
 */
export function effectivePermissions(rolePermissions: readonly string[], extra: readonly string[]): Permission[] {
  const all = new Set([...rolePermissions, ...extra]);
  return inOrder(all).filter((p) => {
    const { base } = permissionArea(p);
    return base === null || all.has(base);
  });
}

/** Oturumdaki kişi bu işi yapabilir mi? (`permissions` sunucudan gelir; üyede boş, Sistem Yöneticisinde hepsi) */
export const can = (user: { permissions: readonly Permission[] } | null | undefined, key: Permission): boolean =>
  !!user && user.permissions.includes(key);

/** Rolün adı: ekip üyesinde yönetimin verdiği ad ("Sipariş Sorumlusu"), ötekilerde sabit */
export function roleName(user: { role: Role; staffRole: { name: string } | string | null }): string {
  const name = typeof user.staffRole === 'string' ? user.staffRole : user.staffRole?.name;
  return user.role === 'MODERATOR' && name ? name : ROLE_LABELS[user.role];
}

/** Hesap işlemi → gereken yetki (düğmeler; uçlar aynı yetkilerle korunur) */
export const USER_ACTION_PERMISSION: Record<UserAction, Permission> = {
  APPROVE: 'user.registration',
  REJECT: 'user.registration',
  SUSPEND: 'user.suspend',
  ACTIVATE: 'user.suspend',
};
