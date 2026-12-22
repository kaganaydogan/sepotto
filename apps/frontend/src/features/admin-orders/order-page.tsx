import { useEffect, useId, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { toast } from 'sonner'
import {
  AlertTriangleIcon,
  CircleAlertIcon,
  CreditCardIcon,
  FileSearchIcon,
  MapPinIcon,
  PackageCheckIcon,
  PackageXIcon,
  ScaleIcon,
  ShieldCheckIcon,
  StoreIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  AUTO_DELIVER_DAYS,
  CARRIERS,
  USER_STATUS_LABELS,
  carrierName,
  notificationTitle,
  orderNumberSchema,
  reasonLabel,
  type AddressSnapshot,
  type AdminOrderDetail,
  type AdminPackageView,
  type BuyerPackageView,
  type Carrier,
  type PackageStatus,
  type SaleListItem,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { Ago, Card, CondTag, Flag, SiteFrame, SiteLink } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { listingHref } from '@/features/search/search-params'
import { phoneText } from '@/features/account/format'
import { BuyerPackage } from '@/features/orders/my-orders-page'
import { SaleBox } from '@/features/orders/my-sales-page'
import { AdminActionDialog, type AdminActionKind, type AdminActionTarget } from './action-dialog'
import { ItemThumb, PackageStatusPill, actorLabel, calDay, calDayWeekday, shortDayTime, tl } from './parts'
import { useAddOrderNote, useAdminOrder } from './queries'
import type { OrderListState } from './orders-page'

const noop = () => {}

/**
 * Karar #92, #93 · sipariş detayı: başlıkta durum ve tek cümlelik uyarı; solda paketler (yönetimin, alıcının ve satıcının gözünden) ve
 * geçmiş + notlar + bildirimler tek akışta; sağda alıcı, adres, satıcı, ödeme.
 */
export function AdminOrderPage() {
  const { number = '' } = useParams()
  const listSearch = (useLocation().state as OrderListState | null)?.listSearch
  const safeSearch = typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''
  const listHref = `/yonetim/siparisler${safeSearch}`
  const valid = orderNumberSchema.safeParse(number).success

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Siparişler', to: listHref }, { label: valid ? number : 'Sipariş' }]}
      />
      {valid ? <OrderLoader number={number} listHref={listHref} /> : <Missing listHref={listHref} />}
    </div>
  )
}

function OrderLoader({ number, listHref }: { number: string; listHref: string }) {
  const o = useAdminOrder(number)
  if (o.isPending) return <DetailSkeleton />
  if (o.isError) {
    return o.error instanceof ApiRequestError && (o.error.status === 404 || o.error.status === 400) ? (
      <Missing listHref={listHref} />
    ) : (
      <div className="admin-box">
        <LoadError message={o.error.message} onRetry={() => void o.refetch()} />
      </div>
    )
  }
  return <Order o={o.data} />
}

function Missing({ listHref }: { listHref: string }) {
  return (
    <div className="admin-box">
      <EmptyState icon={FileSearchIcon} title="Sipariş bulunamadı">
        <Button asChild variant="outline" size="sm">
          <Link to={listHref}>Siparişlere dön</Link>
        </Button>
      </EmptyState>
    </div>
  )
}

const isUnshipped = (s: PackageStatus) => s === 'PLACED' || s === 'PREPARING'

function Order({ o }: { o: AdminOrderDetail }) {
  const [dialog, setDialog] = useState<{ target: AdminActionTarget | null; open: boolean }>({ target: null, open: false })
  const act = (kind: AdminActionKind, pkg: AdminPackageView) => setDialog({ target: { kind, pkg, key: Date.now() }, open: true })
  const { hash } = useLocation()
  const single = o.packages.length === 1
  const only = o.packages[0]!

  // Listeden bir pakete gelindiyse o paket görünür olsun (birden çok paketli siparişte)
  useEffect(() => {
    if (!hash.startsWith('#paket-') || single) return
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' })
  }, [hash, single])

  const itemCount = o.packages.reduce((n, p) => n + p.items.length, 0)
  const sellers = [...new Map(o.packages.map((p) => [p.seller.id, p.seller])).values()]

  return (
    <>
      <header className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-[1.75rem] leading-none font-bold tracking-[-0.04em] text-brand-deep tabular-nums dark:text-foreground">
            {o.number}
          </h1>
          {single && <PackageStatusPill status={only.status} />}
          {single && only.lateDays !== null && <Flag tone="danger">{only.lateDays} gün gecikti</Flag>}
          {single && only.dispute?.opened && !only.dispute.opened.decision && <Flag tone="warning">İtiraz açık</Flag>}
          {single && !o.conflict && (
            <div className="ml-auto flex flex-wrap gap-2">
              <Actions p={only} onAction={act} />
            </div>
          )}
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-[0.84rem] text-foreground/75">
          <time dateTime={o.createdAt}>{formatDateTime(o.createdAt)}</time>
          <span>
            {o.buyer.fullName} → {sellers.map((s) => s.fullName).join(', ')}
          </span>
          <span>
            {itemCount} ürün{!single && ` · ${o.packages.length} paket`}
          </span>
          <span className="tabular-nums">
            <b className="font-semibold text-foreground">{tl(o.payment.installmentTotal)}</b>
            {' · '}
            {o.payment.installments > 1 ? `${o.payment.installments} taksit` : 'tek çekim'}
          </span>
        </p>
      </header>

      {o.conflict && (
        <p className="flex gap-2 rounded-lg bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
          <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          Bu siparişin alıcısı ya da satıcısısınız; müdahaleyi ve notu başka bir yönetici yapar.
        </p>
      )}
      {o.packages.map((p) => (
        <Alert key={p.id} p={p} multi={!single} />
      ))}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          {o.packages.map((p, i) => (
            <PackageCard key={p.id} o={o} p={p} index={i} single={single} onAction={act} />
          ))}
          <History o={o} />
        </div>

        <aside aria-label="Alıcı, adres, satıcı ve ödeme" className="min-w-0 space-y-4">
          <BuyerCard o={o} />
          <Card title="Teslimat adresi" icon={MapPinIcon} aside={!o.billingAddress && 'Fatura adresi aynı'}>
            <Address a={o.shippingAddress} />
            {o.billingAddress && (
              <>
                <p className="border-t px-4 pt-3 text-xs font-semibold text-muted-foreground">Fatura adresi</p>
                <Address a={o.billingAddress} />
              </>
            )}
            {o.invoice && (
              <p className="border-t px-4 py-3 text-[0.8125rem]">
                <span className="block text-xs font-semibold text-muted-foreground">Kurumsal fatura</span>
                {o.invoice.companyName} · VKN {o.invoice.taxNumber} · {o.invoice.taxOffice}
              </p>
            )}
          </Card>
          {sellers.map((s) => (
            <SellerCard key={s.id} s={s} />
          ))}
          <PaymentCard o={o} />
        </aside>
      </div>
      <AdminActionDialog
        number={o.number}
        target={dialog.target}
        open={dialog.open}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
      />
    </>
  )
}

/** Paketin yapılabilecek müdahaleleri (sunucu yine denetler) */
function Actions({ p, onAction }: { p: AdminPackageView; onAction: (k: AdminActionKind, p: AdminPackageView) => void }) {
  return (
    <>
      {p.can.decide && <ActionButton icon={ScaleIcon} label="İtirazı karara bağla" primary onClick={() => onAction('decide', p)} />}
      {p.can.deliver && <ActionButton icon={PackageCheckIcon} label="Teslim edildi say" onClick={() => onAction('deliver', p)} />}
      {p.can.cancel && <ActionButton icon={PackageXIcon} label="Paketi iptal et" danger onClick={() => onAction('cancel', p)} />}
    </>
  )
}

function ActionButton({
  icon: Icon,
  label,
  primary,
  danger,
  onClick,
}: {
  icon: LucideIcon
  label: string
  primary?: boolean
  danger?: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={primary ? 'default' : 'outline'}
      onClick={onClick}
      className={cn(
        'h-9',
        primary && 'bg-brand-deep text-white hover:bg-primary dark:bg-primary dark:text-primary-foreground',
        danger && 'border-destructive/35 text-destructive-strong hover:bg-destructive-soft hover:text-destructive-strong',
      )}
    >
      <Icon aria-hidden /> {label}
    </Button>
  )
}

/** Tek cümlelik uyarı: gecikme, açık itiraz, satıcısı askıda */
function Alert({ p, multi }: { p: AdminPackageView; multi: boolean }) {
  const lead = multi ? `${p.seller.fullName} paketi: ` : ''
  const opened = p.dispute?.opened
  if (isUnshipped(p.status) && p.seller.status !== 'ACTIVE') {
    return (
      <Strip tone="danger">
        <b className="font-semibold">
          {lead}Satıcının hesabı {p.seller.status === 'SUSPENDED' ? 'askıda' : 'kapalı'}.
        </b>{' '}
        Paket kargoya verilemez.
      </Strip>
    )
  }
  if (p.lateDays !== null) {
    return (
      <Strip tone="danger">
        <b className="font-semibold">
          {lead}Satıcı {calDayWeekday(p.shipBy)} gününe kadar kargoya vermedi.
        </b>
        {p.autoCancelDay && <> {calDay(p.autoCancelDay)} bitince sipariş kendiliğinden iptal edilir ve tutar alıcıya iade edilir.</>}
      </Strip>
    )
  }
  if (opened && !opened.decision) {
    return (
      <Strip tone="warning">
        <b className="font-semibold">
          {lead}Alıcı iade reddine <Ago iso={opened.at} /> itiraz etti.
        </b>{' '}
        {calDay(opened.decideDay)} bitince karar verilmemişse itiraz alıcı lehine kapanır.
      </Strip>
    )
  }
  return null
}

function Strip({ tone, children }: { tone: 'danger' | 'warning'; children: React.ReactNode }) {
  const Icon = tone === 'danger' ? CircleAlertIcon : AlertTriangleIcon
  return (
    <p
      className={cn(
        'admin-rise flex gap-2.5 rounded-lg px-3.5 py-2.5 text-[0.84rem] ring-1',
        tone === 'danger'
          ? 'bg-destructive-soft text-destructive-strong ring-destructive/20'
          : 'bg-warning-soft text-warning-strong ring-warning/25',
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}

type View = 'adm' | 'buyer' | 'seller'

function PackageCard({
  o,
  p,
  index,
  single,
  onAction,
}: {
  o: AdminOrderDetail
  p: AdminPackageView
  index: number
  single: boolean
  onAction: (k: AdminActionKind, p: AdminPackageView) => void
}) {
  const [view, setView] = useState<View>('adm')
  const opened = p.dispute?.opened
  const anyAction = !o.conflict && (p.can.cancel || p.can.deliver || p.can.decide)
  const refundAt = refundOf(p)
  return (
    <Card
      id={`paket-${p.id}`}
      className="scroll-mt-20"
      title={single ? 'Paket' : `Paket ${index + 1}`}
      badge={
        !single && (
          <>
            <PackageStatusPill status={p.status} />
            <span className="text-[0.8125rem] text-muted-foreground">{p.seller.fullName}</span>
          </>
        )
      }
      aside={<ViewSwitch value={view} onChange={setView} />}
    >
      {view === 'adm' ? (
        <div key="adm" className="admin-rise">
          <ul className="divide-y">
            {p.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-2.5">
                <ItemThumb url={i.coverThumbUrl} className="size-10" />
                <div className="min-w-0 flex-1">
                  <SiteLink
                    to={listingHref(i.listingNo)}
                    title="İlanı sitede aç"
                    className="line-clamp-1 text-[0.875rem] font-medium break-words"
                  >
                    {i.title}
                  </SiteLink>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    İlan no {i.listingNo} <CondTag condition={i.condition} />
                  </p>
                </div>
                <p className="shrink-0 text-[0.8125rem] whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">
                  {i.quantity} × {tl(i.unitPrice)}
                </p>
                <p className="shrink-0 text-right font-semibold whitespace-nowrap tabular-nums sm:w-24">{tl(i.unitPrice * i.quantity)}</p>
              </li>
            ))}
          </ul>
          <Facts p={p} />
          {opened && <DisputeStatements p={p} />}
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 border-t bg-muted/30 px-4 py-3 text-[0.8125rem]">
            <dt className="text-muted-foreground">Ürünler</dt>
            <dd className="text-right tabular-nums">{tl(p.itemsTotal)}</dd>
            <dt className="text-muted-foreground">Kargo</dt>
            <dd className="text-right tabular-nums">{p.shippingFee > 0 ? tl(p.shippingFee) : 'Ücretsiz'}</dd>
            {p.paidTotal > p.itemsTotal + p.shippingFee && (
              <>
                <dt className="text-muted-foreground">Vade farkı payı</dt>
                <dd className="text-right tabular-nums">{tl(p.paidTotal - p.itemsTotal - p.shippingFee)}</dd>
              </>
            )}
            <dt className="mt-1 border-t pt-1.5 font-semibold">Alıcının ödediği</dt>
            <dd className="mt-1 border-t pt-1.5 text-right font-semibold tabular-nums">{tl(p.paidTotal)}</dd>
            {refundAt && (
              <>
                <dt className="font-medium text-success-strong">Karta iade edildi</dt>
                <dd className="text-right font-medium text-success-strong tabular-nums">
                  {tl(p.paidTotal)} · {shortDayTime(refundAt)}
                </dd>
              </>
            )}
          </dl>
          {!single && anyAction && (
            <div className="flex flex-wrap gap-2 border-t px-4 py-3">
              <Actions p={p} onAction={onAction} />
            </div>
          )}
        </div>
      ) : view === 'buyer' ? (
        <SiteFrame key="buyer" caption={`${o.buyer.fullName} Siparişlerim'de bunu görüyor`}>
          <BuyerPackage p={asBuyerView(p)} onAction={noop} />
        </SiteFrame>
      ) : (
        <SiteFrame key="seller" caption={`${p.seller.fullName} Satışlarım'da bunu görüyor`}>
          <SaleBox s={asSaleItem(o, p)} busy={false} onPrepare={noop} onAction={noop} />
        </SiteFrame>
      )}
    </Card>
  )
}

function ViewSwitch({ value, onChange }: { value: View; onChange: (v: View) => void }) {
  const opts: { v: View; label: string }[] = [
    { v: 'adm', label: 'Yönetim' },
    { v: 'buyer', label: 'Alıcının ekranı' },
    { v: 'seller', label: 'Satıcının ekranı' },
  ]
  return (
    <div role="tablist" aria-label="Görünüm" className="flex rounded-full bg-muted p-0.75">
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          role="tab"
          aria-selected={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            'h-7 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-all',
            value === o.v ? 'bg-card text-foreground shadow-[var(--admin-pill-shadow)]' : 'text-foreground/65 hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Satıcının herkese görünen adı: "Ayşe Y." */
const displayName = (full: string) => {
  const [first, ...rest] = full.trim().split(/\s+/)
  const last = rest.at(-1)
  return last ? `${first} ${last.charAt(0).toLocaleUpperCase('tr')}.` : (first ?? '')
}

function asBuyerView(p: AdminPackageView): BuyerPackageView {
  return { ...p, seller: { handle: p.seller.handle ?? '', displayName: displayName(p.seller.fullName) } }
}

function asSaleItem(o: AdminOrderDetail, p: AdminPackageView): SaleListItem {
  const a = o.shippingAddress
  return {
    ...p,
    orderNumber: o.number,
    createdAt: o.createdAt,
    buyer: { fullName: a.fullName, neighborhood: a.neighborhood, line: a.line, district: a.district, city: a.city },
  }
}

/** Para iadesi anı: iptal ya da iade edildiyse */
function refundOf(p: AdminPackageView): string | null {
  if (p.status === 'CANCELLED') return p.cancel?.at ?? null
  if (p.status === 'RETURNED') return p.returnedAt
  return null
}

/** Paketin en çok üç bilgisi, duruma göre: kargo son günü, kendiliğinden iptal, kargo, teslim, iptal, iade */
function Facts({ p }: { p: AdminPackageView }) {
  const cells: { k: string; v: React.ReactNode; bad?: boolean }[] = []
  if (isUnshipped(p.status)) {
    cells.push({ k: 'Kargoya son gün', v: calDayWeekday(p.shipBy), bad: p.lateDays !== null })
    if (p.autoCancelDay) cells.push({ k: 'Kendiliğinden iptal', v: `${calDay(p.autoCancelDay)} bitince` })
  }
  if (p.carrier && p.trackingNo) {
    const url = CARRIERS[p.carrier as Carrier]?.trackingUrl
    cells.push({
      k: 'Kargo',
      v: (
        <>
          {carrierName(p.carrier)} · <span className="tabular-nums">{p.trackingNo}</span>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="admin-ext ml-1.5 text-xs font-medium text-primary hover:underline"
            >
              Takip<span className="sr-only"> (kargo firmasının sitesinde açılır)</span>
            </a>
          )}
        </>
      ),
    })
  }
  if (p.deliveredAt) cells.push({ k: 'Teslim', v: shortDayTime(p.deliveredAt) })
  if (p.cancel) {
    cells.push({
      k: 'İptal',
      v: (
        <>
          {actorLabel(p.cancel.by)} · {reasonLabel(p.cancel.reason)}
          {p.cancel.note && <span className="block text-xs font-normal text-foreground/70">“{p.cancel.note}”</span>}
        </>
      ),
    })
  }
  if (p.returnRequest && !p.dispute?.opened) {
    cells.push({
      k: 'İade isteği',
      v: (
        <>
          {reasonLabel(p.returnRequest.reason)}
          {p.returnRequest.rejectReason && (
            <span className="block text-xs font-normal text-destructive-strong">Satıcı reddetti: “{p.returnRequest.rejectReason}”</span>
          )}
        </>
      ),
    })
  }
  if (p.status === 'DELIVERED' && p.returnDeadline && !p.returnRequest) {
    const open = new Date(p.returnDeadline) > new Date()
    cells.push({ k: open ? 'İade süresi sonu' : 'İade süresi doldu', v: shortDayTime(p.returnDeadline) })
  }
  if (cells.length === 0) return null
  return (
    <dl className="grid grid-cols-1 border-t sm:grid-cols-3">
      {cells.slice(0, 3).map((c) => (
        <div key={c.k} className="min-w-0 border-t px-4 py-2.5 first:border-t-0 sm:border-t-0 sm:border-l sm:first:border-l-0">
          <dt className="text-[0.6875rem] font-medium text-muted-foreground">{c.k}</dt>
          <dd className={cn('text-[0.8125rem] font-semibold break-words', c.bad && 'text-destructive-strong')}>{c.v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** İtiraz: üç tarafın sözü yan yana */
function DisputeStatements({ p }: { p: AdminPackageView }) {
  const r = p.returnRequest
  const d = p.dispute?.opened
  if (!d) return null
  return (
    <div className="border-t">
      <div className="grid grid-cols-1 md:grid-cols-3">
        <Statement title="Alıcının iade isteği" at={r?.at}>
          {r && <b className="block font-semibold">{reasonLabel(r.reason)}</b>}
          {r?.note && <q>{r.note}</q>}
        </Statement>
        <Statement title="Satıcının reddi" at={r?.rejectedAt ?? undefined}>
          {r?.rejectReason && <q>{r.rejectReason}</q>}
        </Statement>
        <Statement title="Alıcının itirazı" at={d.at}>
          {d.note ? <q>{d.note}</q> : <span className="text-muted-foreground">Açıklama yazmadı</span>}
        </Statement>
      </div>
      {d.decision && (
        <p className="border-t bg-muted/40 px-4 py-2.5 text-[0.8125rem]">
          <b className="font-semibold">{d.decision.outcome === 'BUYER' ? 'Alıcı haklı bulundu' : 'Satıcı haklı bulundu'}</b>
          {' · '}
          {d.decision.by === 'SYSTEM' ? 'süresinde karar verilmedi' : 'Sepotto'} · {shortDayTime(d.decision.at)}
          {d.decision.note && <span className="block text-foreground/75">“{d.decision.note}”</span>}
        </p>
      )}
    </div>
  )
}

function Statement({ title, at, children }: { title: string; at?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 border-t px-4 py-3 text-[0.8125rem] break-words first:border-t-0 md:border-t-0 md:border-l md:first:border-l-0">
      <p className="mb-1 text-xs font-semibold text-muted-foreground">{title}</p>
      <div className="[&_q]:block">{children}</div>
      {at && <p className="mt-1.5 text-xs text-muted-foreground">{shortDayTime(at)}</p>}
    </div>
  )
}

// ───────────────────────── Geçmiş + notlar + bildirimler ─────────────────────────

type Entry = { at: string; text: React.ReactNode; sub?: React.ReactNode; kind: 'ok' | 'bad' | 'warn' | 'note' | 'mail'; id: string }

const NOTICE_TO = { BUYER: 'Alıcıya', SELLER: 'Satıcıya' } as const

function eventText(
  status: PackageStatus,
  actor: AdminPackageView['events'][number]['actor'],
  prev: PackageStatus | undefined,
  firstShip: boolean,
  carrier: string | null,
  trackingNo: string | null,
  reason: string | null,
): { text: string; kind: Entry['kind'] } {
  const r = reason ? reasonLabel(reason) : null
  switch (status) {
    case 'PLACED':
      return { text: 'Alıcı sipariş verdi', kind: 'ok' }
    case 'PREPARING':
      return { text: 'Satıcı hazırlamaya başladı', kind: 'ok' }
    case 'SHIPPED':
      return {
        text: `Satıcı ${firstShip ? 'kargoya verdi' : 'takip numarasını düzeltti'} · ${carrierName(carrier) ?? ''} ${trackingNo ?? ''}`.trim(),
        kind: 'ok',
      }
    case 'DELIVERED':
      if (actor === 'SELLER') return { text: 'Satıcı iadeyi reddetti', kind: 'bad' }
      return {
        text:
          actor === 'SYSTEM'
            ? `Kargodan ${AUTO_DELIVER_DAYS} gün sonra teslim edildi sayıldı`
            : actor === 'PLATFORM'
              ? 'Sepotto teslim edildi saydı'
              : 'Alıcı teslim aldı',
        kind: 'ok',
      }
    case 'CANCELLED':
      return {
        text: `${actor === 'SYSTEM' ? 'Kendiliğinden iptal edildi' : `${actorLabel(actor)} iptal etti`}${r ? ` · ${r}` : ''}`,
        kind: 'bad',
      }
    case 'RETURN_REQUESTED':
      return { text: `Alıcı iade istedi${r ? ` · ${r}` : ''}`, kind: 'warn' }
    case 'RETURNED':
      return {
        text:
          prev === 'DELIVERED'
            ? actor === 'PLATFORM'
              ? 'Sepotto itirazı alıcı lehine karara bağladı; iade edildi'
              : 'İtiraz süresinde karara bağlanmadı; alıcı lehine iade edildi'
            : actor === 'SYSTEM'
              ? 'Satıcı yanıt vermedi; iade kendiliğinden onaylandı'
              : 'Satıcı iadeyi onayladı',
        kind: 'warn',
      }
  }
}

function entriesOf(o: AdminOrderDetail): Entry[] {
  const multi = o.packages.length > 1
  const rows: Entry[] = []
  o.packages.forEach((p, pi) => {
    const tag = multi ? `Paket ${pi + 1} · ` : ''
    let prev: PackageStatus | undefined
    let shipped = false
    p.events.forEach((e, ei) => {
      const { text, kind } = eventText(e.status, e.actor, prev, e.status === 'SHIPPED' && !shipped, e.carrier, e.trackingNo, e.reason)
      if (e.status === 'SHIPPED') shipped = true
      rows.push({ id: `${p.id}-e${ei}`, at: e.at, text: tag + text, kind })
      prev = e.status
    })
    // Kargolama süresi geçti: son günün ertesi günü 00:00 (Türkiye)
    if (p.lateDays !== null) {
      const at = new Date(`${p.shipBy}T00:00:00+03:00`)
      at.setUTCDate(at.getUTCDate() + 1)
      rows.push({
        id: `${p.id}-late`,
        at: at.toISOString(),
        text: `${tag}Kargolama süresi geçti`,
        sub: `Son gün ${calDay(p.shipBy)}`,
        kind: 'bad',
      })
    }
    const d = p.dispute?.opened
    if (d) {
      rows.push({ id: `${p.id}-d`, at: d.at, text: `${tag}Alıcı Sepotto'ya itiraz etti`, kind: 'warn' })
      if (d.decision?.outcome === 'SELLER') {
        rows.push({ id: `${p.id}-dd`, at: d.decision.at, text: `${tag}Sepotto itirazı satıcı lehine karara bağladı`, kind: 'ok' })
      }
    }
    p.notices.forEach((n, ni) => {
      rows.push({
        id: `${p.id}-n${ni}`,
        at: n.at,
        text: `${tag}${NOTICE_TO[n.to]} bildirim: ${notificationTitle(n.type)}`,
        sub: [
          n.emailedAt
            ? 'e-posta gitti'
            : n.emailPending
              ? 'e-posta sırada'
              : n.emailFailed
                ? 'e-posta gönderilemedi'
                : 'e-posta tercihi kapalı',
          n.read ? 'okundu' : 'okunmadı',
        ].join(' · '),
        kind: 'mail',
      })
    })
  })
  o.notes.forEach((n) =>
    rows.push({
      id: `note-${n.id}`,
      at: n.at,
      text: `${n.author} not ekledi`,
      sub: (
        <span className="mt-1 block rounded-md bg-warning-soft/70 px-2.5 py-1.5 text-[0.8125rem] whitespace-pre-line text-foreground">
          {n.text}
        </span>
      ),
      kind: 'note',
    }),
  )
  return rows.sort((a, b) => b.at.localeCompare(a.at))
}

const DOT: Record<Entry['kind'], string> = {
  ok: 'bg-accent text-primary',
  bad: 'bg-destructive-soft text-destructive-strong',
  warn: 'bg-warning-soft text-warning-strong',
  note: 'bg-warning-soft text-warning-strong',
  mail: 'bg-info-soft text-info-strong',
}

function History({ o }: { o: AdminOrderDetail }) {
  const [fresh, setFresh] = useState<string | null>(null)
  const rows = entriesOf(o)
  return (
    <Card title="Geçmiş ve notlar">
      {!o.conflict && <NoteComposer number={o.number} onAdded={(id) => setFresh(`note-${id}`)} />}
      <ol className="px-4 py-2">
        {rows.map((r, i) => (
          <li
            key={r.id}
            className={cn(
              'relative grid grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-3 rounded-md py-2',
              i < rows.length - 1 &&
                'before:absolute before:top-8 before:bottom-[-0.5rem] before:left-[0.72rem] before:w-px before:bg-border',
              fresh === r.id && 'admin-new',
            )}
          >
            <span className={cn('relative z-[1] grid size-6 place-items-center rounded-full ring-4 ring-card', DOT[r.kind])} aria-hidden>
              <span className="size-1.75 rounded-full bg-current" />
            </span>
            <div className="min-w-0 text-[0.84rem]">
              {r.text}
              {r.sub && <span className="block text-xs text-muted-foreground">{r.sub}</span>}
            </div>
            <time
              dateTime={r.at}
              title={formatDateTime(r.at)}
              className="pt-px text-xs whitespace-nowrap text-muted-foreground tabular-nums"
            >
              {shortDayTime(r.at)}
            </time>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function NoteComposer({ number, onAdded }: { number: string; onAdded: (id: string) => void }) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const add = useAddOrderNote(number)
  const uid = useId()
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) {
      setError('Notu yazın')
      return
    }
    setError(null)
    add.mutate(t, {
      onSuccess: (note) => {
        setText('')
        onAdded(note.id)
        toast.success('Not eklendi')
      },
      onError: (err) => setError(err.message),
    })
  }
  return (
    <form onSubmit={submit} noValidate className="flex items-start gap-2.5 border-b px-4 py-3">
      <label htmlFor={`${uid}-note`} className="sr-only">
        Not
      </label>
      <div className="min-w-0 flex-1">
        <Textarea
          id={`${uid}-note`}
          rows={1}
          value={text}
          maxLength={1000}
          placeholder="Not yazın…"
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!!error}
          className="max-h-40 min-h-9 resize-y py-1.5"
        />
        {error && (
          <p role="alert" className="mt-1 text-sm font-medium text-destructive-strong">
            {error}
          </p>
        )}
      </div>
      <Button type="submit" variant="outline" size="sm" className="h-9" disabled={add.isPending}>
        {add.isPending ? 'Ekleniyor…' : 'Not ekle'}
      </Button>
    </form>
  )
}

// ───────────────────────── Sağ sütun ─────────────────────────

const monthYear = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric' })
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase('tr'))
    .join('')

function PersonHead({ name, sub, to, site }: { name: string; sub: React.ReactNode; to: string; site?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-primary">
        {initials(name)}
      </span>
      <div className="min-w-0">
        {site ? (
          <SiteLink to={site} title="Satıcı sayfasını sitede aç" className="font-semibold">
            {name}
          </SiteLink>
        ) : (
          <Link to={to} className="font-semibold hover:text-primary hover:underline">
            {name}
          </Link>
        )}
        <p className="truncate text-xs text-muted-foreground">{sub}</p>
      </div>
    </div>
  )
}

function Kv({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="mt-2.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[0.8125rem]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-right break-words tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function BuyerCard({ o }: { o: AdminOrderDetail }) {
  const rows: [string, React.ReactNode][] = [
    ['Telefon', phoneText(o.shippingAddress.phone)],
    ['Sipariş', `${o.buyer.orders} · ${o.buyer.returns} iade`],
    ['Üyelik', monthYear.format(new Date(o.buyer.memberSince))],
  ]
  if (o.buyer.status !== 'ACTIVE')
    rows.push(['Durum', <span className="font-semibold text-destructive-strong">{USER_STATUS_LABELS[o.buyer.status]}</span>])
  return (
    <Card title="Alıcı" icon={UserIcon}>
      <div className="px-4 py-3">
        <PersonHead
          name={o.buyer.fullName}
          sub={<span className="break-all">{o.buyer.email}</span>}
          to={`/yonetim/kullanicilar/${o.buyer.id}`}
        />
        <Kv rows={rows} />
        <p className="mt-2.5 flex gap-4 text-[0.8125rem] font-medium">
          <Link to={`/yonetim/siparisler?kullanici=${o.buyer.id}`} className="text-primary hover:underline">
            Siparişleri
          </Link>
          <Link to={`/yonetim/kullanicilar/${o.buyer.id}`} className="text-primary hover:underline">
            Kullanıcı sayfası
          </Link>
        </p>
      </div>
    </Card>
  )
}

const pct = (r: number | null) => (r === null ? '—' : `%${Math.round(r * 100)}`)

function SellerCard({ s }: { s: AdminPackageView['seller'] }) {
  const c = s.card
  return (
    <Card title="Satıcı" icon={StoreIcon} aside="son 90 gün">
      <div className="px-4 pt-3 pb-2.5">
        <PersonHead
          name={s.fullName}
          to={`/yonetim/kullanicilar/${s.id}`}
          site={s.handle ? `/satici/${s.handle}` : undefined}
          sub={
            <>
              {s.status === 'ACTIVE' ? 'Aktif' : USER_STATUS_LABELS[s.status]} · {c.sales} satış
            </>
          }
        />
      </div>
      <dl className="grid grid-cols-3 border-t text-[0.8125rem]">
        <Score k="Zamanında" v={pct(c.onTimeRate)} bad={c.onTimeRate !== null && c.onTimeRate < 0.9} />
        <Score k="İptal" v={String(c.cancels)} />
        <Score k="İade" v={pct(c.returnRate)} bad={c.returnRate !== null && c.returnRate > 0.2} />
      </dl>
      <div className="border-t px-4 pb-2.5">
        <Kv
          rows={[
            ['E-posta', <span className="break-all">{s.email}</span>],
            ['Telefon', s.phone ? phoneText(s.phone) : '—'],
          ]}
        />
        <p className="mt-2 flex gap-4 text-[0.8125rem] font-medium">
          <Link to={`/yonetim/siparisler?kullanici=${s.id}`} className="text-primary hover:underline">
            Siparişleri
          </Link>
          <Link to={`/yonetim/kullanicilar/${s.id}`} className="text-primary hover:underline">
            Kullanıcı sayfası
          </Link>
        </p>
      </div>
    </Card>
  )
}

function Score({ k, v, bad }: { k: string; v: string; bad?: boolean }) {
  return (
    <div className="border-l px-3 py-2 first:border-l-0">
      <dt className="text-[0.6875rem] text-muted-foreground">{k}</dt>
      <dd className={cn('text-[0.95rem] font-bold tabular-nums', bad && 'text-destructive-strong')}>{v}</dd>
    </div>
  )
}

function PaymentCard({ o }: { o: AdminOrderDetail }) {
  const refunded = o.packages.filter((p) => refundOf(p)).reduce((n, p) => n + p.paidTotal, 0)
  const pay = o.payment
  const rows: [string, React.ReactNode][] = [
    ['Kart', `${[pay.cardBrand, pay.cardBank].filter(Boolean).join(' · ')} •••• ${pay.cardLast4}`],
    ['Taksit', pay.installments > 1 ? `${pay.installments} taksit` : 'Tek çekim'],
    ['Ürünler', tl(pay.itemsTotal)],
    ['Kargo', pay.shippingTotal > 0 ? tl(pay.shippingTotal) : 'Ücretsiz'],
  ]
  if (pay.installmentTotal > pay.total) rows.push(['Vade farkı', tl(pay.installmentTotal - pay.total)])
  rows.push(['Ödenen', <b className="font-semibold">{tl(pay.installmentTotal)}</b>])
  if (refunded > 0) rows.push(['İade edilen', <b className="font-semibold text-success-strong">{tl(refunded)}</b>])
  rows.push(['Sözleşme', `${o.legalVersion} sürümü`])
  return (
    <Card title="Ödeme" icon={CreditCardIcon}>
      <div className="px-4 pb-3">
        <Kv rows={rows} />
      </div>
    </Card>
  )
}

function Address({ a }: { a: AddressSnapshot }) {
  return (
    <address className="px-4 py-3 text-[0.8125rem] leading-relaxed not-italic">
      <span className="font-semibold">{a.fullName}</span>
      <span className="text-muted-foreground"> · {a.title}</span>
      <br />
      {a.neighborhood} {a.line}
      <br />
      {a.district} / {a.city}
    </address>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Yükleniyor">
      <div className="h-14 w-80 animate-pulse rounded-lg bg-muted" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <div className="h-72 animate-pulse admin-box" />
          <div className="h-48 animate-pulse admin-box" />
        </div>
        <div className="space-y-4">
          <div className="h-40 animate-pulse admin-box" />
          <div className="h-32 animate-pulse admin-box" />
        </div>
      </div>
    </div>
  )
}
