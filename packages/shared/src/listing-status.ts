/**
 * İlan durum makinesi — projenin tek doğruluk kaynağı.
 * Backend her durum değişikliğini `canTransition` ile kontrol eder;
 * frontend aynı fonksiyonla hangi düğmelerin görüneceğine karar verir.
 */
export const LISTING_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'REJECTED',
  'INACTIVE',
  'COMPLETED',
  'REMOVED',
  'DELETED',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  DRAFT: 'Taslak',
  PENDING_REVIEW: 'Onay bekliyor',
  PUBLISHED: 'Yayında',
  REJECTED: 'Reddedildi',
  INACTIVE: 'Pasif',
  COMPLETED: 'Tamamlandı',
  REMOVED: 'Yayından kaldırıldı',
  DELETED: 'Silindi',
};

export type ListingAction =
  | 'SUBMIT' // sahibi: onaya gönder / yeniden onaya gönder
  | 'APPROVE' // moderatör
  | 'REJECT' // moderatör (gerekçe zorunlu)
  | 'REMOVE' // moderatör (gerekçe zorunlu)
  | 'DEACTIVATE' // sahibi: pasife al
  | 'COMPLETE' // sahibi: tamamlandı
  | 'EDIT_PUBLISHED' // sahibi: yayındaki ilanı düzenledi → yeniden onaya
  | 'DELETE'; // sahibi: sil (soft delete)

export type Actor = 'OWNER' | 'MODERATOR';

interface Transition {
  from: readonly ListingStatus[];
  to: ListingStatus;
  actor: Actor;
  reasonRequired?: boolean;
}

export const LISTING_TRANSITIONS: Record<ListingAction, Transition> = {
  SUBMIT: { from: ['DRAFT', 'REJECTED', 'INACTIVE'], to: 'PENDING_REVIEW', actor: 'OWNER' },
  APPROVE: { from: ['PENDING_REVIEW'], to: 'PUBLISHED', actor: 'MODERATOR' },
  REJECT: { from: ['PENDING_REVIEW'], to: 'REJECTED', actor: 'MODERATOR', reasonRequired: true },
  REMOVE: { from: ['PUBLISHED', 'PENDING_REVIEW', 'INACTIVE'], to: 'REMOVED', actor: 'MODERATOR', reasonRequired: true },
  DEACTIVATE: { from: ['PUBLISHED'], to: 'INACTIVE', actor: 'OWNER' },
  COMPLETE: { from: ['PUBLISHED', 'INACTIVE'], to: 'COMPLETED', actor: 'OWNER' },
  EDIT_PUBLISHED: { from: ['PUBLISHED'], to: 'PENDING_REVIEW', actor: 'OWNER' },
  DELETE: {
    from: ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'INACTIVE', 'COMPLETED'],
    to: 'DELETED',
    actor: 'OWNER',
  },
};

export function canTransition(action: ListingAction, from: ListingStatus): boolean {
  return LISTING_TRANSITIONS[action].from.includes(from);
}

/** Herkese açık listelerde (ana sayfa, arama, detay) yalnız bu durum görünür. */
export const PUBLIC_LISTING_STATUS: ListingStatus = 'PUBLISHED';

/** Sahibinin İlanlarım ekranında göreceği sekmeler. */
export const OWNER_TABS: readonly ListingStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'PUBLISHED',
  'REJECTED',
  'INACTIVE',
  'COMPLETED',
  'REMOVED',
];
