import { Link, Navigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { CopyIcon, ImageIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, formatPhone, formatPrice, type CalendarDay, type OrderDetail } from '@sepotto/shared'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { LoadError } from '@/features/admin/page-parts'
import { useMe } from '@/features/auth/use-me'
import { formatDayRange } from '@/features/listing-detail/detail-format'
import { addressLine } from './address-format'
import { CheckoutHeader } from './checkout-parts'
import { useOrder, useRefreshAfterOrder } from './queries'
import photo800 from './img/siparis-posetler-800.webp'
import photo1400 from './img/siparis-posetler-1400.webp'
import './checkout.css'

const tl = (n: number) => formatPrice(n, 'TRY')
const day = (iso: string): CalendarDay => {
  const [year, month, d] = iso.split('-').map(Number)
  return { year, month, day: d }
}

/**
 * Sipariş alındı (`/siparis/:no`, karar #84). Sağ yarı tam boy fotoğraf (sol kenarı gri zemine erir),
 * "Siparişin alındı" kutusu fotoğrafın üstüne taşar: iki ayrı sayfa gibi değil tek sahne. Altında dört adımlı durum
 *  ve sipariş fişi. Sipariş yalnız alıcısına açılır (başkasına "bulunamadı").
 */
export function OrderPage() {
  useDocumentTitle('Siparişiniz alındı')
  const { no } = useParams()
  const { data: o, isPending, isError, error, refetch } = useOrder(no)
  useRefreshAfterOrder()
  return (
    <div className="flex min-h-svh flex-col">
      <CheckoutHeader back={{ to: '/', label: 'Ana sayfa' }} />
      {isPending ? (
        <div aria-busy="true" aria-label="Sipariş yükleniyor" className="mx-auto w-full max-w-7xl space-y-5 px-4 py-8 sm:px-6">
          <div className="h-56 animate-pulse rounded-xl bg-card lg:w-[55%]" />
          <div className="h-72 animate-pulse rounded-xl bg-card lg:w-[50%]" />
        </div>
      ) : isError || !o ? (
        <div className="mx-auto mt-10 w-full max-w-3xl px-4">
          <div className="rounded-xl border bg-card">
            <LoadError message={error?.message ?? 'Sipariş bulunamadı'} onRetry={() => void refetch()} />
          </div>
        </div>
      ) : o.packages.some((p) => p.status !== 'PLACED') ? (
        // Sipariş ilerlemiş (ya da iptal / iade): "Sipariş alındı" ekranı yeni siparişi anlatır; güncel durum ayrıntı sayfasında
        // (eski e-posta bağlantısıyla açılan siparişte sabit "kargoya verir" yazmasın)
        <Navigate to={`/siparislerim/${o.number}`} replace />
      ) : (
        <Order o={o} />
      )}
    </div>
  )
}

function Order({ o }: { o: OrderDetail }) {
  const { data: me } = useMe()
  const created = new Date(o.createdAt)
  const from = o.packages.map((p) => p.deliveryFrom).sort()[0]
  const to = o.packages
    .map((p) => p.deliveryTo)
    .sort()
    .at(-1)
  const steps = [
    {
      label: 'Sipariş alındı',
      sub: created.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }),
    },
    { label: 'Hazırlanıyor', sub: '' },
    { label: 'Kargoda', sub: '' },
    { label: 'Teslim edildi', sub: from && to ? formatDayRange(day(from), day(to)) : '' },
  ]
  const itemCount = o.packages.reduce((a, p) => a + p.items.reduce((b, i) => b + i.quantity, 0), 0)

  return (
    <div className="flex flex-1 flex-col [container-type:inline-size] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,46%)]">
      <div className="contents lg:block lg:min-w-0 lg:pt-9 lg:pr-10 lg:pb-16 lg:pl-[max(1.5rem,calc((100cqw-var(--container-7xl))/2+1.5rem))]">
        <header className="pay-rise relative z-10 order-1 mx-3 -mt-22 rounded-xl border bg-card px-6 pt-7 pb-0 shadow-[0_24px_48px_-32px_rgb(16_40_38/0.45)] sm:mx-6 lg:mx-0 lg:mt-0 lg:-mr-37 lg:px-8.5 lg:pt-8">
          <span className="grid size-11 place-items-center rounded-full bg-success text-background">
            <svg
              className="order-check size-5.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <h1 tabIndex={-1} className="mt-4 text-[2rem] leading-none font-bold tracking-[-0.045em] outline-none sm:text-[2.6rem]">
            Siparişiniz alındı
          </h1>
          <p className="mt-2.5 text-[1rem] text-foreground/75">
            Teşekkürler{me?.firstName ? ` ${me.firstName}` : ''}. Satıcılar siparişinizi 3 iş günü içinde kargoya verir.
          </p>
          <p className="mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.875rem] text-muted-foreground">
            Sipariş no <b className="font-semibold tracking-[0.02em] text-foreground tabular-nums">{o.number}</b>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(o.number).then(
                  () => toast.success('Sipariş numarası kopyalandı'),
                  () => toast.error('Kopyalanamadı'),
                )
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[0.78rem] font-semibold text-foreground/80 hover:border-foreground"
            >
              <CopyIcon className="size-3" aria-hidden />
              Kopyala
            </button>
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5 max-sm:flex-col">
            <Link
              to={`/siparislerim/${o.number}`}
              className="flex h-12 items-center justify-center rounded-full bg-foreground px-6 text-[0.9375rem] font-semibold text-background hover:bg-primary"
            >
              Siparişlerime git
            </Link>
            <Link
              to="/"
              className="flex h-12 items-center justify-center rounded-full border bg-background px-5.5 text-[0.9375rem] font-semibold hover:border-foreground"
            >
              Alışverişe devam et
            </Link>
          </div>
          <ol aria-label="Sipariş durumu" className="-mx-6 mt-7 grid grid-cols-4 border-t px-2 pt-5.5 pb-6 lg:-mx-8.5">
            {steps.map((s, i) => (
              <li
                key={s.label}
                aria-current={i === 0 ? 'step' : undefined}
                className="relative flex flex-col items-center gap-0.5 text-center text-[0.8125rem] leading-snug"
              >
                {i > 0 && <span aria-hidden className="absolute top-[0.4rem] right-1/2 left-[-50%] h-[3px] rounded-full bg-border" />}
                <span
                  aria-hidden
                  className={cn(
                    'relative z-10 mb-2 size-[0.95rem] rounded-full border-3 bg-background',
                    i === 0
                      ? 'border-success shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-success)_16%,transparent)]'
                      : 'border-border',
                  )}
                />
                <b className={cn('font-semibold', i === 0 ? 'text-foreground' : 'text-foreground/70')}>{s.label}</b>
                <small className="text-[0.78rem] text-muted-foreground max-sm:hidden">{s.sub || ' '}</small>
              </li>
            ))}
          </ol>
        </header>

        <section
          aria-labelledby="order-sum-h"
          className="pay-rise relative order-3 mx-3 mt-5 rounded-xl border bg-card sm:mx-6 lg:mx-0"
          style={{ '--d': '0.15s' } as React.CSSProperties}
        >
          <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
            <h2 id="order-sum-h" className="text-[1.03rem] font-semibold tracking-[-0.01em]">
              Sipariş özeti
            </h2>
            <span className="text-[0.84rem] text-muted-foreground">
              {itemCount} ürün · {o.packages.length} paket
            </span>
          </div>
          {o.packages.map((p) => (
            <div key={p.seller.handle} className="border-b">
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-4 pb-1 text-[0.8125rem] text-muted-foreground">
                <b className="text-[0.9375rem] font-semibold text-foreground">{p.seller.displayName}</b>
                <span>Tahmini teslim {formatDayRange(day(p.deliveryFrom), day(p.deliveryTo))}</span>
              </p>
              <ul className="px-5 pb-2">
                {p.items.map((i) => (
                  <li
                    key={i.listingNo}
                    className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-4 border-t py-3 first:border-t-0 max-sm:grid-cols-[3.5rem_minmax(0,1fr)]"
                  >
                    <span className="aspect-square overflow-hidden rounded-lg border bg-muted">
                      {i.coverThumbUrl ? (
                        <img
                          src={i.coverThumbUrl}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover"
                          onError={(e) => (e.currentTarget.style.display = 'none')}
                        />
                      ) : (
                        <span className="grid size-full place-items-center text-muted-foreground">
                          <ImageIcon className="size-4" aria-hidden />
                        </span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium leading-snug [overflow-wrap:anywhere]">{i.title}</span>
                      <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
                        {[i.condition && ITEM_CONDITION_LABELS[i.condition], `${i.quantity} adet`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <b className="text-right font-semibold whitespace-nowrap tabular-nums max-sm:col-start-2 max-sm:text-left">
                      {tl(i.unitPrice * i.quantity)}
                    </b>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <dl className="grid gap-1.5 px-5 py-4 text-[0.9375rem] text-foreground/80">
            <div className="flex justify-between">
              <dt>Ürünler</dt>
              <dd className="tabular-nums">{tl(o.itemsTotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Kargo</dt>
              <dd className={cn('tabular-nums', !o.shippingTotal && 'text-success-strong')}>
                {o.shippingTotal ? tl(o.shippingTotal) : 'Ücretsiz'}
              </dd>
            </div>
            <div className="mt-2 flex items-baseline justify-between border-t pt-3 text-foreground">
              <dt className="font-semibold">Toplam</dt>
              <dd className="text-[1.6rem] leading-tight font-bold tracking-[-0.035em] tabular-nums">{tl(o.installmentTotal)}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-x-8 gap-y-2 rounded-b-xl border-t bg-muted/35 px-5 py-3.5 text-[0.84rem] text-muted-foreground">
            <span>
              Teslimat: <b className="font-semibold text-foreground/85">{o.shippingAddress.fullName}</b>, {addressLine(o.shippingAddress)},{' '}
              <span className="whitespace-nowrap">{formatPhone(o.shippingAddress.phone)}</span>
            </span>
            <span>
              Ödeme:{' '}
              <b className="font-semibold text-foreground/85">
                {o.card.bank ? `${o.card.bank} · ` : 'Test kartı '}•••• {o.card.last4}
              </b>
              , {o.installments === 1 ? 'tek çekim' : `${o.installments} taksit`}
            </span>
            {o.invoice && (
              <span>
                Fatura: <b className="font-semibold text-foreground/85">{o.invoice.companyName}</b>, VKN {o.invoice.taxNumber}
              </span>
            )}
          </div>
        </section>
      </div>
      <div className="order-photo order-0" aria-hidden>
        <img
          src={photo1400}
          srcSet={`${photo800} 800w, ${photo1400} 1400w`}
          sizes="(min-width: 1024px) 46vw, 100vw"
          alt=""
          decoding="async"
        />
      </div>
    </div>
  )
}
