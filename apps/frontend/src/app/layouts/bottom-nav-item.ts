/**
 * Çubuk öğelerinin ortak görünümü: üstte simge, altta kısa ad; dokunma alanı en az 44 px. Simgenin üstünde ve altında
 * 3 px: ortadaki İlan Ver hapıyla (28 px) aynı boyu tutar, adlar tek hizada durur.
 */
export const barItemClass =
  'relative flex min-h-13 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full [&>svg]:my-0.75 text-[0.6875rem] leading-tight text-muted-foreground transition-colors duration-300 outline-none focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[active]:font-semibold data-[active]:text-primary data-[state=open]:text-primary'

/**
 * Öğenin adı. Tek satır; ekran dar ya da tarayıcı yazısı büyükse (22em altı: 352 px'ten dar ekran ya da 360 px'te
 * büyütülmüş yazı) ad sığmaz, yalnız simge kalır ve ad ekran okuyucuda durur (üst menüdeki İlan Ver ile aynı kural).
 */
export const barLabelClass = 'whitespace-nowrap max-[22em]:sr-only'
