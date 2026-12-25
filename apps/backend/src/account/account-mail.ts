import type { Mail } from '../mail/mailer.js';

/** E-postalardaki tarih: "16 Aralık 2026 14:03" (İstanbul saati) */
const DATE_TIME = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
});
const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' });

export const longDate = (d: Date) => DATE.format(d);
export const longDateTime = (d: Date) => DATE_TIME.format(d);

export function webUrl(path: string): string {
  const web = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');
  return `${web}${path}`;
}

const SIGN = ['', 'Sepotto'];

/** "ayse@ornek.com" → "a***@ornek.com" (eski adrese giden bildirimde yeni adres tam yazılmaz) */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at <= 0 ? '***' : `${email[0]}***${email.slice(at)}`;
}

/**
 * Karar #91 · Hesap e-postaları. Düz metin (sitedeki öteki e-postalar gibi). Şifre, oturum, token İÇERMEZ; yalnız e-posta değişikliği
 * bağlantısı yeni adrese gider.
 */
export const accountMail = {
  /** Karar #94 · yönetim rolü değiştirdi: yeni rol ve zaman; gerekçe yazılmaz (iç not) */
  roleChanged: (to: string, firstName: string, fromLabel: string, toLabel: string, at: Date): Mail => ({
    to,
    subject: 'Hesabınızın rolü değişti',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Sepotto hesabınızın rolü ${longDateTime(at)} tarihinde "${fromLabel}" iken "${toLabel}" olarak değiştirildi.`,
      '',
      'Bu değişiklikten haberiniz yoksa bize hemen yazın: destek.sepotto@gmail.com',
      ...SIGN,
    ].join('\n'),
  }),

  /** Karar #104 · kişiye özel yönetim yetkisi verildi / kaldırıldı; gerekçe yazılmaz (iç not) */
  permissionsChanged: (to: string, firstName: string, granted: string[], revoked: string[], at: Date): Mail => ({
    to,
    subject: 'Yönetim yetkileriniz değişti',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Sepotto yönetimindeki yetkileriniz ${longDateTime(at)} tarihinde değişti.`,
      ...(granted.length ? ['', 'Verilen:', ...granted.map((g) => `- ${g}`)] : []),
      ...(revoked.length ? ['', 'Kaldırılan:', ...revoked.map((r) => `- ${r}`)] : []),
      '',
      'Bu değişiklikten haberiniz yoksa bize hemen yazın: destek.sepotto@gmail.com',
      ...SIGN,
    ].join('\n'),
  }),

  permissionRequestRejected: (to: string, firstName: string, permissions: string[], reason: string): Mail => ({
    to,
    subject: 'Yetki isteğiniz reddedildi',
    text: [`Merhaba ${firstName},`, '', 'İstediğiniz yetkiler verilmedi:', ...permissions.map((p) => `- ${p}`), '', `Gerekçe: ${reason}`, ...SIGN].join('\n'),
  }),

  /** Karar #110 · kurulum kodu. Kod konu satırına yazılmaz: kilitli telefonun bildiriminde görünmesin */
  twoFactorCode: (to: string, firstName: string, code: string, minutes: number): Mail => ({
    to,
    subject: 'İki adımlı giriş kurulum kodunuz',
    text: [
      `Merhaba ${firstName},`,
      '',
      'İki adımlı girişi kurmak için kodunuz:',
      code,
      '',
      `Kod ${minutes} dakika geçerlidir. Kimseyle paylaşmayın; Sepotto bu kodu sizden istemez.`,
      'Kurulumu siz başlatmadıysanız biri şifrenizi biliyor olabilir. Şifrenizi hemen yenileyin:',
      webUrl('/sifremi-unuttum'),
      ...SIGN,
    ].join('\n'),
  }),

  twoFactorEnabled: (to: string, firstName: string, at: Date, phoneChanged: boolean): Mail => ({
    to,
    subject: phoneChanged ? 'Doğrulama uygulamanız değişti' : 'İki adımlı giriş kuruldu',
    text: [
      `Merhaba ${firstName},`,
      '',
      phoneChanged
        ? `Doğrulama uygulamanız ${longDateTime(at)} tarihinde değişti. Eski uygulamadaki kodlar ve eski yedek kodlar artık geçmez.`
        : `Sepotto hesabınızda iki adımlı giriş ${longDateTime(at)} tarihinde kuruldu.`,
      '',
      'Bu işlemi siz yapmadıysanız bize hemen yazın: destek.sepotto@gmail.com',
      ...SIGN,
    ].join('\n'),
  }),

  twoFactorLocked: (to: string, firstName: string, at: Date): Mail => ({
    to,
    subject: 'Hesabınızda yanlış doğrulama kodları denendi',
    text: [
      `Merhaba ${firstName},`,
      '',
      `${longDateTime(at)} tarihinde şifreniz doğru girildi ama doğrulama kodu 5 kez yanlış yazıldı. Kod girişi bir süre kapatıldı.`,
      '',
      'Bu siz değilseniz biri şifrenizi biliyor demektir. Şifrenizi hemen yenileyin:',
      webUrl('/sifremi-unuttum'),
      ...SIGN,
    ].join('\n'),
  }),

  twoFactorFailures: (to: string, firstName: string, at: Date, failures: number): Mail => ({
    to,
    subject: 'Girişinizden önce yanlış kodlar denendi',
    text: [
      `Merhaba ${firstName},`,
      '',
      `${longDateTime(at)} tarihindeki girişinizden önce şifreniz doğru girildi ama doğrulama kodu ${failures} kez yanlış yazıldı.`,
      '',
      'Bu siz değilseniz biri şifrenizi biliyor demektir. Şifrenizi hemen yenileyin:',
      webUrl('/sifremi-unuttum'),
      ...SIGN,
    ].join('\n'),
  }),

  backupCodeUsed: (to: string, firstName: string, at: Date, device: string, left: number): Mail => ({
    to,
    subject: 'Yedek kodla giriş yapıldı',
    text: [
      `Merhaba ${firstName},`,
      '',
      `${longDateTime(at)} tarihinde hesabınıza yedek kodla girildi (${device}). Kalan yedek kod: ${left}.`,
      '',
      'Bu siz değilseniz şifrenizi hemen yenileyin ve bize yazın: destek.sepotto@gmail.com',
      webUrl('/sifremi-unuttum'),
      ...SIGN,
    ].join('\n'),
  }),

  backupCodesRenewed: (to: string, firstName: string, at: Date): Mail => ({
    to,
    subject: 'Yedek kodlarınız yenilendi',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Yedek kodlarınız ${longDateTime(at)} tarihinde yenilendi. Eski kodlar artık geçmez.`,
      '',
      'Bu işlemi siz yapmadıysanız bize hemen yazın: destek.sepotto@gmail.com',
      ...SIGN,
    ].join('\n'),
  }),

  twoFactorReset: (to: string, firstName: string, at: Date): Mail => ({
    to,
    subject: 'İki adımlı girişiniz sıfırlandı',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Sepotto yönetimi iki adımlı girişinizi ${longDateTime(at)} tarihinde sıfırladı ve bütün cihazlardan çıkış yapıldı. Yeniden giriş yapıp kurabilirsiniz:`,
      webUrl('/giris'),
      '',
      'Bunu siz istemediyseniz bize hemen yazın: destek.sepotto@gmail.com',
      ...SIGN,
    ].join('\n'),
  }),

  passwordChanged: (to: string, firstName: string, at: Date, device: string): Mail => ({
    to,
    subject: 'Şifreniz değiştirildi',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Sepotto şifreniz ${longDateTime(at)} tarihinde değiştirildi (${device}). Diğer cihazlardaki oturumlarınız kapatıldı.`,
      '',
      'Bu değişikliği siz yapmadıysanız şifrenizi hemen yenileyin:',
      webUrl('/sifremi-unuttum'),
      ...SIGN,
    ].join('\n'),
  }),

  confirmNewEmail: (to: string, firstName: string, link: string, ttlHours: number): Mail => ({
    to,
    subject: 'Yeni e-posta adresinizi doğrulayın',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Sepotto hesabınızın e-postasını bu adresle değiştirmek istediniz. Onaylamak için bağlantıyı ${ttlHours} saat içinde açın:`,
      link,
      '',
      'Bu isteği siz yapmadıysanız bu e-postayı yok sayın; hiçbir şey değişmez.',
      ...SIGN,
    ].join('\n'),
  }),

  /** Karar #107 · kayıtlı adresle yeniden kayıt denendi. Kim denediği bilinmez; hesapta hiçbir şey değişmedi */
  alreadyRegistered: (to: string): Mail => ({
    to,
    subject: 'Bu adresle zaten bir Sepotto hesabınız var',
    text: [
      'Merhaba,',
      '',
      'Bu e-posta adresiyle yeni bir hesap açılmak istendi. Zaten bir hesabınız olduğu için yenisi açılmadı, hesabınızda hiçbir şey değişmedi.',
      '',
      'Giriş yapmak için:',
      webUrl('/giris'),
      '',
      'Şifrenizi hatırlamıyorsanız yenileyin:',
      webUrl('/sifremi-unuttum'),
      '',
      'Bunu siz yapmadıysanız bir şey yapmanız gerekmez.',
      ...SIGN,
    ].join('\n'),
  }),

  /** Yeni adres başka bir hesapta kayıtlı: bağlantı yerine bu gider (değişikliği isteyen ekranda fark görmez) */
  emailAlreadyUsed: (to: string): Mail => ({
    to,
    subject: 'E-posta değişikliği isteği',
    text: [
      'Merhaba,',
      '',
      'Bir Sepotto hesabının e-postasını bu adresle değiştirme isteği aldık. Bu adresle zaten bir hesap var, bu yüzden değişiklik yapılmadı.',
      'Hesabınıza girmekte zorlanıyorsanız şifrenizi yenileyebilirsiniz:',
      webUrl('/sifremi-unuttum'),
      ...SIGN,
    ].join('\n'),
  }),

  emailChanged: (to: string, firstName: string, newEmail: string, at: Date): Mail => ({
    to,
    subject: 'E-posta adresiniz değişti',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Sepotto hesabınızın e-postası ${longDateTime(at)} tarihinde ${maskEmail(newEmail)} olarak değişti. Girişte artık yeni adresi kullanacaksınız.`,
      '',
      'Bu değişikliği siz yapmadıysanız bize hemen yazın: destek.sepotto@gmail.com',
      ...SIGN,
    ].join('\n'),
  }),

  frozen: (to: string, firstName: string): Mail => ({
    to,
    subject: 'Hesabınız donduruldu',
    text: [
      `Merhaba ${firstName},`,
      '',
      'Hesabınız donduruldu: ilanlarınız ve satıcı sayfanız yayından kalktı, bütün cihazlardan çıkış yapıldı.',
      'İstediğiniz zaman giriş yapıp "Hesabımı aç" ile kaldığınız yerden devam edebilirsiniz.',
      ...SIGN,
    ].join('\n'),
  }),

  deletionRequested: (to: string, firstName: string, at: Date, due: Date): Mail => ({
    to,
    subject: 'Hesap silme talebiniz alındı',
    text: [
      `Merhaba ${firstName},`,
      '',
      `Talebiniz ${longDate(at)} tarihinde alındı ve hesabınız donduruldu. Hesabınız en geç ${longDate(due)} tarihinde silinir.`,
      '',
      'Hesabınız silinene kadar vazgeçebilirsiniz: giriş yapıp "Vazgeç, hesabımı aç"a basmanız yeterli.',
      ...SIGN,
    ].join('\n'),
  }),

  deleted: (to: string, firstName: string): Mail => ({
    to,
    subject: 'Hesabınız silindi',
    text: [
      `Merhaba ${firstName},`,
      '',
      'Silme talebiniz uygulandı: Sepotto hesabınız ve kişisel verileriniz silindi. Sipariş ve fatura kayıtları yasal saklama süresi boyunca tutulur.',
      '',
      'Bizi tercih ettiğiniz için teşekkür ederiz.',
      ...SIGN,
    ].join('\n'),
  }),

  deletionRejected: (to: string, firstName: string, reason: string, reopened: boolean): Mail => ({
    to,
    subject: 'Hesap silme talebiniz',
    text: [
      `Merhaba ${firstName},`,
      '',
      'Hesap silme talebiniz şu nedenle şimdilik uygulanamadı:',
      reason,
      '',
      `${reopened ? 'Hesabınız yeniden açıldı. ' : ''}Sorunuz varsa bize yazın: destek.sepotto@gmail.com`,
      ...SIGN,
    ].join('\n'),
  }),
};
