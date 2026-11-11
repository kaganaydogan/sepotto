import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'

/**
 * Logo: logo + site adı + ürün adı.
 * tone="inverse": koyu zemin (yönetim yan menüsü) üzerinde açık renkli yazı.
 */
export function BrandLogo({ className, tone = 'default' }: { className?: string; tone?: 'default' | 'inverse' }) {
  const inverse = tone === 'inverse'
  return (
    <span className={cn('flex items-center gap-2.5', className)}>
      <img src={BRAND.logo} alt="" className={cn('size-10 shrink-0', inverse && 'rounded-full ring-2 ring-white/20')} />
      <span className="flex flex-col leading-tight">
        <span className={cn('text-[0.95rem] font-semibold', inverse ? 'text-white' : 'text-foreground')}>
          {BRAND.organization}
        </span>
        <span className={cn('text-xs', inverse ? 'text-white/60' : 'text-muted-foreground')}>{BRAND.product}</span>
      </span>
    </span>
  )
}
