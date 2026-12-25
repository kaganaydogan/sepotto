import { z } from 'zod';

/*
 * Karar #110 · Ekip hesaplarında iki adımlı giriş. Şifre oturumu açar ama oturum "yarım" kalır; doğrulama uygulamasındaki kod girilene
 * kadar yönetim de üyelik uçları da kapalıdır. Güvenlik sınırları kodda sabittir (ayar ekranından değişmez).
 */

export const TWO_FACTOR_DIGITS = 6;
/** Yönetim uçları bu kadar saatte bir kod ister */
export const TWO_FACTOR_HOURS = 12;
/** Kod girilmemiş oturumun ömrü */
export const TWO_FACTOR_PENDING_MINUTES = 30;
/** Telefon değiştirme ve yedek kod yenileme: kod en çok bu kadar dakika önce girilmiş olmalı */
export const TWO_FACTOR_FRESH_MINUTES = 15;
export const TWO_FACTOR_EMAIL_CODE_MINUTES = 10;
/** Kurulum kodu e-postası bu kadar saniyede bir */
export const TWO_FACTOR_EMAIL_RESEND_SECONDS = 60;
export const BACKUP_CODE_COUNT = 10;
/** Kalan yedek kod bu sayıya inince uyarılır */
export const BACKUP_CODE_LOW = 3;
/** 0/O ve 1/I yok: elle yazarken karışmaz. 32 harf, 10 hane = 50 bit */
export const BACKUP_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BACKUP_CODE_LENGTH = 10;

/**
 * Oturumun iki adımlı girişteki yeri:
 *   none  → istenmez (üye; yerelde henüz kurmamış ekip üyesi)
 *   setup → ekip üyesi kurmadan devam edemez
 *   code  → kod bekleniyor
 *   on    → kod girildi
 */
export type TwoFactorStage = 'none' | 'setup' | 'code' | 'on';
/** Şifre doğru ama ikinci adım eksik: site bu oturumu henüz girmiş saymaz */
export const isHalfSession = (stage: TwoFactorStage) => stage === 'setup' || stage === 'code';

const appCode = z
  .string({ error: 'Kodu yazın' })
  .trim()
  .regex(new RegExp(`^\\d{${TWO_FACTOR_DIGITS}}$`), `Kod ${TWO_FACTOR_DIGITS} rakamdır`);

/** Yazımdaki tire, boşluk ve küçük harf önemsizdir: "m4qk7 x2rva" → "M4QK7X2RVA" */
export const normalizeBackupCode = (v: string) => v.toUpperCase().replace(/[^0-9A-Z]/g, '');
const backupCode = z
  .string({ error: 'Yedek kodu yazın' })
  .max(40, 'Yedek kod 10 karakterdir')
  .transform(normalizeBackupCode)
  .refine((v) => v.length === BACKUP_CODE_LENGTH && [...v].every((c) => BACKUP_CODE_ALPHABET.includes(c)), 'Yedek kod 10 karakterdir');

/** POST /auth/two-factor/verify → SessionUser. İkisinden yalnız biri gönderilir. */
export const twoFactorVerifySchema = z
  .strictObject({ code: appCode.optional(), backupCode: backupCode.optional() })
  .refine((d) => (d.code === undefined) !== (d.backupCode === undefined), { path: ['code'], message: 'Kodu yazın' });
export type TwoFactorVerifyInput = z.output<typeof twoFactorVerifySchema>;

/** Kurulumdaki kodlar (e-postaya giden ve uygulamadaki) */
export const twoFactorCodeSchema = z.strictObject({ code: appCode });
export type TwoFactorCodeInput = z.infer<typeof twoFactorCodeSchema>;

/** POST /auth/two-factor/setup/email → kod kime gitti, yenisi kaç saniye sonra istenebilir */
export interface TwoFactorEmailSent {
  email: string;
  resendIn: number;
}

/** POST /auth/two-factor/setup/check-email → uygulamaya tanıtılacak anahtar. Yalnız bu yanıtta gider. */
export interface TwoFactorSecret {
  secret: string;
  /** Karekodun içeriği; telefonda doğrudan uygulamayı açar */
  uri: string;
}

/** Yedek kodlar yalnız üretildikleri yanıtta görünür */
export interface BackupCodes {
  codes: string[];
}

/** Ekip üyesinin iki adımlı giriş durumu (Hesabım ve kullanıcı sayfası) */
export interface TwoFactorInfo {
  /** null → kurulmadı */
  enabledAt: string | null;
  backupCodesLeft: number;
}
