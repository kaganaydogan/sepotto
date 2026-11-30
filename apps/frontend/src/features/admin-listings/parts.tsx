import { cn } from '@/lib/utils'
import { waitInfo, type WaitLevel } from './wait'

/** İlan yönetimine özel küçük parçalar. Genel parçalar: features/admin/page-parts.tsx, durum rozeti: components/listing-status-badge.tsx */

const WAIT_STYLES: Record<WaitLevel, string> = {
  fresh: 'text-muted-foreground',
  late: 'font-semibold text-warning-strong',
  overdue: 'font-semibold text-destructive-strong',
}

/** "2 gün bekliyor": düz yazı; 1 günü geçen uyarı, 2 günü geçen hata renginde (kurumsal görünüm, karar #75). */
export function WaitBadge({ since, className }: { since: string; className?: string }) {
  const { label, level } = waitInfo(since)
  return (
    <span
      title={level === 'overdue' ? '2 günden uzun süredir bekliyor' : level === 'late' ? '1 günden uzun süredir bekliyor' : undefined}
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1 text-sm whitespace-nowrap tabular-nums',
        WAIT_STYLES[level],
        className,
      )}
    >
      {label === 'az önce' ? 'Az önce geldi' : `${label} bekliyor`}
    </span>
  )
}
