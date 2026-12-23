import type { Role, UserStatus } from './roles.js';

/**
 * Hesap durum makinesi (karar tablosu #20–#22) — tek doğruluk kaynağı.
 * Backend her işlemi `checkUserAction` ile kontrol eder;
 * frontend aynı fonksiyonla hangi düğmelerin görüneceğine karar verir.
 */
export const USER_ACTIONS = ['APPROVE', 'REJECT', 'SUSPEND', 'ACTIVATE'] as const;
export type UserAction = (typeof USER_ACTIONS)[number];

interface UserTransition {
  from: readonly UserStatus[];
  to: UserStatus;
  /** Gerekçe zorunlu mu? (ret ve askı: evet · etkinleştirme: isteğe bağlı · onay: alınmaz) */
  reason: 'required' | 'optional' | 'none';
}

export const USER_TRANSITIONS: Record<UserAction, UserTransition> = {
  APPROVE: { from: ['PENDING'], to: 'ACTIVE', reason: 'none' },
  REJECT: { from: ['PENDING'], to: 'REJECTED', reason: 'required' },
  // Dondurulmuş hesap da: üye hesabını dondurarak askıdan kaçamaz
  SUSPEND: { from: ['ACTIVE', 'FROZEN'], to: 'SUSPENDED', reason: 'required' },
  // Askıdan önce dondurulmuşsa yeniden Donduruldu olur (`activatedStatus`)
  ACTIVATE: { from: ['SUSPENDED'], to: 'ACTIVE', reason: 'optional' },
};

export const USER_ACTION_LABELS: Record<UserAction, string> = {
  APPROVE: 'Onayla',
  REJECT: 'Reddet',
  SUSPEND: 'Askıya al',
  ACTIVATE: 'Etkinleştir',
};

/** İşlem geçmişine yazılan işlem adları (AuditLog.action). */
export const USER_AUDIT_ACTIONS: Record<UserAction, string> = {
  APPROVE: 'user.approve',
  REJECT: 'user.reject',
  SUSPEND: 'user.suspend',
  ACTIVATE: 'user.activate',
};

/** İşlem geçmişi ekranında gösterilen metin: "user.suspend" → "Askıya aldı" */
export const USER_AUDIT_LABELS: Record<string, string> = {
  'user.approve': 'Kaydı onayladı',
  'user.reject': 'Kaydı reddetti',
  'user.suspend': 'Hesabı askıya aldı',
  'user.activate': 'Hesabı etkinleştirdi',
  'user.delete': 'Hesabı sildi (üyenin talebiyle)',
  'user.deletion-reject': 'Silme talebini reddetti',
  'user.role': 'Rolünü değiştirdi',
  'permission.grant': 'Ek yetki verdi',
  'permission.revoke': 'Ek yetkiyi kaldırdı',
  'permission.request-reject': 'Yetki isteğini reddetti',
};

/** Karar #94 · rol değişikliğinin işlem geçmişindeki adı */
export const ROLE_AUDIT_ACTION = 'user.role';

/** İşlemin neden yapılamadığı. `null` → yapılabilir. */
export type UserActionBlock =
  | 'SELF' // yönetici kendi hesabına işlem yapamaz (#21)
  | 'PROTECTED' // ADMIN rolündeki hesap askıya alınamaz (#21)
  | 'STAFF' // ekip üyesinin hesabına yalnız Sistem Yöneticisi işlem yapar (#104)
  | 'INVALID_STATE'; // bu durumdan bu işleme geçiş yok (#20)

export function checkUserAction(
  action: UserAction,
  target: { id: string; status: UserStatus; role: Role },
  actor: { id: string; role: Role },
): UserActionBlock | null {
  if (target.id === actor.id) return 'SELF';
  if (target.role !== 'MEMBER' && actor.role !== 'ADMIN') return 'STAFF';
  if (!USER_TRANSITIONS[action].from.includes(target.status)) return 'INVALID_STATE';
  if (action === 'SUSPEND' && target.role === 'ADMIN') return 'PROTECTED';
  return null;
}

/**
 * Karar #105 · hesabın güvenlik işlemleri (oturumlarını kapat, şifre bağlantısı gönder; `user.suspend`): kendi hesabında Hesabım'dan
 * yapar; ekip üyesininkini yalnız Sistem Yöneticisi.
 */
export function accountCareBlock(target: { id: string; role: Role }, actor: { id: string; role: Role }): 'SELF' | 'STAFF' | null {
  if (target.id === actor.id) return 'SELF';
  return target.role !== 'MEMBER' && actor.role !== 'ADMIN' ? 'STAFF' : null;
}
/** Şifre yenileme bağlantısı gönderilebilen hesaplar (karar #28, #62) */
export const PASSWORD_LINK_STATUSES: readonly UserStatus[] = ['ACTIVE', 'PENDING', 'FROZEN'];

/** Askısı kalkan hesabın durumu: üye askıdan önce dondurduysa donuk kalır (ilanları kendiliğinden yayına girmez, silme talebi sürer). */
export const activatedStatus = (frozenAt: Date | null): UserStatus => (frozenAt ? 'FROZEN' : 'ACTIVE');

/** Hedef hesap için şu an yapılabilecek işlemler (detay ekranındaki düğmeler). */
export function availableUserActions(
  target: { id: string; status: UserStatus; role: Role },
  actor: { id: string; role: Role },
): UserAction[] {
  return USER_ACTIONS.filter((a) => checkUserAction(a, target, actor) === null);
}
