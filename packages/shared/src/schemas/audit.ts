import { z } from 'zod';
import type { Paginated } from '../api.js';
import { DAY_ORDER_ERROR, dayOrder, dayRangeFields } from './day.js';

/**
 * Karar #94 · Yönetim › İşlem geçmişi (yalnız Sistem Yöneticisi). Bütün yönetim işlemleri tek listede; kayıtlar değişmez
 * (veritabanı tetikleyicisi). Kişi adları işlem anındaki hâliyle kayıttan okunur.
 */

export const AUDIT_PAGE_SIZE = 50;
/** CSV'ye tek seferde yazılan en çok satır: tarih aralığı daraltılarak bölünür */
export const AUDIT_EXPORT_MAX = 5000;

/** Alan süzgeci (adresteki değer) → işlem önekleri */
export const AUDIT_AREAS = ['hesap', 'rol', 'ilan', 'sikayet', 'siparis', 'kategori', 'icerik', 'ayar'] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];
export const AUDIT_AREA_LABELS: Record<AuditArea, string> = {
  hesap: 'Hesaplar',
  rol: 'Roller ve yetkiler',
  ilan: 'İlanlar',
  sikayet: 'Şikâyetler',
  siparis: 'Siparişler',
  kategori: 'Kategoriler',
  icerik: 'Yorum ve sorular',
  ayar: 'Ayarlar',
};

/** İşlemin listedeki adı */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'user.approve': 'Kaydı onayladı',
  'user.reject': 'Kaydı reddetti',
  'user.suspend': 'Hesabı askıya aldı',
  'user.activate': 'Hesabı etkinleştirdi',
  'user.delete': 'Hesabı sildi (üyenin talebiyle)',
  'user.deletion-reject': 'Silme talebini reddetti',
  'user.sessions-close': 'Oturumunu kapattı',
  'user.password-link': 'Şifre bağlantısı gönderdi',
  'user.two-factor-reset': 'İki adımlı girişi sıfırladı',
  'user.role': 'Rolü değiştirdi',
  'role.create': 'Rol oluşturdu',
  'role.update': 'Rolün adını değiştirdi',
  'role.permissions': 'Rolün yetkilerini değiştirdi',
  'role.delete': 'Rolü sildi',
  'permission.grant': 'Ek yetki verdi',
  'permission.revoke': 'Ek yetkiyi kaldırdı',
  'permission.request-reject': 'Yetki isteğini reddetti',
  'listing.approve': 'İlanı onayladı',
  'listing.reject': 'Düzeltme istedi',
  'listing.remove': 'İlanı yayından kaldırdı',
  'report.close': 'Şikâyeti kapattı',
  'report.action': 'Şikâyette işlem yaptı',
  'order.cancel': 'Paketi iptal etti',
  'order.deliver': 'Teslim edildi saydı',
  'order.refund': 'Kargodaki paketin tutarını iade etti',
  'order.dispute-buyer': 'Anlaşmazlığı alıcı lehine kararlaştırdı',
  'order.dispute-seller': 'Anlaşmazlığı satıcı lehine kararlaştırdı',
  'category.create': 'Kategori ekledi',
  'category.rename': 'Kategoriyi yeniden adlandırdı',
  'category.move': 'Kategoriyi taşıdı',
  'category.reorder': 'Kategorinin sırasını değiştirdi',
  'category.activate': 'Kategoriyi aktifleştirdi',
  'category.deactivate': 'Kategoriyi pasife aldı',
  'category.installments': 'Taksit sınırını değiştirdi',
  'category.field.create': 'Özel alan ekledi',
  'category.field.update': 'Özel alanı düzenledi',
  'category.field.reorder': 'Özel alanın sırasını değiştirdi',
  'category.field.activate': 'Özel alanı aktifleştirdi',
  'category.field.deactivate': 'Özel alanı pasife aldı',
  'review.remove': 'Değerlendirmeyi kaldırdı',
  'question.remove': 'Soruyu kaldırdı',
  'setting.update': 'Ayarları değiştirdi',
};

/** GET /admin/audit?alan=&yapan=&hedef=&from=&to=&q=&page= (CSV: /admin/audit/export aynı süzgeçlerle, sayfasız) */
export const auditQuerySchema = z
  .object({
    alan: z.enum(AUDIT_AREAS).optional(),
    yapan: z.uuid({ error: 'Geçersiz kişi' }).optional(),
    /** Yalnız bu kayda (hesap, ilan, kategori) yapılan işlemler: kullanıcı sayfasındaki "Tümü" */
    hedef: z.uuid({ error: 'Geçersiz kayıt' }).optional(),
    ...dayRangeFields,
    q: z.string().trim().max(100, 'Arama en fazla 100 karakter olabilir').optional(),
    page: z.coerce.number({ error: 'Geçersiz sayfa' }).int().min(1).max(10_000).default(1),
  })
  .refine(dayOrder, DAY_ORDER_ERROR);
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export interface AuditItem {
  id: string;
  at: string;
  action: string;
  area: AuditArea | null;
  actor: { id: string; name: string };
  /** Neye yapıldı: kişi, ilan, sipariş no, kategori; bağlantı varsa yönetimdeki sayfası */
  subject: { label: string | null; href: string | null };
  /** Ne değişti: "Üye → Moderatör", "Fotoğraf sayısı 8 → 9" */
  detail: string | null;
  reason: string | null;
}

export interface AuditPage extends Paginated<AuditItem> {
  /** Süzgeçteki "yapan" seçenekleri: geçmişte işlemi olan kişiler (bugünkü adıyla) */
  actors: { id: string; name: string }[];
}
