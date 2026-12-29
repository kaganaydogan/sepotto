import { z } from 'zod';
import type { Paginated } from '../api.js';
import type { OPEN_PACKAGE_STATUSES } from '../package-status.js';
import type { Role } from '../roles.js';
import type { NotificationTab, NotificationType } from './notifications.js';
import { emailSchema, newPasswordSchema, personName } from './auth.js';
import type { TwoFactorInfo } from './two-factor.js';
import type { ReviewedItem } from './reviews.js';

/*
 * Karar #91 · Hesabım. Kimlik her zaman oturumdan gelir; gövdeler sıkı şemadır (bilinmeyen alan 400, kural 5).
 *   - Şifre ve e-posta değişikliği, dondurma ve silme talebi mevcut şifreyle onaylanır; yanlış şifre giriş kilidi sayacına yazılır.
 *   - Şifre değişince bu oturum dışındakiler kapanır. E-posta, yeni adrese giden bağlantı açılınca değişir; eski adrese haber gider.
 *   - Dondurma anında olur; silme talebi hesabı dondurur, yönetim en geç `ACCOUNT_DELETION_DAYS` gün içinde uygular. Süren
 *     sipariş ya da iade varken ikisi de yapılamaz; yetkili hesap (moderatör, yönetici) ikisini de yapamaz.
 *   - Hesap hareketleri `ACCOUNT_EVENT_KEEP_DAYS` gün tutulur. Cihaz yalnız "Chrome · Windows" gibi kısa adıyla; IP ve konum yok.
 */

export const ACCOUNT_EVENT_KEEP_DAYS = 90;
export const EMAIL_CHANGE_TTL_HOURS = 24;
export const ACCOUNT_DELETION_DAYS = 30;
/** Verilerimi indir: hesap başına bu kadar dakikada bir */
export const DATA_EXPORT_COOLDOWN_MINUTES = 60;
export const ACCOUNT_EVENTS_PAGE_SIZE = 20;

const strict = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape, { error: (issue) => (issue.code === 'unrecognized_keys' ? 'Bu alanlar gönderilemez' : undefined) });

/** Mevcut şifre: kuralı kayıttaki değil, yalnız boş olmasın (eski hesapların şifresi bugünkü kurala uymayabilir) */
const currentPassword = z
  .string({ error: 'Mevcut şifre zorunlu' })
  .min(1, 'Mevcut şifre zorunlu')
  .max(128, 'Şifre en fazla 128 karakter olabilir');

export const changePasswordSchema = strict({
  currentPassword,
  newPassword: newPasswordSchema,
  newPasswordConfirm: z.string({ error: 'Şifre tekrarı zorunlu' }).min(1, 'Şifre tekrarı zorunlu'),
})
  .refine((d) => d.newPassword === d.newPasswordConfirm, { path: ['newPasswordConfirm'], message: 'Şifreler aynı değil' })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ['newPassword'], message: 'Yeni şifre eskisiyle aynı olamaz' });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const changeEmailSchema = strict({ newEmail: emailSchema, password: currentPassword });
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;

export const changeNameSchema = strict({ firstName: personName('Ad'), lastName: personName('Soyad') });
export type ChangeNameInput = z.infer<typeof changeNameSchema>;

/** E-posta değişikliği bağlantısı (adresteki # sonrası). Biçimi bozuksa sunucuya gitmeden "geçersiz". */
export const emailChangeTokenSchema = strict({ token: z.string().min(20).max(100) });
export type EmailChangeTokenInput = z.infer<typeof emailChangeTokenSchema>;

export const freezeAccountSchema = strict({ password: currentPassword });
export type FreezeAccountInput = z.infer<typeof freezeAccountSchema>;

export const deleteAccountSchema = strict({
  password: currentPassword,
  confirm: z.literal(true, { error: 'Devam etmek için kutuyu işaretleyin' }),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

/** Dondurulmuş hesabı açmak: girişteki e-posta ve şifre yeniden gönderilir (tarayıcıda saklanmaz) */
export const reopenAccountSchema = strict({
  email: emailSchema,
  password: z.string({ error: 'Şifre zorunlu' }).min(1, 'Şifre zorunlu').max(128, 'Şifre en fazla 128 karakter olabilir'),
});
export type ReopenAccountInput = z.infer<typeof reopenAccountSchema>;

export const accountEventsQuerySchema = z.object({
  /** Önceki sayfanın son kaydının kimliği (daha eskiler) */
  before: z.uuid().optional(),
});

// ───────────────────────── Yanıtlar ─────────────────────────

/** GET /my/account/security */
export interface AccountSecurity {
  email: string;
  emailVerified: boolean;
  passwordChangedAt: string | null;
  /** Doğrulama bekleyen yeni e-posta */
  pendingEmail: { email: string; expiresAt: string } | null;
  /** Karar #110 · yalnız ekip üyesinde; üyede null */
  twoFactor: TwoFactorInfo | null;
}

export interface AccountSession {
  id: string;
  /** "Chrome · Windows" */
  device: string;
  /** Bu istek bu oturumdan mı geldi */
  current: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export const ACCOUNT_EVENT_TYPES = [
  'LOGIN',
  'NEW_DEVICE_LOGIN',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET',
  'EMAIL_CHANGED',
  'NAME_CHANGED',
  'SESSION_CLOSED',
  'OTHER_SESSIONS_CLOSED',
  'ACCOUNT_FROZEN',
  'ACCOUNT_REOPENED',
  'DELETION_REQUESTED',
  'DATA_EXPORTED',
  'ROLE_CHANGED',
  'PERMISSIONS_CHANGED',
  'TWO_FACTOR_ENABLED',
  'TWO_FACTOR_RESET',
  'TWO_FACTOR_LOCKED',
  'BACKUP_CODE_USED',
  'BACKUP_CODES_RENEWED',
] as const;
export type AccountEventType = (typeof ACCOUNT_EVENT_TYPES)[number];

export const ACCOUNT_EVENT_LABELS: Record<AccountEventType, string> = {
  LOGIN: 'Giriş',
  NEW_DEVICE_LOGIN: 'Yeni bir cihazdan giriş',
  PASSWORD_CHANGED: 'Şifre değişti',
  PASSWORD_RESET: 'Şifre yenilendi',
  EMAIL_CHANGED: 'E-posta değişti',
  NAME_CHANGED: 'Ad soyad değişti',
  SESSION_CLOSED: 'Bir cihazdan çıkış yapıldı',
  OTHER_SESSIONS_CLOSED: 'Diğer cihazlardan çıkış yapıldı',
  ACCOUNT_FROZEN: 'Hesap donduruldu',
  ACCOUNT_REOPENED: 'Hesap yeniden açıldı',
  DELETION_REQUESTED: 'Hesap silme talebi',
  DATA_EXPORTED: 'Veriler indirildi',
  ROLE_CHANGED: 'Rol değişti',
  PERMISSIONS_CHANGED: 'Yönetim yetkileri değişti',
  TWO_FACTOR_ENABLED: 'İki adımlı giriş kuruldu',
  TWO_FACTOR_RESET: 'İki adımlı giriş sıfırlandı',
  TWO_FACTOR_LOCKED: 'Yanlış kodlar yüzünden giriş kilitlendi',
  BACKUP_CODE_USED: 'Yedek kodla giriş',
  BACKUP_CODES_RENEWED: 'Yedek kodlar yenilendi',
};

export interface AccountEventItem {
  id: string;
  type: AccountEventType;
  device: string | null;
  count: number | null;
  createdAt: string;
}

/** GET /my/account/events?before= — en yeniden eskiye; `hasMore` daha eski kayıt var mı */
export interface AccountEventsPage {
  items: AccountEventItem[];
  hasMore: boolean;
}

// ───────────────────────── Bildirim tercihleri ─────────────────────────

export const NOTIFICATION_TOPICS = ['ORDERS', 'SALES', 'MESSAGES', 'QUESTIONS', 'LISTINGS', 'REVIEWS', 'PRICE_DROPS', 'REPORTS'] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

/** Sitede kapatılamayan konular (sipariş ve satış: kaçırılırsa para ve süre kaybı olur) */
export const IN_APP_LOCKED: readonly NotificationTopic[] = ['ORDERS', 'SALES'];

export interface TopicSetting {
  inApp: boolean;
  email: boolean;
}

/** Varsayılanlar: satırı olmayan konu bunları kullanır */
export const NOTIFICATION_DEFAULTS: Record<NotificationTopic, TopicSetting> = {
  ORDERS: { inApp: true, email: true },
  SALES: { inApp: true, email: true },
  MESSAGES: { inApp: true, email: true },
  QUESTIONS: { inApp: true, email: true },
  LISTINGS: { inApp: true, email: true },
  REVIEWS: { inApp: true, email: false },
  PRICE_DROPS: { inApp: true, email: false },
  REPORTS: { inApp: true, email: false },
};

export const TOPIC_OF: Record<NotificationType, NotificationTopic> = {
  NEW_MESSAGE: 'MESSAGES',
  LISTING_APPROVED: 'LISTINGS',
  LISTING_REJECTED: 'LISTINGS',
  LISTING_REMOVED: 'LISTINGS',
  PRICE_DROPPED: 'PRICE_DROPS',
  QUESTION_RECEIVED: 'QUESTIONS',
  QUESTION_ANSWERED: 'QUESTIONS',
  ORDER_RECEIVED: 'SALES',
  ORDER_CANCELLED_BY_BUYER: 'SALES',
  RETURN_REQUESTED: 'SALES',
  ORDER_SHIPPED: 'ORDERS',
  ORDER_CANCELLED_BY_SELLER: 'ORDERS',
  RETURN_APPROVED: 'ORDERS',
  RETURN_REJECTED: 'ORDERS',
  REVIEW_RECEIVED: 'REVIEWS',
  REVIEW_REPLIED: 'REVIEWS',
  REVIEW_REMOVED: 'REVIEWS',
  REPORT_RESOLVED: 'REPORTS',
  ORDER_CANCELLED_BY_SEPOTTO: 'ORDERS',
  SALE_CANCELLED_BY_SEPOTTO: 'SALES',
  ORDER_MARKED_DELIVERED: 'ORDERS',
  DISPUTE_OPENED: 'SALES',
  DISPUTE_DECIDED: 'ORDERS',
  SALE_DISPUTE_DECIDED: 'SALES',
  SALE_CANCEL_WARNING: 'SALES',
  RETURN_WITHDRAWN: 'SALES',
  RETURN_LAPSED: 'ORDERS',
  RETURN_SENT_BACK: 'SALES',
  RETURN_PROBLEM: 'ORDERS',
  RETURN_REFUNDED: 'ORDERS',
  SALE_RETURN_APPROVED: 'SALES',
  SALE_RETURN_REFUNDED: 'SALES',
  PACKAGE_MISSING: 'SALES',
  PACKAGE_RESENT: 'ORDERS',
  PACKAGE_ARRIVED: 'SALES',
  PACKAGE_REFUNDED: 'ORDERS',
  PACKAGE_ESCALATED: 'ORDERS',
};

/** Karar #100 · Bildirimler sayfasında konunun sekmesi. "Tümü" ve "Okunmamış" bütün konulardandır. */
export type NotificationTopicTab = Exclude<NotificationTab, 'tumu' | 'okunmamis'>;
const TAB_OF_TOPIC: Record<NotificationTopic, NotificationTopicTab> = {
  ORDERS: 'siparis',
  SALES: 'satis',
  LISTINGS: 'ilan',
  PRICE_DROPS: 'ilan',
  REPORTS: 'ilan',
  MESSAGES: 'mesaj',
  QUESTIONS: 'mesaj',
  REVIEWS: 'mesaj',
};
export const notificationTabOf = (type: NotificationType): NotificationTopicTab => TAB_OF_TOPIC[TOPIC_OF[type]];
export const notificationTypesIn = (tab: NotificationTopicTab): NotificationType[] =>
  (Object.keys(TOPIC_OF) as NotificationType[]).filter((t) => notificationTabOf(t) === tab);

export type NotificationSettings = Record<NotificationTopic, TopicSetting>;

const topicPatch = z.strictObject({ inApp: z.boolean().optional(), email: z.boolean().optional() });

/** PATCH /my/notification-settings: yalnız değişen konular; kilitli konuda "sitede" kapatılamaz (400) */
export const updateNotificationSettingsSchema = z
  .strictObject(Object.fromEntries(NOTIFICATION_TOPICS.map((t) => [t, topicPatch.optional()])) as Record<
    NotificationTopic,
    z.ZodOptional<typeof topicPatch>
  >)
  .refine((d) => IN_APP_LOCKED.every((t) => d[t]?.inApp !== false), { message: 'Bu bildirim sitede kapatılamaz' });
export type UpdateNotificationSettingsInput = z.infer<typeof updateNotificationSettingsSchema>;

/** Gövde + kişinin bugünkü satırları → tam tercih tablosu */
export function resolveNotificationSettings(rows: { topic: NotificationTopic; inApp: boolean; email: boolean }[]): NotificationSettings {
  const out = { ...NOTIFICATION_DEFAULTS } as NotificationSettings;
  for (const r of rows) out[r.topic] = { inApp: IN_APP_LOCKED.includes(r.topic) ? true : r.inApp, email: r.email };
  return out;
}

// ───────────────────────── Hesabım sayfası ─────────────────────────

/** Hesabım'daki "Süren işler" kartı */
export interface OngoingWork {
  side: 'BUYER' | 'SELLER';
  /** Paket kimliği (sipariş ayrıntısı alıcıda numarayla açılır) */
  packageId: string;
  orderNumber: string;
  title: string;
  /** Pakette birden çok ürün varsa ilkinin adı + "ve N ürün daha" arayüzde */
  moreItems: number;
  thumbUrl: string | null;
  status: (typeof OPEN_PACKAGE_STATUSES)[number];
  shipBy: string;
  shippedAt: string | null;
  carrier: string | null;
  trackingNo: string | null;
}

/** GET /my/account/overview — Hesabım'ın bütün özet verisi tek istekte */
export interface AccountOverview {
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  memberSince: string;
  emailVerified: boolean;
  sellerHandle: string;
  phone: string | null;
  counts: {
    ordersInProgress: number;
    publishedListings: number;
    salesAwaiting: number;
    addresses: number;
    blocked: number;
    questionsWaiting: number;
    pendingReviews: number;
    sessions: number;
    emailTopicsOn: number;
  };
  defaultAddressTitle: string | null;
  sellerRating: { average: number; count: number } | null;
  passwordChangedAt: string | null;
  lastLogin: { at: string; device: string | null } | null;
  /** En çok 3 kart: önce işlem bekleyen satışlar, sonra en yeni siparişler */
  ongoing: OngoingWork[];
}

// ───────────────────────── Değerlendirmelerim, Sorularım, Engellediklerim ─────────────────────────

/** GET /my/reviews?page= — yazdığım değerlendirmeler (en yeni önce); `item.review` dolu */
export interface WrittenReview {
  item: ReviewedItem;
  sellerName: string;
  orderNumber: string;
  createdAt: string;
}
export type WrittenReviewsPage = Paginated<WrittenReview>;
export const WRITTEN_REVIEWS_PAGE_SIZE = 10;
export const writtenReviewsQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(500).default(1) });

export const MY_QUESTIONS_TABS = ['all', 'waiting'] as const;
export const myQuestionsQuerySchema = z.object({
  tab: z.enum(MY_QUESTIONS_TABS).default('all'),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type MyQuestionsQuery = z.infer<typeof myQuestionsQuerySchema>;

export interface MyQuestion {
  id: string;
  text: string;
  status: 'PENDING' | 'ANSWERED' | 'REMOVED';
  answer: string | null;
  answeredAt: string | null;
  createdAt: string;
  listing: { number: number; title: string; thumbUrl: string | null; open: boolean };
}
export interface MyQuestionsPage extends Paginated<MyQuestion> {
  counts: { all: number; waiting: number };
}

export interface BlockedPerson {
  /** Engeli kaldırmak için (kullanıcı kimliği dışarı çıkmaz) */
  handle: string;
  name: string;
  initials: string;
  since: string;
}
export const sessionIdSchema = z.uuid({ error: 'Oturum bulunamadı' });

// ───────────────────────── Karar #93 · hassas işlemde şifre doğrulaması ─────────────────────────

/** Şifre doğrulaması bu kadar dakika geçerli (yalnız o oturumda) */
export const REAUTH_MINUTES = 15;

/**
 * POST /my/account/confirm-password { password } → { until }. Hassas yönetim işlemleri (askıya alma, silme talebini uygulama, sipariş
 * müdahalesi) son 15 dakikada şifre doğrulanmamışsa 403 REAUTH_REQUIRED döner; arayüz şifreyi sorar, doğrulayıp işlemi yineler.
 */
export const confirmPasswordSchema = z.strictObject({
  password: z.string().min(1, 'Şifrenizi yazın').max(200, 'Şifre çok uzun'),
});
export type ConfirmPasswordInput = z.infer<typeof confirmPasswordSchema>;

