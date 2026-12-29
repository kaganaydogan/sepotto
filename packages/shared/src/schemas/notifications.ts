import { z } from 'zod';
import type { Paginated } from '../api.js';

/*
 * Karar #90 · Bildirimler.
 *   - Bildirim, onu doğuran işlemle aynı veritabanı işleminde yazılır: işlem geri alınırsa bildirim de olmaz. Kendine bildirim gitmez.
 *   - Bildirimde özel içerik yoktur: mesaj metni, karar gerekçesi, şikâyet sonucu yazılmaz. Yalnız olayın türü ve konusu (ilan ya da
 *     ürün adı) durur; ayrıntı, bildirime tıklanınca açılan ekrandadır.
 *   - Tıklayınca hedef YENİDEN denetlenir (kayıt duruyor mu, bu kişi görebilir mi); gidilemiyorsa kısa açıklama döner. Başkasının
 *     bildirimi yokmuş gibi 404.
 *   - Aynı konuşmadaki okunmamış mesajlar ve aynı ilandaki okunmamış fiyat düşüşü tek satırda birikir (`count`), satır en üste çıkar.
 *     Konuşma okununca o konuşmanın bildirimi de okunur.
 *   - Okunmuş bildirim `NOTIFICATION_KEEP_DAYS` gün sonra kendiliğinden silinir.
 */

export const NOTIFICATION_TYPES = [
  'NEW_MESSAGE',
  'LISTING_APPROVED',
  'LISTING_REJECTED',
  'LISTING_REMOVED',
  'PRICE_DROPPED',
  'QUESTION_RECEIVED',
  'QUESTION_ANSWERED',
  'ORDER_RECEIVED',
  'ORDER_CANCELLED_BY_BUYER',
  'RETURN_REQUESTED',
  'ORDER_SHIPPED',
  'ORDER_CANCELLED_BY_SELLER',
  'RETURN_APPROVED',
  'RETURN_REJECTED',
  'REVIEW_RECEIVED',
  'REVIEW_REPLIED',
  'REVIEW_REMOVED',
  'REPORT_RESOLVED',
  // Karar #92 · Sepotto'nun müdahaleleri ve iade itirazı
  'ORDER_CANCELLED_BY_SEPOTTO',
  'SALE_CANCELLED_BY_SEPOTTO',
  'ORDER_MARKED_DELIVERED',
  'DISPUTE_OPENED',
  'DISPUTE_DECIDED',
  'SALE_DISPUTE_DECIDED',
  'SALE_CANCEL_WARNING',
  // Karar #124 · iadenin adımları
  'RETURN_WITHDRAWN',
  'RETURN_LAPSED',
  'RETURN_SENT_BACK',
  'RETURN_PROBLEM',
  'RETURN_REFUNDED',
  'SALE_RETURN_APPROVED',
  'SALE_RETURN_REFUNDED',
  // Karar #125 · ulaşmayan paket
  'PACKAGE_MISSING',
  'PACKAGE_RESENT',
  'PACKAGE_ARRIVED',
  'PACKAGE_REFUNDED',
  'PACKAGE_ESCALATED',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Bildirimin başlığı (tek satır, özel içerik yok). Biriken mesajda sayı başlığa girer. */
export function notificationTitle(type: NotificationType, count = 1): string {
  switch (type) {
    case 'NEW_MESSAGE':
      return count > 1 ? `${count} yeni mesajınız var` : 'Yeni mesajınız var';
    case 'LISTING_APPROVED':
      return 'İlanınız yayında';
    case 'LISTING_REJECTED':
      return 'İlanınız için düzeltme istendi';
    case 'LISTING_REMOVED':
      return 'İlanınız yayından kaldırıldı';
    case 'PRICE_DROPPED':
      return 'Favorinizdeki ürünün fiyatı düştü';
    case 'QUESTION_RECEIVED':
      return 'İlanınıza soru geldi';
    case 'QUESTION_ANSWERED':
      return 'Sorunuz cevaplandı';
    case 'ORDER_RECEIVED':
      return 'Yeni sipariş aldınız';
    case 'ORDER_CANCELLED_BY_BUYER':
      return 'Alıcı siparişi iptal etti';
    case 'RETURN_REQUESTED':
      return 'İade talebi geldi';
    case 'ORDER_SHIPPED':
      return 'Siparişiniz kargoya verildi';
    case 'ORDER_CANCELLED_BY_SELLER':
      return 'Satıcı siparişinizi iptal etti';
    case 'RETURN_APPROVED':
      return 'İadeniz onaylandı';
    case 'RETURN_REJECTED':
      return 'İade talebiniz reddedildi';
    case 'REVIEW_RECEIVED':
      return 'Yeni değerlendirme aldınız';
    case 'REVIEW_REPLIED':
      return 'Değerlendirmenize yanıt geldi';
    case 'REVIEW_REMOVED':
      return 'Değerlendirmeniz kaldırıldı';
    case 'REPORT_RESOLVED':
      return 'Şikâyetiniz incelendi';
    case 'ORDER_CANCELLED_BY_SEPOTTO':
      return 'Siparişiniz iptal edildi';
    case 'SALE_CANCELLED_BY_SEPOTTO':
      return 'Bir satışınız iptal edildi';
    case 'ORDER_MARKED_DELIVERED':
      return 'Siparişiniz teslim edildi sayıldı';
    case 'DISPUTE_OPENED':
      return 'Alıcı iade reddinize itiraz etti';
    case 'DISPUTE_DECIDED':
    case 'SALE_DISPUTE_DECIDED':
      return 'Sepotto kararını verdi';
    case 'RETURN_WITHDRAWN':
      return 'İade isteği kapandı, ürün alıcıda kaldı';
    case 'RETURN_LAPSED':
      return 'İadenizin gönderim süresi doldu';
    case 'RETURN_SENT_BACK':
      return 'İade edilen ürün kargoya verildi';
    case 'RETURN_PROBLEM':
      return 'Satıcı iade ettiğiniz üründe sorun bildirdi';
    case 'RETURN_REFUNDED':
      return 'İade tutarınız ödendi';
    case 'SALE_RETURN_APPROVED':
      return 'İade kendiliğinden onaylandı';
    case 'SALE_RETURN_REFUNDED':
      return 'İade tutarı alıcıya ödendi';
    case 'PACKAGE_MISSING':
      return 'Alıcı paketin ulaşmadığını bildirdi';
    case 'PACKAGE_RESENT':
      return 'Siparişiniz yeniden gönderildi';
    case 'PACKAGE_ARRIVED':
      return 'Alıcı paketi teslim aldı';
    case 'PACKAGE_REFUNDED':
      return 'Ulaşmayan siparişinizin tutarı iade edildi';
    case 'PACKAGE_ESCALATED':
      return 'Ulaşmayan paketinizi Sepotto inceliyor';
    case 'SALE_CANCEL_WARNING':
      return 'Kargoya vermezseniz siparişiniz yarın iptal edilecek';
  }
}

/** Bildirimler sayfasının sekmeleri (karar #100); hangi türün hangi sekmede olduğu `account.ts` › `notificationTabOf` */
export const NOTIFICATION_TABS = ['tumu', 'okunmamis', 'siparis', 'satis', 'ilan', 'mesaj'] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];

export const NOTIFICATIONS_PAGE_SIZE = 20;
/** Zilde gösterilen en yeni bildirim sayısı */
export const NOTIFICATIONS_BELL_SIZE = 6;
/** Okunmuş bildirim bu kadar gün sonra silinir */
export const NOTIFICATION_KEEP_DAYS = 90;

export interface NotificationItem {
  id: string;
  type: NotificationType;
  /** Başlık (`notificationTitle`) */
  title: string;
  /** Konusu: ilan ya da ürün adı (özel içerik yok) */
  subject: string;
  /** Biriken olay sayısı (mesaj, fiyat düşüşü); ötekilerde 1 */
  count: number;
  /** Son olayın anı */
  at: string;
  read: boolean;
}

export interface NotificationsPage extends Paginated<NotificationItem> {
  /** Bütün sekmelerdeki okunmamış sayısı (`total` seçili sekmeninki) */
  unread: number;
  counts: Record<NotificationTab, number>;
  /** Sayımın sunucu anı: "Tümünü okundu yap" yalnız bu ana kadar gelenleri okur (arada geleni değil) */
  asOf: string;
}

export interface UnreadNotifications {
  count: number;
}

/**
 * POST /my/notifications/:id/open: bildirim okunur, hedef yeniden denetlenir. `href` gidilecek adres; gidilemiyorsa `href` boş ve
 * `notice` kısa açıklama (ör. "Bu ilan artık yayında değil."). Hedefi olmayan bildirimde (şikâyet incelendi) ikisi de boş.
 */
export interface NotificationOpenResult {
  href: string | null;
  notice: string | null;
}

export const notificationIdSchema = z.uuid({ error: 'Geçersiz bildirim' });

const pageParam = z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1);
export const notificationsQuerySchema = z.object({
  sekme: z.enum(NOTIFICATION_TABS, { error: 'Geçersiz sekme' }).default('tumu'),
  page: pageParam,
});
export type NotificationsQuery = z.infer<typeof notificationsQuerySchema>;

const EARLIEST = Date.UTC(2000, 0, 1);
/** POST /my/notifications/read-all { asOf }: listenin sayım anı (NotificationsPage.asOf) */
export const notificationsReadAllSchema = z.strictObject({
  asOf: z.iso
    .datetime({ offset: true, error: 'Geçersiz zaman' })
    .refine((v) => Date.parse(v) >= EARLIEST, { error: 'Geçersiz zaman' }),
});
export type NotificationsReadAllInput = z.infer<typeof notificationsReadAllSchema>;
