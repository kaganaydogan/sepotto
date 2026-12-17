/** Kullanıcı rolleri. Rol yalnızca yönetim tarafından değiştirilir. */
export const ROLES = ['MEMBER', 'MODERATOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  MEMBER: 'Üye',
  MODERATOR: 'Moderatör',
  ADMIN: 'Sistem Yöneticisi',
};

/**
 * Hesap durumları. PENDING: e-postasını henüz doğrulamamış (karar #62). Yalnız ACTIVE hesaplar giriş yapabilir ve işlem yapabilir.
 * FROZEN: üye kendisi dondurdu ya da silme talebi verdi (karar #91); şifresiyle girip yeniden açar. DELETED: silme uygulandı.
 */
export const USER_STATUSES = ['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'FROZEN', 'DELETED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  PENDING: 'Doğrulama bekliyor',
  ACTIVE: 'Aktif',
  REJECTED: 'Reddedildi',
  SUSPENDED: 'Askıya alındı',
  FROZEN: 'Donduruldu',
  DELETED: 'Silindi',
};

/** Yönetim alanına erişebilen roller. */
export const STAFF_ROLES: readonly Role[] = ['MODERATOR', 'ADMIN'];

export const isStaff = (role: Role) => STAFF_ROLES.includes(role);

/** Girişten sonra gidilecek sayfa: üye → Ana Sayfa, yetkili → yönetim alanı. */
export const homePathFor = (role: Role) => (isStaff(role) ? '/yonetim' : '/');
