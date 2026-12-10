import { z } from 'zod';
import { CITY_NAMES, cityByName } from '../cities.js';
import { districtsOf } from '../districts.js';

/*
 * Adreslerim (karar #84). Uçlar oturumdaki kullanıcının KENDİ adresleridir; adreste kullanıcı kimliği yoktur.
 *   GET    /my/addresses              → Address[] (varsayılan önce, sonra eklenme sırası)
 *   POST   /my/addresses              AddressInput → Address (ilk adres kendiliğinden varsayılan)
 *   PATCH  /my/addresses/:id          AddressInput → Address
 *   DELETE /my/addresses/:id          → 204 (varsayılan silinirse en son eklenen varsayılan olur)
 *   POST   /my/addresses/:id/default  → 204
 * Başkasının adresi her uçta "bulunamadı" (404) döner: var olup olmadığı sızmaz. Kişi başına en çok `ADDRESS_LIMIT` adres.
 * İl ve ilçe listeden (serbest yazılan il ve ilçe kargoda yanlış adrese yol açar); TC kimlik numarası istenmez (gereksiz kişisel veri).
 */

export const ADDRESS_LIMIT = 10;

/**
 * Cep telefonunu tek biçime getirir: yalnız rakam, başta 0 (05XXXXXXXXX). "+90 532 …", "0532 …" ve "532 …" aynı sonucu verir.
 * Biçimi tutmayan girdi olduğu gibi (rakamları) döner; doğrulama reddeder.
 */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('90')) d = '0' + d.slice(2);
  if (d.length === 10 && d.startsWith('5')) d = '0' + d;
  return d;
}

/** 05000004567 → "0500 000 45 67" */
export function formatPhone(phone: string): string {
  return /^0\d{10}$/.test(phone) ? `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7, 9)} ${phone.slice(9)}` : phone;
}

const text = (min: number, max: number, label: string) =>
  z
    .string({ error: `${label} yazın` })
    .trim()
    .min(min, min === 1 ? `${label} yazın` : `${label} en az ${min} karakter olmalı`)
    .max(max, `${label} en fazla ${max} karakter olabilir`);

export const addressInputSchema = z
  .strictObject({
    title: text(1, 30, 'Adres başlığı'),
    fullName: text(3, 80, 'Ad soyad'),
    phone: z
      .string({ error: 'Cep telefonu yazın' })
      .transform(normalizePhone)
      .refine((p) => /^05\d{9}$/.test(p), 'Geçerli bir cep telefonu yazın (05XX XXX XX XX)'),
    city: z.enum(CITY_NAMES, { error: 'İl seçin' }),
    district: text(2, 40, 'İlçe'),
    neighborhood: text(2, 80, 'Mahalle'),
    line: text(5, 250, 'Açık adres'),
    isDefault: z.boolean().optional(),
  })
  .superRefine((a, ctx) => {
    const city = cityByName(a.city);
    if (city && !districtsOf(city.code).includes(a.district)) {
      ctx.addIssue({
        code: 'custom',
        path: ['district'],
        message: 'İlçe seçin',
      });
    }
  });
export type AddressInput = z.input<typeof addressInputSchema>;
export type AddressData = z.output<typeof addressInputSchema>;

export const addressIdSchema = z.uuid({ error: 'Adres bulunamadı' });

export interface Address {
  id: string;
  title: string;
  fullName: string;
  phone: string;
  city: string;
  district: string;
  neighborhood: string;
  line: string;
  isDefault: boolean;
}

/** Siparişe kopyalanan adres (kimlik ve varsayılan bilgisi olmadan) */
export type AddressSnapshot = Omit<Address, 'id' | 'isDefault'>;
