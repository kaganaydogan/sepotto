import { useRef } from 'react'
import { Link } from 'react-router'
import { CheckIcon, ImageIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, formatPrice, type CartLine } from '@sepotto/shared'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useMediaQuery } from '@/lib/use-media-query'
import { listingHref } from '@/features/search/search-params'
import { closeCartDrawer, useCartDrawer } from './cart-drawer-store'
import { useCart, useSetQuantity } from './queries'
import { useSellerPage } from '@/features/seller/queries'
import { useAddToCartFlow } from './use-add-to-cart-flow'
import { useGuestCartMerge } from './use-guest-cart-merge'
import { QuantityStepper } from './quantity-stepper'
import { useCartActions, withRemoved } from './use-cart-actions'
import type { RemovedLine } from './use-removed-lines'

const tl = (n: number) => formatPrice(n, 'TRY')
/** Ücretli kargo satıcı başına bir kez ödendiği için satırda değil toplamda yazar (karar #126) */
const shipText = (l: CartLine) => (l.shippingFee ? null : 'Ücretsiz kargo')

/**
 * Karar #83 · "Sepete eklendi" paneli: geniş ekranda sağdan, telefonda alttan açılır (aşağı çekince kapanır).
 * En üstte eklenen ürün, altında sepetteki diğer ürünler; her satırın adedi buradan da değişir, çıkarılanın yerinde "Geri al".
 * Toplam sunucunun hesabıdır. Odak panelde döner, Esc kapatır, kapanınca odak ekleyen düğmeye döner (Sheet).
 */
export function CartDrawer() {
  useGuestCartMerge()
  const { open, number } = useCartDrawer()
  const phone = useMediaQuery('(max-width: 767px)')
  return (
    <Sheet open={open} onOpenChange={(v) => !v && closeCartDrawer()}>
      <SheetContent
        side={phone ? 'bottom' : 'right'}
        className={cn('gap-0 bg-card p-0', phone ? 'max-h-[88dvh]' : 'w-[28rem] max-w-[100vw] sm:max-w-[100vw]')}
        closeClassName="top-5 right-5"
      >
        {phone && <DragHandle />}
        {open && number !== null && <DrawerBody number={number} />}
      </SheetContent>
    </Sheet>
  )
}

/** Telefonda tutamaçtan aşağı çekince kapanır (çekerken panel parmağı izler, bırakınca 110 px'ten azsa yerine döner) */
function DragHandle() {
  const start = useRef<number | null>(null)
  const dy = useRef(0)
  const panelOf = (el: Element) => el.closest<HTMLElement>('[data-slot="sheet-content"]')
  return (
    <div
      aria-hidden
      className="flex h-6 shrink-0 touch-none items-center justify-center"
      onPointerDown={(e) => {
        start.current = e.clientY
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = panelOf(e.currentTarget)
        if (p) p.style.transition = 'none'
      }}
      onPointerMove={(e) => {
        const p = panelOf(e.currentTarget)
        if (start.current === null || !p) return
        dy.current = Math.max(0, e.clientY - start.current)
        p.style.transform = `translateY(${dy.current}px)`
      }}
      onPointerUp={(e) => {
        const p = panelOf(e.currentTarget)
        start.current = null
        if (!p) return
        p.style.transition = 'transform .25s cubic-bezier(.22,1,.36,1)'
        if (dy.current > 110) closeCartDrawer()
        else p.style.transform = ''
        dy.current = 0
      }}
    >
      <span className="h-1.5 w-11 rounded-full bg-border" />
    </div>
  )
}

function DrawerBody({ number }: { number: number }) {
  const { data: cart, isPending, isError, refetch } = useCart()
  const actions = useCartActions()
  const just = cart?.lines.find((l) => l.number === number)
  const justRemoved = actions.removed.find((r) => r.number === number)
  const others = cart
    ? withRemoved(
        cart.lines.filter((l) => l.number !== number),
        actions.removed.filter((r) => r.number !== number),
      )
    : []

  return (
    <>
      <div className="flex items-center gap-2.5 px-6 pt-5 pb-4 max-md:px-[1.125rem] max-md:pt-1">
        <span className="grid size-6 place-items-center rounded-full bg-success-soft text-success-strong">
          <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden />
        </span>
        <SheetTitle className="text-[1.0625rem] text-success-strong">Sepete eklendi</SheetTitle>
        <SheetDescription className="sr-only">Eklenen ürün, sepetinizdeki diğer ürünler ve toplam.</SheetDescription>
      </div>

      {isPending ? (
        <div className="space-y-3 px-6 pb-6" aria-busy="true" aria-label="Sepet yükleniyor">
          <div className="h-22 animate-pulse rounded-md bg-muted" />
          <div className="h-14 animate-pulse rounded-md bg-muted/70" />
        </div>
      ) : isError || !cart ? (
        <div role="alert" className="px-6 pb-6 text-sm">
          Sepet yüklenemedi.{' '}
          <button type="button" className="font-semibold text-primary underline-offset-4 hover:underline" onClick={() => void refetch()}>
            Tekrar dene
          </button>
        </div>
      ) : (
        <>
          <div className="border-b px-6 pb-5 max-md:px-[1.125rem]">
            {justRemoved ? (
              <UndoRow r={justRemoved} onUndo={() => actions.undo(justRemoved)} />
            ) : just ? (
              <JustAdded line={just} onRemove={() => actions.removeLine(just, 0)} busy={actions.busy(just.number)} />
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-4 pb-2 max-md:px-[1.125rem]">
            {others.length > 0 && <h3 className="mb-1 text-[0.8125rem] font-semibold text-muted-foreground">Sepetinizdeki diğer ürünler</h3>}
            {others.length === 0 && just && (
              <SellerShelf handle={just.seller.handle} name={just.seller.displayName} cart={cart.lines.map((l) => l.number)} />
            )}
            <ul className="divide-y">
              {others.map((o) =>
                'gone' in o ? (
                  <li key={`g${o.gone.number}`}>
                    <UndoRow r={o.gone} onUndo={() => actions.undo(o.gone)} />
                  </li>
                ) : (
                  <li key={o.line.number}>
                    <MiniLine
                      line={o.line}
                      busy={actions.busy(o.line.number)}
                      onRemove={() =>
                        actions.removeLine(
                          o.line,
                          cart.lines.findIndex((l) => l.number === o.line.number),
                        )
                      }
                    />
                  </li>
                ),
              )}
            </ul>
          </div>
          <div className="border-t px-6 pt-4 pb-[calc(1.125rem+env(safe-area-inset-bottom))] max-md:px-[1.125rem]">
            <dl className="space-y-1 text-sm text-foreground/80">
              <div className="flex justify-between">
                <dt>Ürünler ({cart.summary.itemCount})</dt>
                <dd className="tabular-nums">{tl(cart.summary.itemsTotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Kargo</dt>
                <dd className={cn('tabular-nums', !cart.summary.shippingTotal && 'text-success-strong')}>
                  {cart.summary.shippingTotal ? tl(cart.summary.shippingTotal) : 'Ücretsiz'}
                </dd>
              </div>
              <div className="mt-2 flex items-baseline justify-between border-t border-foreground pt-3 text-foreground">
                <dt className="font-semibold">Toplam</dt>
                <dd className="text-[1.375rem] font-bold tracking-[-0.03em] tabular-nums">{tl(cart.summary.total)}</dd>
              </div>
            </dl>
            <div className="mt-4 grid gap-1.5">
              <Button asChild className="h-12 rounded-full bg-foreground text-[0.97rem] font-semibold text-background hover:bg-primary">
                <Link to="/sepetim" onClick={closeCartDrawer}>
                  Sepete git
                </Link>
              </Button>
              <Button variant="ghost" className="h-11 rounded-full text-[0.95rem] font-semibold" onClick={closeCartDrawer}>
                Alışverişe devam et
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  )
}

/**
 * Sepette başka ürün yoksa panelin ortası boş kalmasın: aynı satıcının gerçek, satın alınabilir diğer ilanları (satıcı sayfasının
 * verisi; İlan Detay'daki "Satıcının diğer ilanları" rafıyla aynı). Uydurma öneri yok.
 */
function SellerShelf({ handle, name, cart }: { handle: string; name: string; cart: number[] }) {
  const page = useSellerPage(handle)
  const flow = useAddToCartFlow()
  const items = (page.data?.pages[0]?.listings.items ?? [])
    .filter((i) => !cart.includes(i.number) && !i.isOwn && i.price !== null)
    .slice(0, 3)
  if (!items.length) return null
  return (
    <section aria-labelledby="cart-shelf-h">
      <h3 id="cart-shelf-h" className="mb-1 text-[0.8125rem] font-semibold text-muted-foreground">
        {name} satıcısının diğer ilanları
      </h3>
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.number} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3">
            <Thumb line={i} className="size-14" />
            <Link to={listingHref(i.number)} onClick={closeCartDrawer} className="min-w-0 hover:text-primary">
              <span className="block truncate text-sm font-medium">{i.title}</span>
              <span className="text-[0.8125rem] text-muted-foreground tabular-nums">{formatPrice(i.price, i.currency)}</span>
            </Link>
            <Button
              variant="outline"
              className="h-9 rounded-full px-3.5 text-[0.8125rem] font-semibold"
              disabled={flow.pendingNumber === i.number}
              aria-label={`Sepete ekle: ${i.title}`}
              onClick={(e) => flow.add(i.number, 1, e.currentTarget.closest('li')?.querySelector('img'))}
            >
              Ekle
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Thumb({ line, className }: { line: Pick<CartLine, 'coverThumbUrl'>; className: string }) {
  return line.coverThumbUrl ? (
    <img src={line.coverThumbUrl} alt="" className={cn('shrink-0 rounded-md bg-muted object-cover', className)} />
  ) : (
    <span className={cn('grid shrink-0 place-items-center rounded-md bg-muted text-muted-foreground', className)}>
      <ImageIcon className="size-5" aria-hidden />
    </span>
  )
}

/** Adet değişince ekranda hemen yeni adet (sunucu yanıtı gelene kadar), yanıtla sunucunun hesabı */
function useLineQuantity(line: CartLine) {
  const set = useSetQuantity(line.number)
  const shown = set.isPending && typeof set.variables === 'number' ? set.variables : line.quantity
  return { shown, change: (q: number) => set.mutate(q), pending: set.isPending }
}

function JustAdded({ line, onRemove, busy }: { line: CartLine; onRemove: () => void; busy: boolean }) {
  const q = useLineQuantity(line)
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4">
      <Link to={listingHref(line.number)} onClick={closeCartDrawer} tabIndex={-1} aria-hidden>
        <Thumb line={line} className="size-[5.5rem]" />
      </Link>
      <div className="min-w-0">
        <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{line.title}</p>
        <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
          {line.condition ? `${ITEM_CONDITION_LABELS[line.condition]} · ` : ''}
          {shipText(line)}
        </p>
        <div className="mt-3 flex items-center justify-between gap-3">
          {line.stock > 1 ? (
            <QuantityStepper value={q.shown} max={line.stock} label={line.title} onChange={q.change} onRemove={onRemove} disabled={busy} />
          ) : (
            <span className="text-sm text-muted-foreground">1 adet</span>
          )}
          <span className="text-[1.0625rem] font-bold tracking-[-0.02em] tabular-nums">{tl(line.price * q.shown)}</span>
        </div>
      </div>
    </div>
  )
}

function MiniLine({ line, onRemove, busy }: { line: CartLine; onRemove: () => void; busy: boolean }) {
  const q = useLineQuantity(line)
  return (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 py-3">
      <Thumb line={line} className="row-span-2 size-14" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{line.title}</p>
        <p className="text-[0.78rem] text-muted-foreground">{shipText(line)}</p>
      </div>
      <div className="col-start-2 mt-2 flex items-center justify-between gap-3">
        {line.stock > 1 ? (
          <QuantityStepper
            size="sm"
            value={q.shown}
            max={line.stock}
            label={line.title}
            onChange={q.change}
            onRemove={onRemove}
            disabled={busy}
          />
        ) : (
          <span className="flex items-center gap-3 text-[0.8125rem] text-muted-foreground">
            1 adet
            <button
              type="button"
              className="hover:text-destructive"
              onClick={onRemove}
              disabled={busy}
              aria-label={`Sepetten çıkar: ${line.title}`}
            >
              Kaldır
            </button>
          </span>
        )}
        <span className="text-sm font-semibold tabular-nums">{tl(line.price * q.shown)}</span>
      </div>
    </div>
  )
}

export function UndoRow({ r, onUndo }: { r: RemovedLine; onUndo: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-sm text-foreground/80 motion-safe:animate-in motion-safe:fade-in-0">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <b className="font-semibold text-foreground">{r.title}</b> {r.kind === 'saved' ? 'favorilerinize taşındı.' : 'sepetten çıkarıldı.'}
      </span>
      <button
        type="button"
        data-undo={r.number}
        onClick={onUndo}
        className="shrink-0 rounded-md px-2 py-1 font-semibold text-primary hover:bg-primary/8"
      >
        Geri al
      </button>
    </div>
  )
}
