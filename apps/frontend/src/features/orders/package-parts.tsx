import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ImageIcon } from 'lucide-react'
import {
  AUTO_DELIVER_DAYS,
  ITEM_CONDITION_LABELS,
  carrierName,
  reasonLabel,
  type PackageCoreView,
  type PackageEventView,
  type PackageItemView,
  type PackageStatus,
} from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { listingHref } from '@/features/search/search-params'
import { dayTime, tl } from './format'
import type { StateText, Tone } from './package-state'

/*
 * Siparişlerim / Satışlarım ortak parçaları (karar #86).
 * Paket kutusu: durum başlığı (renkli nokta + ad), tek cümlelik durum notu, dört adımlı ilerleme çubuğu, ürünler; ayrıntıda geçmiş.
 */

const TONE_TEXT: Record<Tone, string> = {
  default: 'text-foreground',
  ok: 'text-success-strong',
  warn: 'text-warning-strong',
  err: 'text-destructive-strong',
  mute: 'text-muted-foreground',
}
const TONE_DOT: Record<Tone, string> = {
  default: 'bg-primary',
  ok: 'bg-success',
  warn: 'bg-warning',
  err: 'bg-destructive',
  mute: 'bg-muted-foreground/60',
}

export function StateHeading({ state, children }: { state: StateText; children?: ReactNode }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <h3 className={cn('flex items-center gap-2 text-[1.09rem] font-semibold tracking-[-0.015em]', TONE_TEXT[state.tone])}>
          <i aria-hidden className={cn('size-2.25 shrink-0 rounded-full', TONE_DOT[state.tone])} />
          {state.title}
        </h3>
        {children}
      </div>
      {state.note && <p className="mt-1 text-[0.875rem] leading-normal text-foreground/85">{state.note}</p>}
    </div>
  )
}

/** İade isteğinin gerekçesi ve alıcının notu (iade istendi durumunda) */
export function ReturnReason({ p }: { p: PackageCoreView }) {
  if (p.status !== 'RETURN_REQUESTED' || !p.returnRequest) return null
  return (
    <p className="mt-3 rounded-md bg-warning-soft px-3.5 py-2.5 text-[0.875rem] leading-normal text-warning-strong ring-1 ring-warning/20">
      <b className="font-semibold">{reasonLabel(p.returnRequest.reason)}.</b> {p.returnRequest.note}
    </p>
  )
}

const STEPS: { status: PackageStatus; label: string }[] = [
  { status: 'PLACED', label: 'Alındı' },
  { status: 'PREPARING', label: 'Hazırlanıyor' },
  { status: 'SHIPPED', label: 'Kargoda' },
  { status: 'DELIVERED', label: 'Teslim edildi' },
]

/** Dört adımlı ilerleme (yalnız iptal ve iade dışındaki durumlarda); ekran okuyucuya durum başlığı yeter */
export function Progress({ status }: { status: PackageStatus }) {
  const step = STEPS.findIndex((s) => s.status === status)
  if (step < 0) return null
  const done = step === STEPS.length - 1
  return (
    <div aria-hidden className="mt-3.5 mb-1 max-w-[34rem]">
      <div className="relative h-1 rounded-full bg-border">
        <i
          className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-500', done ? 'bg-success' : 'bg-primary')}
          style={{ width: `${(step / (STEPS.length - 1)) * 100}%` }}
        >
          <span
            className={cn(
              'absolute top-1/2 -right-1.5 size-3 -translate-y-1/2 rounded-full border-[3px] bg-card',
              done ? 'border-success' : 'border-primary',
            )}
          />
        </i>
      </div>
      <div className="mt-2.25 grid grid-cols-4 text-[0.78rem] text-muted-foreground max-[32rem]:text-[0.72rem]">
        {STEPS.map((s, i) => (
          <span
            key={s.status}
            className={cn(
              i === 1 && '-translate-x-[17%] text-center',
              i === 2 && 'translate-x-[17%] text-center',
              i === 3 && 'text-right',
              i === step && 'font-semibold text-foreground',
            )}
          >
            {s.label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** `extra`: ürünün altına (ör. alıcının değerlendirmesi, karar #87) */
export function ItemList({ items, extra }: { items: PackageItemView[]; extra?: (item: PackageItemView) => ReactNode }) {
  return (
    <ul className="mt-4 grid gap-3">
      {items.map((i) => (
        <li key={i.id} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-3.5">
          <span className="grid size-16 place-items-center overflow-hidden rounded-md bg-muted">
            {i.coverThumbUrl ? (
              <img src={i.coverThumbUrl} alt="" className="size-full object-cover" />
            ) : (
              <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
            )}
          </span>
          <div className="min-w-0">
            <Link
              to={listingHref(i.listingNo)}
              className="line-clamp-2 text-[0.906rem] leading-snug font-medium break-words hover:underline"
            >
              {i.title}
            </Link>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              {i.quantity} adet{i.condition && <> · {ITEM_CONDITION_LABELS[i.condition]}</>}
            </p>
            {extra?.(i)}
          </div>
          <span className="text-[0.906rem] font-semibold whitespace-nowrap tabular-nums">{tl(i.unitPrice * i.quantity)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Geçmişteki adımın yazısı (alıcının gözünden) */
function buyerEventText(e: PackageEventView, firstShip: boolean, prev: PackageStatus | undefined): string {
  const r = e.reason ? reasonLabel(e.reason) : null
  switch (e.status) {
    case 'PLACED':
      return 'Sipariş alındı'
    case 'PREPARING':
      return 'Satıcı hazırlamaya başladı'
    case 'SHIPPED':
      return `${firstShip ? 'Kargoya verildi' : 'Takip numarası düzeltildi'} · ${carrierName(e.carrier)} ${e.trackingNo ?? ''}`.trim()
    case 'DELIVERED':
      if (e.actor === 'SELLER') return `Satıcı iade isteğini reddetti · ${e.reason ?? ''}`.trim()
      if (e.actor === 'PLATFORM') return 'Sepotto teslim edildi saydı'
      return e.actor === 'SYSTEM' ? `Kargodan ${AUTO_DELIVER_DAYS} gün sonra teslim edildi sayıldı` : 'Teslim aldınız'
    case 'CANCELLED': {
      const who =
        e.actor === 'SELLER'
          ? 'Satıcı iptal etti'
          : e.actor === 'PLATFORM'
            ? 'Sepotto iptal etti'
            : e.actor === 'SYSTEM'
              ? 'Kendiliğinden iptal edildi'
              : 'İptal ettiniz'
      return `${who}${r ? ` · ${r}` : ''}`
    }
    case 'RETURN_REQUESTED':
      return `İade istediniz${r ? ` · ${r}` : ''}`
    case 'RETURNED':
      if (prev === 'DELIVERED')
        return e.actor === 'PLATFORM' ? 'Sepotto itirazı kabul etti, iade edildi' : 'İtiraz süresinde sonuçlanmadı, iade edildi'
      return e.actor === 'SYSTEM' ? 'Satıcı yanıt vermedi, iade kendiliğinden onaylandı' : 'Satıcı iadeyi onayladı'
  }
}

export function Timeline({ events }: { events: PackageEventView[] }) {
  const firstShip = events.findIndex((e) => e.status === 'SHIPPED')
  return (
    <ol aria-label="Sipariş geçmişi" className="mt-4 grid gap-3 border-l-2 border-border">
      {events.map((e, i) => (
        <li
          key={`${e.at}-${i}`}
          className={cn(
            'relative pl-4.5 text-[0.875rem] leading-snug text-foreground/85',
            "before:absolute before:top-1.25 before:-left-1.5 before:size-2.5 before:rounded-full before:border-2 before:border-border before:bg-card before:content-['']",
            i === events.length - 1 && 'before:border-primary before:bg-primary',
          )}
        >
          <time dateTime={e.at} className="block text-[0.78rem] text-muted-foreground">
            {dayTime(e.at)}
          </time>
          <span className="break-words">{buyerEventText(e, i === firstShip, events[i - 1]?.status)}</span>
        </li>
      ))}
    </ol>
  )
}
