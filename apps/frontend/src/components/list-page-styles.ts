import { cn } from '@/lib/utils'

/* Siparişlerim / Satışlarım ortak sınıfları */

/** Arama, zaman süzgeci: aynı yükseklik ve odak halkası */
export const FIELD =
  'flex h-11 items-center gap-2 rounded-md border border-input bg-card transition-colors hover:border-foreground/25 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50'

/** Satır düğmeleri: ana eylem (koyu ya da sarı), ikincil (çerçeveli), bağlantı biçimli */
export const BTN =
  'inline-flex h-11 items-center justify-center rounded-full px-5 text-[0.906rem] font-semibold whitespace-nowrap outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60'
export const BTN_DARK = cn(BTN, 'bg-foreground text-background hover:bg-primary')
export const BTN_CTA = cn(BTN, 'bg-cta text-cta-foreground hover:bg-[color-mix(in_oklch,var(--cta),black_8%)]')
export const BTN_RED = cn(BTN, 'bg-destructive text-white hover:bg-[color-mix(in_oklch,var(--destructive),black_12%)]')
export const BTN_LINE = cn(BTN, 'h-10.5 border bg-card hover:border-foreground')
export const LINK_BTN =
  'self-center rounded-sm text-sm font-semibold text-foreground/80 underline decoration-foreground/30 underline-offset-[3px] outline-none hover:text-primary hover:decoration-current focus-visible:ring-3 focus-visible:ring-ring/50'
