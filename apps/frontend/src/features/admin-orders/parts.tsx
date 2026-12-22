import { ImageIcon } from 'lucide-react'
import { PACKAGE_ACTOR_LABELS, PACKAGE_STATUS_LABELS, formatPrice, type PackageActor, type PackageStatus } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { Pill, type Tone } from '@/features/admin/ui'

/** Karar #92 · paket durumunun yönetimdeki rengi: renk yalnız anlam taşıyınca (karar #75) */
const PILL: Record<PackageStatus, Tone> = {
  PLACED: 'info',
  PREPARING: 'info',
  SHIPPED: 'primary',
  DELIVERED: 'success',
  RETURN_REQUESTED: 'warning',
  RETURNED: 'muted',
  CANCELLED: 'danger',
}

/** Karar #93 · paket durumu renkli etiketle */
export function PackageStatusPill({ status, className }: { status: PackageStatus; className?: string }) {
  return (
    <Pill tone={PILL[status]} className={className}>
      {PACKAGE_STATUS_LABELS[status]}
    </Pill>
  )
}

const shortF = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
})
/** "9 Ara 16:03" */
export const shortDayTime = (iso: string) => shortF.format(new Date(iso)).replace(',', '')

export const actorLabel = (a: PackageActor) => PACKAGE_ACTOR_LABELS[a]

export const tl = (n: number) => formatPrice(n, 'TRY')

const dayF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const dayWeekdayF = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' })
/** Takvim günü ("2026-12-17") → "17 Aralık" */
export const calDay = (day: string) => dayF.format(new Date(`${day}T00:00:00Z`))
export const calDayWeekday = (day: string) => dayWeekdayF.format(new Date(`${day}T00:00:00Z`))

/** Ürünün küçük görseli (sipariş anındaki kapak; silindiyse boş kutu) */
export function ItemThumb({ url, className }: { url: string | null; className?: string }) {
  return (
    <span
      className={cn('relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted ring-1 ring-border', className)}
    >
      {url ? (
        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
      )}
    </span>
  )
}
