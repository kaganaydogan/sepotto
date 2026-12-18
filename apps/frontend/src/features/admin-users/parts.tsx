import { USER_STATUS_LABELS, type UserStatus } from '@sepotto/shared'
import { Pill, type Tone } from '@/features/admin/ui'

/** Kullanıcı yönetimine özel küçük parçalar. Genel parçalar: features/admin/page-parts.tsx, list-parts.tsx */

/** Hesap durumu (karar #93): renkli etiket. Renk değişkenlerden: koyu temada da okunur. */
const STATUS_TONE: Record<UserStatus, Tone> = {
  PENDING: 'warning',
  ACTIVE: 'success',
  SUSPENDED: 'danger',
  REJECTED: 'muted',
  FROZEN: 'info',
  DELETED: 'muted',
}

export function UserStatusText({ status, className }: { status: UserStatus; className?: string }) {
  return (
    <Pill tone={STATUS_TONE[status]} className={className}>
      {USER_STATUS_LABELS[status]}
    </Pill>
  )
}
