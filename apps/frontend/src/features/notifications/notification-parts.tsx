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
  RETURN_WITHDRAWN: { icon: Undo2Icon, tone: INFO },
  RETURN_LAPSED: { icon: AlarmClockIcon, tone: WARN },
  RETURN_SENT_BACK: { icon: TruckIcon, tone: INFO },
  RETURN_PROBLEM: { icon: ScaleIcon, tone: WARN },
  RETURN_REFUNDED: { icon: BadgeCheckIcon, tone: GOOD },
  SALE_RETURN_APPROVED: { icon: Undo2Icon, tone: INFO },
  SALE_RETURN_REFUNDED: { icon: Undo2Icon, tone: INFO },
  PACKAGE_MISSING: { icon: PackageXIcon, tone: WARN },
  PACKAGE_RESENT: { icon: TruckIcon, tone: INFO },
  PACKAGE_ARRIVED: { icon: BadgeCheckIcon, tone: GOOD },
  PACKAGE_REFUNDED: { icon: BadgeCheckIcon, tone: GOOD },
  PACKAGE_ESCALATED: { icon: ScaleIcon, tone: INFO },
}

export function NotificationIcon({ type, className }: { type: NotificationType; className?: string }) {
  const { icon: Icon, tone } = LOOK[type]
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', tone, className)}>
      <Icon className="size-4.5" aria-hidden />
    </span>
  )
}

/**
 * Satırın içi: simge, başlık (okunmamışsa koyu), konu, zaman, okunmamış noktası. `compact`: zil menüsü. `wide`: Bildirimler sayfası;
 * telefondan geniş ekranda zaman sağa geçer (satır iki satır yüksekliğinde kalır).
 */
export function NotificationBody({ n, compact = false, wide = false }: { n: NotificationItem; compact?: boolean; wide?: boolean }) {
  return (
    <>
      <NotificationIcon type={n.type} className={compact ? 'size-8' : undefined} />
      <span className={cn('min-w-0 flex-1 leading-snug', wide && 'sm:flex sm:items-center sm:gap-6 sm:self-center')}>
        <span className="block min-w-0 sm:flex-1">
          <span
            className={cn(
              'block text-sm break-words',
              wide && 'sm:text-[0.94rem]',
              n.read ? 'font-normal text-foreground/80' : 'font-semibold text-foreground',
            )}
          >
            {n.title}
          </span>
          <span className={cn('block truncate text-[0.8125rem] text-muted-foreground', wide && 'sm:text-sm')}>{n.subject}</span>
        </span>
        <span className={cn('block text-xs text-muted-foreground tabular-nums', wide && 'sm:shrink-0 sm:text-[0.8125rem]')}>
          <Ago iso={n.at} />
        </span>
      </span>
      {!n.read && (
        <>
          <span className={cn('mt-1.5 size-2 shrink-0 rounded-full bg-primary', wide && 'sm:mt-0 sm:self-center')} aria-hidden />
          <span className="sr-only">Okunmadı</span>
        </>
      )}
    </>
  )
}
