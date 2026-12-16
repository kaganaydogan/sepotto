import { z } from 'zod';

/**
 * Yetkilinin bildirim zili (karar #78). İki sayı ayrıdır:
 *  - bekleyen (pending/open): işin kendisi; iş bitince azalır (ilan onaylanınca, talep kapanınca). Yan menüde görünür.
 *  - yeni (new): zil en son açıldıktan SONRA gelen bekleyen iş. Zil açılınca sıfırlanır; zildeki rozet budur.
 * E-postasını doğrulamamış kayıt yöneticinin işi değildir (karar #62), zile girmez.
 */
export interface StaffInbox {
  /** Sayımın yapıldığı sunucu anı. "Gördüm" isteği bunu geri gönderir: arada gelen iş görülmüş sayılmaz. */
  asOf: string;
  /** Zilin en son açıldığı an; hiç açılmadıysa null (bekleyenlerin hepsi yeni sayılır). */
  seenAt: string | null;
  listings: { pending: number; new: number; oldestPendingAt: string | null };
  /** Açık şikâyet vakaları (hedef hedef, karar #89): `new` zil açıldıktan sonra şikâyet gelen, kendisi hakkında olmayan vakalar */
  reports: { open: number; new: number };
  /** Yalnız Sistem Yöneticisi: açık dondurma / silme talebi olan hesaplar. Moderatörde yok. */
  requests: { open: number; new: number } | null;
}

/** POST /admin/inbox/seen — zil açıldı. `asOf`: gösterilen sayımın anı (StaffInbox.asOf). */
/** `asOf` her zaman sunucunun yakın zamanda verdiği andır; çok eski yıl (0000 gibi, veritabanının kabul etmediği) 400 ile reddedilir. */
const EARLIEST_SEEN = Date.UTC(2000, 0, 1);
export const staffInboxSeenSchema = z.strictObject({
  asOf: z.iso
    .datetime({ offset: true, error: 'Geçersiz zaman' })
    .refine((v) => Date.parse(v) >= EARLIEST_SEEN, { error: 'Geçersiz zaman' }),
});
export type StaffInboxSeenInput = z.infer<typeof staffInboxSeenSchema>;
