import { z } from 'zod';
import type { Role } from '../roles.js';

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
const email = requiredText(
  'E-posta zorunlu',
  z.string().toLowerCase().max(254, 'E-posta en fazla 254 karakter olabilir').pipe(z.email('Geçerli bir e-posta girin')),
);

/** Harfle başlar; harf, boşluk, kesme işareti ve tire içerebilir (ör. "Ayşe Nur", "O'Brien", "Jean-Luc"). */
const NAME_PATTERN = /^\p{L}[\p{L}\p{M}'’ -]*$/u;

const personName = (label: string) =>
  requiredText(
    `${label} zorunlu`,
    z
      .string()
      .max(60, `${label} en fazla 60 karakter olabilir`)
      .regex(NAME_PATTERN, `${label} yalnız harf, boşluk, kesme işareti ve tire içerebilir`),
  );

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
    .regex(/\d/, 'Şifre en az bir rakam içermeli'),
  false,
);

const registerFields = z.object({
  firstName: personName('Ad'),
  lastName: personName('Soyad'),
  email,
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

/** Kayıt başarılı yanıtı: hesap yönetici onayı bekliyor. Kimlik veya oturum bilgisi dönmez. */
export interface RegisterResponse {
  status: 'PENDING';
}

/**
 * Giriş formu. Şifrede kural kontrolü YOK (yalnız boş olmasın): kurallar zamanla değişebilir,
 * eski kurala göre konmuş şifreyle de giriş yapılabilmeli. Üst sınır yalnız aşırı uzun girdiyi keser.
 */
export const loginSchema = z.object({
  email,
  password: z
    .string({ error: 'Şifre zorunlu' })
    .min(1, 'Şifre zorunlu')
    .max(128, 'Şifre en fazla 128 karakter olabilir'),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** Oturumdaki kullanıcı: GET /auth/me ve POST /auth/login yanıtı. Parola özeti, oturum bilgisi içermez. */
export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
}
