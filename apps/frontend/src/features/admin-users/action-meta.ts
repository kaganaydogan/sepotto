import { BanIcon, CheckIcon, RotateCcwIcon, XIcon, type LucideIcon } from 'lucide-react'
import { USER_AUDIT_ACTIONS, type UserAction } from '@sepotto/shared'

/**
 * Her işlemin simgesi ve rengi. Karar penceresi ve işlem geçmişi aynı görünümü kullanır,
 * böylece "kırmızı çarpı = ret" gibi bir dil oluşur.
 */
export const ACTION_META: Record<UserAction, { icon: LucideIcon; tone: string }> = {
  APPROVE: { icon: CheckIcon, tone: 'bg-emerald-100 text-emerald-700 ring-emerald-600/15' },
  REJECT: { icon: XIcon, tone: 'bg-red-100 text-red-700 ring-red-600/15' },
  SUSPEND: { icon: BanIcon, tone: 'bg-orange-100 text-orange-700 ring-orange-600/15' },
  ACTIVATE: { icon: RotateCcwIcon, tone: 'bg-sky-100 text-sky-700 ring-sky-600/15' },
}

/** İşlem geçmişindeki "user.approve" → APPROVE */
export const actionFromAudit = (audit: string): UserAction | undefined =>
  (Object.keys(USER_AUDIT_ACTIONS) as UserAction[]).find((a) => USER_AUDIT_ACTIONS[a] === audit)
