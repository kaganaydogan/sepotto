import { z } from 'zod';
import type { Paginated } from '../api.js';
import { RETURN_STATUSES, type PackageActor, type PackageStatus } from '../package-status.js';
import type { UserStatus } from '../roles.js';
import type { AddressSnapshot } from './addresses.js';
import type { NotificationType } from './notifications.js';
import { PLATFORM_CANCEL_REASONS, type PackageCoreView } from './my-orders.js';
import { DAY_ORDER_ERROR, dayOrder, dayRangeFields } from './day.js';

/*
 * Karar #92 · Yönetim › Siparişler. YALNIZ Sistem Yöneticisi (moderatör içerikle ilgilenir; siparişte adres, telefon ve ödeme var).
 *   GET  /admin/orders?q=&durum=&dikkat=&kullanici=&from=&to=&page=  → AdminOrdersPage (paket başına satır)
 *   GET  /admin/orders/summary                                     → AdminOrdersSummary (genel bakış paneli ve menü sayacı)
 *   GET  /admin/orders/:number                                     → AdminOrderDetail
 *   POST /admin/orders/packages/:id/cancel   { reason, note }      paketi iptal: tutar iade edilir; kargoya verilmemişse stok geri gelir
 *   POST /admin/orders/packages/:id/deliver  { note }              takılı kalan kargoyu Teslim edildi say
 *   POST /admin/orders/packages/:id/dispute  { outcome, note }     açık anlaşmazlığı karara bağla
 *   POST /admin/orders/:number/notes          { text }             → AdminOrderNote (yalnız yöneticilerin gördüğü iç not)
 * Müdahaleler gövdesiz 204; işlem geçmişine yazılır, iki tarafa bildirim gider. Yönetici taraf olduğu siparişe müdahale edemez (403
 * ORDER_CONFLICT). Paket o arada değiştiyse 409 PACKAGE_STATE_CHANGED.
 */

// ───────────────────────── Liste sorgusu ─────────────────────────

export const ADMIN_ORDERS_PAGE_SIZE = 25;

/** Aşama sekmeleri (karar #93): siparişin nerede olduğu. "Tümü" sekmesi parametresizdir. */
export const ADMIN_ORDER_STAGES = {
  'kargo-bekleyen': ['PLACED', 'PREPARING'],
  kargoda: ['SHIPPED', 'NOT_DELIVERED'],
  teslim: ['DELIVERED'],
  iade: [...RETURN_STATUSES, 'RETURNED'],
  iptal: ['CANCELLED'],
} as const satisfies Record<string, readonly PackageStatus[]>;
export type AdminOrderStage = keyof typeof ADMIN_ORDER_STAGES;

/** Sıralama: en yeni (varsayılan), en eski, en geç kalan (kargo son günü en eski olan önce) */
/** Sıralama seçilmediğinde: gecikende son günü en eski, itirazda en eski üstte (liste ve sıralama kutusu aynı kuralı kullanır) */
export const defaultOrderSort = (attention: AdminOrderAttention | undefined): AdminOrderSort =>
  attention === 'gecikme' ? 'gecikme' : attention === 'itiraz' ? 'eski' : 'yeni';

export const ADMIN_ORDER_SORTS = ['yeni', 'eski', 'gecikme'] as const;
export type AdminOrderSort = (typeof ADMIN_ORDER_SORTS)[number];

/**
 * Dikkat isteyen paketler:
 *   gecikme: kargolama son günü geçti, hâlâ kargoya verilmedi
 *   itiraz:  Sepotto'nun kararını bekleyen anlaşmazlık (iade itirazı, iade edilen üründe sorun, ulaşmayan paket)
 *   askida:  satıcısı askıda, donmuş ya da silinmeyi bekleyen, kargoya verilmemiş paket
 */
export const ADMIN_ORDER_ATTENTION = ['gecikme', 'itiraz', 'askida'] as const;
export type AdminOrderAttention = (typeof ADMIN_ORDER_ATTENTION)[number];

export const adminOrdersQuerySchema = z
  .object({
    q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
    asama: z.enum(Object.keys(ADMIN_ORDER_STAGES) as [AdminOrderStage, ...AdminOrderStage[]], { error: 'Geçersiz aşama' }).optional(),
    sirala: z.enum(ADMIN_ORDER_SORTS, { error: 'Geçersiz sıralama' }).optional(),
    dikkat: z.enum(ADMIN_ORDER_ATTENTION, { error: 'Geçersiz süzgeç' }).optional(),
    /** Alıcı ya da satıcı olarak bu kullanıcının paketleri (kullanıcı detayından gelinir) */
    kullanici: z.uuid({ error: 'Geçersiz kullanıcı' }).optional(),
    /** Sipariş günü aralığı (Türkiye günü, iki uç dahil) */
    ...dayRangeFields,
    page: z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1),
  })
  .refine(dayOrder, DAY_ORDER_ERROR);
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;

// ───────────────────────── İstek gövdeleri ─────────────────────────

const keysOf = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
const reasonText = (max: number) =>
  z.string().trim().min(5, 'Gerekçeyi en az 5 karakterle yazın').max(max, `Gerekçe en fazla ${max} karakter olabilir`);

/** Not iki tarafa da gösterilir */
export const adminCancelPackageSchema = z.strictObject({
  reason: z.enum(keysOf(PLATFORM_CANCEL_REASONS), { error: 'Bir gerekçe seçin' }),
  note: reasonText(300),
});
export type AdminCancelPackageInput = z.input<typeof adminCancelPackageSchema>;

/** Not yalnız yönetimde (işlem geçmişi) görünür; alıcıya "Sepotto teslim edildi saydı" yazar */
export const adminDeliverPackageSchema = z.strictObject({ note: reasonText(300) });
export type AdminDeliverPackageInput = z.input<typeof adminDeliverPackageSchema>;

/** Gerekçe iki tarafa da gösterilir */
export const disputeDecisionSchema = z.strictObject({
  outcome: z.enum(['BUYER', 'SELLER'], { error: 'Kimin haklı olduğunu seçin' }),
  note: reasonText(500),
});
export type DisputeDecisionInput = z.input<typeof disputeDecisionSchema>;

export const orderNoteSchema = z.strictObject({
  text: z.string().trim().min(1, 'Notu yazın').max(1000, 'Not en fazla 1000 karakter olabilir'),
});
export type OrderNoteInput = z.input<typeof orderNoteSchema>;

// ───────────────────────── Yanıtlar ─────────────────────────

/** Siparişin tarafı (yönetici tam adı görür) */
export interface AdminOrderParty {
  id: string;
  fullName: string;
  status: UserStatus;
}

export interface AdminPackageRow {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: PackageStatus;
  buyer: AdminOrderParty;
  seller: AdminOrderParty;
  /** İlk ürünün adı ve küçük görseli; `itemCount` ürün çeşidi */
  title: string;
  thumbUrl: string | null;
  itemCount: number;
  paidTotal: number;
  shipBy: string;
  /** Kargo firmasının adı ve takip numarası; kargoya verilmediyse null */
  carrier: string | null;
  trackingNo: string | null;
  /** Kargolama son günü geçtiyse kaç gün geçti (kargoya verilmemiş pakette) */
  lateDays: number | null;
  /** İtiraz: açık ya da karara bağlanmış */
  dispute: 'OPEN' | 'DECIDED' | null;
  /** Son hareket: kim, ne zaman */
  lastEvent: { at: string; actor: PackageActor; status: PackageStatus };
}

export interface AdminOrdersPage extends Paginated<AdminPackageRow> {
  /** Dikkat süzgeçlerinin sayıları (öbür süzgeçlerden bağımsız, bütün paketler) */
  attention: Record<AdminOrderAttention, number>;
  /** Aşama sekmelerinin sayıları: arama, tarih, kişi ve dikkat süzgecine göre (aşamanın kendisi hariç) */
  stages: Record<AdminOrderStage | 'tumu', number>;
}

export interface AdminOrdersSummary {
  /** Bugün (Türkiye günü) verilen sipariş ve ödenen toplam */
  today: { orders: number; total: number };
  /** Sürmekte olan paket: alındı, hazırlanıyor, kargoda, iade istendi */
  open: number;
  attention: Record<AdminOrderAttention, number>;
  /** Kargoya verilmemiş paket; bugün son günü olan; bugün bitince kendiliğinden iptal edilecek */
  toShip: number;
  dueToday: number;
  cancelTomorrow: number;
  /** Açık itirazlardan en yakın kendiliğinden karar günü ("2026-12-24"), yoksa null */
  nextDecideDay: string | null;
}


/** Pakette kime hangi bildirim gitti (karar #93): "bana haber gelmedi" sorusunun cevabı */
export interface PackageNoticeLog {
  at: string;
  to: 'BUYER' | 'SELLER';
  type: NotificationType;
  /** E-posta gönderildiyse anı; `emailPending`: sırada (dakikada bir gönderilir); `emailFailed`: gönderilemedi; hiçbiri yoksa tercihi kapalı */
  emailedAt: string | null;
  emailPending: boolean;
  emailFailed: boolean;
  read: boolean;
}

export interface AdminPackageView extends PackageCoreView {
  seller: AdminOrderParty & {
    handle: string | null;
    email: string;
    phone: string | null;
    /** Son 90 günün kısa karnesi */
    card: { sales: number; onTimeRate: number | null; cancels: number; returnRate: number | null };
  };
  notices: PackageNoticeLog[];
  lateDays: number | null;
  /** Kargoya verilmezse kendiliğinden iptal edileceği gün (yalnız kargoya verilmemiş pakette) */
  autoCancelDay: string | null;
  /** Bu pakette yapılabilecek müdahaleler (sunucu yine denetler) */
  can: { cancel: boolean; deliver: boolean; decide: boolean };
}

export interface AdminOrderNote {
  id: string;
  at: string;
  author: string;
  text: string;
}

export interface AdminOrderDetail {
  number: string;
  createdAt: string;
  legalVersion: string;
  buyer: AdminOrderParty & { email: string; orders: number; returns: number; memberSince: string };
  shippingAddress: AddressSnapshot;
  /** Teslimatla aynıysa null */
  billingAddress: AddressSnapshot | null;
  invoice: { companyName: string; taxNumber: string; taxOffice: string } | null;
  payment: {
    cardBrand: string | null;
    cardBank: string | null;
    cardLast4: string;
    installments: number;
    itemsTotal: number;
    shippingTotal: number;
    total: number;
    installmentTotal: number;
  };
  packages: AdminPackageView[];
  notes: AdminOrderNote[];
  /** Yönetici bu siparişin alıcısı ya da satıcısı: müdahale edemez */
  conflict: boolean;
}

/** Karar #92 · satıcı karnesi (kullanıcı detayı, son 90 gün). Satışı hiç olmayan hesapta null. */
export interface SellerScorecard {
  days: number;
  /** Bu sürede verilen paket */
  sales: number;
  /** Kargoya verilenlerden son günü kaçırmayanlar / kargoya verilenler (hiç yoksa null) */
  onTimeRate: number | null;
  /** Satıcının kendi iptali ve geç kaldığı için düşen iptal (alıcı "satıcı zamanında kargoya vermedi" ya da kendiliğinden) */
  sellerCancels: number;
  lateCancels: number;
  /** İade edilen / teslim edilen (hiç yoksa null) */
  returnRate: number | null;
  disputes: number;
  disputesLost: number;
  /** Şu an kargoya verilmemiş açık paket (askıya alırken gösterilir) */
  openToShip: number;
  /** Karar #93: satıcı puanı (bütün ürünlerinin değerlendirmeleri) ve sitenin aynı süredeki zamanında kargo oranı (karşılaştırma için) */
  rating: { average: number; count: number } | null;
  siteOnTimeRate: number | null;
}
