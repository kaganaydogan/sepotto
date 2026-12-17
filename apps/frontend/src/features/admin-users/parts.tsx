import { USER_STATUS_LABELS, type UserStatus } from '@sepotto/shared'
import { StatusText } from '@/features/admin/list-parts'
import { cn } from '@/lib/utils'

/** Kullanıcı yönetimine özel küçük parçalar. Genel parçalar: features/admin/page-parts.tsx, list-parts.tsx */

/** Hesap durumu: renkli nokta + düz yazı (karar #75, #78; rozet yok). Renk değişkenlerden: koyu temada da okunur. */
const STATUS_DOT: Record<UserStatus, string> = {
  PENDING: 'bg-warning',
  ACTIVE: 'bg-success',
  SUSPENDED: 'bg-destructive',
  REJECTED: 'bg-muted-foreground/60',
  FROZEN: 'bg-info',
  DELETED: 'bg-muted-foreground/40',
}
const STATUS_TEXT: Record<UserStatus, string> = {
  PENDING: 'text-warning-strong',
  ACTIVE: 'text-success-strong',
  SUSPENDED: 'text-destructive-strong',
  REJECTED: 'text-muted-foreground',
  FROZEN: 'text-info-strong',
  DELETED: 'text-muted-foreground',
}

export function UserStatusText({ status, className }: { status: UserStatus; className?: string }) {
  return (
    <StatusText dot={STATUS_DOT[status]} label={USER_STATUS_LABELS[status]} className={cn('font-medium', STATUS_TEXT[status], className)} />
  )
}
