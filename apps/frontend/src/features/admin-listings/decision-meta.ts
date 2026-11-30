import { CheckIcon, EyeOffIcon, XIcon, type LucideIcon } from 'lucide-react'
import type { ModerationAction } from '@sepotto/shared'

/** Her kararın simgesi ve rengi (durum geçmişi). Renkler index.css durum değişkenlerinden. */
export const DECISION_META: Record<ModerationAction, { icon: LucideIcon; tone: string }> = {
  APPROVE: { icon: CheckIcon, tone: 'bg-success-soft text-success-strong ring-success/20' },
  REJECT: { icon: XIcon, tone: 'bg-destructive/10 text-destructive-strong ring-destructive/20' },
  REMOVE: { icon: EyeOffIcon, tone: 'bg-muted text-foreground ring-border' },
}
