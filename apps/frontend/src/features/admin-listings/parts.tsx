import { HourglassIcon } from 'lucide-react'
import { LISTING_STATUS_LABELS, type ListingStatus } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { waitInfo, type WaitLevel } from './wait'

/** İlan yönetimine özel küçük parçalar. Genel parçalar: features/admin/page-parts.tsx */

const STATUS_STYLES: Record<ListingStatus, { badge: string; dot: string }> = {
  DRAFT: { badge: 'bg-slate-100 text-slate-700 ring-slate-500/20', dot: 'bg-slate-400' },
  PENDING_REVIEW: { badge: 'bg-amber-50 text-amber-800 ring-amber-600/20', dot: 'bg-amber-500' },
  PUBLISHED: { badge: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20', dot: 'bg-emerald-500' },
  REJECTED: { badge: 'bg-red-50 text-red-800 ring-red-600/20', dot: 'bg-red-500' },
  REMOVED: { badge: 'bg-zinc-800 text-white ring-zinc-900/20', dot: 'bg-red-400' },
  INACTIVE: { badge: 'bg-slate-100 text-slate-700 ring-slate-500/20', dot: 'bg-slate-400' },
  COMPLETED: { badge: 'bg-sky-50 text-sky-800 ring-sky-600/20', dot: 'bg-sky-500' },
  DELETED: { badge: 'bg-slate-100 text-slate-500 ring-slate-500/20', dot: 'bg-slate-300' },
}

export function ListingStatusBadge({ status, className }: { status: ListingStatus; className?: string }) {
  const s = STATUS_STYLES[status]
  return (
    <span
      className={cn(
        'inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        s.badge,
        className,
      )}
    >
      <span className={cn('size-1.5 rounded-full', s.dot)} aria-hidden />
      {LISTING_STATUS_LABELS[status]}
    </span>
  )
}

const WAIT_STYLES: Record<WaitLevel, string> = {
  fresh: 'bg-muted text-muted-foreground ring-border',
  late: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  overdue: 'bg-red-50 text-red-700 ring-red-600/25',
}

/** "2 gün bekliyor" rozeti: 1 günü geçen sarı, 2 günü geçen kırmızı. */
export function WaitBadge({ since, className }: { since: string; className?: string }) {
  const { label, level } = waitInfo(since)
  return (
    <span
      title={level === 'overdue' ? '2 günden uzun süredir bekliyor' : level === 'late' ? '1 günden uzun süredir bekliyor' : undefined}
      className={cn(
        'inline-flex h-6 w-fit shrink-0 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap tabular-nums ring-1 ring-inset',
        WAIT_STYLES[level],
        className,
      )}
    >
      <HourglassIcon className="size-3" aria-hidden />
      {label === 'az önce' ? 'Az önce geldi' : `${label} bekliyor`}
    </span>
  )
}
