import { z } from 'zod';
import type { Paginated } from '../api.js';
import { ROLES, USER_STATUSES, type Role, type UserStatus } from '../roles.js';
import type { SellerScorecard } from './admin-orders.js';
import { DAY_ORDER_ERROR, dayOrder, dayRangeFields } from './day.js';
import type { TwoFactorInfo } from './two-factor.js';

/**
 * Yönetim › Kullanıcılar — istek şemaları ve yanıt tipleri.
 * Backend bu şemalarla doğrular; web formları aynı şemayı kullanır.
 */

export const ADMIN_USERS_PAGE_SIZE = 20;

/** Ret / askı gerekçesi (karar #22): baştaki/sondaki boşluk atılır, 5–500 karakter. */
export const REASON_MIN = 5;
export const REASON_MAX = 500;

const requiredReason = z
  .string({ error: 'Gerekçe zorunlu' })
  .trim()
  .min(1, 'Gerekçe zorunlu')
  // Boşsa yalnız "zorunlu" hatası çıksın; uzunluk kuralları ancak bir şey yazılınca çalışır
  .pipe(
    z
      .string()
      .min(REASON_MIN, `Gerekçe en az ${REASON_MIN} karakter olmalı`)
      .max(REASON_MAX, `Gerekçe en fazla ${REASON_MAX} karakter olabilir`),
  );

/** Etkinleştirmede gerekçe isteğe bağlı; boş bırakılırsa hiç yazılmaz. */
const optionalReason = z
  .string()
  .trim()
  .max(REASON_MAX, `Gerekçe en fazla ${REASON_MAX} karakter olabilir`)
  .optional()
  .transform((v) => (v ? v : undefined));

export const reasonRequiredSchema = z.object({ reason: requiredReason });
/**
 * Karar #92 · Askı: gerekçe + isteğe bağlı "kargoya verilmemiş satışlarını iptal et" (alıcılar beklemesin; stok geri gelir, iki
 * tarafa bildirim). Kargodaki paketler sürer (kendiliğinden teslim edilir).
 */
export const suspendUserSchema = z.object({ reason: requiredReason, cancelOpenSales: z.boolean().default(false) });
export type SuspendUserInput = z.input<typeof suspendUserSchema>;
/**
 * Karar #94 · Rol değiştir: yeni rol + gerekçe. Kurallar sunucuda (`AdminUsersService.changeRole`): yalnız Sistem Yöneticisi, kendi rolü
 * değil, hesap aktif ve açık talebi yok, yetki verilecekse e-postası doğrulanmış; son aktif Sistem Yöneticisinin rolü düşürülemez.
 */
export const changeRoleSchema = z.object({
  role: z.enum(ROLES, { error: 'Rol seçin' }),
  /** Karar #104 · `role: 'MODERATOR'` iken ekip rolü; verilmezse yerleşik Moderatör rolü */
  staffRoleId: z.uuid({ error: 'Geçersiz rol' }).optional(),
  reason: requiredReason,
});
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;

/** Rolün neden değiştirilemediği; `null` → değiştirilebilir (düğme ve pencere aynı kuralı gösterir, sunucu ayrıca denetler) */
export type RoleChangeBlock = 'SELF' | 'NOT_ACTIVE' | 'OPEN_REQUEST';

export function roleChangeBlock(
  target: { id: string; status: UserStatus; openRequests: readonly unknown[] },
  actorId: string,
): RoleChangeBlock | null {
  if (target.id === actorId) return 'SELF';
  if (target.status !== 'ACTIVE') return 'NOT_ACTIVE';
  if (target.openRequests.length > 0) return 'OPEN_REQUEST';
  return null;
}

/** Karar #105 · Oturum kapat: `sessionId` verilirse yalnız o cihaz, verilmezse bütün oturumlar */
export const closeUserSessionsSchema = z.object({ sessionId: z.uuid({ error: 'Geçersiz oturum' }).optional() }).prefault({});
export type CloseUserSessionsInput = z.infer<typeof closeUserSessionsSchema>;

/** Etkinleştirme penceresindeki form (gerekçe isteğe bağlı). */
export const reasonOptionalFormSchema = z.object({ reason: optionalReason });
/** Etkinleştirme isteği: gövde hiç gönderilmezse de geçerli, `{}` gibi doğrulanır. */
export const reasonOptionalSchema = reasonOptionalFormSchema.prefault({});
export type ReasonRequiredInput = z.infer<typeof reasonRequiredSchema>;

/** Sorgu metnindeki sayfa numarası: "2" → 2. Bozuk değer 400 döner. */
const pageParam = z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1);

/** Seçilmezse doğrulama bekleyende en eski, ötekilerde en yeni kayıt üstte */
export const ADMIN_USER_SORTS = ['yeni', 'eski', 'ad'] as const;
export type AdminUserSort = (typeof ADMIN_USER_SORTS)[number];
export const defaultUserSort = (status: UserStatus | undefined): AdminUserSort => (status === 'PENDING' ? 'eski' : 'yeni');

/** GET /admin/users?q=&status=&staff=1&openRequest=1&sirala=&from=&to=&page= · from / to: kayıt günü (karar #94) */
export const adminUserListQuerySchema = z.object({
  q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
  status: z.enum(USER_STATUSES).optional(),
  /** "1" → yalnız açık hesap talebi (dondurma/silme) olanlar */
  openRequest: z
    .enum(['1', '0'])
    .optional()
    .transform((v) => v === '1'),
  /** "1" → yalnız yönetim ekibi (durum süzgeciyle birlikte kullanılmaz) */
  staff: z
    .enum(['1', '0'])
    .optional()
    .transform((v) => v === '1'),
  /** Karar #110 · "1" → iki adımlı girişi kurmamış ekip üyeleri (yalnız Sistem Yöneticisi, `staff` ile) */
  noTwoFactor: z
    .enum(['1', '0'])
    .optional()
    .transform((v) => v === '1'),
  sirala: z.enum(ADMIN_USER_SORTS, { error: 'Geçersiz sıralama' }).optional(),
  ...dayRangeFields,
  page: pageParam,
}).refine(dayOrder, DAY_ORDER_ERROR);
export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>;

/** Kullanıcı kimliği (URL'deki :id). Geçersiz biçim veritabanına hiç gitmez. */
export const userIdSchema = z.uuid({ error: 'Geçersiz kullanıcı' });

/** GET /admin/users/history?page=&userId= — userId verilirse yalnız o hesabın işlemleri */
export const adminAuditQuerySchema = z.object({ page: pageParam, userId: userIdSchema.optional() });
export type AdminAuditQuery = z.infer<typeof adminAuditQuerySchema>;

// ───────────── Yanıt tipleri (parola özeti ve oturum bilgisi HİÇBİRİNDE yok) ─────────────

export type AccountRequestKind = 'FREEZE' | 'DELETE';

export const ACCOUNT_REQUEST_LABELS: Record<AccountRequestKind, string> = {
  FREEZE: 'Dondurma talebi',
  DELETE: 'Silme talebi',
};

export interface AdminUserListItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  status: UserStatus;
  createdAt: string;
  /** Açık hesap talebi varsa türü (karar #25), yoksa null */
  openRequest: AccountRequestKind | null;
  /** Açık talebin gönderildiği an */
  openRequestAt: string | null;
  /** Karar #104 · ekip rolünün adı; üyede ve Sistem Yöneticisinde null */
  staffRole: string | null;
}

/** Listenin satırı: kişinin sitedeki etkinliği. Sipariş sayıları yalnız siparişleri görebilene gider (`order.view`), yoksa null. */
export interface AdminUserListRow extends AdminUserListItem {
  /** Taslak ve silinmiş dışındaki ilanları */
  listings: number;
  sales: number | null;
  orders: number | null;
  /** Karar #110 · ekip üyesi iki adımlı girişi kurdu mu; üyede ve Sistem Yöneticisi olmayana null */
  twoFactor: boolean | null;
}

export interface AdminUserListResponse extends Paginated<AdminUserListRow> {
  /** Aramaya uyan hesapların duruma göre sayısı (sekmelerdeki rakamlar) */
  counts: Record<UserStatus, number>;
  /** Aramaya uyan ekip üyeleri ("Ekip" sekmesi) */
  staffCount: number;
  /** Karar #110 · bunlardan iki adımlı girişi kurmamış olanlar; Sistem Yöneticisi olmayana null */
  staffWithoutTwoFactor: number | null;
}

export interface AuditPerson {
  id: string;
  name: string;
  email: string;
}

/** İşlem geçmişi satırı: kim, hangi hesaba, ne zaman, ne yaptı, gerekçe. */
export interface UserAuditEntry {
  id: string;
  action: string;
  actor: AuditPerson;
  target: AuditPerson;
  fromStatus: UserStatus | null;
  toStatus: UserStatus | null;
  /** Karar #94 · rol değişikliğinde eski ve yeni rol; öteki işlemlerde null */
  fromRole: Role | null;
  toRole: Role | null;
  /** Karar #104 · rol ya da yetki değişikliğinin özeti: "Moderatör → Sipariş Sorumlusu", "Raporları gör, süresiz" */
  detail: string | null;
  reason: string | null;
  createdAt: string;
}

/**
 * GET /admin/users/summary — yönetim paneli sayaçları ve bildirim zili tek istekte.
 * Sayılar liste ucuyla aynı veriden: sayaca tıklayınca açılan filtreli listede aynı sayı görünür.
 */
export interface AdminUserSummary {
  counts: Record<UserStatus, number>;
  /** Açık dondurma/silme talebi olan kullanıcı sayısı (liste: `openRequest=1`) */
  openRequests: number;
  /** Son 7 günde yapılan kayıt başvurusu sayısı */
  newThisWeek: number;
  /** En eski 5 bekleyen başvuru (ilk başvuran ilk sırada) */
  pending: AdminUserListItem[];
  /** Son kullanıcı işlemleri */
  recent: UserAuditEntry[];
}

export interface AdminUserDetail extends Omit<AdminUserListItem, 'openRequest' | 'openRequestAt'> {
  phone: string | null;
  /** Son ret/askı gerekçesi — yalnız yönetimde görünür (karar #22) */
  statusReason: string | null;
  /** E-postasını doğruladığı an; yönetici elle etkinleştirdiyse null (karar #62) */
  emailVerifiedAt: string | null;
  updatedAt: string;
  openRequests: { id: string; type: AccountRequestKind; note: string | null; createdAt: string }[];
  /** Karar #91 · Açık silme talebi: son gün ve uygulamayı engelleyen süren sipariş / iade sayısı */
  deletion: { requestedAt: string; dueAt: string; openOrders: number } | null;
  /** Karar #92 · satıcı karnesi (son 90 gün); hiç satışı ve açık paketi yoksa null */
  seller: SellerScorecard | null;
  /** Karar #93: herkese açık satıcı sayfasının adresi (yönetimden siteye ↗) */
  sellerHandle: string;
  /** Karar #110 · yalnız Sistem Yöneticisine ve ekip üyesinde; yoksa null */
  twoFactor: TwoFactorInfo | null;
  /** Karar #93: son giriş (an ve cihaz) */
  lastLogin: { at: string; device: string | null } | null;
  /** Karar #105 · sitedeki etkinliği; o alanı göremeyene null */
  activity: { listings: number; published: number; sales: number | null; orders: number | null; reports: number | null };
  /** Açık oturumları (en son kullanılan üstte); hesabın güvenlik işlemlerini yapamayana null */
  sessions: { id: string; device: string; lastSeenAt: string; createdAt: string }[] | null;
  history: UserAuditEntry[];
}
