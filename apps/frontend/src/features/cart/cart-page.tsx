import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { ArrowRightIcon, ChevronUpIcon, ImageIcon } from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  formatPrice,
  shippingSchedule,
  type AvailableFavorite,
  type CartLine,
  type CartResponse,
  type FavoriteItem,
  type SearchListingItem,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { BrandLogo } from '@/components/brand-logo'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/document-title'
import { useMe } from '@/features/auth/use-me'
import { LoginForm } from '@/features/auth/login-form'
import { LoadError } from '@/features/admin/page-parts'
import { useFavoriteList } from '@/features/favorites/queries'
import { formatDayRange, formatShipDay } from '@/features/listing-detail/detail-format'
import { categorySearchHref, listingHref } from '@/features/search/search-params'
import { sellerHref } from '@/features/seller/queries'
import { useLatestListings } from '@/features/search/queries'
import { ListingTile, ListingTileSkeleton } from '@/features/search/listing-tile'
import { cartError, useCart, useRemoveFromCart, useRemoveUnavailable, useSetQuantity } from './queries'
import { QuantityStepper } from './quantity-stepper'
import { UndoRow } from './cart-drawer'
import { useAddToCartFlow } from './use-add-to-cart-flow'
import { useGuestCartItems } from './guest-cart-store'
import { CONSENT_DOCS, CheckoutConsent, NO_CONSENT, consentId, type ConsentState } from './checkout-consent'
import { useCartActions, withRemoved } from './use-cart-actions'
import { StepsBar } from '@/features/checkout/checkout-parts'
import { saveCheckoutConsent } from '@/features/checkout/checkout-consent-store'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import './cart.css'

/*
 * Sepetim (`/sepetim`, karar #83). Dolu
 * sepet ödeme ve sipariş sayfalarıyla aynı dilde: gri zemin, satıcı başına çerçeveli kutu,
 * satır = fotoğraf · bilgi · adet · tutar; sağda yapışık özet kutusu (üstünde adım çubuğu), telefonda altta toplam çubuğu.
 * Tutarlar sunucunun hesabıdır. Boş sepetli misafirde yanda giriş formu da durur (girişten sonra sepet burada açılır); boş sepet bir çizim,
 * tek başlık ve "Göz at" düğmesi, altında tek bölüm "Keşfet" (önce favoriler, sonra en yeni ilanlar; tek tıkla ekleme). Açıklayıcı/eğitici metin yok (bilinçli karar).
 */
const tl = (n: number) => formatPrice(n, 'TRY')

export function CartPage() {
  useDocumentTitle('Sepetim')
  const { data: me, isPending, isError, isFetching, refetch } = useMe()
  const guestItems = useGuestCartItems()
  if (isPending) return <PageSkeleton />
  // Oturum bilinmiyor (sunucu / ağ hatası): misafir ekranı gösterilmez
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  // Misafir: sepeti boşsa yandan giriş ekranı; ürün eklediyse sepetin kendisi (ödemeye geçerken giriş istenir)
  if (!me && !guestItems.length) return <GuestCart />
  return <MemberCart />
}

function Title({ count }: { count?: number }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-3 pb-5 sm:pb-6">
      <h1 className="text-[1.75rem] leading-none font-bold tracking-[-0.04em] sm:text-[2rem]">
        Sepetim
        {!!count && (
          <span className="ml-2.5 text-[0.9375rem] font-medium tracking-normal text-muted-foreground tabular-nums">{count} ürün</span>
        )}
      </h1>
    </div>
  )
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Sepet yükleniyor" className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="space-y-6">
        <div className="h-8 w-40 animate-pulse rounded bg-muted" />
        {[0, 1, 2].map((n) => (
          <div key={n} className="flex gap-5">
            <div className="size-28 animate-pulse rounded-md bg-muted" />
            <div className="flex-1 space-y-2 pt-1">
              <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-muted/70" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden h-64 animate-pulse rounded-md bg-muted/60 lg:block" />
    </div>
  )
}

/* ───────── Misafir: boş sepet, yanında (telefonda altında) giriş ───────── */
function GuestCart() {
  return (
    <>
      <Title />
      <div className="grid items-stretch gap-9 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-x-12">
        <div className="flex flex-col items-center justify-center rounded-2xl bg-muted/45 px-6 py-14 text-center">
          <EmptyMessage />
        </div>
        <section aria-labelledby="cart-login-h" className="rounded-xl border p-7 max-sm:p-5">
          <h2 id="cart-login-h" className="mb-5 text-xl font-semibold tracking-[-0.02em]">
            Giriş yap
          </h2>
          <LoginForm
            idPrefix="cart-"
            submitClassName="h-12 w-full rounded-full bg-foreground text-[0.97rem] font-semibold text-background hover:bg-primary"
          />
          <p className="mt-5 flex items-center gap-3 text-[0.8125rem] text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
            Hesabınız yok mu?
          </p>
          <Button asChild variant="outline" className="mt-4 h-12 w-full rounded-full text-[0.97rem] font-semibold">
            <Link to="/kayit">Kayıt ol</Link>
          </Button>
        </section>
      </div>
    </>
  )
}

/** Boş sepetin çizimi, başlığı ve tek düğmesi (üyede ve misafirde aynı) */
function EmptyMessage() {
  return (
    <>
      <BagArt />
      <p className="mt-6 text-[1.375rem] font-semibold tracking-[-0.025em]">Sepetiniz şimdilik boş.</p>
      <Button
        asChild
        className="mt-6 h-12 rounded-full bg-foreground px-9 text-[0.97rem] font-semibold text-background hover:bg-primary"
      >
        <Link to="/ilanlar" data-empty-cta>
          Göz at
          <ArrowRightIcon aria-hidden />
        </Link>
      </Button>
    </>
  )
}

/* Boş sepet ve misafir ekranının çizimi: Sepotto simgesi birleşerek gelir, sonra süzülür (cart.css). Yalnız süs. */
function BagArt({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('flex flex-col items-center', className)}>
      <BrandLogo variant="mark" animate="always" className="cart-art-bag h-28 sm:h-32" />
      <span className="cart-art-shadow mt-3 h-2.5 w-20 rounded-[50%] bg-foreground/10" />
    </div>
  )
}

/* ───────── Üye ───────── */
function MemberCart() {
  const { data: cart, isPending, isError, error, refetch } = useCart()
  const actions = useCartActions()
  if (isPending) return <PageSkeleton />
  if (isError || !cart) {
    return (
      <div className="rounded-xl border bg-card">
        <LoadError message={error?.message ?? 'Sepet yüklenemedi'} onRetry={() => void refetch()} />
      </div>
    )
  }
  // Son ürün de kalkınca doğrudan boş sepet (izlerle boş bir sayfada beklenmez); boş sepette "Geri al" izi gösterilmez (karar #85)
  if (!cart.lines.length && !cart.unavailable.length) return <EmptyCart actions={actions} />
  return <FullCart cart={cart} actions={actions} />
}

type Actions = ReturnType<typeof useCartActions>

/**
 * Boş sepetten dolu sepete geçiş anı. Boş sepetin altındaki Keşfet'ten ürün eklenince sayfa dolu sepete döner; kaydırma yeri
 * aşağıda kalırsa kısa sayfanın dibinde, alt bilgide kalınıyordu (kullanıcı fark etti). Boş ekran kalkarken anı yazar, hemen ardından
 * açılan dolu sepet en üste alır. Başka yoldan açılan dolu sepette (geri tuşu dahil) kaydırma yerine dokunulmaz.
 */
let emptyLeftAt = -Infinity

function useTopWhenFilled() {
  useLayoutEffect(() => {
    if (performance.now() - emptyLeftAt < 500) window.scrollTo({ top: 0, behavior: 'instant' })
    emptyLeftAt = -Infinity
  }, [])
}

function FullCart({ cart, actions }: { cart: CartResponse; actions: Actions }) {
  useTopWhenFilled()
  const focusUndo = useUndoFocus(actions.removed)
  const [noteOpen, setNoteOpen] = useState(true)
  const { data: me } = useMe()
  const consent = useConsent(me?.id)
  const changed = cart.lines.filter((l) => l.priceAtAdd !== null && l.priceAtAdd !== l.price).length
  const limited = cart.lines.filter((l) => l.savedQuantity > l.quantity).length
  // Satıcıya göre gruplar (ilk eklenen ürünün satıcısı önce); iz kendi satıcısının altında durur
  const groups = useMemo(() => {
    const by = new Map<string, { handle: string; name: string; others: number; lines: CartLine[] }>()
    for (const l of cart.lines) {
      const g = by.get(l.seller.handle) ?? {
        handle: l.seller.handle,
        name: l.seller.displayName,
        others: l.seller.otherListings,
        lines: [],
      }
      g.lines.push(l)
      by.set(l.seller.handle, g)
    }
    for (const r of actions.removed) {
      if (r.group && !by.has(r.group))
        by.set(r.group, { handle: r.group, name: r.groupName ?? 'Satıcı', others: r.groupOthers ?? 0, lines: [] })
    }
    return [...by.values()]
  }, [cart.lines, actions.removed])
  const [schedule] = useState(() => shippingSchedule(new Date()))
  const has = cart.lines.length > 0

  // Telefonda altta ödeme çubuğu varken sitenin alt çubuğu gizlenir (karar #68: kendi alt çubuğu olan sayfa)
  useEffect(() => {
    if (!has) return
    document.documentElement.dataset.paybar = ''
    return () => void delete document.documentElement.dataset.paybar
  }, [has])
  // Dolu sepet gri zeminde (ödeme ve sipariş sayfalarıyla aynı dil, karar #84); boş ve misafir sepeti beyaz kalır
  useEffect(() => {
    document.documentElement.dataset.cartFull = ''
    return () => void delete document.documentElement.dataset.cartFull
  }, [])

  return (
    <>
      <Title count={cart.summary.itemCount} />
      <div className="grid items-start gap-8 pb-6 lg:grid-cols-[minmax(0,1fr)_20.5rem] lg:gap-x-9 lg:pb-16 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-x-14">
        <div className="min-w-0">
          {(changed > 0 || limited > 0) && noteOpen && (
            <div
              role="status"
              className="mb-6 flex items-baseline gap-3 border-l-3 border-info bg-info-soft py-2.5 pr-2 pl-3.5 text-sm leading-relaxed"
            >
              <p className="flex-1">
                {changed > 0 && (
                  <>
                    <b className="font-semibold">{changed} ürünün fiyatı eklediğinizden beri değişti.</b> Toplam güncel fiyatla
                    hesaplandı.{' '}
                  </>
                )}
                {limited > 0 &&
                  (changed ? (
                    'Adedini stoğa göre indirdik.'
                  ) : (
                    <>
                      <b className="font-semibold">Bir üründe stok azaldı.</b> Adedini stoğa göre indirdik.
                    </>
                  ))}
              </p>
              <button
                type="button"
                onClick={() => setNoteOpen(false)}
                className="shrink-0 rounded px-1.5 font-semibold text-info-strong hover:underline"
              >
                Anladım
              </button>
            </div>
          )}

          {groups.map((g, gi) => {
            const items = withRemoved(
              g.lines,
              actions.removed.filter((r) => r.group === g.handle),
            )
            const live = g.lines.length > 0
            return (
              <section
                key={g.handle}
                aria-label={`${g.name} tarafından gönderilenler`}
                className={cn('cart-rise overflow-hidden rounded-xl border bg-card', gi > 0 && 'mt-5')}
                style={{ '--d': `${Math.min(gi, 4) * 0.07}s` } as React.CSSProperties}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b bg-muted/35 px-5 py-3.5 max-sm:px-4">
                  <h2 className="flex items-baseline gap-1.5 text-[0.9375rem] font-semibold">
                    <span className="font-normal text-muted-foreground">Satıcı</span>
                    <Link to={sellerHref(g.handle)} className="hover:text-primary">
                      {g.name}
                    </Link>
                    {g.others > 0 && (
                      <Link
                        to={sellerHref(g.handle)}
                        className="ml-1.5 border-l pl-2.5 text-[0.8125rem] font-normal text-muted-foreground underline decoration-foreground/25 underline-offset-3 hover:text-primary hover:decoration-current"
                      >
                        Diğer ilanları ({g.others})
                      </Link>
                    )}
                  </h2>
                  {live && (
                    <p className="text-[0.8125rem] text-foreground/80">
                      En geç {formatShipDay(schedule.shipBy)} kargoda · Teslim{' '}
                      <b className="font-semibold">{formatDayRange(schedule.deliveryFrom, schedule.deliveryTo)}</b>
                    </p>
                  )}
                </div>
                <ul className="px-5 max-sm:px-4 [&>li:last-child]:border-b-0">
                  {items.map((it) =>
                    'gone' in it ? (
                      <li key={`g${it.gone.number}`} className="border-b">
                        <UndoRow r={it.gone} onUndo={() => actions.undo(it.gone)} />
                      </li>
                    ) : (
                      <li key={it.line.number} className="border-b">
                        <LineRow
                          line={it.line}
                          busy={actions.busy(it.line.number)}
                          onRemove={() => actions.removeLine(it.line, g.lines.indexOf(it.line), focusUndo(it.line.number))}
                          onSave={me ? () => actions.saveLine(it.line, g.lines.indexOf(it.line), focusUndo(it.line.number)) : undefined}
                        />
                      </li>
                    ),
                  )}
                </ul>
                {live && <SellerShipping lines={g.lines} fee={cart.summary.shippingBySeller[g.handle] ?? 0} />}
              </section>
            )
          })}
          {!has && !groups.length && <p className="text-muted-foreground">Satın alınabilecek ürün kalmadı.</p>}
          {cart.unavailable.length > 0 && <Unavailable cart={cart} />}
        </div>

        {has && <Summary cart={cart} consent={consent} />}
      </div>
      {has && (
        <div className="cart-paybar sticky bottom-0 z-20 -mx-4 flex items-center gap-3.5 border-t bg-background/92 px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <button
            type="button"
            className="shrink-0 rounded-md px-1 text-left"
            onClick={() => document.getElementById('siparis-ozeti')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <span className="flex items-center gap-1 text-[0.78rem] text-muted-foreground">
              Toplam · {cart.summary.itemCount} ürün
              <ChevronUpIcon className="size-3.5" aria-hidden />
            </span>
            <b className="text-lg tracking-[-0.03em] tabular-nums">{tl(cart.summary.total)}</b>
          </button>
          <CheckoutButton className="h-12 flex-1" onClick={consent.checkout} />
        </div>
      )}
    </>
  )
}

/**
 * Kaldırınca odak satırın yerindeki "Geri al"a geçer (düğmesi kaybolan odak boşa düşmesin). İz çizildikten SONRA (etki): bir sonraki
 * kareye güvenmek yavaş bilgisayarda yarışır, düğme henüz ekranda olmaz.
 */
function useUndoFocus(removed: Actions['removed']) {
  const wanted = useRef<number | null>(null)
  useEffect(() => {
    if (wanted.current === null) return
    const button = document.querySelector<HTMLElement>(`[data-undo="${wanted.current}"]`)
    if (!button) return
    wanted.current = null
    button.focus()
  }, [removed])
  return (number: number) => () => {
    wanted.current = number
  }
}

/** Karar #126 · satıcının ürünleri tek pakette gider: kargo bir kez, en yüksek ücret ödenir */
function SellerShipping({ lines, fee }: { lines: CartLine[]; fee: number }) {
  const separate = lines.reduce((sum, l) => sum + (l.shippingFee ?? 0), 0)
  return (
    <p className="flex items-baseline justify-between gap-4 border-t px-5 py-3.5 text-[0.9rem] max-sm:px-4">
      <span>
        Kargo
        {lines.length > 1 && <span className="ml-2 text-[0.8125rem] text-muted-foreground">Tek pakette gönderilir</span>}
      </span>
      {fee > 0 ? (
        <span className="whitespace-nowrap tabular-nums">
          {separate > fee && (
            <s className="mr-2 text-muted-foreground">
              <span className="sr-only">Ayrı ayrı </span>
              {tl(separate)}
            </s>
          )}
          <b className="font-semibold">{tl(fee)}</b>
        </span>
      ) : (
        <b className="font-semibold text-success-strong">Ücretsiz</b>
      )}
    </p>
  )
}

function LineRow({ line, busy, onRemove, onSave }: { line: CartLine; busy: boolean; onRemove: () => void; onSave?: () => void }) {
  const set = useSetQuantity(line.number)
  const shown = set.isPending && typeof set.variables === 'number' ? set.variables : line.quantity
  const diff = line.priceAtAdd !== null ? line.price - line.priceAtAdd : 0
  const price = (
    <>
      <b className="block text-[1.0625rem] font-bold tracking-[-0.02em] tabular-nums">{tl(line.price * shown)}</b>
      {shown > 1 && (
        <span className="text-[0.78rem] text-muted-foreground tabular-nums">
          {shown} × {tl(line.price)}
        </span>
      )}
    </>
  )
  return (
    <article
      aria-label={line.title}
      className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3.5 py-5 md:grid-cols-[7rem_minmax(0,1fr)_auto_7.5rem] md:gap-x-6 md:py-6"
    >
      <Link
        to={listingHref(line.number)}
        tabIndex={-1}
        aria-hidden
        className="group row-span-3 aspect-square overflow-hidden rounded-md bg-muted md:row-span-2"
      >
        {line.coverThumbUrl ? (
          <img
            src={line.coverThumbUrl}
            alt=""
            loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
          />
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">
            <ImageIcon className="size-5" aria-hidden />
          </span>
        )}
      </Link>
      <div className="min-w-0 pt-0.5">
        <Link
          to={listingHref(line.number)}
          className="font-semibold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere] hover:text-primary md:text-base"
        >
          {line.title}
        </Link>
        <p className="mt-1 text-[0.84rem] text-muted-foreground">
          {[line.condition && ITEM_CONDITION_LABELS[line.condition], line.city].filter(Boolean).join(' · ')}
        </p>
        {diff !== 0 && (
          <p className="mt-2 text-[0.8125rem] text-foreground/80">
            <b className={cn('font-semibold', diff < 0 ? 'text-success-strong' : 'text-warning-strong')}>
              Fiyatı {tl(Math.abs(diff))} {diff < 0 ? 'düştü' : 'arttı'}.
            </b>{' '}
            Eklediğinizde {tl(line.priceAtAdd!)} idi.
          </p>
        )}
        {line.savedQuantity > line.quantity && (
          <p className="mt-2 text-[0.8125rem] text-warning-strong">
            Stokta {line.stock} adet kaldı; adedi {line.savedQuantity}'ten {line.quantity}'ye indirdik.
          </p>
        )}
      </div>
      <div className="col-start-2 mt-3 flex items-center justify-between gap-3 md:col-start-3 md:row-start-1 md:mt-0 md:block">
        {line.stock > 1 ? (
          <QuantityStepper
            value={shown}
            max={line.stock}
            label={line.title}
            disabled={busy}
            onRemove={onRemove}
            onChange={(q) => set.mutate(q, { onError: (e) => toast.error(cartError(e, 'Adet değiştirilemedi.')) })}
          />
        ) : (
          <span className="flex h-10 items-center text-[0.84rem] text-muted-foreground">1 adet</span>
        )}
        <div className="text-right md:hidden">{price}</div>
      </div>
      <div className="hidden pt-0.5 text-right md:col-start-4 md:row-start-1 md:block">{price}</div>
      <div className="col-start-2 mt-3 flex gap-5 text-[0.84rem] md:row-start-2 md:mt-3 md:self-end">
        {onSave && (
          <button type="button" disabled={busy} onClick={onSave} className="text-muted-foreground hover:text-foreground disabled:opacity-60">
            Favorilere taşı
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onRemove}
          className="text-muted-foreground hover:text-destructive disabled:opacity-60"
        >
          Kaldır
        </button>
      </div>
    </article>
  )
}

function Unavailable({ cart }: { cart: CartResponse }) {
  const remove = useRemoveFromCart()
  const removeAll = useRemoveUnavailable()
  return (
    <section aria-labelledby="cart-gone-h" className="mt-5 rounded-xl border bg-card px-5 pt-3.5 pb-4 max-sm:px-4">
      <div className="flex items-baseline justify-between border-b pb-3">
        <h2 id="cart-gone-h" className="text-[0.9375rem] font-semibold">
          Satın alınamayanlar ({cart.unavailable.length})
        </h2>
        <button
          type="button"
          disabled={removeAll.isPending}
          onClick={() => removeAll.mutate(cart.unavailable.map((u) => u.number), { onError: (e) => toast.error(cartError(e, 'Kaldırılamadı.')) })}
          className="text-[0.84rem] text-muted-foreground hover:text-destructive"
        >
          Hepsini kaldır
        </button>
      </div>
      <ul>
        {cart.unavailable.map((u) => (
          <li
            key={u.number}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-4 border-b py-4 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]"
          >
            <span className="aspect-square overflow-hidden rounded-md bg-muted">
              {u.coverThumbUrl ? (
                <img src={u.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover opacity-55 grayscale" />
              ) : (
                <span className="grid size-full place-items-center text-muted-foreground">
                  <ImageIcon className="size-5" aria-hidden />
                </span>
              )}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-foreground/80 [overflow-wrap:anywhere]">{u.title}</p>
              <p className="mt-0.5 text-[0.84rem] text-destructive">{u.reason === 'SOLD_OUT' ? 'Tükendi' : 'Artık satışta değil'}</p>
            </div>
            <div className="col-start-2 mt-2 flex gap-4 text-[0.84rem] sm:col-start-3 sm:mt-0">
              {u.categoryId && (
                <Link
                  to={categorySearchHref(u.categoryId)}
                  className="underline decoration-foreground/25 underline-offset-3 hover:text-primary"
                >
                  Benzerleri
                </Link>
              )}
              <button
                type="button"
                disabled={remove.isPending && remove.variables === u.number}
                onClick={() => remove.mutate(u.number, { onError: (e) => toast.error(cartError(e, 'Kaldırılamadı.')) })}
                aria-label={`Kaldır: ${u.title}`}
                className="underline decoration-foreground/25 underline-offset-3 hover:text-destructive"
              >
                Kaldır
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[0.8125rem] text-muted-foreground">Bu ürünler toplama ve siparişe girmez.</p>
    </section>
  )
}

type Consent = ReturnType<typeof useConsent>

/** İki onay da işaretlenmeden "Ödemeye geç" ilerlemez: eksiklerin altına hata yazar, ilk eksiğe kaydırıp odaklar (telefonda alt çubuktan da) */
function useConsent(userId: string | undefined) {
  const member = !!userId
  const [value, setValue] = useState<ConsentState>(NO_CONSENT)
  const [showErrors, setShowErrors] = useState(false)
  const navigate = useNavigate()
  return {
    member,
    value,
    showErrors,
    set: (key: keyof ConsentState, checked: boolean) => setValue((v) => ({ ...v, [key]: checked })),
    checkout: () => {
      // Misafir: önce giriş (sepet girişte hesaba aktarılır, onaylar orada verilir); dönüş sepete
      if (!member) {
        void navigate('/giris', { state: { from: '/sepetim' } })
        return
      }
      const missing = CONSENT_DOCS.find((d) => !value[d.key])
      if (missing) {
        setShowErrors(true)
        const box = document.getElementById(consentId(missing.key))
        box?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        box?.focus({ preventScroll: true })
        return
      }
      // Onay ödeme sayfasına taşınır (orada kutu yok, belgeler siparişe göre dolu açılır; karar #84)
      if (userId) saveCheckoutConsent(userId)
      void navigate('/odeme')
    },
  }
}

function Summary({ cart, consent }: { cart: CartResponse; consent: Consent }) {
  const s = cart.summary
  return (
    <aside
      id="siparis-ozeti"
      aria-labelledby="cart-sum-h"
      className="cart-rise scroll-mt-28 overflow-hidden rounded-xl border bg-card shadow-[0_26px_50px_-34px_rgb(16_40_38/0.4)] lg:sticky lg:top-28 max-lg:shadow-none"
      style={{ '--d': '0.12s' } as React.CSSProperties}
    >
      <div className="border-b px-5 py-4 max-lg:hidden">
        <StepsBar step={0} />
      </div>
      <div className="p-5 max-sm:p-4">
        <h2 id="cart-sum-h" className="mb-4 text-[1.15rem] font-semibold tracking-[-0.02em]">
          Sipariş özeti
        </h2>
        <dl className="text-[0.9375rem] text-foreground/80">
          <div className="flex justify-between py-1.5">
            <dt>Ürünler ({s.itemCount})</dt>
            <dd className="tabular-nums">{tl(s.itemsTotal)}</dd>
          </div>
          <div className="flex justify-between gap-3 py-1.5">
            <dt>
              Kargo
              {s.sellerCount > 1 && (
                <span className="block text-[0.78rem] text-muted-foreground">{s.sellerCount} satıcıdan ayrı paketler</span>
              )}
            </dt>
            <dd className={cn('tabular-nums', !s.shippingTotal && 'text-success-strong')}>
              {s.shippingTotal ? tl(s.shippingTotal) : 'Ücretsiz'}
            </dd>
          </div>
          <div className="mt-3 flex items-baseline justify-between border-t border-foreground pt-4 text-foreground">
            <dt className="font-semibold">Toplam</dt>
            <dd>
              <Odometer value={s.total} />
            </dd>
          </div>
        </dl>
        {consent.member && (
          <div className="mt-5">
            <CheckoutConsent value={consent.value} onChange={consent.set} showErrors={consent.showErrors} />
          </div>
        )}
        <CheckoutButton className="mt-4 hidden h-13 w-full lg:flex" onClick={consent.checkout} />
      </div>
    </aside>
  )
}

/**
 * "Ödemeye geç": önce iki onay (`useConsent`), sonra ödeme sayfası (`/odeme`).
 * Düğme hiç devre dışı olmaz: basınca eksik olanı gösterir (gri düğme nedenini söylemez).
 */
function CheckoutButton({ className, onClick }: { className?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group items-center justify-center gap-2.5 rounded-full bg-foreground text-[0.97rem] font-semibold text-background transition-colors outline-none hover:bg-primary focus-visible:ring-3 focus-visible:ring-ring/50',
        !className?.includes('hidden') && 'flex',
        className,
      )}
    >
      Ödemeye geç
      <ArrowRightIcon className="size-4.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  )
}

/** Toplam değişince eski rakam kayarak çıkar, yenisi gelir (yalnız konum ve saydamlık) */
function Odometer({ value }: { value: number }) {
  const box = useRef<HTMLSpanElement>(null)
  const prev = useRef(value)
  useLayoutEffect(() => {
    const el = box.current
    const before = prev.current
    prev.current = value
    if (!el || before === value || typeof el.animate !== 'function') return
    const up = value > before
    const old = document.createElement('span')
    old.textContent = tl(before)
    old.className = 'absolute inset-0 text-right'
    old.setAttribute('aria-hidden', 'true')
    el.append(old)
    const opt = { duration: 340, easing: 'cubic-bezier(.22,1,.36,1)' }
    old
      .animate(
        [
          { transform: 'translateY(0)', opacity: 1 },
          { transform: `translateY(${up ? -70 : 70}%)`, opacity: 0 },
        ],
        opt,
      )
      .finished.then(
        () => old.remove(),
        () => old.remove(),
      )
    el.firstElementChild?.animate(
      [
        { transform: `translateY(${up ? 70 : -70}%)`, opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      opt,
    )
  }, [value])
  return (
    <span
      ref={box}
      className="relative inline-block overflow-hidden align-bottom text-[1.75rem] leading-tight font-bold tracking-[-0.035em] tabular-nums"
    >
      <span className="block">{tl(value)}</span>
    </span>
  )
}

/* ───────── Boş sepet ───────── */
function EmptyCart({ actions }: { actions: Actions }) {
  // Son ürün kalkınca dolu sepetteki "Geri al" (odak oradaydı) bu ekranla yer değiştirir: odak boşa düşmesin, "Göz at"a geçer
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body
    if (lost) document.querySelector<HTMLElement>('[data-empty-cta]')?.focus()
  }, [])
  // Boş ekran kalkınca (ürün eklendi) dolu sepet en üstten açılır: `useTopWhenFilled`
  useLayoutEffect(
    () => () => {
      emptyLeftAt = performance.now()
    },
    [],
  )
  // Boş sepette "Geri al" izi gösterilmez (bilinçli karar: boş sayfanın üstünde hata gibi duruyordu). İz, ekran açıldıktan sonra
  // da eklenebilir (sunucu onayı sepetin boşaldığını gösteren okumadan sonra gelir): her yeni izde silinir; sonra bir ürün
  // eklenince dolu sepette eski iz belirmesin.
  const { clear } = actions
  const traces = actions.removed.length
  useEffect(() => {
    if (traces) clear()
  }, [traces, clear])
  const favorites = useFavoriteList()
  return (
    <>
      <Title />
      <div className="pb-16">
        <div className="flex flex-col items-center rounded-2xl bg-muted/45 px-6 py-12 text-center sm:py-14">
          <EmptyMessage />
        </div>
        {!favorites.isPending && <Discover favorites={favorites.data?.items ?? []} />}
      </div>
    </>
  )
}

const DISCOVER_COUNT = 8

/** Favori satırını sitenin ilan kartının biçimine çevirir (kartta kalp dolu görünür: neden ilk sırada olduğu belli) */
function favoriteTile(f: AvailableFavorite): SearchListingItem {
  return {
    id: `favori-${f.number}`,
    number: f.number,
    title: f.title,
    price: f.price,
    currency: f.currency,
    condition: f.condition,
    city: f.city,
    categoryPath: f.categoryName,
    coverThumbUrl: f.coverThumbUrl,
    secondThumbUrl: null,
    photoCount: f.coverThumbUrl ? 1 : 0,
    publishedAt: f.addedAt,
    isOwn: false,
    rating: null,
  }
}

/**
 * Boş sepetin altı, tek bölüm "Keşfet" (bilinçli karar): önce satın alınabilir favoriler, kalan yerler en yeni ilanlarla dolar;
 * toplam iki sıra. Kendi ilanı ve aynı ilan iki kez çıkmaz. Sitenin ilan kartı + altında "Sepete ekle" (boş sepetten tek tıkla
 * ekleme; panel açılmaz, sayfa dolu sepete döner: `use-add-to-cart-flow.ts`). Kişiye özel öneri verisi yok: başlık "Keşfet".
 */
function Discover({ favorites }: { favorites: FavoriteItem[] }) {
  const latest = useLatestListings()
  const flow = useAddToCartFlow()
  const favs = favorites
    .flatMap((f) => (f.available && f.stock > 0 && f.price !== null && f.currency === 'TRY' ? [favoriteTile(f)] : []))
    .slice(0, DISCOVER_COUNT)
  const favNumbers = new Set(favorites.map((f) => f.number))
  const fresh = (latest.data?.items ?? []).filter((l) => !l.isOwn && !favNumbers.has(l.number) && l.price !== null && l.currency === 'TRY')
  const items = latest.isPending && favs.length < DISCOVER_COUNT ? null : [...favs, ...fresh].slice(0, DISCOVER_COUNT)
  if (items && !items.length) return null
  return (
    <section aria-labelledby="cart-discover-h" className="mt-12">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 id="cart-discover-h" className="text-[1.0625rem] font-semibold tracking-[-0.015em]">
          Keşfet
        </h2>
        <Link to="/ilanlar" className="text-sm font-semibold text-primary hover:underline">
          Tümünü gör
        </Link>
      </div>
      <ul className="grid grid-cols-2 gap-x-3.5 gap-y-8 md:grid-cols-4 md:gap-x-5">
        {(items ?? Array.from({ length: DISCOVER_COUNT }, () => null)).map((l, i) => (
          <li key={l?.id ?? i} className="flex min-w-0 flex-col">
            {l ? (
              <>
                <ListingTile listing={l} />
                <Button
                  variant="outline"
                  className="mt-3 h-9 self-start rounded-full px-3.5 text-[0.84rem] font-semibold"
                  aria-label={`Sepete ekle: ${l.title}`}
                  disabled={flow.pendingNumber === l.number}
                  onClick={(e) => flow.add(l.number, 1, e.currentTarget.closest('li')?.querySelector('img'))}
                >
                  Sepete ekle
                </Button>
              </>
            ) : (
              <ListingTileSkeleton />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
