import { z } from 'zod';
import type { Paginated } from '../api.js';
import type { PackageActor, PackageStatus } from '../package-status.js';
import type { ItemCondition } from './listings.js';
import type { MyReview, SellerReviewSummary } from './reviews.js';

/*
 * Siparişlerim ve Satışlarım (karar #86).
 *   GET  /my/orders?sekme=&donem=&q=&page=          → MyOrdersPage   (alıcı; sipariş başına, sekmeye uyan paketlerle)
 *   GET  /my/orders/:number                         → OrderDetail    (alıcı; bütün paketler ve geçmişleri)
 *   POST /my/orders/packages/:id/cancel   { reason }            alıcı iptali (kargoya verilmeden)
 *   POST /my/orders/packages/:id/deliver                        teslim aldım
 *   POST /my/orders/packages/:id/return   { reason, note }      iade isteği
 *   GET  /my/sales?sekme=&q=&page=                  → MySalesPage    (satıcı; paket başına)
 *   POST /my/sales/:id/prepare                                  hazırlamaya başla
 *   POST /my/sales/:id/ship               { carrier, trackingNo }  kargoya verdim / takip no düzelt
 *   POST /my/sales/:id/cancel             { reason, note }      satıcı iptali
 *   POST /my/sales/:id/return/approve                           iadeyi onayla
 *   POST /my/sales/:id/return/reject      { reason }            iadeyi reddet (gerekçe alıcıya gösterilir)
 *   POST /my/orders/packages/:id/dispute  { note }              karar #92: reddedilen iadeye Sepotto'ya itiraz (bir kez, süresinde)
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

/** İade gerekçeleri. CHANGED_MIND (cayma) yalnız paketteki bütün ürünler sıfırsa (`returnPolicyOf`). */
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
  SECURITY: 'Güvenlik incelemesi',
  BUYER_REQUEST: 'Alıcının talebi',
  OTHER: 'Diğer',
} as const;
export type PlatformCancelReason = keyof typeof PLATFORM_CANCEL_REASONS;

/** Kayıttaki gerekçe kodunun adı (eski / bilinmeyen kod olduğu gibi gösterilir) */
export function reasonLabel(code: string): string {
  const all: Record<string, string> = { ...BUYER_CANCEL_REASONS, ...SELLER_CANCEL_REASONS, ...RETURN_REASONS, ...PLATFORM_CANCEL_REASONS };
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

export const returnRequestSchema = z.strictObject({
  reason: z.enum(keysOf(RETURN_REASONS), { error: 'Bir gerekçe seçin' }),
  note: note(500, 'Açıklama en fazla 500 karakter olabilir'),
});
export type ReturnRequestInput = z.input<typeof returnRequestSchema>;
export type ReturnRequestData = z.output<typeof returnRequestSchema>;

export const shipPackageSchema = z.strictObject({
  carrier: z.enum(keysOf(CARRIERS), { error: 'Kargo firmasını seçin' }),
  trackingNo: z
    .string()
    .trim()
    .transform((s) => s.replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(1, 'Takip numarasını yazın')
        .max(40, 'Takip numarası en fazla 40 karakter olabilir')
        .regex(/^[A-Za-z0-9][A-Za-z0-9 -]*$/, 'Takip numarasında yalnız harf, rakam, boşluk ve tire olabilir'),
    ),
});
export type ShipPackageInput = z.input<typeof shipPackageSchema>;
export type ShipPackageData = z.output<typeof shipPackageSchema>;

export const rejectReturnSchema = z.strictObject({
  reason: z.string().trim().min(5, 'Gerekçeyi en az 5 karakterle yazın').max(500, 'Gerekçe en fazla 500 karakter olabilir'),
});
export type RejectReturnInput = z.input<typeof rejectReturnSchema>;
export type RejectReturnData = z.output<typeof rejectReturnSchema>;

/** Karar #92 · alıcının itirazı: açıklama isteğe bağlı */
export const openDisputeSchema = z.strictObject({
  note: note(1000, 'Açıklama en fazla 1000 karakter olabilir'),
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
  devam: ['PLACED', 'PREPARING', 'SHIPPED'],
  teslim: ['DELIVERED'],
  iptal: ['CANCELLED', 'RETURN_REQUESTED', 'RETURNED'],
};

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
  bekleyen: ['PLACED', 'PREPARING', 'RETURN_REQUESTED'],
  kargo: ['SHIPPED'],
  teslim: ['DELIVERED'],
  iptal: ['CANCELLED', 'RETURNED'],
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
  coverThumbUrl: string | null;
  /** Alıcının bu ürüne verdiği değerlendirme (karar #87); satıcı ekranlarında hep `null` */
  review: MyReview | null;
}

/** Paketin geçmişindeki bir adım (kim, ne zaman, hangi duruma). Gerekçe kodu `reasonLabel` ile yazılır. */
export interface PackageEventView {
  at: string;
  status: PackageStatus;
  actor: PackageActor;
  reason: string | null;
  /** SHIP adımında: firma kodu ve takip no (o anki hâli) */
  carrier: string | null;
  trackingNo: string | null;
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
  /** Son iade isteği (reddedilmiş olsa da kalır: reddedilen paket yeniden iade istenemez) */
  returnRequest: {
    at: string;
    reason: string;
    note: string | null;
    /** Satıcı bu güne kadar yanıt vermezse ertesi gün kendiliğinden onaylanır ("2026-12-17") */
    autoApproveDay: string;
    rejectedAt: string | null;
    rejectReason: string | null;
  } | null;
  returnedAt: string | null;
  /**
   * Karar #92 · iade itirazı. `until`: reddedilen iadede itirazın son anı (itiraz edildiyse de kalır). İtiraz yoksa `opened` boş;
   * `decideDay`: yönetim bu güne kadar karar vermezse ertesi gün alıcı lehine kapanır ("2026-12-24").
   */
  dispute: {
    until: string;
    opened: {
      at: string;
      note: string | null;
      decideDay: string;
      /** Karar verildiyse: kim (Sepotto ya da süre dolduğu için sistem), sonuç ve gerekçe */
      decision: { at: string; by: PackageActor; outcome: 'BUYER' | 'SELLER'; note: string | null } | null;
    } | null;
  } | null;
  /** Teslim edildiyse iade isteğinin son anı; reddedilen ya da iade süresi dolan pakette de dolu */
  returnDeadline: string | null;
  allowChangeOfMind: boolean;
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
