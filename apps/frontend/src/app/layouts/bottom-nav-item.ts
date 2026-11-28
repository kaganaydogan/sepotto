/**
 * Çubuk öğelerinin ortak görünümü: üstte simge, altta kısa ad; dokunma alanı en az 44 px. Simgenin üstünde ve altında
 * 3 px: ortadaki İlan Ver hapıyla (28 px) aynı boyu tutar, adlar tek hizada durur.
 */
export const barItemClass =
  'flex min-h-[3.6rem] min-w-0 flex-col items-center justify-center gap-1 px-0.5 [&>svg]:my-0.75 text-[0.7rem] leading-tight text-muted-foreground transition-colors outline-none focus-visible:bg-muted focus-visible:text-foreground data-[active]:font-semibold data-[active]:text-primary data-[state=open]:text-primary'

/**
 * Öğenin adı. Tek satır; ekran dar ya da tarayıcı yazısı büyükse (20em altı: 320 px'te %100'ün altı, 360 px'te %112'nin
 * üstü) ad sığmaz, yalnız simge kalır ve ad ekran okuyucuda durur (üst menüdeki İlan Ver ile aynı kural).
 */
export const barLabelClass = 'whitespace-nowrap max-[20em]:sr-only'
