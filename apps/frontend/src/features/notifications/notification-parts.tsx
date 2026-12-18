import {
  AlarmClockIcon,
  BadgeCheckIcon,
  CheckCircle2Icon,
  EyeOffIcon,
  FlagIcon,
  MessageCircleIcon,
  MessageCircleQuestionIcon,
  MessageSquareReplyIcon,
  PackageIcon,
  PackageCheckIcon,
  PackageXIcon,
  ScaleIcon,
  PencilLineIcon,
  StarIcon,
  StarOffIcon,
  TrendingDownIcon,
  TruckIcon,
  Undo2Icon,
  XCircleIcon,
  type LucideIcon,
} from 'lucide-react'
import type { NotificationItem, NotificationType } from '@sepotto/shared'

import { cn } from '@/lib/utils'
import { Ago } from '@/features/admin/ui'

const GOOD = 'bg-success-soft text-success-strong'
const INFO = 'bg-info-soft text-info-strong'
const WARN = 'bg-warning-soft text-warning-strong'
const BAD = 'bg-destructive-soft text-destructive-strong'
const BRAND = 'bg-accent text-primary'

const LOOK: Record<NotificationType, { icon: LucideIcon; tone: string }> = {
  NEW_MESSAGE: { icon: MessageCircleIcon, tone: BRAND },
  LISTING_APPROVED: { icon: CheckCircle2Icon, tone: GOOD },
  LISTING_REJECTED: { icon: PencilLineIcon, tone: WARN },
  LISTING_REMOVED: { icon: EyeOffIcon, tone: BAD },
  PRICE_DROPPED: { icon: TrendingDownIcon, tone: GOOD },
  QUESTION_RECEIVED: { icon: MessageCircleQuestionIcon, tone: INFO },
  QUESTION_ANSWERED: { icon: MessageSquareReplyIcon, tone: INFO },
  ORDER_RECEIVED: { icon: PackageIcon, tone: GOOD },
  ORDER_CANCELLED_BY_BUYER: { icon: PackageXIcon, tone: BAD },
  RETURN_REQUESTED: { icon: Undo2Icon, tone: WARN },
  ORDER_SHIPPED: { icon: TruckIcon, tone: INFO },
  ORDER_CANCELLED_BY_SELLER: { icon: PackageXIcon, tone: BAD },
  RETURN_APPROVED: { icon: BadgeCheckIcon, tone: GOOD },
  RETURN_REJECTED: { icon: XCircleIcon, tone: BAD },
  REVIEW_RECEIVED: { icon: StarIcon, tone: WARN },
  REVIEW_REPLIED: { icon: MessageSquareReplyIcon, tone: INFO },
  REVIEW_REMOVED: { icon: StarOffIcon, tone: BAD },
  REPORT_RESOLVED: { icon: FlagIcon, tone: INFO },
  ORDER_CANCELLED_BY_SEPOTTO: { icon: PackageXIcon, tone: BAD },
  SALE_CANCELLED_BY_SEPOTTO: { icon: PackageXIcon, tone: BAD },
  ORDER_MARKED_DELIVERED: { icon: PackageCheckIcon, tone: GOOD },
  DISPUTE_OPENED: { icon: ScaleIcon, tone: WARN },
  DISPUTE_DECIDED: { icon: ScaleIcon, tone: INFO },
  SALE_DISPUTE_DECIDED: { icon: ScaleIcon, tone: INFO },
  SALE_CANCEL_WARNING: { icon: AlarmClockIcon, tone: WARN },
}

export function NotificationIcon({ type, className }: { type: NotificationType; className?: string }) {
  const { icon: Icon, tone } = LOOK[type]
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', tone, className)}>
      <Icon className="size-4.5" aria-hidden />
    </span>
  )
}

/** Satırın içi: simge, başlık (okunmamışsa koyu), konu, zaman, okunmamış noktası */
export function NotificationBody({ n, compact = false }: { n: NotificationItem; compact?: boolean }) {
  return (
    <>
      <NotificationIcon type={n.type} className={compact ? 'size-8' : undefined} />
      <span className="min-w-0 flex-1 leading-snug">
        <span className={cn('block text-sm break-words', n.read ? 'font-normal text-foreground/80' : 'font-semibold text-foreground')}>
          {n.title}
        </span>
        <span className="block truncate text-[0.8125rem] text-muted-foreground">{n.subject}</span>
        <span className="block text-xs text-muted-foreground tabular-nums">
          <Ago iso={n.at} />
        </span>
      </span>
      {!n.read && (
        <>
          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-hidden />
          <span className="sr-only">Okunmadı</span>
        </>
      )}
    </>
  )
}
