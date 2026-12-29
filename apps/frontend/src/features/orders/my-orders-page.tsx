import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  MY_ORDER_TABS,
  OPEN_PACKAGE_STATUSES,
  ORDER_MESSAGE_DAYS,
  ORDER_PERIODS,
  isShipLate,
  type BuyerPackageView,
  type MyOrderListItem,
  type MyOrderTab,
  type OrderPeriod,
  type PackageItemView,
} from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { useMyOrders } from './queries'
import { PackageDialog } from './package-dialog'
import { usePackageDialog, type PackageActionHandler } from './use-package-dialog'
import { ACTIONS, History, IssueStatements, ItemList, Progress, ReturnSection, SECTION, StateHeading, TrackingLink } from './package-parts'
import { ItemReview } from '@/features/reviews/review-dialog'
import { PendingReviewsStrip } from '@/features/reviews/pending-reviews'
import { buyerState, canDispute, canRequestReturn, isUnderReview, keptItems, shownReturns } from './package-state'
import { Crumb, EmptyState, ListSearch, LoadError, PageHead, Pager, TabList } from '@/components/list-page'
import { BTN_CTA, BTN_LINE, BTN_RED, FIELD, LINK_BTN } from '@/components/list-page-styles'
import { dayMonthYear, tl } from './format'

/*
 * Siparişlerim (karar #86). Sipariş başına kutu: gri şeritte tarih,
 * toplam, teslimat, sipariş no ve "Ayrıntılar"; altında satıcı başına paket (durum, not, ilerleme, ürünler, sağda düğmeler).
 * Seçimler adreste: ?sekme=devam&donem=6ay&q=kulaklık&sayfa=2.
 */

const TAB_LABELS: Record<MyOrderTab, string> = { tumu: 'Tümü', devam: 'Devam eden', teslim: 'Teslim edilen', iptal: 'İptal ve iade' }
const PERIOD_LABELS: Record<OrderPeriod, string> = { '3ay': 'Son 3 ay', '6ay': 'Son 6 ay', yil: 'Bu yıl', tumu: 'Tümü' }

/** Seçili dönemde ve sekmede sipariş yoksa */
const EMPTY_TITLES: Record<MyOrderTab, string> = {
  tumu: 'Bu dönemde siparişiniz yok',
  devam: 'Devam eden siparişiniz yok',
  teslim: 'Bu dönemde teslim edilen siparişiniz yok',
  iptal: 'Bu dönemde iptal ya da iadeniz yok',
}

export function MyOrdersPage() {
  const [params, setParams] = useSearchParams()
  const tab = MY_ORDER_TABS.find((t) => t === params.get('sekme')) ?? 'tumu'
  const period = ORDER_PERIODS.find((p) => p === params.get('donem')) ?? '3ay'
  const q = (params.get('q') ?? '').slice(0, 100)
  const page = Math.max(1, Number(params.get('sayfa')) || 1)
  const list = useMyOrders({ tab, period, q: q.trim(), page })
  const dialog = usePackageDialog()

  const set = (key: string, value: string | null) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        if (value) next.set(key, value)
        else next.delete(key)
        if (key !== 'sayfa') next.delete('sayfa')
        return next
      },
      { replace: key === 'q', preventScrollReset: key === 'q' },
    )

  const data = list.data
  const nothingAtAll = data && !data.hasOrders
  const sub =
    data && data.counts.tumu > 0 ? (
      <>
        {data.counts.tumu} sipariş
        {data.counts.devam > 0 && (
          <>
            , <b className="font-semibold text-foreground">{data.counts.devam} tanesi yolda ya da hazırlanıyor</b>
          </>
        )}
      </>
    ) : undefined

  return (
    <>
      <PageHead
        band
        crumbs={<Crumb>Siparişlerim</Crumb>}
        title="Siparişlerim"
        sub={sub}
        tools={
          !nothingAtAll && (
            <>
              <ListSearch
                value={q}
                label="Siparişlerde ara"
                placeholder="Ürün adı ya da sipariş no"
                onChange={(v) => set('q', v.trim() ? v : null)}
              />
              <label className={cn(FIELD, 'shrink-0 pr-1.5 pl-3')}>
                <span className="sr-only">Zaman</span>
                <select
                  value={period}
                  onChange={(e) => set('donem', e.target.value === '3ay' ? null : e.target.value)}
                  className="h-full cursor-pointer bg-transparent text-[0.94rem] font-semibold outline-none"
                >
                  {ORDER_PERIODS.map((p) => (
                    <option key={p} value={p}>
                      {PERIOD_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )
        }
      />
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
        {list.isPending ? (
          <ListSkeleton />
        ) : list.isError ? (
          <LoadError what="Siparişleriniz" onRetry={() => void list.refetch()} busy={list.isFetching} />
        ) : nothingAtAll ? (
          <EmptyState title="Henüz siparişiniz yok" action="Alışverişe başla" to="/ilanlar" />
        ) : (
          <div className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <TabList
              tabs={MY_ORDER_TABS.map((t) => ({ slug: t, label: TAB_LABELS[t], count: data!.counts[t] }))}
              value={tab}
              onChange={(t) => set('sekme', t === 'tumu' ? null : t)}
            />
            <section aria-label="Siparişler" aria-busy={list.isFetching || undefined} className="grid min-w-0 content-start gap-4">
              {/* Karar #87: aramada ve sonraki sayfalarda gösterilmez (listeyi iter) */}
              {!q && data!.page === 1 && <PendingReviewsStrip />}
              {data!.items.length === 0 ? (
                <EmptyState
                  title={q ? `“${q}” ile eşleşen sipariş yok` : EMPTY_TITLES[tab]}
                  action={q ? 'Aramayı temizle' : 'Bütün siparişleri göster'}
                  to={q ? '/siparislerim' : '/siparislerim?donem=tumu'}
                />
              ) : (
                data!.items.map((o) => <OrderBox key={o.number} order={o} onAction={dialog.show} />)
              )}
              <Pager page={data!.page} total={data!.total} pageSize={data!.pageSize} onPage={(p) => set('sayfa', String(p))} />
            </section>
          </div>
        )}

        <PackageDialog target={dialog.target} open={dialog.open} onClose={dialog.close} />
      </div>
    </>
  )
}

function OrderBox({ order: o, onAction }: { order: MyOrderListItem; onAction: PackageActionHandler<BuyerPackageView> }) {
  return (
    <article className="overflow-hidden rounded-[0.625rem] border bg-card">
      <div className="flex flex-wrap items-center gap-x-8.5 gap-y-2.5 border-b bg-muted/60 px-5 py-3.5 text-[0.84rem] text-muted-foreground max-sm:gap-x-5 max-sm:px-3.5 max-sm:py-3">
        <div>
          Sipariş tarihi<b className="mt-0.5 block text-[0.906rem] font-semibold text-foreground">{dayMonthYear(o.createdAt)}</b>
        </div>
        <div>
          Toplam<b className="mt-0.5 block text-[0.906rem] font-semibold text-foreground tabular-nums">{tl(o.total)}</b>
        </div>
        <div className="max-sm:hidden">
          Teslimat
          <b className="mt-0.5 block text-[0.906rem] font-semibold break-words text-foreground">
            {o.shipTo.firstName} · {o.shipTo.district}
          </b>
        </div>
        <div className="ml-auto text-right max-sm:ml-0 max-sm:flex max-sm:w-full max-sm:items-center max-sm:justify-between max-sm:text-left">
          <span className="tabular-nums">{o.number}</span>
          <br className="max-sm:hidden" />{' '}
          <Link
            to={`/siparislerim/${o.number}`}
            className="text-sm font-semibold text-foreground/80 underline decoration-foreground/30 underline-offset-[3px] hover:text-primary hover:decoration-current"
          >
            Ayrıntılar<span className="sr-only">: sipariş {o.number}</span>
          </Link>
        </div>
      </div>
      {o.packages.map((p) => (
        <BuyerPackage key={p.id} p={p} onAction={onAction} />
      ))}
    </article>
  )
}

export function BuyerPackage({
  p,
  onAction,
  detail,
}: {
  p: BuyerPackageView
  onAction: PackageActionHandler<BuyerPackageView>
  /** Ayrıntı sayfasında geçmiş açık gelir */
  detail?: boolean
}) {
  // Sayfa açıkken "şimdi" sabit: her çizimde değişen saat düğmeleri oynatmasın
  const [now] = useState(() => new Date())
  const late = isShipLate(p.status, p.shipBy, now)
  const returns = shownReturns(p)
  const kept = keptItems(p)
  const seller = (
    <span className="text-[0.84rem] text-muted-foreground">
      Satıcı{' '}
      <Link to={`/satici/${p.seller.handle}`} className="font-semibold text-foreground/85 hover:underline">
        {p.seller.displayName}
      </Link>
    </span>
  )
  // Karar #87: teslim alınan ürün değerlendirilir (sonradan iade istense ya da edilse de)
  const reviewOf = p.deliveredAt ? (i: PackageItemView) => <ItemReview item={i} sellerName={p.seller.displayName} /> : undefined
  const history = <History p={p} side="buyer" folded={!detail} />
  const message = canMessageSeller(p, now) && (
    <Link to={`/mesajlar/ilan/${p.items[0].listingNo}`} className={BTN_LINE}>
      Satıcıya yaz
    </Link>
  )
  return (
    <>
      {returns.map((r, i) => {
        const last = kept.length === 0 && i === returns.length - 1
        return (
          <ReturnSection
            key={r.id}
            p={p}
            r={r}
            side="buyer"
            now={now}
            sub={seller}
            extra={r.closedAt || r.status === 'REJECTED' ? reviewOf : undefined}
            actions={
              <>
                {r.status === 'APPROVED' && (
                  <button type="button" className={BTN_CTA} onClick={() => onAction('ship-return', p, r)}>
                    Kargoya verdim
                  </button>
                )}
                {r.status === 'SHIPPED' && <TrackingLink carrier={r.carrier} />}
                {r.status === 'SHIPPED' && !isUnderReview(r) && (
                  <button type="button" className={BTN_LINE} onClick={() => onAction('ship-return', p, r)}>
                    Takip no düzelt
                  </button>
                )}
                {canDispute(p, r, now) && (
                  <button type="button" className={BTN_LINE} onClick={() => onAction('dispute', p, r)}>
                    Sepotto'ya itiraz et
                  </button>
                )}
                {last && message}
                {(r.status === 'REQUESTED' || r.status === 'APPROVED') && (
                  <button type="button" className={cn(LINK_BTN, 'link py-1')} onClick={() => onAction('withdraw-return', p, r)}>
                    İadeden vazgeç
                  </button>
                )}
              </>
            }
          >
            {last && history}
          </ReturnSection>
        )
      })}
      {kept.length > 0 && (
        <div className={SECTION}>
          <div className="min-w-0">
            <StateHeading state={buyerState(p, now)}>{seller}</StateHeading>
            {returns.length === 0 && <Progress status={p.status} />}
            <ItemList items={kept} extra={reviewOf} />
            <IssueStatements p={p} side="buyer" />
            {history}
          </div>
          <div className={ACTIONS}>
            {(p.status === 'SHIPPED' || p.status === 'NOT_DELIVERED') && (
              <>
                <button type="button" className={BTN_CTA} onClick={() => onAction('deliver', p)}>
                  {p.status === 'SHIPPED' ? 'Teslim aldım' : 'Paket geldi'}
                </button>
                <TrackingLink carrier={p.carrier} />
              </>
            )}
            {(p.status === 'PLACED' || p.status === 'PREPARING') && (
              <button type="button" className={late ? BTN_RED : BTN_LINE} onClick={() => onAction('buyer-cancel', p)}>
                Siparişi iptal et
              </button>
            )}
            {canRequestReturn(p, now) && (
              <button type="button" className={BTN_LINE} onClick={() => onAction('return', p)}>
                İade iste
              </button>
            )}
            {message}
            {p.status === 'SHIPPED' && (
              <button type="button" className={cn(LINK_BTN, 'link py-1')} onClick={() => onAction('missing', p)}>
                Paket ulaşmadı
              </button>
            )}
          </div>
        </div>
      )}
    </>
  )
}

/**
 * Siparişten "Satıcıya yaz" (karar #88): paket sürüyorsa ya da sipariş son `ORDER_MESSAGE_DAYS` günde verildiyse (ilan satıştan
 * kalkmış olsa da yazılabilir; kuralı sunucu da uygular). Konuşma paketteki ilk ürünün ilanına bağlanır.
 */
function canMessageSeller(p: BuyerPackageView, now: Date): boolean {
  if (p.items.length === 0) return false
  if ((OPEN_PACKAGE_STATUSES as readonly string[]).includes(p.status)) return true
  const placed = p.events[0]?.at
  return !!placed && now.getTime() - Date.parse(placed) < ORDER_MESSAGE_DAYS * 86_400_000
}

function ListSkeleton() {
  return (
    <div aria-hidden className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="hidden lg:block" />
      <div className="grid gap-4">
        {[0, 1].map((i) => (
          <div key={i} className="h-64 animate-pulse rounded-[0.625rem] border bg-card" />
        ))}
      </div>
    </div>
  )
}
