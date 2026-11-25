/**
 * Marka bilgileri tek yerde (karar #66). Ad, slogan veya logo değişirse burası, `components/brand-logo.tsx` (logonun
 * çizimi), `public/sepotto-*.svg`, `index.html` başlığı; renkler `src/index.css` (--primary, --cta, --brand-deep).
 */
export const BRAND = {
  name: 'Sepotto',
  slogan: 'Güvenle al, kolayca sat',
  /** Yalnız simge (yeşil kare + sepet) */
  mark: '/sepotto-simge.svg',
  /** Koyu zeminde süs olarak kullanılan beyaz simge */
  markInverse: '/sepotto-simge-beyaz.svg',
  support: 'Hesap ve teknik sorunlar için site yönetimine başvurabilirsiniz.',
} as const
