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
  /** Karar #104: kişinin göremediği alanın sayısı null gelir (menüde ve zilde o iş hiç yoktur) */
  listings: { pending: number; new: number; oldestPendingAt: string | null } | null;
  /** Açık şikâyet vakaları (hedef hedef, karar #89): `new` zil açıldıktan sonra şikâyet gelen, kendisi hakkında olmayan vakalar */
  reports: { open: number; new: number } | null;
  /** Açık dondurma / silme talebi olan hesaplar (`user.deletion`) */
  requests: { open: number; new: number } | null;
  /**
   * Karar #92 · `order.view`: dikkat isteyen paketler (kargolama günü geçen, açık itirazlı, satıcısı askıda / donmuş ve
   * kargoya verilmemiş; bir paket bir kez sayılır). `new`: zil açıldıktan sonra gecikmeye düşen ya da itiraz edilen, yetkilinin taraf
   * olmadığı paketler.
   */
  orders: { attention: number; new: number } | null;
  /** Karar #104 · açık yetki istekleri (yalnız Sistem Yöneticisi) */
  permissionRequests: { open: number; new: number } | null;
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

// ───────────────────────── Karar #93 · yönetimin genel işlem akışı ─────────────────────────

/**
 * GET /admin/activity?limit= → ActivityItem[]: en yeni yönetim işlemleri (hesap, ilan, şikâyet, sipariş, kategori, değerlendirme, soru).
 * Kişi yalnız görebildiği alanların işlemlerini görür (karar #104). Gerekçe bu akışta yok (detayında durur).
 */
export interface ActivityItem {
  id: string;
  at: string;
  actor: string;
  action: string;
  /** İşlemin konusu: ilan başlığı, kişi adı, sipariş no, kategori adı */
  subject: string | null;
  /** Yönetimde açılacağı yer (yoksa null) */
  href: string | null;
}

export const activityQuerySchema = z.object({
  limit: z.coerce.number({ error: 'Geçersiz sayı' }).int().min(1).max(20).default(6),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

/** İşlemin cümledeki fiili: "Ali Yönetici <konu> <fiil>" */
export const ACTIVITY_VERBS: Record<string, string> = {
  'user.approve': 'kaydını onayladı',
  'user.reject': 'kaydını reddetti',
  'user.suspend': 'hesabını askıya aldı',
  'user.activate': 'hesabını etkinleştirdi',
  'user.delete': 'hesabını sildi',
  'user.deletion-reject': 'silme talebini reddetti',
  'user.sessions-close': 'hesabının oturumunu kapattı',
  'user.password-link': 'hesabına şifre bağlantısı gönderdi',
  'user.two-factor-reset': 'iki adımlı girişini sıfırladı',
  'user.role': 'rolünü değiştirdi',
  'role.create': 'rolünü oluşturdu',
  'role.update': 'rolünün adını değiştirdi',
  'role.permissions': 'rolünün yetkilerini değiştirdi',
  'role.delete': 'rolünü sildi',
  'permission.grant': 'kişisine ek yetki verdi',
  'permission.revoke': 'kişisinin ek yetkisini kaldırdı',
  'permission.request-reject': 'yetki isteğini reddetti',
  'listing.approve': 'ilanını onayladı',
  'listing.reject': 'ilanı için düzeltme istedi',
  'listing.remove': 'ilanını yayından kaldırdı',
  'report.close': 'şikâyetini gerekçeyle kapattı',
  'report.action': 'şikâyetinde işlem yaptı',
  'order.cancel': 'paketini iptal etti',
  'order.deliver': 'paketini teslim edildi saydı',
  'order.refund': 'paketinin tutarını iade etti',
  'order.dispute-buyer': 'anlaşmazlığını alıcı lehine karara bağladı',
  'order.dispute-seller': 'anlaşmazlığını satıcı lehine karara bağladı',
  'category.create': 'kategorisini ekledi',
  'category.rename': 'kategorisini yeniden adlandırdı',
  'category.move': 'kategorisini taşıdı',
  'category.installments': 'kategorisinin taksit sınırını değiştirdi',
  'setting.update': 'ayarını değiştirdi',
  'category.reorder': 'kategorisinin sırasını değiştirdi',
  'category.activate': 'kategorisini açtı',
  'category.deactivate': 'kategorisini pasife aldı',
  'category.field.create': 'kategorisine özel alan ekledi',
  'category.field.update': 'kategorisinin özel alanını düzenledi',
  'category.field.reorder': 'kategorisinin özel alanlarını sıraladı',
  'category.field.activate': 'kategorisinde özel alanı açtı',
  'category.field.deactivate': 'kategorisinde özel alanı kapattı',
  'review.remove': 'değerlendirmesini kaldırdı',
  'question.remove': 'sorusunu kaldırdı',
};

/** Fiili bilinmeyen işlem (yeni eklenen alan işlemleri gibi) için genel yazı */
export const activityVerb = (action: string) => ACTIVITY_VERBS[action] ?? 'üzerinde işlem yaptı';

// ───────────────────────── Karar #93 · her yerden arama (Ctrl + K) ─────────────────────────

/**
 * GET /admin/search?q= → AdminSearchResult. İlan (numara ya da başlık), sipariş (numara ya da alıcı adı) ve kişi (ad ya da e-posta),
 * her türden en çok 5. Kişinin göremediği tür boş döner (karar #104).
 */
export const adminSearchQuerySchema = z.object({
  q: z.string().trim().min(2, 'En az 2 harf yazın').max(100, 'Arama en fazla 100 karakter olabilir'),
});
export type AdminSearchQuery = z.infer<typeof adminSearchQuerySchema>;

export interface AdminSearchResult {
  listings: { id: string; number: number; title: string; status: string; thumbUrl: string | null }[];
  orders: { number: string; title: string; buyer: string; seller: string; status: string }[];
  users: { id: string; name: string; email: string; status: string }[];
}

