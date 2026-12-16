import { FlameIcon, ImageIcon, MessageCircleIcon, StarIcon } from 'lucide-react'
import { REPORT_REASON_LABELS, type ReportReason, type ReportTarget } from '@sepotto/shared'
import { cn } from '@/lib/utils'

/** Vakanın küçük görseli: ilan fotoğrafı; değerlendirmede yıldız, mesajda balon işareti köşede */
export function CaseThumb({ type, url, className }: { type: ReportTarget; url: string | null; className?: string }) {
  return (
    <span className={cn('relative grid size-12 shrink-0 place-items-center rounded-sm bg-muted ring-1 ring-border', className)}>
      <span className="absolute inset-0 overflow-hidden rounded-sm">
        {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : null}
      </span>
      {!url && <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
      {type !== 'LISTING' && (
        <span
          aria-hidden
          className={cn(
            'absolute -right-1.5 -bottom-1.5 grid size-5 place-items-center rounded-full ring-2 ring-card',
            type === 'REVIEW' ? 'bg-rating text-white' : 'bg-info text-white',
          )}
        >
          {type === 'REVIEW' ? <StarIcon className="size-3 fill-current" /> : <MessageCircleIcon className="size-3" />}
        </span>
      )}
    </span>
  )
}

/** Neden etiketi: "Dolandırıcılık ×2". Dolandırıcılık ve site dışı ödeme kırmızı, ötekiler sakin. */
const URGENT: ReportReason[] = ['FRAUD', 'OFF_PLATFORM', 'PROHIBITED_ITEM', 'COUNTERFEIT']
export function ReasonChip({ reason, count }: { reason: ReportReason; count?: number }) {
  const urgent = URGENT.includes(reason)
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        urgent ? 'bg-destructive/[0.07] text-destructive-strong ring-destructive/20' : 'bg-muted text-foreground/80 ring-border',
      )}
    >
      {REPORT_REASON_LABELS[reason]}
      {count !== undefined && count > 1 && <span className="tabular-nums opacity-70">×{count}</span>}
    </span>
  )
}

export function PriorityMark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold text-destructive-strong', className)}>
      <FlameIcon className="size-3.5" aria-hidden />
      Öncelikli
    </span>
  )
}
