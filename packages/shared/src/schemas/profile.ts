import { z } from 'zod';
import type { Role } from '../roles.js';

/**
 * Profilim (karar #56). Kullanıcı yalnız KENDİ profilini görür ve düzenler; kimlik oturumdan gelir.
 * Düzenlenebilenler yalnız iletişim alanları: telefon ve "satıcı özetinde göster" izni.
 * Ad soyad, e-posta, rol, hesap durumu ve üyelik tarihi salt okunurdur (adı yönetici onaylar, rolü yönetici verir).
 */

/** Telefon: rakam, boşluk, + ( ) - ; 4–15 rakam (4 haneli dahili de olur). Boş bırakılırsa silinir. */
const PHONE_CHARS = /^[\d\s+()-]*$/;
const digitCount = (v: string) => v.replace(/\D/g, '').length;

export const phoneSchema = z
  .string({ error: 'Telefon metin olmalı' })
  .trim()
  .max(25, 'Telefon en fazla 25 karakter olabilir')
  .regex(PHONE_CHARS, 'Telefon yalnız rakam, boşluk, +, ( ) ve - içerebilir')
  .refine((v) => v === '' || (digitCount(v) >= 4 && digitCount(v) <= 15), 'Telefon 4 ile 15 rakam arasında olmalı');

/**
 * PATCH /my/profile gövdesi. SIKI şema: şemada olmayan bir alan (role, status, isAdmin, firstName…) gelirse istek
 * 400 ile reddedilir, hiçbir şey yazılmaz. Böylece "rolü profil isteğiyle değiştirme" girişimi sessizce
 * geçmiş gibi görünmez; sunucu yalnız bu iki alanı yazar.
 */
export const updateProfileSchema = z.strictObject(
  {
    phone: phoneSchema,
    showPhone: z.boolean({ error: 'Geçersiz seçim' }),
  },
  { error: (issue) => (issue.code === 'unrecognized_keys' ? 'Bu alanlar profilden değiştirilemez' : undefined) },
);
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/** GET /my/profile ve PATCH yanıtı. Parola, oturum, hesap durumu gerekçesi yoktur. */
export interface MyProfile {
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  /** Karar #104 · ekip rolünün adı (üyede ve Sistem Yöneticisinde null) */
  staffRole: string | null;
  /** Üyelik (hesabın açıldığı) tarihi */
  memberSince: string;
  phone: string | null;
  /** Telefon satıcı özetinde (İlan Detay) görünsün mü? Telefon yoksa hep false. */
  showPhone: boolean;
  /** İlanlarım sekmeleriyle aynı sayım (silinmiş sayılmaz) */
  listingCounts: { published: number; completed: number };
}
