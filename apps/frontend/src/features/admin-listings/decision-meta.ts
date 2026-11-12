import { CheckIcon, EyeOffIcon, XIcon, type LucideIcon } from 'lucide-react'
import type { ModerationAction } from '@sepotto/shared'

/** Her kararın simgesi ve rengi: karar penceresi, düğmeler ve durum geçmişi aynı dili kullanır. */
export const DECISION_META: Record<ModerationAction, { icon: LucideIcon; tone: string }> = {
  APPROVE: { icon: CheckIcon, tone: 'bg-emerald-100 text-emerald-700 ring-emerald-600/15' },
  REJECT: { icon: XIcon, tone: 'bg-red-100 text-red-700 ring-red-600/15' },
  REMOVE: { icon: EyeOffIcon, tone: 'bg-zinc-200 text-zinc-800 ring-zinc-600/15' },
}

/** "Ayşe Yılmaz" → { firstName: "Ayşe", lastName: "Yılmaz" } (baş harf simgesi için) */
export function splitName(name: string) {
  const parts = name.trim().split(/\s+/)
  return { firstName: parts[0] ?? '', lastName: parts.length > 1 ? parts[parts.length - 1] : '' }
}
