import { BanIcon, CheckIcon, RotateCcwIcon, XIcon, type LucideIcon } from 'lucide-react'
import { USER_AUDIT_ACTIONS, type UserAction } from '@sepotto/shared'

/**
 * Her işlemin simgesi ve rengi (renk değişkenlerinden: koyu temada da okunur). Karar düğmeleri, işlem akışı ve işlem geçmişi
 * aynı simgeleri kullanır: "kırmızı çarpı = ret" gibi tutarlı bir dil oluşur.
 */
export const ACTION_META: Record<UserAction, { icon: LucideIcon; tone: string }> = {
  APPROVE: { icon: CheckIcon, tone: 'text-success' },
  REJECT: { icon: XIcon, tone: 'text-destructive' },
  SUSPEND: { icon: BanIcon, tone: 'text-warning' },
  ACTIVATE: { icon: RotateCcwIcon, tone: 'text-success' },
}

/** İşlem geçmişindeki "user.suspend" → SUSPEND */
export const actionFromAudit = (audit: string): UserAction | undefined =>
  (Object.keys(USER_AUDIT_ACTIONS) as UserAction[]).find((a) => USER_AUDIT_ACTIONS[a] === audit)
