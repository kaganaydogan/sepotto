import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ArrowRightIcon, ChevronUpIcon, ImageIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, formatPrice, shippingSchedule, type CartLine, type CartResponse } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/document-title'
import { useMe } from '@/features/auth/use-me'
import { LoginForm } from '@/features/auth/login-form'
import { LoadError } from '@/features/admin/page-parts'
import { useCategoryOptions } from '@/features/catalog/queries'
import { useFavoriteList } from '@/features/favorites/queries'
import { formatDayRange, formatShipDay } from '@/features/listing-detail/detail-format'
import { categorySearchHref, listingHref } from '@/features/search/search-params'
import { sellerHref } from '@/features/seller/queries'
import { cartError, useCart, useRemoveFromCart, useRemoveUnavailable, useSetQuantity } from './queries'
import { QuantityStepper } from './quantity-stepper'
import { UndoRow } from './cart-drawer'
import { useAddToCartFlow } from './use-add-to-cart-flow'
import { useCartActions, withRemoved } from './use-cart-actions'
import './cart.css'

/*
 * Sepetim (`/sepetim`, karar #83). Satıcıya göre gruplar (kutu
 * değil başlık + ince çizgi), satır = fotoğraf · bilgi · adet · tutar; sağda yapışık sipariş özeti, telefonda altta toplam çubuğu.
 * Tutarlar sunucunun hesabıdır. Misafire sayfanın içinde giriş formu (girişten sonra sepet burada açılır); boş sepette favorilerden
 * tek tıkla ekleme ve kategoriler. Simgeli madde listesi, rozet yığını yok.
 */
const tl = (n: number) => formatPrice(n, 'TRY')

export function CartPage() {
  useDocumentTitle('Sepetim')
  const { data: me, isPending } = useMe()
  if (isPending) return <PageSkeleton />
  if (!me) return <GuestCart />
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
      {!!count && (
        <ol
          aria-label="Alışveriş adımları"
          className="cart-steps hidden items-center gap-2.5 text-[0.8125rem] text-muted-foreground/80 sm:flex"
        >
          {['Sepet', 'Adres', 'Ödeme', 'Onay'].map((s, i) => (
            <li
              key={s}
              aria-current={i === 0 ? 'step' : undefined}
              className={cn('flex items-center gap-2.5', i === 0 && 'font-semibold text-foreground')}
            >
              {i === 0 && <span aria-hidden className="size-1.5 rounded-full bg-primary" />}
              {s}
            </li>
          ))}
        </ol>
      )}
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

/* ───────── Misafir: sayfanın içinde giriş ───────── */
function GuestCart() {
  return (
    <>
      <Title />
      <div className="grid items-start gap-9 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-x-18">
        <div className="border-t border-foreground pt-7 max-lg:order-2">
          <p className="max-w-[30rem] text-2xl leading-tight font-semibold tracking-[-0.025em]">
            Sepetin hesabında durur, nereden girersen gir seninle gelir.
          </p>
          <p className="mt-3 max-w-[32rem] leading-relaxed text-muted-foreground">
            Giriş yapınca sepetin bu sayfada açılır. Telefonda eklediğin ürünü bilgisayarda, bilgisayarda eklediğini telefonda görürsün.
          </p>
          <dl className="mt-7 grid max-w-[32rem] grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
            <dt className="font-semibold">Fiyat değişirse</dt>
            <dd className="text-muted-foreground">Sepetteki üründe hemen söyleriz; toplam her zaman güncel fiyatla.</dd>
            <dt className="font-semibold">Stok azalırsa</dt>
            <dd className="text-muted-foreground">Adedi stoğa göre indirir, tükeneni ayırırız; siparişe girmez.</dd>
            <dt className="font-semibold">Sipariş verince</dt>
            <dd className="text-muted-foreground">Her satıcının paketini Siparişlerim'den adım adım izlersin.</dd>
          </dl>
        </div>
        <section aria-labelledby="cart-login-h" className="rounded-xl border p-7 max-sm:p-5">
          <h2 id="cart-login-h" className="text-xl font-semibold tracking-[-0.02em]">
            Giriş yap
          </h2>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">Sepetine ve favorilerine devam et.</p>
          <LoginForm
            idPrefix="cart-"
            submitClassName="h-12 w-full rounded-full bg-foreground text-[0.97rem] font-semibold text-background hover:bg-primary"
          />
          <p className="mt-5 flex items-center gap-3 text-[0.8125rem] text-muted-foreground/80 before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
            Hesabın yok mu?
          </p>
          <Button asChild variant="outline" className="mt-4 h-12 w-full rounded-full text-[0.97rem] font-semibold">
            <Link to="/kayit">Kayıt ol</Link>
          </Button>
        </section>
      </div>
    </>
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
  // Son ürün de kalkınca doğrudan boş sepet (izlerle boş bir sayfada beklenmez); geri alma boş sepetin üstünde kısa süre durur
  if (!cart.lines.length && !cart.unavailable.length) return <EmptyCart actions={actions} />
  return <FullCart cart={cart} actions={actions} />
}

type Actions = ReturnType<typeof useCartActions>

function FullCart({ cart, actions }: { cart: CartResponse; actions: Actions }) {
  const [noteOpen, setNoteOpen] = useState(true)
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
                    <b className="font-semibold">{changed} ürünün fiyatı eklediğinden beri değişti.</b> Toplam güncel fiyatla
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
              <section key={g.handle} aria-label={`${g.name} tarafından gönderilenler`} className={cn(gi > 0 && 'mt-9')}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-foreground pb-3">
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
                <ul>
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
                          onSave={() => actions.saveLine(it.line, g.lines.indexOf(it.line), focusUndo(it.line.number))}
                        />
                      </li>
                    ),
                  )}
                </ul>
              </section>
            )
          })}
          {!has && !groups.length && <p className="text-muted-foreground">Satın alınabilecek ürün kalmadı.</p>}
          {cart.unavailable.length > 0 && <Unavailable cart={cart} />}
        </div>

        {has && <Summary cart={cart} />}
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
          <CheckoutButton className="h-12 flex-1" />
        </div>
      )}
    </>
  )
}

/** Kaldırınca odak satırın yerindeki "Geri al"a geçer (düğmesi kaybolan odak boşa düşmesin) */
const focusUndo = (number: number) => () =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-undo="${number}"]`)?.focus())

function LineRow({ line, busy, onRemove, onSave }: { line: CartLine; busy: boolean; onRemove: () => void; onSave: () => void }) {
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
        <p className={cn('text-[0.84rem]', line.shippingFee ? 'text-muted-foreground' : 'text-success-strong')}>
          {line.shippingFee ? `Kargo ${tl(line.shippingFee)}` : 'Ücretsiz kargo'}
        </p>
        {diff !== 0 && (
          <p className="mt-2 text-[0.8125rem] text-foreground/80">
            <b className={cn('font-semibold', diff < 0 ? 'text-success-strong' : 'text-warning-strong')}>
              Fiyatı {tl(Math.abs(diff))} {diff < 0 ? 'düştü' : 'arttı'}.
            </b>{' '}
            Eklediğinde {tl(line.priceAtAdd!)} idi.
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
        <button type="button" disabled={busy} onClick={onSave} className="text-muted-foreground hover:text-foreground disabled:opacity-60">
          Favorilere taşı
        </button>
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
    <section aria-labelledby="cart-gone-h" className="mt-11">
      <div className="flex items-baseline justify-between border-b pb-3">
        <h2 id="cart-gone-h" className="text-[0.9375rem] font-semibold">
          Satın alınamayanlar ({cart.unavailable.length})
        </h2>
        <button
          type="button"
          disabled={removeAll.isPending}
          onClick={() => removeAll.mutate(undefined, { onError: (e) => toast.error(cartError(e, 'Kaldırılamadı.')) })}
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

function Summary({ cart }: { cart: CartResponse }) {
  const s = cart.summary
  return (
    <aside id="siparis-ozeti" aria-labelledby="cart-sum-h" className="scroll-mt-28 lg:sticky lg:top-28">
      <h2 id="cart-sum-h" className="mb-4 text-xl font-semibold tracking-[-0.02em]">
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
      <CheckoutButton className="mt-5 hidden h-13 w-full lg:flex" />
      <p className="mt-3.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
        Ödeme yöntemi ve taksit bir sonraki adımda seçilir; bu toplama sonradan ücret eklenmez.{' '}
        <Link to="/satis-ve-iade" className="text-foreground/80 underline decoration-foreground/25 underline-offset-3 hover:text-primary">
          Satış ve İade Koşulları
        </Link>
      </p>
      <p className="mt-5 border-t pt-4 text-sm leading-relaxed text-foreground/80">
        Siparişin satıcılara ayrı ayrı gider; her paketi <b className="font-semibold text-foreground">Siparişlerim</b>'den izlersin. Sıfır
        üründe teslimden sonra 14 gün içinde cayabilirsin.
      </p>
    </aside>
  )
}

/**
 * "Alışverişi tamamla": adres ve ödeme adımı sonra açılır. O güne kadar düğme yerinde durur, basınca nedenini söyler
 * (`aria-disabled`: klavye ve ekran okuyucu da öğrenir).
 */
function CheckoutButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      aria-disabled
      onClick={() => toast.info('Adres ve ödeme adımı çok yakında açılıyor.', { id: 'checkout-soon' })}
      className={cn(
        'group items-center justify-center gap-2.5 rounded-full bg-foreground text-[0.97rem] font-semibold text-background transition-colors outline-none hover:bg-primary focus-visible:ring-3 focus-visible:ring-ring/50',
        !className?.includes('hidden') && 'flex',
        className,
      )}
    >
      Alışverişi tamamla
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
  // Son ürün kalkınca dolu sepetteki "Geri al" (odak oradaydı) bu ekranla yer değiştirir: odak boşa düşmesin, buradakine geçer
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body
    if (lost) document.querySelector<HTMLElement>('[data-undo]')?.focus()
    // Yalnız ekran açılırken
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const favorites = useFavoriteList()
  const categories = useCategoryOptions()
  const flow = useAddToCartFlow()
  const items = (favorites.data?.items ?? [])
    .filter((f) => f.available && f.stock > 0 && f.price !== null && f.currency === 'TRY')
    .slice(0, 3)
  return (
    <>
      <Title />
      <div className="grid gap-10 pb-16 lg:grid-cols-[minmax(0,1fr)_20.5rem] lg:gap-x-14">
        <div className="min-w-0">
          {actions.removed.length > 0 && (
            <ul aria-label="Az önce kaldırılanlar" className="mb-4 border-y">
              {actions.removed.map((r) => (
                <li key={r.number} className="border-b last:border-b-0">
                  <UndoRow r={r} onUndo={() => actions.undo(r)} />
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-foreground pt-7">
            <p className="text-[1.375rem] font-semibold tracking-[-0.02em]">Sepetin şimdilik boş.</p>
            <p className="mt-2 max-w-[34rem] leading-relaxed text-muted-foreground">
              Beğendiğin ürünü ilan sayfasından ya da Favorilerim'den ekle. Fiyat ya da stok değişirse sepette sana söyleriz.
            </p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button
                asChild
                className="h-12 rounded-full bg-foreground px-6 text-[0.97rem] font-semibold text-background hover:bg-primary"
              >
                <Link to="/ilanlar">Alışverişe başla</Link>
              </Button>
              <Button asChild variant="outline" className="h-12 rounded-full px-6 text-[0.97rem] font-semibold">
                <Link to="/favorilerim">Favorilerim</Link>
              </Button>
            </div>
          </div>
          {items.length > 0 && (
            <section aria-labelledby="cart-favs-h" className="mt-12">
              <div className="mb-4 flex items-baseline justify-between">
                <h2 id="cart-favs-h" className="text-[1.0625rem] font-semibold tracking-[-0.015em]">
                  Favorilerinden
                </h2>
                <Link to="/favorilerim" className="text-sm font-semibold text-primary hover:underline">
                  Tümünü gör
                </Link>
              </div>
              <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4">
                {items.map((f) =>
                  f.available ? (
                    <li key={f.number} className="group">
                      <Link to={listingHref(f.number)} className="block aspect-square overflow-hidden rounded-md bg-muted">
                        {f.coverThumbUrl && (
                          <img
                            src={f.coverThumbUrl}
                            alt=""
                            loading="lazy"
                            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                          />
                        )}
                      </Link>
                      <p className="mt-2.5 font-bold tracking-[-0.01em] tabular-nums">{formatPrice(f.price, f.currency)}</p>
                      <p className="mt-0.5 line-clamp-2 text-sm text-foreground/80">{f.title}</p>
                      <Button
                        variant="outline"
                        className="mt-2.5 h-9 rounded-full px-3.5 text-[0.84rem] font-semibold"
                        disabled={flow.pendingNumber === f.number}
                        onClick={(e) => flow.add(f.number, 1, e.currentTarget.closest('li')?.querySelector('img'))}
                      >
                        Sepete ekle
                      </Button>
                    </li>
                  ) : null,
                )}
              </ul>
            </section>
          )}
        </div>
        {categories.data && categories.data.length > 0 && (
          <aside aria-labelledby="cart-cats-h" className="border-t pt-7 lg:mt-0">
            <h2 id="cart-cats-h" className="mb-3.5 text-[0.9375rem] font-semibold">
              Kategoriler
            </h2>
            <ul className="flex flex-wrap gap-2">
              {categories.data.map((c) => (
                <li key={c.id}>
                  <Link
                    to={categorySearchHref(c.id)}
                    className="inline-flex h-10 items-center rounded-full border px-4 text-sm font-medium hover:border-foreground"
                  >
                    {c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </>
  )
}
