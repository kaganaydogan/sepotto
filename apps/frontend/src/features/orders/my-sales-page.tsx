import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { MY_SALE_TABS, type MySaleTab, type SaleListItem } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { useMySales, usePackageAction } from './queries'
import { PackageDialog, type DialogTarget, type PackageDialogKind } from './package-dialog'
import { ItemList, Progress, ReturnReason, StateHeading } from './package-parts'
import { autoCancelIso, pkgTotal, sellerState } from './package-state'
import { Crumb, EmptyState, ListSearch, LoadError, PageHead, Pager, TabList } from '@/components/list-page'
import { BTN_DARK, BTN_LINE, LINK_BTN } from '@/components/list-page-styles'
import { calDay, calDayWeekday, dayTime, daysFromToday, tl } from './format'
import { phoneText } from '@/features/account/format'
import { sellerHref } from '@/features/seller/queries'
import { StarIcon } from '@/features/reviews/stars'
import { formatRating, ratingLabel } from '@/features/reviews/rating-format'

/*
 * Satışlarım (karar #86). Paket başına kutu: gri şeritte sipariş no, zaman ve kargoya son gün (bugünse sarı, geçtiyse
 * kırmızı); altında durum, ürünler, alıcının adı ve teslimat adresi (telefon yok), sağda düğmeler. Sıra sunucuda: iade istekleri,
 * sonra kargoya son günü en yakın bekleyenler, sonra en yeniler. Seçimler adreste: ?sekme=kargo&q=berjer&sayfa=2.
 */

const TAB_LABELS: Record<MySaleTab, string> = {
  bekleyen: 'İşlem bekleyen',
  kargo: 'Kargoda',
  teslim: 'Teslim edilen',
  iptal: 'İptal ve iade',
  tumu: 'Tümü',
}

export function MySalesPage() {
  const [params, setParams] = useSearchParams()
  const tab = MY_SALE_TABS.find((t) => t === params.get('sekme')) ?? 'bekleyen'
  const q = (params.get('q') ?? '').slice(0, 100)
  const page = Math.max(1, Number(params.get('sayfa')) || 1)
  const list = useMySales({ tab, q: q.trim(), page })
  const action = usePackageAction()
  const [dialog, setDialog] = useState<{ target: DialogTarget | null; open: boolean }>({ target: null, open: false })
  const open = (kind: PackageDialogKind, pkg: SaleListItem) => setDialog({ target: { kind, pkg, key: Date.now() }, open: true })
  const prepare = (s: SaleListItem) =>
    action.mutate(
      { kind: 'prepare', id: s.id },
      { onSuccess: () => toast.success('Hazırlanıyor olarak işaretlendi'), onError: (e) => toast.error(e.message) },
    )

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
  const c = data?.counts
  const sub =
    c &&
    c.tumu > 0 &&
    (c.bekleyen > 0 ? (
      <>
        <b className="font-semibold text-foreground">{c.bekleyen} sipariş işlem bekliyor</b>
        {data.dueToday > 0 && (
          <>
            , <b className="font-semibold text-warning-strong">{data.dueToday} tanesi bugün kargoya verilmeli</b>
          </>
        )}
        {data.overdue > 0 && (
          <>
            , <b className="font-semibold text-destructive-strong">{data.overdue} tanesinin süresi geçti</b>
          </>
        )}
      </>
    ) : (
      'Bekleyen işiniz yok.'
    ))
  // Karar #87: satıcının puanı ve yanıt bekleyen değerlendirmeler (satıcı sayfasının bölümüne götürür)
  const rv = data?.reviews
  const reviewsHref = rv ? `${sellerHref(rv.handle)}#degerlendirmeler` : ''
  const reviewLine = rv?.rating && (
    <>
      {' · '}
      <Link to={reviewsHref} className="inline-flex items-center gap-1 align-baseline hover:underline">
        <StarIcon className="size-3.5 self-center text-rating" />
        <b className="font-semibold text-foreground tabular-nums">{formatRating(rv.rating.average)}</b>
        <span className="tabular-nums">({rv.rating.count})</span>
        <span className="sr-only">, {ratingLabel(rv.rating.average)}</span>
      </Link>
      {rv.awaitingReply > 0 && (
        <>
          {' · '}
          <Link to={reviewsHref} className="font-semibold text-primary hover:underline">
            {rv.awaitingReply} değerlendirme yanıt bekliyor
          </Link>
        </>
      )}
    </>
  )
  const dot = data && (data.overdue > 0 ? 'err' : data.dueToday > 0 ? 'warn' : undefined)

  return (
    <>
      <PageHead
        band
        crumbs={<Crumb>Satışlarım</Crumb>}
        title="Satışlarım"
        sub={
          sub ? (
            <>
              {sub}
              {reviewLine}
            </>
          ) : undefined
        }
        tools={
          // Yüklenirken de görünür (sonradan eklenip başlığı itmesin); yalnız hiç satış yoksa gizli
          !(c && c.tumu === 0) && (
            <ListSearch
              value={q}
              label="Satışlarda ara"
              placeholder="Ürün, alıcı ya da sipariş no"
              onChange={(v) => set('q', v.trim() ? v : null)}
            />
          )
        }
      />
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
        {list.isPending ? (
          // İskelet gerçek düzenle aynı ızgarada: veri gelince sayfa kaymaz
          <div aria-hidden className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <div className="hidden lg:block" />
            <div className="grid gap-4">
              {[0, 1].map((i) => (
                <div key={i} className="h-72 animate-pulse rounded-[0.625rem] border bg-card" />
              ))}
            </div>
          </div>
        ) : list.isError ? (
          <LoadError what="Satışlarınız" onRetry={() => void list.refetch()} busy={list.isFetching} />
        ) : c!.tumu === 0 ? (
          <EmptyState title="Henüz satışınız yok" action="İlan ver" to="/ilan-ver" />
        ) : (
          <div className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <TabList
              tabs={MY_SALE_TABS.map((t) => ({ slug: t, label: TAB_LABELS[t], count: c![t], dot: t === 'bekleyen' ? dot : undefined }))}
              value={tab}
              onChange={(t) => set('sekme', t === 'bekleyen' ? null : t)}
            />
            <section aria-label="Satışlar" aria-busy={list.isFetching || undefined} className="grid min-w-0 content-start gap-4">
              {data!.items.length === 0 ? (
                <p className="py-6 text-muted-foreground">{q ? `“${q}” ile eşleşen satış yok.` : 'Bu süzgeçte satış yok.'}</p>
              ) : (
                data!.items.map((s) => <SaleBox key={s.id} s={s} busy={action.isPending} onPrepare={prepare} onAction={open} />)
              )}
              <Pager page={data!.page} total={data!.total} pageSize={data!.pageSize} onPage={(p) => set('sayfa', String(p))} />
            </section>
          </div>
        )}
        <PackageDialog target={dialog.target} open={dialog.open} onClose={() => setDialog((d) => ({ ...d, open: false }))} />
      </div>
    </>
  )
}

function Deadline({ s }: { s: SaleListItem }) {
  if (s.status !== 'PLACED' && s.status !== 'PREPARING') return null
  const k = daysFromToday(s.shipBy)
  if (k < 0)
    return (
      <span className="ml-auto font-medium text-destructive-strong max-sm:ml-0 max-sm:w-full">
        <b className="font-semibold">Kargoya son gün geçti</b> ({calDay(s.shipBy)}) · {calDay(autoCancelIso(s.shipBy))} bitince
        kendiliğinden iptal edilir
      </span>
    )
  if (k === 0)
    return (
      <span className="ml-auto font-medium text-warning-strong max-sm:ml-0 max-sm:w-full">
        <b className="font-semibold">Bugün kargoya verin</b> · son gün {calDay(s.shipBy)}
      </span>
    )
  return (
    <span className="ml-auto max-sm:ml-0 max-sm:w-full">
      Kargoya son gün <b className="font-semibold text-foreground">{calDayWeekday(s.shipBy)}</b>
    </span>
  )
}

export function SaleBox({
  s,
  busy,
  onPrepare,
  onAction,
}: {
  s: SaleListItem
  busy: boolean
  onPrepare: (s: SaleListItem) => void
  onAction: (k: PackageDialogKind, s: SaleListItem) => void
}) {
  const waiting = s.status === 'PLACED' || s.status === 'PREPARING'
  return (
    <article className="overflow-hidden rounded-[0.625rem] border bg-card">
      <div className="flex flex-wrap items-center gap-x-6.5 gap-y-2 border-b bg-muted/60 px-5 py-3.25 text-[0.84rem] text-muted-foreground max-sm:px-3.5 max-sm:py-3">
        <b className="font-semibold text-foreground tabular-nums">{s.orderNumber}</b>
        <span>{dayTime(s.createdAt)}</span>
        <Deadline s={s} />
      </div>
      <div className="grid grid-cols-1 gap-x-7 gap-y-4.5 px-5 pt-4.5 pb-5 max-md:px-3.5 max-md:pt-4 md:grid-cols-[minmax(0,1fr)_12.5rem] xl:grid-cols-[minmax(0,1fr)_14rem_12.5rem]">
        <div className="min-w-0">
          <StateHeading state={sellerState(s)} />
          <ReturnReason p={s} />
          <Progress status={s.status} />
          <ItemList items={s.items} />
          <p className="mt-3.5 flex flex-wrap gap-x-4.5 gap-y-1 text-[0.875rem] text-foreground/85">
            <span>
              Kargo{' '}
              {s.shippingFee ? (
                <>
                  <b className="font-semibold text-foreground tabular-nums">{tl(s.shippingFee)}</b> (alıcı ödedi)
                </>
              ) : (
                <>
                  ücretsiz <span className="text-muted-foreground">(siz ödüyorsunuz)</span>
                </>
              )}
            </span>
            <span>
              Tutar <b className="font-semibold text-foreground tabular-nums">{tl(pkgTotal(s))}</b>
            </span>
          </p>
        </div>
        <div className="min-w-0 text-[0.875rem] leading-relaxed break-words text-foreground/85 md:col-span-2 md:row-start-2 xl:col-span-1 xl:row-start-auto">
          <h4 className="mb-1 text-[0.8125rem] font-medium text-muted-foreground">Teslimat adresi</h4>
          <b className="font-semibold text-foreground">{s.buyer.fullName}</b>
          <br />
          {s.buyer.neighborhood} {s.buyer.line}
          <br />
          {s.buyer.district} / {s.buyer.city}
          {s.buyer.phone && (
            <>
              <br />
              <a href={`tel:${s.buyer.phone}`} className="tabular-nums hover:underline">
                {phoneText(s.buyer.phone)}
              </a>
            </>
          )}
        </div>
        <div className="flex flex-col items-stretch gap-2.25 max-md:flex-row max-md:flex-wrap max-md:items-center md:col-start-2 md:row-start-1 xl:col-start-3 [&>button:not(.link)]:max-md:flex-[1_1_9rem]">
          {s.status === 'PLACED' && (
            <button type="button" disabled={busy} className={BTN_DARK} onClick={() => onPrepare(s)}>
              Hazırlamaya başla
            </button>
          )}
          {waiting && (
            <button type="button" className={s.status === 'PLACED' ? BTN_LINE : BTN_DARK} onClick={() => onAction('ship', s)}>
              Kargoya verdim
            </button>
          )}
          {waiting && (
            <button
              type="button"
              className={cn(LINK_BTN, 'link mt-1 text-destructive-strong max-md:mx-1.5 max-md:mt-0')}
              onClick={() => onAction('seller-cancel', s)}
            >
              Siparişi iptal et
            </button>
          )}
          {s.status === 'SHIPPED' && (
            <button type="button" className={BTN_LINE} onClick={() => onAction('ship', s)}>
              Takip no düzelt
            </button>
          )}
          {s.status === 'RETURN_REQUESTED' && (
            <>
              <button type="button" className={BTN_DARK} onClick={() => onAction('approve-return', s)}>
                İadeyi onayla
              </button>
              <button type="button" className={BTN_LINE} onClick={() => onAction('reject-return', s)}>
                Reddet
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  )
}
