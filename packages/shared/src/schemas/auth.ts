import { z } from 'zod';

const email = z.string().trim().toLowerCase().pipe(z.email('Geçerli bir e-posta girin'));

const password = z
  .string()
  .min(8, 'Şifre en az 8 karakter olmalı')
  .max(128, 'Şifre en fazla 128 karakter olabilir');

export const registerSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Ad zorunlu').max(60),
    lastName: z.string().trim().min(1, 'Soyad zorunlu').max(60),
    email: email,
    password,
    passwordConfirm: z.string(),
    acceptTerms: z.literal(true, { error: 'Kullanım koşullarını kabul etmelisiniz' }),
  })
  .refine((d) => d.password === d.passwordConfirm, {
    path: ['passwordConfirm'],
    message: 'Şifreler eşleşmiyor',
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: email,
  password: z.string().min(1, 'Şifre zorunlu'),
});
export type LoginInput = z.infer<typeof loginSchema>;
