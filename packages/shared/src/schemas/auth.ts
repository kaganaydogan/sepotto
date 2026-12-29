import { z } from 'zod';
import type { Permission } from '../permissions.js';
import type { Role } from '../roles.js';
import type { TwoFactorStage } from './two-factor.js';

/**
 * Zorunlu metin alanı. Boşsa yalnız "zorunlu" mesajı çıkar, `rules` hiç çalışmaz
 * (pipe ilk adımda hata varsa durur). Böylece boş alanın altında tek, anlaşılır bir hata görünür.
 */
const requiredText = (requiredMessage: string, rules: z.ZodType<string, string>, trim = true) =>
  (trim ? z.string({ error: requiredMessage }).trim() : z.string({ error: requiredMessage }))
    .min(1, requiredMessage)
    .pipe(rules);

/**
 * E-posta: baştaki/sondaki boşluk atılır ve küçük harfe çevrilir.
 * Veritabanında e-postalar hep bu biçimde durur; "Ayse@..." ile "ayse@..." aynı hesaptır.
 */
export const emailSchema = requiredText(
  'E-posta zorunlu',
  z.string().toLowerCase().max(254, 'E-posta en fazla 254 karakter olabilir').pipe(z.email('Geçerli bir e-posta girin')),
);

/** Harfle başlar; harf, boşluk, kesme işareti ve tire içerebilir (ör. "Ayşe Nur", "O'Brien", "Jean-Luc"). */
const NAME_PATTERN = /^\p{L}[\p{L}\p{M}'’ -]*$/u;

/** Üyenin alamayacağı adlar: site adına yazıyormuş izlenimi verir ("Sepotto Destek"). Aksansız ve küçük harfle karşılaştırılır. */
const RESERVED_WORDS = new Set(['destek', 'moderator', 'yonetici', 'admin']);
const plainText = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '');
export function isReservedName(name: string): boolean {
  const plain = plainText(name);
  return plain.replace(/[^\p{L}]/gu, '').includes('sepotto') || plain.split(/[^\p{L}]+/u).some((w) => RESERVED_WORDS.has(w));
}

export const personName = (label: string) =>
  requiredText(
    `${label} zorunlu`,
    z
      .string()
      .max(60, `${label} en fazla 60 karakter olabilir`)
      .regex(NAME_PATTERN, `${label} yalnız harf, boşluk, kesme işareti ve tire içerebilir`)
      .refine((s) => !isReservedName(s), `${label} olarak bu sözcük kullanılamaz`),
  );

/** Harf ve rakam kuralını geçen ama ilk denenen şifreler (aksansız ve küçük harfle karşılaştırılır) */
const COMMON_PASSWORDS = new Set([
  '12345678a', '123456789a', 'a12345678', 'a123456789', '1234567a', 'abcd1234', 'abc12345', 'abc123456', 'abcd12345', '1234abcd', 'aa123456', 'aa12345678',
  'password1', 'password12', 'password123', 'passw0rd', 'qwerty12', 'qwerty123', 'qwerty1234', 'qwer1234', '1q2w3e4r', '1qaz2wsx', 'q1w2e3r4', 'asdf1234',
  'sifre123', 'sifre1234', 'sifre12345', 'parola12', 'parola123', 'parola1234', 'sepotto1', 'sepotto123', 'admin123',
  'admin1234', 'iloveyou1', 'welcome1', 'welcome123', 'letmein1', 'galatasaray1905', 'fenerbahce1907', 'besiktas1903', 'istanbul34', 'turkiye1923',
]);

/**
 * Yeni şifre kuralı. Kayıt, şifre sıfırlama ve şifre değiştirme aynısını kullanır.
 * Şifrede boşluk anlamlı olabilir, kırpılmaz. Üst sınır, aşırı uzun girdiyle sunucuyu yorma girişimini keser.
 */
export const newPasswordSchema = requiredText(
  'Şifre zorunlu',
  z
    .string()
    .min(8, 'Şifre en az 8 karakter olmalı')
    .max(128, 'Şifre en fazla 128 karakter olabilir')
    .regex(/\p{L}/u, 'Şifre en az bir harf içermeli')
    .regex(/\d/, 'Şifre en az bir rakam içermeli')
    .refine((s) => !COMMON_PASSWORDS.has(plainText(s)), 'Bu şifre çok yaygın, başka bir şifre seçin'),
  false,
);

const registerFields = z.object({
  firstName: personName('Ad'),
  lastName: personName('Soyad'),
  email: emailSchema,
  password: newPasswordSchema,
  passwordConfirm: z.string({ error: 'Şifre tekrarı zorunlu' }).min(1, 'Şifre tekrarı zorunlu'),
  acceptTerms: z
    .boolean({ error: 'Kullanım koşullarını kabul etmelisiniz' })
    .refine((v) => v, 'Kullanım koşullarını kabul etmelisiniz'),
});

/** Eşleşme kontrolü için yeterli olan kısım: iki şifre alanı da dolu metin mi? */
const passwordPair = z.object({ password: z.string(), passwordConfirm: z.string().min(1) });

/**
 * Kayıt formu. Şemada OLMAYAN alanlar (role, status...) zod tarafından atılır;
 * istemci rolünü veya hesap durumunu kendisi seçemez.
 */
export const registerSchema = registerFields.refine((d) => d.password === d.passwordConfirm, {
  path: ['passwordConfirm'],
  message: 'Şifreler eşleşmiyor',
  // Başka alanlar hatalı olsa bile eşleşme hatası da aynı anda gösterilsin.
  when: (payload) => passwordPair.safeParse(payload.value).success,
});
export type RegisterInput = z.infer<typeof registerSchema>;

/**
 * Kayıt isteği (karar #77): formun alanları + formun gösterdiği yasal metin sürümü (`LEGAL_VERSION`, istemci kendi derlemesinden
 * koyar). Sunucu bunu güncel sürümle karşılaştırır: eski sekmeden gelen onay, görülmemiş yeni metne kabul sayılmaz. Kaydedilen
 * sürüm yine sunucunun kendi değeridir. Form ekranı bu alanı göstermez; `registerSchema` ile doğrulanır.
 */
export const registerRequestSchema = registerFields
  .extend({
    termsVersion: z
      .string({ error: 'Sayfayı yenileyip yeniden deneyin' })
      .max(32, 'Sayfayı yenileyip yeniden deneyin'),
  })
  .refine((d) => d.password === d.passwordConfirm, {
    path: ['passwordConfirm'],
    message: 'Şifreler eşleşmiyor',
    when: (payload) => passwordPair.safeParse(payload.value).success,
  });
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/** Kayıt başarılı yanıtı: hesap e-posta doğrulaması bekliyor (karar #62). Kimlik veya oturum bilgisi dönmez. */
export interface RegisterResponse {
  status: 'PENDING';
}

/**
 * Giriş formu. Şifrede kural kontrolü YOK (yalnız boş olmasın): kurallar zamanla değişebilir,
 * eski kurala göre konmuş şifreyle de giriş yapılabilmeli. Üst sınır yalnız aşırı uzun girdiyi keser.
 */
export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: 'Şifre zorunlu' })
    .min(1, 'Şifre zorunlu')
    .max(128, 'Şifre en fazla 128 karakter olabilir'),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** Şifre yenileme bağlantısının geçerlilik süresi (karar tablosu #26). */
export const RESET_LINK_TTL_MINUTES = 30;

/** Şifremi Unuttum formu: yalnız e-posta. */
export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/**
 * Bağlantıdaki token. Biçimi sunucuda üretilen değerle aynı (base64url); bozuk/uydurma değer
 * veritabanına hiç sorulmadan "geçersiz bağlantı" olur.
 */
const resetToken = z
  .string({ error: 'Bağlantı geçersiz' })
  .regex(/^[A-Za-z0-9_-]{20,100}$/, 'Bağlantı geçersiz');

/** Yeni Şifre ekranı açılınca bağlantının kontrolü. */
export const resetTokenSchema = z.object({ token: resetToken });
export type ResetTokenInput = z.infer<typeof resetTokenSchema>;

/** Bağlantı geçerliyse: hangi hesabın şifresi yenileniyor (şifre yöneticisi doğru hesaba kaydetsin). */
export interface ResetTokenInfo {
  email: string;
}

const newPasswordFields = {
  password: newPasswordSchema,
  passwordConfirm: z.string({ error: 'Şifre tekrarı zorunlu' }).min(1, 'Şifre tekrarı zorunlu'),
};

/** Şifre ile tekrarı aynı mı? Kayıttaki gibi: diğer alanlar hatalı olsa da eşleşme hatası birlikte gösterilir. */
const passwordsMatch = {
  path: ['passwordConfirm'],
  message: 'Şifreler eşleşmiyor',
  when: (payload: { value: unknown }) => passwordPair.safeParse(payload.value).success,
};
const samePassword = (d: { password: string; passwordConfirm: string }) => d.password === d.passwordConfirm;

/** Yeni Şifre formu (frontend): şifre + tekrarı. Kural kayıttakiyle aynı (karar tablosu #16). */
export const newPasswordFormSchema = z.object(newPasswordFields).refine(samePassword, passwordsMatch);

/** POST /auth/reset-password gövdesi: token + yeni şifre. Eşleşme sunucuda da kontrol edilir. */
export const resetPasswordSchema = z
  .object({ token: resetToken, ...newPasswordFields })
  .refine(samePassword, passwordsMatch);
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** E-posta doğrulama bağlantısının geçerlilik süresi (karar #62). */
export const VERIFY_LINK_TTL_HOURS = 24;

/** POST /auth/verification/resend: doğrulama bağlantısını yeniden gönder. */
export const resendVerificationSchema = z.object({ email: emailSchema });
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;

/** Doğrulama ekranı açılınca bağlantının kontrolü. */
export const verifyTokenSchema = z.object({ token: resetToken });
export type VerifyTokenInput = z.infer<typeof verifyTokenSchema>;

export interface VerifyTokenInfo {
  email: string;
}

/** Doğrulama ekranındaki tek alan: kayıttaki şifre. Giriş formundaki gibi kural aranmaz. */
export const verifyPasswordFormSchema = loginSchema.pick({ password: true });

/** POST /auth/verification/confirm: bağlantı + kayıttaki şifre (bağlantı tek başına yetmez, karar #62). */
export const verifyEmailSchema = z.object({ token: resetToken, password: loginSchema.shape.password });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

/** Oturumdaki kullanıcı: GET /auth/me ve POST /auth/login yanıtı. Parola özeti, oturum bilgisi içermez. */
export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  /** Karar #104 · ekip üyesinin rolü (Moderatör, Sipariş Sorumlusu …); üyede ve Sistem Yöneticisinde null */
  staffRole: { id: string; name: string } | null;
  /** Etkin yönetim yetkileri: üyede boş, Sistem Yöneticisinde hepsi. İkinci adım eksikse herkeste boş. */
  permissions: Permission[];
  /** Karar #110 · 'setup' ve 'code': şifre doğru, ikinci adım bekleniyor */
  twoFactor: TwoFactorStage;
}
