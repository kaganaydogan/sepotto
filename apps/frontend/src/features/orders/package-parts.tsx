import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronDownIcon, ImageIcon } from 'lucide-react'
import {
  AUTO_DELIVER_DAYS,
  CARRIERS,
  ITEM_CONDITION_LABELS,
  carrierName,
  reasonLabel,
  type Carrier,
  type PackageCoreView,
  type PackageEventView,
  type PackageItemView,
  type PackageStatus,
  type ReturnState,
  type ReturnView,
} from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { BTN_LINE } from '@/components/list-page-styles'
import { listingHref } from '@/features/search/search-params'
import { dayTime, tl } from './format'
import { cancelledBy, returnItems, returnState, type Side, type StateText, type Tone } from './package-state'

/*
 * Siparişlerim / Satışlarım ortak parçaları (karar #86).
 * Paket kutusu: durum başlığı (renkli nokta + ad), tek cümlelik durum notu, dört adımlı ilerleme çubuğu, ürünler, geçmiş.
 * İade (karar #124) aynı kutuda kendi bölümüdür: kendi adımları, ürünleri, tarafların sözü, iade adresi ve tutarı.
 */

/** Paketin ve iadenin bölümü: solda içerik, sağda düğmeler (telefonda altta) */
export const SECTION =
  'grid grid-cols-1 gap-x-7 gap-y-4.5 px-5 pt-4.5 pb-5 not-first:border-t max-md:px-3.5 max-md:pt-4 md:grid-cols-[minmax(0,1fr)_12.5rem]'
export const ACTIONS =
  'flex flex-col items-stretch gap-2.25 empty:hidden max-md:flex-row max-md:flex-wrap max-md:items-center [&>*:not(.link)]:max-md:flex-[1_1_9rem] [&>.link]:max-md:w-full'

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

/** Adres, kargo ve tutar satırı: telefonda adres tam genişlikte, öbürleri yan yana */
export const FACTS =
  'mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-4.5 text-[0.89rem] leading-normal text-foreground/85 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_auto] sm:gap-x-8 [&>*]:min-w-0 [&>*]:break-words [&>:first-child]:max-sm:col-span-2 [&_dt]:mb-0.5 [&_dt]:text-[0.8125rem] [&_dt]:text-muted-foreground'

/** Tarafların sözü: ince çizginin yanında küçük başlık ve metin */
export function Say({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  return (
    <div className="mt-3.5 border-l-2 pl-3.5 text-[0.89rem] leading-normal break-words text-foreground/85">
      <span className="block text-[0.8rem] text-muted-foreground">{title}</span>
      {lead && <b className="font-semibold text-foreground">{lead}</b>}
      {lead && children ? ' · ' : null}
      {children}
    </div>
  )
}

const STEPS = ['Alındı', 'Hazırlanıyor', 'Kargoda', 'Teslim edildi']
const STEP_OF: Partial<Record<PackageStatus, number>> = { PLACED: 0, PREPARING: 1, SHIPPED: 2, DELIVERED: 3 }
const RETURN_STEPS = ['İstendi', 'Onaylandı', 'Kargoda', 'İade edildi']
const RETURN_STEP_OF: Partial<Record<ReturnState, number>> = { REQUESTED: 0, APPROVED: 1, SHIPPED: 2, REFUNDED: 3 }

/** Dört adımlı ilerleme; adım değişince çubuk kayar. Ekran okuyucuya durum başlığı yeter. */
function Steps({ step, labels }: { step: number; labels: string[] }) {
  const done = step === labels.length - 1
  const ratio = step / (labels.length - 1)
  const slide = 'transition-transform duration-600 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none'
  return (
    <div aria-hidden className="mt-4 mb-1 max-w-[34rem]">
      <div className="relative h-1 rounded-full bg-border">
        <i
          className={cn('absolute inset-0 origin-left rounded-full', slide, done ? 'bg-success' : 'bg-primary')}
          style={{ transform: `scaleX(${ratio})` }}
        />
        <span className={cn('absolute inset-0', slide)} style={{ transform: `translateX(${ratio * 100}%)` }}>
          <i
            className={cn(
              'absolute top-1/2 -left-1.5 size-3 -translate-y-1/2 rounded-full border-[3px] bg-card',
              done ? 'border-success' : 'border-primary',
            )}
          />
        </span>
      </div>
      <div className="mt-2.25 grid grid-cols-4 text-[0.78rem] text-muted-foreground max-[32rem]:text-[0.72rem]">
        {labels.map((label, i) => (
          <span
            key={label}
            className={cn(
              i === 1 && '-translate-x-[17%] text-center',
              i === 2 && 'translate-x-[17%] text-center',
              i === 3 && 'text-right',
              i === step && 'font-semibold text-foreground',
            )}
          >
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Paketin yolculuğu (iptal, iade ve ulaşmayan paket dışında) */
export function Progress({ status }: { status: PackageStatus }) {
  const step = STEP_OF[status]
  return step === undefined ? null : <Steps step={step} labels={STEPS} />
}

/** Kargo firmasının gönderi sorgulama sayfası, yeni sekmede */
export function TrackingLink({ carrier }: { carrier: string | null }) {
  const url = carrier ? CARRIERS[carrier as Carrier]?.trackingUrl : undefined
  if (!url) return null
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={BTN_LINE}>
      Kargo takibi ↗<span className="sr-only"> (yeni sekmede açılır)</span>
    </a>
  )
}

/** Karar #124 · bir iade: durumu, adımları, ürünleri, tarafların sözü; ürün gönderilirken iade adresi, kargosu ve tutarı */
export function ReturnSection({
  p,
  r,
  side,
  now,
  sub,
  actions,
  extra,
  children,
}: {
  p: PackageCoreView
  r: ReturnView
  side: Side
  now: Date
  /** Başlığın yanında (alıcıda satıcının adı) */
  sub?: ReactNode
  actions?: ReactNode
  extra?: (item: PackageItemView) => ReactNode
  /** Paketin son bölümüyse: sipariş geçmişi */
  children?: ReactNode
}) {
  const buyer = side === 'buyer'
  const problem = r.disputes.find((d) => d.kind === 'RETURN_PROBLEM')
  const objection = r.disputes.find((d) => d.kind === 'RETURN_REJECTED')
  const step = r.disputes.some((d) => !d.decision) ? undefined : RETURN_STEP_OF[r.status]
  const a = r.address
  const sending = (r.status === 'APPROVED' || r.status === 'SHIPPED') && a
  return (
    <div className={SECTION}>
      <div className="min-w-0">
        <StateHeading state={returnState(p, r, side, now)}>{sub}</StateHeading>
        {step !== undefined && <Steps step={step} labels={RETURN_STEPS} />}
        <ItemList items={returnItems(p, r)} extra={extra} />
        <Say title={buyer ? 'İade nedeniniz' : 'Alıcının iade nedeni'} lead={reasonLabel(r.reason)}>
          {r.note}
        </Say>
        {r.rejectReason && <Say title={buyer ? 'Satıcının açıklaması' : 'Ret gerekçeniz'}>{r.rejectReason}</Say>}
        {objection && <Say title={buyer ? 'İtirazınız' : 'Alıcının itirazı'}>{objection.note ?? 'Açıklama yazılmadı'}</Say>}
        {problem && (
          <Say title={buyer ? 'Satıcının bildirdiği sorun' : 'Bildirdiğiniz sorun'} lead={problem.reason ? reasonLabel(problem.reason) : undefined}>
            {problem.note}
          </Say>
        )}
        {sending && (
          <dl className={FACTS}>
            <div>
              <dt>İade adresi</dt>
              <dd>
                <b className="font-semibold text-foreground">{a.fullName}</b>
                <br />
                {a.neighborhood} {a.line}
                <br />
                {a.district} / {a.city}
              </dd>
            </div>
            <div>
              <dt>İade kargosu</dt>
              <dd>
                {carrierName(r.carrier)}
                <br />
                {buyer ? 'Ücretini satıcı öder' : 'Ücretini siz ödersiniz'}
              </dd>
            </div>
            <div>
              <dt>İade tutarı</dt>
              <dd className="font-semibold text-foreground tabular-nums">{tl(r.amount)}</dd>
            </div>
          </dl>
        )}
        {children}
      </div>
      <div className={ACTIONS}>{actions}</div>
    </div>
  )
}

/** Karar #125 · "ulaşmadı" bildirimi ve satıcının teslim bilgisi: araştırılırken ve tutarı iade edilince */
export function IssueStatements({ p, side }: { p: PackageCoreView; side: Side }) {
  const issue = p.issue
  if (!issue || (p.status !== 'NOT_DELIVERED' && p.status !== 'CANCELLED')) return null
  const answer = issue.dispute?.openedBy === 'SELLER' ? issue.dispute.note : null
  return (
    <>
      <Say title={side === 'buyer' ? 'Bildiriminiz' : 'Alıcının bildirimi'} lead={reasonLabel(issue.reason)}>
        {issue.note}
      </Say>
      {answer && <Say title={side === 'buyer' ? 'Satıcının teslim bilgisi' : 'Teslim bilginiz'}>{answer}</Say>}
    </>
  )
}

/** `extra`: ürünün altına (ör. alıcının değerlendirmesi, karar #87) */
export function ItemList({ items, extra }: { items: PackageItemView[]; extra?: (item: PackageItemView) => ReactNode }) {
  return (
    <ul className="mt-4 grid gap-3">
      {items.map((i) => (
        <li key={i.id} className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-4 max-sm:grid-cols-[4rem_minmax(0,1fr)_auto] max-sm:gap-3">
          <span className="grid size-19 place-items-center max-sm:size-16 overflow-hidden rounded-md bg-muted">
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

interface HistoryRow {
  at: string
  text: string
}

/** Geçmişteki adımın yazısı, bakanın gözünden. `prev`: bir önceki işlem (takip no düzeltmesini ayırır) */
function eventText(e: PackageEventView, prev: PackageEventView['action'] | undefined, side: Side): string {
  const buyer = side === 'buyer'
  const system = e.actor === 'SYSTEM'
  const reason = e.reason ? ` · ${reasonLabel(e.reason)}` : ''
  const cargo = ` · ${carrierName(e.carrier) ?? ''} ${e.trackingNo ?? ''}`.trimEnd()
  switch (e.action) {
    case 'PLACE':
      return 'Sipariş alındı'
    case 'PREPARE':
      return buyer ? 'Satıcı hazırlamaya başladı' : 'Hazırlamaya başladınız'
    case 'SHIP':
      return (prev === 'SHIP' || prev === 'RESEND' ? 'Takip numarası düzeltildi' : 'Kargoya verildi') + cargo
    case 'RESEND':
      return 'Yeniden gönderildi' + cargo
    case 'DELIVER':
      if (e.actor === 'PLATFORM') return 'Sepotto teslim edildi saydı'
      if (system) return `Kargodan ${AUTO_DELIVER_DAYS} gün sonra teslim edildi sayıldı`
      return buyer ? 'Teslim aldınız' : 'Alıcı teslim aldı'
    case 'CANCEL':
      return cancelledBy(e.actor, side) + reason
    case 'REPORT_MISSING':
      return `Paket ulaşmadı${reason}`
    case 'REFUND_PACKAGE':
      if (e.actor === 'SELLER') return buyer ? 'Satıcı tutarı iade etti' : 'Tutarı iade ettiniz'
      return system ? 'Süresinde karar verilmedi, tutar iade edildi' : 'Sepotto tutarı iade etti'
    case 'REQUEST_RETURN':
      return (buyer ? 'İade istediniz' : 'Alıcı iade istedi') + reason
    case 'APPROVE_RETURN':
      if (system) return buyer ? 'Satıcı yanıt vermedi, iade kendiliğinden onaylandı' : 'Yanıt vermediniz, iade kendiliğinden onaylandı'
      return buyer ? 'Satıcı iadeyi onayladı' : 'İadeyi onayladınız'
    case 'REJECT_RETURN':
      return (buyer ? 'Satıcı iade isteğini reddetti' : 'İade isteğini reddettiniz') + reason
    case 'GRANT_RETURN':
      return system ? 'Süresinde karar verilmedi, iade onaylandı' : 'Sepotto iadeyi onayladı'
    case 'WITHDRAW_RETURN':
      if (system) return 'Ürün süresinde gönderilmedi, iade kapandı'
      return buyer ? 'İadeden vazgeçtiniz' : 'Alıcı iadeden vazgeçti'
    case 'SHIP_RETURN':
      return (prev === 'SHIP_RETURN' ? 'İade takip numarası düzeltildi' : 'İade kargoya verildi') + cargo
    case 'REFUND_RETURN':
      if (e.actor === 'SELLER') return buyer ? 'Satıcı iadeyi teslim aldı, tutar iade edildi' : 'İadeyi teslim aldınız, tutar iade edildi'
      return system ? 'İade kendiliğinden tamamlandı, tutar iade edildi' : 'Sepotto kararıyla tutar iade edildi'
    case 'DENY_RETURN':
      return 'Sepotto iadeyi kabul etmedi'
  }
}

/** Paketin geçmişi: adımlar ve (durumu değiştirmedikleri için ayrı tutulan) anlaşmazlıklar, eskiden yeniye */
function historyOf(p: PackageCoreView, side: Side): HistoryRow[] {
  const buyer = side === 'buyer'
  const rows: HistoryRow[] = p.events.map((e, i) => ({ at: e.at, text: eventText(e, p.events[i - 1]?.action, side) }))
  for (const d of [...p.returns.flatMap((r) => r.disputes), ...(p.issue?.dispute ? [p.issue.dispute] : [])]) {
    const opened = {
      RETURN_REJECTED: buyer ? "Sepotto'ya itiraz ettiniz" : "Alıcı Sepotto'ya itiraz etti",
      RETURN_PROBLEM: buyer ? 'Satıcı iade edilen üründe sorun bildirdi' : 'İade edilen üründe sorun bildirdiniz',
      NOT_DELIVERED:
        d.openedBy === 'SELLER'
          ? buyer
            ? 'Satıcı paketin teslim edildiğini bildirdi'
            : 'Paketin teslim edildiğini bildirdiniz'
          : 'Satıcı yanıt vermedi, Sepotto incelemeye aldı',
    }[d.kind]
    rows.push({ at: d.at, text: opened })
    // Öbür kararlar durumu değiştirir, zaten bir adımdır
    if (d.kind === 'RETURN_REJECTED' && d.decision?.outcome === 'SELLER') rows.push({ at: d.decision.at, text: 'Sepotto iadenin reddini geçerli buldu' })
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at))
}

/** `folded`: listede kapalı gelir, ayrıntı sayfasında açık */
export function History({ p, side, folded }: { p: PackageCoreView; side: Side; folded?: boolean }) {
  const list = (
    <ol aria-label="Sipariş geçmişi" className="mt-4 ml-1.5 grid gap-3 border-l-2 border-border">
      {historyOf(p, side).map((e, i, all) => (
        <li
          key={`${e.at}-${i}`}
          className={cn(
            'relative pl-4.5 text-[0.875rem] leading-snug text-foreground/85',
            "before:absolute before:top-1.25 before:-left-1.5 before:size-2.5 before:rounded-full before:border-2 before:border-border before:bg-card before:content-['']",
            i === all.length - 1 && 'before:border-primary before:bg-primary',
          )}
        >
          <time dateTime={e.at} className="block text-[0.78rem] text-muted-foreground">
            {dayTime(e.at)}
          </time>
          <span className="break-words">{e.text}</span>
        </li>
      ))}
    </ol>
  )
  if (!folded) return list
  return (
    <details className="group mt-4">
      <summary className="flex w-max cursor-pointer list-none items-center gap-1 rounded-sm py-1 [&::-webkit-details-marker]:hidden text-[0.875rem] font-semibold text-foreground/85 outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50">
        Sipariş geçmişi
        <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      {list}
    </details>
  )
}
