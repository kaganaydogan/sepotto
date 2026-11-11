import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'

/** Üst menüdeki logo: logo + site adı + ürün adı. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <img src={BRAND.logo} alt="" className="size-10 shrink-0" />
      <span className="flex flex-col leading-tight">
        <span className="text-[0.95rem] font-semibold text-foreground">{BRAND.organization}</span>
        <span className="text-xs text-muted-foreground">{BRAND.product}</span>
      </span>
    </span>
  )
}
