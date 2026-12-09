/**
 * Yasal belgelerin adresi ve adı tek yerde (karar #77): rotalar (router.tsx), alt bilgi, mobil menü ve belgelerin kendisi
 * (features/legal/legal-content.ts) buradan okur. Metinler burada değil: alt bilgi her sayfada yüklenir, yasal metin yalnız
 * yasal sayfada. Sıra: belge listesi, alt bilgi ve Önceki / Sonraki bu sırayı izler.
 */
export const LEGAL_LINKS = [
  { path: '/kullanim-kosullari', title: 'Kullanım Koşulları' },
  { path: '/aydinlatma-metni', title: 'Aydınlatma Metni' },
  { path: '/cerez-politikasi', title: 'Çerez Politikası' },
  { path: '/satis-ve-iade', title: 'Satış ve İade Koşulları' },
  { path: '/on-bilgilendirme-formu', title: 'Ön Bilgilendirme Formu' },
  { path: '/mesafeli-satis-sozlesmesi', title: 'Mesafeli Satış Sözleşmesi' },
] as const

export const [TERMS_LINK, PRIVACY_LINK, COOKIES_LINK, SALES_LINK, PRE_INFO_LINK, DISTANCE_SALES_LINK] = LEGAL_LINKS
