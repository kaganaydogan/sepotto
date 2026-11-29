import { z } from 'zod';
import type { Paginated } from '../api.js';
import { OWNER_TABS, canTransition, type ListingAction, type ListingStatus } from '../listing-status.js';
import type { Currency } from './listings.js';

/**
 * İlanlarım — sahibinin kendi ilanları ve ilan üzerindeki işlemleri (karar #45–#48).
 * Silinen ilan (DELETED) bu ekranda hiç görünmez; diğer bütün durumlar sekme olarak gelir (`OWNER_TABS`).
 */

export const MY_LISTINGS_PAGE_SIZE = 12;

export type OwnerTabStatus = Exclude<ListingStatus, 'DELETED'>;

/**
 * İlanlarım'da sahibinin onay penceresiyle yaptığı işlemler. "Düzenle" bunlardan değildir: formu açar (`canOwnerEdit`)
 * ; yayındaki ilanın düzenlemesi kaydedilince ilan EDIT_PUBLISHED ile yeniden onaya gider.
 * - SUBMIT: Yeniden Onaya Gönder (pasif ilan için "Yeniden yayına al": yeniden onaydan geçer, karar #46)
 * - DEACTIVATE: Pasife Al · COMPLETE: Tamamlandı · DELETE: Sil (görünümden kaldırır, karar #47)
 */
export const OWNER_ACTIONS = ['SUBMIT', 'DEACTIVATE', 'COMPLETE', 'DELETE'] as const satisfies readonly ListingAction[];
export type OwnerAction = (typeof OWNER_ACTIONS)[number];

/** Bu durumdaki ilanda sahibinin yapabileceği işlemler (durum makinesinden türetilir; arayüz ve sunucu aynı kuralı kullanır). */
export function ownerActionsFor(status: ListingStatus): OwnerAction[] {
  return OWNER_ACTIONS.filter((a) => canTransition(a, status));
}

/** Kartta gerekçesi gösterilen durumlar. Başka durumda eski gerekçe (ör. yeniden gönderilmiş ilanın ret gerekçesi) gösterilmez. */
export const REASON_VISIBLE_STATUSES: readonly ListingStatus[] = ['REJECTED', 'REMOVED'];

/**
 * GET /my/listings?q=&status=&page= — status yoksa silinmiş dışındaki hepsi ("Tümü").
 * q: başlıkta/açıklamada geçen kelimeler veya ilan numarası ("97")
 */
export const myListingListQuerySchema = z.object({
  q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
  status: z.enum(OWNER_TABS as [OwnerTabStatus, ...OwnerTabStatus[]], { error: 'Geçersiz durum' }).optional(),
  page: z.coerce.number({ error: 'Geçersiz sayfa' }).int('Geçersiz sayfa').min(1).max(10_000).default(1),
});
export type MyListingListQuery = z.infer<typeof myListingListQuerySchema>;

export interface MyListingListItem {
  id: string;
  number: number;
  title: string;
  status: OwnerTabStatus;
  /** Ret / kaldırma gerekçesi: yalnız Reddedildi ve Yayından kaldırıldı durumunda dolu */
  statusReason: string | null;
  price: number | null;
  currency: Currency;
  /** Satılabilir adet (karar #69); İlanlarım'dan yeniden onaya düşmeden değişir */
  stock: number;
  /** Kategori ve ana kategorisi açık mı? Kapalıysa yayındaki ilan herkese kapalıdır (karar #69); taslakta kategori yoksa true */
  categoryActive: boolean;
  /** "Vasıta › Otomobil" (taslakta kategori seçilmemişse null) */
  categoryPath: string | null;
  coverThumbUrl: string | null;
  photoCount: number;
  createdAt: string;
  /** Son değişiklik (kaydetme, gönderme, karar, pasife alma...) */
  updatedAt: string;
  /** İlan şu anki durumuna ne zaman geçti (pasife alındı, reddedildi...). Düzenleme bunu değiştirmez. */
  statusChangedAt: string;
  /** İlk yayın tarihi (hiç yayınlanmadıysa null) */
  publishedAt: string | null;
}

export interface MyListingListResponse extends Paginated<MyListingListItem> {
  /** Sahibinin aramaya uyan ilanlarının duruma göre sayısı (sekmelerdeki rakamlar) */
  counts: Record<OwnerTabStatus, number>;
}
