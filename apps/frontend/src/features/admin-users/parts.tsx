import { USER_STATUS_LABELS, type UserStatus } from '@sepotto/shared'
import { cn } from '@/lib/utils'

/** Kullanıcı yönetimine özel küçük parçalar. Genel parçalar: features/admin/page-parts.tsx */

const STATUS_STYLES: Record<UserStatus, { badge: string; dot: string }> = {
  PENDING: { badge: 'bg-amber-50 text-amber-800 ring-amber-600/20', dot: 'bg-amber-500' },
  ACTIVE: { badge: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20', dot: 'bg-emerald-500' },
  SUSPENDED: { badge: 'bg-red-50 text-red-800 ring-red-600/20', dot: 'bg-red-500' },
  REJECTED: { badge: 'bg-slate-100 text-slate-700 ring-slate-500/20', dot: 'bg-slate-400' },
}

export function UserStatusBadge({ status, className }: { status: UserStatus; className?: string }) {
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
      {USER_STATUS_LABELS[status]}
    </span>
  )
}
