import { z } from 'zod';
import type { Paginated } from '../api.js';
import {
  RETURN_STATUSES,
  SELLER_TURN_STATUSES,
  type PackageAction,
  type PackageActor,
  type PackageStatus,
} from '../package-status.js';
import type { AddressSnapshot } from './addresses.js';
import type { ItemCondition } from './listings.js';
import type { MyReview, SellerReviewSummary } from './reviews.js';

/*
 * Siparişlerim ve Satışlarım (karar #86).
 *   GET  /my/orders?sekme=&donem=&q=&page=          → MyOrdersPage   (alıcı; sipariş başına, sekmeye uyan paketlerle)
 *   GET  /my/orders/:number                         → OrderDetail    (alıcı; bütün paketler ve geçmişleri)
 *   POST /my/orders/packages/:id/cancel   { reason }            alıcı iptali (kargoya verilmeden)
 *   POST /my/orders/packages/:id/deliver                        teslim aldım
 *   POST /my/orders/packages/:id/missing  { reason, note }      paket ulaşmadı (karar #125)
 *   POST /my/orders/packages/:id/return   { items, reason, note }  iade isteği: ürün ve adet seçilir (karar #124)
 *   POST /my/orders/packages/:id/return/ship      { trackingNo }   iade ürünü kargoya verdim / takip no düzelt
 *   POST /my/orders/packages/:id/return/withdraw                   iadeden vazgeç (ürün kargoya verilmeden)
 *   GET  /my/sales?sekme=&q=&page=                  → MySalesPage    (satıcı; paket başına)
 *   POST /my/sales/:id/prepare                                  hazırlamaya başla
 *   POST /my/sales/:id/ship               { carrier, trackingNo }  kargoya verdim / takip no düzelt
 *   POST /my/sales/:id/cancel             { reason, note }      satıcı iptali
 *   POST /my/sales/:id/resend             { carrier, trackingNo }  ulaşmayan paketi yeniden gönderdim
 *   POST /my/sales/:id/refund                                   ulaşmayan paketin tutarını iade et
 *   POST /my/sales/:id/contest            { note }              paket teslim edildi: karar Sepotto'nun
 *   POST /my/sales/:id/return/approve     { addressId, carrier }  iadeyi onayla: iade adresi kendi adreslerinden
 *   POST /my/sales/:id/return/reject      { reason }            iadeyi reddet (gerekçe alıcıya gösterilir)
 *   POST /my/sales/:id/return/receive     { restock }           iade ürünü teslim aldım: tutar iade edilir, istenirse stok artar
 *   POST /my/sales/:id/return/problem     { reason, note }      iade edilen üründe sorun var: karar Sepotto'nun
 *   POST /my/orders/packages/:id/dispute  { returnId, note }              karar #92: reddedilen iadeye Sepotto'ya itiraz (bir kez, süresinde)
 * İşlemler gövdesiz 204 döner; paket o arada başka durumdaysa 409 PACKAGE_STATE_CHANGED. Başkasının paketi ve olmayan paket 404.
 */

// ───────────────────────── Gerekçeler ─────────────────────────

/** Alıcının iptal gerekçeleri. SELLER_LATE yalnız satıcı kargoya son günü kaçırdıysa seçilebilir (ilk seçenek olur). */
export const BUYER_CANCEL_REASONS = {
  SELLER_LATE: 'Satıcı zamanında kargoya vermedi',
  CHANGED_MIND: 'Vazgeçtim',
  BETTER_PRICE: 'Daha uygun fiyat buldum',
  WRONG_SELECTION: 'Yanlış ürün ya da adet seçtim',
  ADDRESS_CHANGE: 'Teslimat adresini değiştirmem gerek',
} as const;
export type BuyerCancelReason = keyof typeof BUYER_CANCEL_REASONS;

export const SELLER_CANCEL_REASONS = {
  OUT_OF_STOCK: 'Stokta kalmadı',
  DAMAGED: 'Ürün hasar gördü',
  BUYER_ASKED: 'Alıcı istedi',
  OTHER: 'Diğer',
} as const;

/** İade gerekçeleri. CHANGED_MIND (cayma) yalnız seçilen bütün ürünler sıfırsa. */
export const RETURN_REASONS = {
  CHANGED_MIND: 'Vazgeçtim (cayma hakkı)',
  NOT_AS_DESCRIBED: 'Ürün açıklamadaki gibi değil',
  DEFECTIVE: 'Kusurlu ya da hasarlı geldi',
  WRONG_ITEM: 'Yanlış ürün geldi',
} as const;
export type ReturnReason = keyof typeof RETURN_REASONS;

/**
 * Karar #92 · Sepotto'nun (yönetici) iptal gerekçeleri. Kendiliğinden iptalde (sistem, satıcı geç kaldı) `SELLER_LATE` kullanılır.
 * Yöneticinin notu iki tarafa da gösterilir.
 */
export const PLATFORM_CANCEL_REASONS = {
  SELLER_UNRESPONSIVE: 'Satıcı siparişi işleme almadı',
  SELLER_SUSPENDED: 'Satıcı hesabı askıya alındı',
  NOT_DELIVERED: 'Paket alıcıya ulaşmadı',
  SECURITY: 'Güvenlik incelemesi',
  BUYER_REQUEST: 'Alıcının talebi',
  OTHER: 'Diğer',
} as const;
export type PlatformCancelReason = keyof typeof PLATFORM_CANCEL_REASONS;

/** Karar #125 · alıcının "Paket ulaşmadı" bildirimi. NO_MOVEMENT kargoya verildikten birkaç iş günü sonra seçilebilir (`noMovementDay`). */
export const MISSING_REASONS = {
  NO_MOVEMENT: 'Kargo takibinde hareket yok',
  MARKED_DELIVERED: 'Teslim edildi görünüyor, almadım',
  REFUSED_DAMAGED: 'Paket hasarlıydı, teslim almadım',
} as const;
export type MissingReason = keyof typeof MISSING_REASONS;

/** Karar #124 · satıcının iade edilen ürün için bildirdiği sorun */
export const RETURN_PROBLEMS = {
  USED_OR_DAMAGED: 'Ürün kullanılmış ya da hasarlı',
  MISSING_PARTS: 'Eksik parça var',
  DIFFERENT_ITEM: 'Farklı ürün geldi',
  NOT_ARRIVED: 'İade paketi ulaşmadı',
} as const;
export type ReturnProblem = keyof typeof RETURN_PROBLEMS;

/** Kayıttaki gerekçe kodunun adı (eski / bilinmeyen kod olduğu gibi gösterilir) */
export function reasonLabel(code: string): string {
  const all: Record<string, string> = {
    ...BUYER_CANCEL_REASONS,
    ...SELLER_CANCEL_REASONS,
    ...RETURN_REASONS,
    ...PLATFORM_CANCEL_REASONS,
    ...MISSING_REASONS,
    ...RETURN_PROBLEMS,
  };
  return all[code] ?? code;
}

const keysOf = <T extends Record<string, unknown>>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

// ───────────────────────── Kargo firmaları ─────────────────────────

/**
 * Satıcının seçebileceği firmalar. `trackingUrl` firmanın herkese açık gönderi sorgulama sayfasıdır: "Kargo takibi ↗" onu yeni
 * sekmede açar, adrese takip numarası ya da başka bir bilgi EKLENMEZ (kargo firması bağlantısı yok, karar #86).
 */
export const CARRIERS = {
  ARAS: { name: 'Aras Kargo', trackingUrl: 'https://www.araskargo.com.tr/' },
  DHL_ECOMMERCE: { name: 'DHL eCommerce', trackingUrl: 'https://www.dhlecommerce.com.tr/' },
  KOLAY_GELSIN: { name: 'Kolay Gelsin', trackingUrl: 'https://www.kolaygelsin.com/' },
  PTT: { name: 'PTT Kargo', trackingUrl: 'https://gonderitakip.ptt.gov.tr/' },
  SURAT: { name: 'Sürat Kargo', trackingUrl: 'https://www.suratkargo.com.tr/' },
  UPS: { name: 'UPS', trackingUrl: 'https://www.ups.com/tr/tr/home' },
  YURTICI: { name: 'Yurtiçi Kargo', trackingUrl: 'https://www.yurticikargo.com/' },
} as const;
export type Carrier = keyof typeof CARRIERS;

export const carrierName = (c: string | null): string | null => (c ? (CARRIERS[c as Carrier]?.name ?? c) : null);

// ───────────────────────── İstek gövdeleri ─────────────────────────

const note = (max: number, msg: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .transform((s) => s || null)
    .nullable()
    .default(null);

export const buyerCancelSchema = z.strictObject({
  reason: z.enum(keysOf(BUYER_CANCEL_REASONS), { error: 'Bir gerekçe seçin' }),
});
export type BuyerCancelInput = z.input<typeof buyerCancelSchema>;
export type BuyerCancelData = z.output<typeof buyerCancelSchema>;

export const sellerCancelSchema = z
  .strictObject({
    reason: z.enum(keysOf(SELLER_CANCEL_REASONS), { error: 'Bir gerekçe seçin' }),
    note: note(300, 'Not en fazla 300 karakter olabilir'),
  })
  .refine((v) => v.reason !== 'OTHER' || v.note !== null, { path: ['note'], message: '"Diğer" için alıcıya kısa bir not yazın' });
export type SellerCancelInput = z.input<typeof sellerCancelSchema>;
export type SellerCancelData = z.output<typeof sellerCancelSchema>;

/** Kargo firması seçimi: gönderi, yeniden gönderi ve iade kargosu aynı listeyi kullanır */
const carrierField = z.enum(keysOf(CARRIERS), { error: 'Kargo firmasını seçin' });

const trackingField = z
  .string({ error: 'Takip numarasını yazın' })
  .trim()
  .transform((s) => s.replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Takip numarasını yazın')
      .max(40, 'Takip numarası en fazla 40 karakter olabilir')
      .regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/, 'Takip numarasında yalnız harf, rakam, boşluk ve tire olabilir'),
  );

const statement = (label: string) =>
  z.string({ error: `${label} yazın` }).trim().min(5, `${label} en az 5 karakterle yazın`).max(1000, 'En fazla 1000 karakter olabilir');

/** Karar #124: iade edilecek ürünler ve adetleri (sipariş satırının kimliğiyle) */
export const returnRequestSchema = z.strictObject({
  items: z
    .array(z.strictObject({ itemId: z.uuid({ error: 'Ürün bulunamadı' }), quantity: z.number().int().min(1, 'Adet en az 1 olmalı').max(999) }))
    .min(1, 'İade edeceğiniz ürünü seçin')
    .max(50)
    .refine((a) => new Set(a.map((i) => i.itemId)).size === a.length, 'Aynı ürün iki kez gönderilemez'),
  reason: z.enum(keysOf(RETURN_REASONS), { error: 'Bir gerekçe seçin' }),
  note: note(500, 'Açıklama en fazla 500 karakter olabilir'),
});
export type ReturnRequestInput = z.input<typeof returnRequestSchema>;
export type ReturnRequestData = z.output<typeof returnRequestSchema>;

export const shipPackageSchema = z.strictObject({ carrier: carrierField, trackingNo: trackingField });
export type ShipPackageInput = z.input<typeof shipPackageSchema>;
export type ShipPackageData = z.output<typeof shipPackageSchema>;

/** İade onayı: ürünün gönderileceği adres (satıcının kendi adresi) ve ücretini satıcının ödediği kargo firması */
export const approveReturnSchema = z.strictObject({
  addressId: z.uuid({ error: 'İade adresini seçin' }),
  carrier: carrierField,
});
export type ApproveReturnInput = z.input<typeof approveReturnSchema>;

export const shipReturnSchema = z.strictObject({ trackingNo: trackingField });
export type ShipReturnInput = z.input<typeof shipReturnSchema>;

export const receiveReturnSchema = z.strictObject({ restock: z.boolean() });
export type ReceiveReturnInput = z.input<typeof receiveReturnSchema>;

export const returnProblemSchema = z.strictObject({
  reason: z.enum(keysOf(RETURN_PROBLEMS), { error: 'Sorunu seçin' }),
  note: statement('Sorunu'),
});
export type ReturnProblemInput = z.input<typeof returnProblemSchema>;

export const reportMissingSchema = z.strictObject({
  reason: z.enum(keysOf(MISSING_REASONS), { error: 'Ne olduğunu seçin' }),
  note: note(500, 'Açıklama en fazla 500 karakter olabilir'),
});
export type ReportMissingInput = z.input<typeof reportMissingSchema>;
export type ReportMissingData = z.output<typeof reportMissingSchema>;

export const contestMissingSchema = z.strictObject({ note: statement('Teslim bilgisini') });
export type ContestMissingInput = z.input<typeof contestMissingSchema>;

export const rejectReturnSchema = z.strictObject({
  reason: z.string().trim().min(5, 'Gerekçeyi en az 5 karakterle yazın').max(500, 'Gerekçe en fazla 500 karakter olabilir'),
});
export type RejectReturnInput = z.input<typeof rejectReturnSchema>;
export type RejectReturnData = z.output<typeof rejectReturnSchema>;

/** Karar #92 · alıcının itirazı: iki tarafın sözü yan yana incelenir, açıklama zorunludur */
export const openDisputeSchema = z.strictObject({
  returnId: z.uuid({ error: 'İade bulunamadı' }),
  note: statement('Neden itiraz ettiğinizi'),
});
export type OpenDisputeInput = z.input<typeof openDisputeSchema>;
export type OpenDisputeData = z.output<typeof openDisputeSchema>;

export const packageIdSchema = z.uuid({ error: 'Paket bulunamadı' });

// ───────────────────────── Liste sorguları ─────────────────────────

export const MY_ORDERS_PAGE_SIZE = 10;

/** Siparişlerim sekmeleri: Tümü · Devam eden · Teslim edilen · İptal ve iade */
export const MY_ORDER_TABS = ['tumu', 'devam', 'teslim', 'iptal'] as const;
export type MyOrderTab = (typeof MY_ORDER_TABS)[number];
export const MY_ORDER_TAB_STATUSES: Record<MyOrderTab, readonly PackageStatus[] | null> = {
  tumu: null,
  devam: ['PLACED', 'PREPARING', 'SHIPPED', 'NOT_DELIVERED'],
  teslim: ['DELIVERED'],
  iptal: ['CANCELLED', ...RETURN_STATUSES, 'RETURNED'],
};
/** Bir kısmı iade edilmiş paket Teslim edildi'dir; iki listede de "İptal ve iade" sekmesinde de görünür (karar #124) */
export const REFUNDED_PART_TAB = 'iptal';

/** Zaman süzgeci: son 3 ay, son 6 ay, bu yıl, tümü */
export const ORDER_PERIODS = ['3ay', '6ay', 'yil', 'tumu'] as const;
export type OrderPeriod = (typeof ORDER_PERIODS)[number];

const qField = z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional();
const pageField = z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1);

export const myOrdersQuerySchema = z.object({
  sekme: z.enum(MY_ORDER_TABS, { error: 'Geçersiz sekme' }).default('tumu'),
  donem: z.enum(ORDER_PERIODS, { error: 'Geçersiz dönem' }).default('3ay'),
  q: qField,
  page: pageField,
});
export type MyOrdersQuery = z.infer<typeof myOrdersQuerySchema>;

/** Satışlarım sekmeleri: İşlem bekleyen · Kargoda · Teslim edilen · İptal ve iade · Tümü */
export const MY_SALE_TABS = ['bekleyen', 'kargo', 'teslim', 'iptal', 'tumu'] as const;
export type MySaleTab = (typeof MY_SALE_TABS)[number];
export const MY_SALE_TAB_STATUSES: Record<MySaleTab, readonly PackageStatus[] | null> = {
  bekleyen: SELLER_TURN_STATUSES,
  kargo: ['SHIPPED'],
  teslim: ['DELIVERED'],
  iptal: ['CANCELLED', 'RETURN_APPROVED', 'RETURNED'],
  tumu: null,
};

export const mySalesQuerySchema = z.object({
  sekme: z.enum(MY_SALE_TABS, { error: 'Geçersiz sekme' }).default('bekleyen'),
  q: qField,
  page: pageField,
});
export type MySalesQuery = z.infer<typeof mySalesQuerySchema>;

// ───────────────────────── Yanıtlar ─────────────────────────

export interface PackageItemView {
  /** Sipariş satırının kimliği (değerlendirme bu satıra yazılır, karar #87) */
  id: string;
  listingNo: number;
  title: string;
  condition: ItemCondition | null;
  unitPrice: number;
  quantity: number;
  /** Tutarı iade edilmiş adet */
  returnedQuantity: number;
  /** İadesi istenebilecek adet: iade edilen, iadesi süren ve iadesi reddedilen düşülür (karar #124) */
  returnableQuantity: number;
  coverThumbUrl: string | null;
  /** Alıcının bu ürüne verdiği değerlendirme (karar #87); satıcı ekranlarında hep `null` */
  review: MyReview | null;
}

/** Paketin geçmişindeki bir adım (kim, ne zaman, hangi duruma). Gerekçe kodu `reasonLabel` ile yazılır. */
export interface PackageEventView {
  at: string;
  /** Hangi işlem ("PLACE": sipariş verildi) */
  action: PackageAction | 'PLACE';
  status: PackageStatus;
  actor: PackageActor;
  reason: string | null;
  /** Kargo adımlarında: firma kodu ve takip no (o anki hâli) */
  carrier: string | null;
  trackingNo: string | null;
}

export const RETURN_STATES = ['REQUESTED', 'APPROVED', 'SHIPPED', 'REFUNDED', 'REJECTED', 'WITHDRAWN'] as const;
export type ReturnState = (typeof RETURN_STATES)[number];

/**
 * Sepotto'nun karar verdiği anlaşmazlık (karar #92, #124, #125):
 *   RETURN_REJECTED: alıcı reddedilen iadeye itiraz etti; RETURN_PROBLEM: satıcı iade edilen üründe sorun bildirdi;
 *   NOT_DELIVERED: satıcı "paket teslim edildi" dedi ya da ulaşmayan pakete süresinde yanıt vermedi.
 */
export const DISPUTE_KINDS = ['RETURN_REJECTED', 'RETURN_PROBLEM', 'NOT_DELIVERED'] as const;
export type DisputeKind = (typeof DISPUTE_KINDS)[number];

export interface DisputeView {
  kind: DisputeKind;
  /** Alıcı, satıcı ya da (yanıt süresi dolduysa) sistem */
  openedBy: PackageActor;
  at: string;
  /** RETURN_PROBLEM'de sorunun kodu (`reasonLabel`) */
  reason: string | null;
  note: string | null;
  /** Yönetim bu güne kadar karar vermezse ertesi gün alıcı lehine kapanır ("2026-12-24") */
  decideDay: string;
  /** Karar verildiyse: kim (Sepotto ya da süre dolduğu için sistem), sonuç ve gerekçe */
  decision: { at: string; by: PackageActor; outcome: 'BUYER' | 'SELLER'; note: string | null } | null;
}

/** Ürünün geri gönderileceği adres. Satıcının adrese verdiği ad ve telefonu alıcıya gitmez. */
export type ReturnAddress = Omit<AddressSnapshot, 'title' | 'phone'>;

/** Bir iade: seçilen ürünler ve isteğin bugünkü hâli */
export interface ReturnView {
  id: string;
  status: ReturnState;
  items: { itemId: string; quantity: number }[];
  reason: string;
  note: string | null;
  at: string;
  /** Satıcı bu güne kadar yanıt vermezse ertesi gün kendiliğinden onaylanır ("2026-12-17") */
  autoApproveDay: string;
  /** İade edilen (sürüyorsa iade edilecek) tutar */
  amount: number;
  rejectedAt: string | null;
  rejectReason: string | null;
  /** Reddedildiyse ve henüz itiraz edilmediyse itirazın son anı */
  disputeUntil: string | null;
  approvedAt: string | null;
  carrier: string | null;
  /** İade adresi: alıcıya yalnız ürün gönderilirken gelir, iade bitince `null` */
  address: ReturnAddress | null;
  /** Onaylandıysa: ürünün kargoya verileceği son gün */
  shipDay: string | null;
  trackingNo: string | null;
  shippedAt: string | null;
  /** Kargodaysa: satıcı bu güne kadar sonuçlandırmazsa tutar kendiliğinden iade edilir */
  refundDay: string | null;
  closedAt: string | null;
  /** Satıcı ürünü yeniden satışa çıkardı (yalnız satıcıya ve yönetime gelir, alıcıda hep false) */
  restocked: boolean;
  disputes: DisputeView[];
}

export interface DeliveryIssueView {
  reason: string;
  note: string | null;
  at: string;
  /** Satıcı bu güne kadar yanıt vermezse Sepotto devreye girer */
  answerDay: string;
  resolvedAt: string | null;
  dispute: DisputeView | null;
}

/** Alıcı ve satıcı ekranlarının ortak paket bilgisi */
export interface PackageCoreView {
  id: string;
  status: PackageStatus;
  itemsTotal: number;
  shippingFee: number;
  /** Alıcının bu paket için ödediği tutar: ürünler + kargo + (taksitliyse) vade farkının payı; iptal ve iadede geri ödenen budur */
  paidTotal: number;
  /** Takvim günü "2026-12-14" (Türkiye): en geç kargoya verilecek gün */
  shipBy: string;
  carrier: string | null;
  trackingNo: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancel: { by: PackageActor; at: string; reason: string; note: string | null } | null;
  /** İadeler, eskiden yeniye (karar #124); vazgeçilen ve süresi dolanlar yalnız geçmişte görünür */
  returns: ReturnView[];
  /** Son "ulaşmadı" bildirimi (karar #125); yeniden gönderilen ya da teslim alınan pakette de durur */
  issue: DeliveryIssueView | null;
  /** Alıcıya bugüne kadar iade edilen tutar (iptal ve iadeler) */
  refunded: number;
  /** Teslim edildiyse iade isteğinin son anı; süresi dolan pakette de dolu */
  returnDeadline: string | null;
  items: PackageItemView[];
  events: PackageEventView[];
}

export interface BuyerPackageView extends PackageCoreView {
  seller: { handle: string; displayName: string };
}

export interface MyOrderListItem {
  number: string;
  createdAt: string;
  total: number;
  /** Teslimat: ad ve ilçe (listede kısa gösterim) */
  shipTo: { firstName: string; district: string };
  /** Seçili sekmeye uyan paketler ("Tümü"de hepsi) */
  packages: BuyerPackageView[];
  /** Siparişin bütün paket sayısı (süzgeçte bir kısmı görünüyorsa "1 / 2 paket" için) */
  packageCount: number;
}

export interface MyOrdersPage extends Paginated<MyOrderListItem> {
  /** Dönem ve aramaya uyan sipariş sayısı, sekme sekme */
  counts: Record<MyOrderTab, number>;
  /** Dönemden bağımsız: üyenin hiç siparişi var mı (yoksa süzgeçler yerine boş ekran gösterilir) */
  hasOrders: boolean;
}

export interface SaleListItem extends PackageCoreView {
  orderNumber: string;
  createdAt: string;
  /** Satıcı yalnız kendi paketinde alıcının adını ve teslimat adresini görür; telefonu yalnız paket teslim edilene kadar (sonra `null`) */
  buyer: { fullName: string; neighborhood: string; line: string; district: string; city: string; phone: string | null };
}

export interface MySalesPage extends Paginated<SaleListItem> {
  counts: Record<MySaleTab, number>;
  /** İşlem bekleyenlerden bugün kargoya verilmesi gereken ve süresi geçen sayısı */
  dueToday: number;
  overdue: number;
  /** Karar #87: satıcının puanı ve yanıt bekleyen değerlendirmeler */
  reviews: SellerReviewSummary;
}
