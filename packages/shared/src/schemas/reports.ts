import { z } from 'zod';
import type { Paginated } from '../api.js';
import type { ListingStatus } from '../listing-status.js';
import type { UserStatus } from '../roles.js';
import { reasonRequiredSchema } from './admin-users.js';
import { DAY_ORDER_ERROR, dayOrder, dayRangeFields } from './day.js';

/*
 * Karar #89 · Şikâyetler.
 *   - Üye dört şeyi şikâyet eder: yayındaki ilanı (kendi ilanı değil), yayındaki değerlendirmeyi (kendi yazdığı değil; ürünün satıcısı
 *     da şikâyet edebilir), yayımlanmış soruyu (kendi sorduğu değil, karar #128) ve içinde bulunduğu konuşmadaki karşı tarafı (karşı taraf en az bir mesaj yazmış olmalı).
 *   - Aynı kişinin aynı hedefe tek açık şikâyeti olur: tekrar gönderilen şikâyet yeni kayıt açmaz, var olanı döner.
 *   - Üye 24 saatte en çok `REPORT_DAILY_LIMIT` şikâyet gönderir. Şikâyet edilen kişi kimin şikâyet ettiğini hiçbir yerde görmez.
 *   - Yönetimde şikâyetler hedef hedef toplanır ("vaka"): bir ilana gelen on şikâyet tek satırdır. `REPORT_PRIORITY_REPORTERS` ve
 *     üstü farklı kişinin şikâyet ettiği açık vaka kuyrukta öne geçer.
 *   - Karar, moderatörün gördüğü andaki (`upTo`) bütün açık şikâyetleri birlikte kapatır: "Gerekçeyle kapat" (içerik kalır) ya da
 *     işlem (ilanı yayından kaldır, değerlendirmeyi kaldır, hesabı askıya al; askı yalnız Sistem Yöneticisi). Sonradan gelen şikâyet
 *     açık kalır. Kendisi hakkındaki şikâyete karar veremez.
 *   - İçerik başka yoldan kalkarsa açık şikâyetler kendiliğinden kapanır: ilan yayından kaldırılınca / değerlendirme kaldırılınca /
 *     hesap askıya alınınca "işlem yapıldı", ilan silinince ya da satışı tamamlanınca "kapatıldı".
 *   - Şikâyet edene sonuç olarak yalnız "incelendi" gider, gerekçe gitmez (karar #11; bildirim sonra).
 */

export const REPORT_TARGETS = ['LISTING', 'REVIEW', 'QUESTION', 'CONVERSATION'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  'FRAUD',
  'COUNTERFEIT',
  'PROHIBITED_ITEM',
  'MISLEADING',
  'INAPPROPRIATE',
  'DUPLICATE',
  'OFF_PLATFORM',
  'HARASSMENT',
  'SPAM',
  'OTHER',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['OPEN', 'CLOSED', 'ACTIONED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  OPEN: 'Açık',
  CLOSED: 'Kapatılan',
  ACTIONED: 'İşlem yapılan',
};

export const REPORT_TARGET_LABELS: Record<ReportTarget, string> = {
  LISTING: 'İlan',
  REVIEW: 'Değerlendirme',
  QUESTION: 'Soru',
  CONVERSATION: 'Mesaj',
};

/** Hedefe göre seçilebilen nedenler, ekrandaki sırasıyla; ad hedefe göre değişebilir ("Yanıltıcı ilan" / "Ürünle ilgisiz") */
export const REPORT_REASON_OPTIONS: Record<ReportTarget, readonly { reason: ReportReason; label: string }[]> = {
  LISTING: [
    { reason: 'FRAUD', label: 'Dolandırıcılık şüphesi' },
    { reason: 'COUNTERFEIT', label: 'Sahte / taklit ürün' },
    { reason: 'PROHIBITED_ITEM', label: 'Yasaklı ürün' },
    { reason: 'MISLEADING', label: 'Yanıltıcı ilan' },
    { reason: 'INAPPROPRIATE', label: 'Uygunsuz içerik' },
    { reason: 'DUPLICATE', label: 'Tekrarlanan ilan' },
    { reason: 'OTHER', label: 'Diğer' },
  ],
  REVIEW: [
    { reason: 'INAPPROPRIATE', label: 'Hakaret ya da uygunsuz dil' },
    { reason: 'MISLEADING', label: 'Ürünle ilgisiz ya da yanıltıcı' },
    { reason: 'SPAM', label: 'Reklam ya da spam' },
    { reason: 'OTHER', label: 'Diğer' },
  ],
  QUESTION: [
    { reason: 'INAPPROPRIATE', label: 'Hakaret ya da uygunsuz dil' },
    { reason: 'MISLEADING', label: 'Ürünle ilgisiz ya da yanıltıcı' },
    { reason: 'SPAM', label: 'Reklam ya da spam' },
    { reason: 'OTHER', label: 'Diğer' },
  ],
  CONVERSATION: [
    { reason: 'FRAUD', label: 'Dolandırıcılık şüphesi' },
    { reason: 'OFF_PLATFORM', label: 'Site dışında ödeme istiyor' },
    { reason: 'HARASSMENT', label: 'Hakaret ya da taciz' },
    { reason: 'SPAM', label: 'Reklam ya da spam' },
    { reason: 'OTHER', label: 'Diğer' },
  ],
};

/** Yönetimde nedenin kısa adı (hedeften bağımsız) */
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  FRAUD: 'Dolandırıcılık',
  COUNTERFEIT: 'Sahte ürün',
  PROHIBITED_ITEM: 'Yasaklı ürün',
  MISLEADING: 'Yanıltıcı',
  INAPPROPRIATE: 'Uygunsuz',
  DUPLICATE: 'Tekrarlanan',
  OFF_PLATFORM: 'Site dışı ödeme',
  HARASSMENT: 'Hakaret / taciz',
  SPAM: 'Spam',
  OTHER: 'Diğer',
};

export const REPORT_DESCRIPTION_MAX = 500;
/** "Diğer" seçilince açıklama zorunlu ve en az bu kadar karakter */
export const REPORT_OTHER_MIN = 10;
export const REPORT_DAILY_LIMIT = 20;
/** Bu kadar farklı kişinin şikâyet ettiği açık vaka kuyrukta öne geçer */
export const REPORT_PRIORITY_REPORTERS = 3;
export const REPORT_CASES_PAGE_SIZE = 20;
/** Vaka detayında konuşmadan gösterilen en çok mesaj (şikâyet anına kadar, en yenileri) */
export const REPORT_MESSAGES_MAX = 100;

/** İşlemin adı: hedefe göre */
export const REPORT_ACTION_LABELS: Record<ReportTarget, string> = {
  LISTING: 'Yayından kaldır',
  REVIEW: 'Değerlendirmeyi kaldır',
  QUESTION: 'Soruyu kaldır',
  CONVERSATION: 'Hesabı askıya al',
};

/** İşlem geçmişine yazılan işlem adları (AuditLog.action) */
export const REPORT_AUDIT_ACTIONS = { CLOSE: 'report.close', ACTION: 'report.action' } as const;

// ───────────────────────── Üye: şikâyet gönder ─────────────────────────

const description = z
  .string()
  .trim()
  .max(REPORT_DESCRIPTION_MAX, `Açıklama en fazla ${REPORT_DESCRIPTION_MAX} karakter olabilir`)
  .optional()
  .transform((v) => v || undefined);
const reason = z.enum(REPORT_REASONS, { error: 'Bir neden seçin' });
const listingNo = z.number({ error: 'Geçersiz ilan numarası' }).int('Geçersiz ilan numarası').min(1).max(2_147_483_647);

/** POST /reports — hedef türüne göre tek gövde */
export const createReportSchema = z
  .discriminatedUnion('type', [
    z.strictObject({ type: z.literal('LISTING'), listingNo, reason, description }),
    z.strictObject({ type: z.literal('REVIEW'), reviewId: z.uuid({ error: 'Geçersiz değerlendirme' }), reason, description }),
    z.strictObject({ type: z.literal('QUESTION'), questionId: z.uuid({ error: 'Geçersiz soru' }), reason, description }),
    z.strictObject({
      type: z.literal('CONVERSATION'),
      conversationId: z.uuid({ error: 'Geçersiz konuşma' }),
      reason,
      description,
      /** Şikâyetle birlikte karşı tarafı engelle */
      block: z.boolean().default(false),
    }),
  ])
  .superRefine((v, ctx) => {
    if (!REPORT_REASON_OPTIONS[v.type].some((o) => o.reason === v.reason)) {
      ctx.addIssue({ code: 'custom', path: ['reason'], message: 'Bir neden seçin' });
    }
    if (v.reason === 'OTHER' && (v.description?.length ?? 0) < REPORT_OTHER_MIN) {
      ctx.addIssue({ code: 'custom', path: ['description'], message: `Kısaca anlatın (en az ${REPORT_OTHER_MIN} karakter)` });
    }
  });
export type CreateReportInput = z.input<typeof createReportSchema>;
export type CreateReportBody = z.output<typeof createReportSchema>;

export interface CreateReportResult {
  id: string;
  /** false: aynı hedefe açık şikâyetin zaten vardı (yeni kayıt açılmadı) */
  created: boolean;
}

/** GET /my/reports/open — üyenin açık şikâyetleri: düğme "Şikâyet ettin" görünsün */
export interface MyOpenReports {
  listings: number[];
  reviews: string[];
  questions: string[];
  conversations: string[];
}

// ───────────────────────── Yönetim ─────────────────────────

const pageParam = z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1);

/**
 * GET /admin/reports?status=&type=&q=&from=&to=&page= · q: ilan başlığı / numarası ya da şikâyet edilen kişinin adı / e-postası
 * from / to: bu günlerde en az bir şikâyet gelen vakalar (karar #94)
 */
export const reportCasesQuerySchema = z.object({
  /** ALL: bütün vakalar, açıklar önce (karar #96; Raporlar buraya açar) */
  status: z.enum([...REPORT_STATUSES, 'ALL']).default('OPEN'),
  type: z.enum(REPORT_TARGETS).optional(),
  q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
  ...dayRangeFields,
  page: pageParam,
}).refine(dayOrder, DAY_ORDER_ERROR);
export type ReportCasesQuery = z.infer<typeof reportCasesQuerySchema>;

/** Adresteki hedef türü: /admin/reports/ilan/<kimlik> */
export const REPORT_TARGET_SLUGS: Record<ReportTarget, string> = {
  LISTING: 'ilan',
  REVIEW: 'degerlendirme',
  QUESTION: 'soru',
  CONVERSATION: 'mesaj',
};
export const reportTargetSlugSchema = z
  .enum(['ilan', 'degerlendirme', 'soru', 'mesaj'], { error: 'Geçersiz şikâyet türü' })
  .transform((s) => (Object.keys(REPORT_TARGET_SLUGS) as ReportTarget[]).find((t) => REPORT_TARGET_SLUGS[t] === s)!);
export const reportTargetIdSchema = z.uuid({ error: 'Geçersiz kayıt' });
/**
 * Konuşma vakası kişi kişidir: iki taraf birbirini şikâyet ederse iki ayrı vaka olur, karar ve askı yalnız o kişi
 * hakkındaki şikâyetlere uygulanır. Adreste `?kisi=<kullanıcı kimliği>` (yalnız konuşmada, zorunlu).
 */
export const reportCaseQuerySchema = z.strictObject({ kisi: z.uuid({ error: 'Geçersiz kişi' }).optional() });
export type ReportCaseQuery = z.infer<typeof reportCaseQuerySchema>;

export const REPORT_DECISIONS = ['CLOSE', 'ACTION'] as const;
export type ReportDecision = (typeof REPORT_DECISIONS)[number];

/**
 * Karar. `upTo`: moderatörün gördüğü en yeni açık şikâyetin zamanı (detaydaki `upTo`): yalnız o ana kadar gelenler kapanır.
 * `version`: işlemde içeriğin sürümü (detaydaki `version`); bu arada içerik değiştiyse 409 (görmediği içeriği kaldırmasın).
 */
export const reportDecisionSchema = z.strictObject({
  decision: z.enum(REPORT_DECISIONS, { error: 'Geçersiz karar' }),
  reason: reasonRequiredSchema.shape.reason,
  upTo: z.iso.datetime({ offset: true, error: 'Geçersiz zaman, sayfayı yenileyin' }),
  version: z.iso.datetime({ offset: true, error: 'Geçersiz sürüm bilgisi, sayfayı yenileyin' }),
});
export type ReportDecisionInput = z.infer<typeof reportDecisionSchema>;

/** Bir seferde en çok bir sayfa vaka */
export const BULK_REPORTS_MAX = REPORT_CASES_PAGE_SIZE;

/**
 * POST /admin/reports/bulk-close (karar #129): seçilen açık vakalar aynı gerekçeyle kapatılır (içerik kalır). `upTo`: listede görülen son
 * şikâyetin zamanı (`lastAt`). İşlem (kaldırma, askı) toplu yapılmaz: dosya açılarak verilir.
 */
export const bulkCloseReportsSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        type: z.enum(REPORT_TARGETS, { error: 'Geçersiz şikâyet türü' }),
        targetId: reportTargetIdSchema,
        personId: z.uuid({ error: 'Geçersiz kişi' }),
        upTo: reportDecisionSchema.shape.upTo,
      }),
    )
    .min(1, 'En az bir şikâyet seçin')
    .max(BULK_REPORTS_MAX, `Bir seferde en çok ${BULK_REPORTS_MAX} şikâyet seçilebilir`),
  reason: reasonRequiredSchema.shape.reason,
});
export type BulkCloseReportsInput = z.infer<typeof bulkCloseReportsSchema>;

export interface ReportPerson {
  id: string;
  name: string;
  email: string;
}

/** Kuyruktaki vaka: bir hedefin açık şikâyetleri ya da bir kararla birlikte kapanan şikâyetleri */
export interface ReportCaseItem {
  type: ReportTarget;
  targetId: string;
  status: ReportStatus;
  reports: number;
  reporters: number;
  /** Açık vakada `REPORT_PRIORITY_REPORTERS` ve üstü farklı kişi */
  priority: boolean;
  /** Nedenlere göre sayı, çoktan aza */
  reasons: { reason: ReportReason; count: number }[];
  firstAt: string;
  lastAt: string;
  /** Kapanan vakada karar */
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolution: string | null;
  subject: {
    /** İlan başlığı; değerlendirmede ürün adı */
    title: string;
    listingNumber: number;
    thumbUrl: string | null;
    /** Değerlendirmede yorum ve puan, soruda sorunun metni */
    excerpt: string | null;
    rating: number | null;
    /** Şikâyet edilen: ilan sahibi, değerlendirme yazarı ya da konuşmadaki kişi */
    person: ReportPerson & { status: UserStatus };
  };
}

export interface ReportCasesPage extends Paginated<ReportCaseItem> {
  /** Aramaya ve türe uyan vaka sayısı, duruma göre (sekmeler) */
  counts: Record<ReportStatus, number>;
}

export interface ReportEntry {
  id: string;
  reason: ReportReason;
  description: string | null;
  /** Bakan yetkili şikâyet edilenin kendisiyse boş, açıklama da gelmez (karar #89: kimin şikâyet ettiğini görmez) */
  reporter: ReportPerson | null;
  createdAt: string;
}

export interface ReportDecisionEntry {
  status: Exclude<ReportStatus, 'OPEN'>;
  resolvedAt: string;
  /** Kendiliğinden kapandıysa (içerik başka yoldan kalktı) null */
  resolvedBy: string | null;
  resolution: string | null;
  reports: ReportEntry[];
}

export interface ReportCaseDetail {
  type: ReportTarget;
  targetId: string;
  /** Açık şikâyet yoksa null */
  upTo: string | null;
  version: string;
  /** İşlem yapılamıyorsa nedeni: OWN kendisi hakkında, ROLE askı yalnız yönetici, STATE içerik zaten kalkmış / işlem yapılamaz */
  actionBlock: 'OWN' | 'ROLE' | 'STATE' | null;
  /** Kendisi hakkındaki, kendi şikâyet ettiği ya da tarafı olduğu konuşmadaki vakaya karar veremez */
  canDecide: boolean;
  person: ReportPerson & {
    status: UserStatus;
    memberSince: string;
    /** Bu kişi hakkındaki bütün şikâyetler: toplam vaka ve işlem yapılan vaka */
    past: { cases: number; actioned: number };
  };
  listing: {
    id: string;
    number: number;
    title: string;
    status: ListingStatus;
    price: number | null;
    description: string;
    categoryPath: string | null;
    city: string | null;
    photos: { id: string; url: string; thumbUrl: string }[];
    seller: ReportPerson;
  };
  review: {
    id: string;
    rating: number;
    comment: string | null;
    status: 'PUBLISHED' | 'REMOVED';
    itemTitle: string;
    reply: string | null;
    photos: { id: string; url: string; thumbUrl: string }[];
    createdAt: string;
    editedAt: string | null;
  } | null;
  question: {
    id: string;
    text: string;
    answer: string | null;
    status: 'PENDING' | 'ANSWERED' | 'REMOVED' | 'WITHDRAWN';
    askedAt: string;
    answeredAt: string | null;
  } | null;
  conversation: {
    id: string;
    buyer: ReportPerson;
    seller: ReportPerson;
    /** Şikâyet anına kadar, eskiden yeniye */
    messages: { id: string; from: 'buyer' | 'seller'; body: string; createdAt: string }[];
    /** Daha eski mesaj var */
    truncated: boolean;
  } | null;
  open: ReportEntry[];
  history: ReportDecisionEntry[];
}
