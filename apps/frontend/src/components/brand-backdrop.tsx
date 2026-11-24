import { BRAND } from '@/lib/brand'

/**
 * Lacivert zeminde büyük, buğulu logo (giriş ekranı ve yasal metinler). Yalnız süs; ekran okuyucu görmez.
 * Kapsayan öğe: `relative isolate overflow-clip bg-brand-deep`.
 */
export function BrandBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center" aria-hidden>
      <img src={BRAND.logo} alt="" className="size-[135vmin] max-w-none object-contain opacity-35 blur-[6px] saturate-150" />
      {/* Kenarlara doğru koyulaşan geçiş: kart öne çıksın */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_20%,oklch(0.2_0.06_266/0.85)_75%)]" />
    </div>
  )
}
