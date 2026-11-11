import { forgotPasswordSchema, newPasswordFormSchema, resetPasswordSchema, resetTokenSchema } from '@sepotto/shared';
import { newToken } from './session.js';

/** Şifre yenileme şemaları: frontend ve backend aynı kuralları kullanır. */
describe('şifre yenileme şemaları', () => {
  it('Şifremi Unuttum: e-posta kırpılır ve küçültülür', () => {
    expect(forgotPasswordSchema.parse({ email: '  Ayse.Kaya@Sepotto.Test ' })).toEqual({
      email: 'ayse.kaya@sepotto.test',
    });
    expect(forgotPasswordSchema.safeParse({ email: 'eposta-degil' }).success).toBe(false);
  });

  it('sunucunun ürettiği token biçimi kabul edilir; bozuk değer reddedilir', () => {
    expect(resetTokenSchema.safeParse({ token: newToken() }).success).toBe(true);
    for (const token of ['', 'kisa', '<script>alert(1)</script>', 'a'.repeat(101), 'a b'.repeat(10)]) {
      expect(resetTokenSchema.safeParse({ token }).success).toBe(false);
    }
  });

  it('yeni şifre kayıttaki kuralla aynı (karar #16) ve tekrarı eşleşmeli', () => {
    const ok = { password: 'Yeni5678', passwordConfirm: 'Yeni5678' };
    expect(newPasswordFormSchema.safeParse(ok).success).toBe(true);

    const errors = (input: object) =>
      resetPasswordSchema.safeParse({ token: newToken(), ...input }).error?.flatten().fieldErrors ?? {};
    expect(errors({ password: 'sadeceharf', passwordConfirm: 'sadeceharf' }).password).toEqual([
      'Şifre en az bir rakam içermeli',
    ]);
    expect(errors({ password: 'Yeni5678', passwordConfirm: 'Baska5678' }).passwordConfirm).toEqual([
      'Şifreler eşleşmiyor',
    ]);
  });

  it('şemada olmayan alanlar atılır', () => {
    const parsed = resetPasswordSchema.parse({ token: newToken(), password: 'Yeni5678', passwordConfirm: 'Yeni5678', userId: 'x' });
    expect(Object.keys(parsed).sort()).toEqual(['password', 'passwordConfirm', 'token']);
  });
});
