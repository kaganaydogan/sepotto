/**
 * Marka bilgileri tek yerde. Ad veya logo değişirse yalnız burası
 * (ve renk için src/index.css → --primary) değiştirilir.
 * Logo (public/logo.png, köşeleri saydam daire).
 */
export const BRAND = {
  organization: 'Pazaryeri',
  product: 'İlan Platformu',
  logo: '/logo.png',
  support: 'Hesap ve teknik sorunlar için site yönetimine başvurabilirsiniz.',
} as const
