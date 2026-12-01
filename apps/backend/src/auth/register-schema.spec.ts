/**
 * Kayıt formu şeması (@sepotto/shared). Aynı şemayı web formu da kullandığı için
 * buradaki her kural tarayıcıda da aynen geçerlidir.
 */
import { LEGAL_VERSION, registerRequestSchema, registerSchema } from '@sepotto/shared';

const valid = {
  firstName: '  Ayşe Nur ',
  lastName: 'Yılmaz',
  email: '  AYSE@Sepotto.Test ',
  password: 'Guclu1234',
  passwordConfirm: 'Guclu1234',
  acceptTerms: true,
};

/** Şemayı çalıştırır, alan → mesajlar biçiminde hataları döner. */
function errorsOf(input: unknown) {
  const result = registerSchema.safeParse(input);
  if (result.success) return {};
  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) (errors[issue.path.join('.')] ??= []).push(issue.message);
  return errors;
}

describe('kayıt şeması', () => {
  it('geçerli formu kabul eder; e-postayı ve adları düzeltir', () => {
    const data = registerSchema.parse(valid);
    expect(data.email).toBe('ayse@sepotto.test');
    expect(data.firstName).toBe('Ayşe Nur');
  });

  it('şemada olmayan rol/durum alanlarını atar', () => {
    const data = registerSchema.parse({ ...valid, role: 'ADMIN', status: 'ACTIVE' });
    expect(data).not.toHaveProperty('role');
    expect(data).not.toHaveProperty('status');
  });

  it('boş formda her alan için tek, Türkçe hata verir', () => {
    expect(errorsOf({})).toEqual({
      firstName: ['Ad zorunlu'],
      lastName: ['Soyad zorunlu'],
      email: ['E-posta zorunlu'],
      password: ['Şifre zorunlu'],
      passwordConfirm: ['Şifre tekrarı zorunlu'],
      acceptTerms: ['Kullanım koşullarını kabul etmelisiniz'],
    });
    expect(errorsOf({ ...valid, firstName: '   ', email: '' })).toMatchObject({
      firstName: ['Ad zorunlu'],
      email: ['E-posta zorunlu'],
    });
  });

  it('şifre eşleşmesi, diğer alanlar hatalıyken de şifre tekrarı alanında gösterilir', () => {
    const errors = errorsOf({ ...valid, firstName: '', passwordConfirm: 'Farkli1234' });
    expect(errors.passwordConfirm).toEqual(['Şifreler eşleşmiyor']);
    expect(errors.firstName).toEqual(['Ad zorunlu']);
  });

  it('zayıf şifreyi reddeder', () => {
    const pw = (password: string) => errorsOf({ ...valid, password, passwordConfirm: password }).password;
    expect(pw('Kisa1')).toEqual(['Şifre en az 8 karakter olmalı']);
    expect(pw('sadeceharf')).toEqual(['Şifre en az bir rakam içermeli']);
    expect(pw('12345678')).toEqual(['Şifre en az bir harf içermeli']);
    expect(pw('a1'.repeat(65))).toEqual(['Şifre en fazla 128 karakter olabilir']);
    expect(pw('Şifre1234')).toBeUndefined();
  });

  it('ad ve soyadda yalnız harf ve ad işaretlerine izin verir', () => {
    for (const name of ['İnci', "O'Brien", 'Jean-Luc', 'Ayşe Nur', 'Çağrı']) {
      expect(errorsOf({ ...valid, firstName: name }).firstName).toBeUndefined();
    }
    for (const name of ['Ali123', '<script>', '-Ali', 'https://site.com']) {
      expect(errorsOf({ ...valid, firstName: name }).firstName).toBeDefined();
    }
    expect(errorsOf({ ...valid, lastName: 'a'.repeat(61) }).lastName).toEqual([
      'Soyad en fazla 60 karakter olabilir',
    ]);
  });

  it('geçersiz e-postayı ve onaylanmamış kullanım koşullarını reddeder', () => {
    expect(errorsOf({ ...valid, email: 'ayse@' }).email).toEqual(['Geçerli bir e-posta girin']);
    expect(errorsOf({ ...valid, acceptTerms: false }).acceptTerms).toEqual([
      'Kullanım koşullarını kabul etmelisiniz',
    ]);
  });
});

describe('kayıt isteği şeması (karar #77)', () => {
  it('formun gösterdiği metin sürümünü ister; form şeması istemez (form ekranında böyle bir alan yok)', () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
    expect(registerRequestSchema.safeParse(valid).success).toBe(false);
    const data = registerRequestSchema.parse({ ...valid, termsVersion: LEGAL_VERSION, termsAcceptedAt: '1999-01-01' });
    expect(data.termsVersion).toBe(LEGAL_VERSION);
    expect(data).not.toHaveProperty('termsAcceptedAt'); // kabul zamanını yalnız sunucu yazar
  });

  it('şifre eşleşmesi istek şemasında da denetlenir', () => {
    const result = registerRequestSchema.safeParse({ ...valid, termsVersion: LEGAL_VERSION, passwordConfirm: 'Baska1234' });
    expect(result.success).toBe(false);
  });
});
