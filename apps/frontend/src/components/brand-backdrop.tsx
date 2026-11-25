import { BRAND } from '@/lib/brand'

/**
 * Koyu yeşil zeminde büyük, buğulu marka simgesi (giriş ekranı ve yasal metinler). Yalnız süs; ekran okuyucu görmez.
 * Kapsayan öğe: `relative isolate overflow-clip bg-brand-deep`.
 */
export function BrandBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center" aria-hidden>
      <img src={BRAND.mark} alt="" className="size-[120vmin] max-w-none object-contain opacity-40 blur-[10px]" />
      {/* Kenarlara doğru koyulaşan geçiş: kart öne çıksın */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_20%,oklch(0.18_0.025_191/0.9)_75%)]" />
    </div>
  )
}
