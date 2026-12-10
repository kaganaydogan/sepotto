/**
 * Marka bilgileri tek yerde (karar #66, #85). Ad, slogan veya logo değişirse burası, `components/brand-logo.tsx` (logonun
 * çizimi, paketten aynen), `public/sepotto-*.svg` ve `favicon.*`, `index.html` başlığı; renkler `src/index.css` (--primary, --cta, --brand-deep).
 */
export const BRAND = {
  name: 'Sepotto',
  slogan: 'Güvenle al, kolayca sat',
  /** Yalnız simge (marka paketi: iki halka) */
  mark: '/sepotto-simge.svg',
  /** Koyu zeminde süs olarak kullanılan beyaz simge */
  markInverse: '/sepotto-simge-beyaz.svg',
  /** Destek ve yasal başvuru adresi (yasal metinler, alt bilgi) */
  supportEmail: 'destek.sepotto@gmail.com',
  support: 'Sorularınız için destek.sepotto@gmail.com adresine yazabilirsiniz.',
} as const
