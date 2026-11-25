import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useSearchParams } from 'react-router'
import { ArrowRightIcon, ChevronDownIcon, ImageIcon } from 'lucide-react'
import { formatPrice, type CategoryOption, type SearchListingItem } from '@sepotto/shared'
import { searchHref, useCategoryOptions } from '@/features/catalog/queries'
import { useListingPreview } from '@/features/search/queries'
import { findCategory, listingHref, readFilters, searchPageHref } from '@/features/search/search-params'
import { cn } from '@/lib/utils'
import './site-category-nav.css'

/** Fare bir kategoriden geçip giderken panel açılıp kapanmasın diye kısa beklemeler (ms) */
const OPEN_DELAY = 120
const SWITCH_DELAY = 80
const CLOSE_DELAY = 220
const PANEL_ID = 'kategori-paneli'
/** "Daha fazla": satıra sığmayan kategoriler */
const MORE = 'daha-fazla'

/**
 * Üst menüdeki kategoriler (yalnız geniş ekran). Satıra sığmayanlar "Daha fazla" altına girer. Kategori adı bir bağlantıdır: tıklayınca o kategorinin ilanları açılır.
 * Fareyle üzerine gelince alt kategoriler tam genişlikte bir panelde açılır. Panel TEKTİR: ilk açılış ve kapanış
 * yumuşaktır, yandaki kategoriye geçince yalnız içeriği değişir (yeniden açılmaz; geçişler: site-category-nav.css).
 * Klavyede ve dokunmatik ekranda paneli adın yanındaki ok düğmesi açar (fare kullananda gizli).
 * Esc, dışarı tıklama ve bağlantıya tıklama kapatır.
 */
export function CategoryNav({ inert }: { inert: boolean }) {
  const { data: categories, isPending, isError } = useCategoryOptions(true)
  // shownId panel kapanırken de kalır: içerik bir anda boşalmasın
  const [{ open: wantOpen, shownId }, setPanel] = useState<{ open: boolean; shownId: string | null }>({ open: false, shownId: null })
  // Arama açıkken panel kapalıdır
  const open = wantOpen && !inert
  const navRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const rulerRef = useRef<HTMLUListElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const onSearchPage = pathname === '/ilanlar'
  const activeId = onSearchPage ? readFilters(params).kategori : undefined
  const active = findCategory(categories, activeId)
  const fit = useFitCount(listRef, rulerRef)
  const visible = categories?.slice(0, fit) ?? []
  const overflow = categories?.slice(fit) ?? []
  // Panel hiç açılmamışken de dolu durur: ilk açılışta içerik o an kurulup takılmasın
  const shown = categories?.find((c) => c.id === shownId) ?? categories?.find((c) => c.children.length > 0)

  const show = useCallback((id: string | null, delay = 0) => {
    clearTimeout(timer.current)
    const apply = () => setPanel((p) => (id ? { open: true, shownId: id } : { ...p, open: false }))
    if (delay) timer.current = setTimeout(apply, delay)
    else apply()
  }, [])
  const close = useCallback(() => show(null), [show])
  const focusToggle = () => navRef.current?.querySelector<HTMLElement>('[data-category][data-shown] button')?.focus()

  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Odak panelin içindeyse kaybolmasın: paneli açan ok düğmesine döner
      if (panelRef.current?.contains(document.activeElement)) focusToggle()
      close()
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open, close])

  const toggle = (id: string, byKeyboard: boolean) => {
    const opening = !(open && shownId === id)
    show(opening ? id : null)
    // Klavyeyle açan doğrudan ilk bağlantıya gelir
    if (opening && byKeyboard) requestAnimationFrame(() => panelRef.current?.querySelector('a')?.focus())
  }

  /** Panel çubuğun arkasından gelir; Tab sırası yine de "kategori → paneli → sonraki kategori" olsun */
  const onPanelTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const links = [...e.currentTarget.querySelectorAll('a')]
    if (e.shiftKey && document.activeElement === links[0]) {
      e.preventDefault()
      focusToggle()
    } else if (!e.shiftKey && document.activeElement === links.at(-1)) {
      const items = [...(navRef.current?.querySelectorAll<HTMLElement>('[data-category]') ?? [])]
      const next = items[items.findIndex((i) => i.hasAttribute('data-shown')) + 1]?.querySelector<HTMLElement>('a, button')
      if (next) {
        e.preventDefault()
        next.focus()
      }
      close()
    }
  }

  return (
    <nav
      ref={navRef}
      onKeyDown={(e) => {
        // Panel açıkken ok düğmesinden Tab: paneline girer (Shift+Tab ile panelden dönen yeniden girebilsin)
        const shownItem = (e.target as HTMLElement).closest('[data-category][data-shown]')
        if (!open || e.key !== 'Tab' || e.shiftKey || !shownItem || !(e.target instanceof HTMLButtonElement)) return
        e.preventDefault()
        panelRef.current?.querySelector('a')?.focus()
      }}
      aria-label="Kategoriler"
      inert={inert}
      className="site-header-fade hidden min-w-0 flex-1 self-stretch lg:block"
      onPointerLeave={(e) => e.pointerType === 'mouse' && show(null, CLOSE_DELAY)}
      onBlur={(e) => {
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      <ul ref={listRef} className="flex h-full items-stretch gap-6 xl:gap-7">
        <li
          className="flex shrink-0"
          onPointerEnter={(e) => e.pointerType === 'mouse' && show(null, SWITCH_DELAY)}
        >
          <BarLink to="/ilanlar" current={onSearchPage && !activeId && 'page'} onClick={close}>
            Tüm ilanlar
          </BarLink>
        </li>
        {isPending ? (
          // Yüklenirken çubuk zıplamasın: yer tutucular
          Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="flex items-center" aria-hidden>
              <span className="h-3 w-16 animate-pulse rounded bg-muted" />
            </li>
          ))
        ) : isError ? (
          <li className="flex items-center text-xs text-muted-foreground">Kategoriler yüklenemedi.</li>
        ) : (
          visible.map((c) => (
            <CategoryItem
              key={c.id}
              category={c}
              // Alt kategorideyken ana kategori yalnız "içinde bulunulan" (true), sayfanın kendisi değil
              current={active?.main.id === c.id && (active.child ? 'true' : 'page')}
              shown={shownId === c.id}
              open={open && shownId === c.id}
              onHover={() => show(c.children.length > 0 ? c.id : null, open ? SWITCH_DELAY : OPEN_DELAY)}
              onToggle={(byKeyboard) => toggle(c.id, byKeyboard)}
              onClose={close}
            />
          ))
        )}
        {overflow.length > 0 && (
          <MoreItem
            current={overflow.some((c) => c.id === active?.main.id)}
            shown={shownId === MORE}
            open={open && shownId === MORE}
            onHover={() => show(MORE, open ? SWITCH_DELAY : OPEN_DELAY)}
            onToggle={(byKeyboard) => toggle(MORE, byKeyboard)}
          />
        )}
      </ul>

      {/* Ölçü: bütün adların genişliği (görünmez). Kaçının satıra sığdığı buradan hesaplanır. */}
      <div aria-hidden className="pointer-events-none invisible h-0 overflow-hidden">
        <ul ref={rulerRef} className="flex w-max gap-6 text-sm font-semibold whitespace-nowrap xl:gap-7">
          <li>Tüm ilanlar</li>
          {categories?.map((c) => (
            <li key={c.id} className={cn(c.children.length > 0 && 'pointer-coarse:pr-8')}>
              {c.name}
            </li>
          ))}
          <li className="pr-5">Daha fazla</li>
        </ul>
      </div>

      <div
        id={PANEL_ID}
        ref={panelRef}
        data-state={open ? 'open' : 'closed'}
        inert={!open}
        onKeyDown={onPanelTab}
        // Fare çubuktan panele inince bekleyen kapanma/geçiş iptal olur
        onPointerEnter={(e) => e.pointerType === 'mouse' && open && shownId && show(shownId)}
        className="category-panel absolute inset-x-0 top-full max-h-[calc(100dvh-4.75rem)] overflow-y-auto overscroll-contain border-t bg-card"
      >
        {shownId === MORE ? (
          <MorePanel categories={overflow} onClose={close} />
        ) : (
          shown && <PanelContent category={shown} currentChildId={active?.child?.id} open={open} onClose={close} />
        )}
      </div>

      {createPortal(
        // Sayfa hafifçe kararır: panel öne çıkar. Tıklamayı engellemez; dışarı tıklama yukarıda kapatır.
        <div
          aria-hidden
          data-state={open ? 'open' : 'closed'}
          className="category-shade pointer-events-none fixed inset-0 z-30 hidden bg-brand-deep/35 lg:block"
        />,
        document.body,
      )}
    </nav>
  )
}

/** Çubuktaki yazı bağlantısı: altı çizgi yalnız üzerine gelince ve o sayfadayken */
function BarLink({
  current,
  open = false,
  className,
  children,
  ...props
}: React.ComponentProps<typeof Link> & { current: false | 'page' | 'true'; open?: boolean }) {
  return (
    <Link
      aria-current={current || undefined}
      className={cn(
        'relative flex min-w-0 items-center text-sm font-medium text-foreground/75 transition-colors outline-none hover:text-foreground focus-visible:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:origin-left after:scale-x-0 after:bg-primary after:transition-transform after:duration-200 hover:after:scale-x-100 motion-reduce:after:transition-none',
        (current || open) && 'text-foreground after:scale-x-100',
        current && 'font-semibold text-primary',
        className,
      )}
      {...props}
    >
      <span className="truncate">{children}</span>
    </Link>
  )
}

function CategoryItem({
  category,
  current,
  shown,
  open,
  onHover,
  onToggle,
  onClose,
}: {
  category: CategoryOption
  current: false | 'page' | 'true'
  shown: boolean
  open: boolean
  onHover: () => void
  onToggle: (byKeyboard: boolean) => void
  onClose: () => void
}) {
  const expandable = category.children.length > 0

  return (
    <li
      data-category
      data-shown={shown || undefined}
      className="flex min-w-0"
      // Yalnız fare: dokunmada "üzerine gelme" olmaz, parmak ok düğmesini kullanır
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHover()}
    >
      <span className="relative flex min-w-0">
        <BarLink
          to={searchHref({ kategori: category.id })}
          current={current}
          open={open}
          onClick={onClose}
          className={cn(expandable && 'pointer-coarse:pr-8')}
        >
          {category.name}
        </BarLink>
        {expandable && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={PANEL_ID}
            aria-label={`${category.name} alt kategorileri`}
            // Klavyeyle basılınca tıklama sayısı 0'dır
            onClick={(e) => onToggle(e.detail === 0)}
            className="pointer-events-none absolute top-1/2 -right-5 flex size-5 -translate-y-1/2 items-center justify-center rounded-md bg-card text-muted-foreground opacity-0 outline-none focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:pointer-events-auto pointer-coarse:right-0 pointer-coarse:h-11 pointer-coarse:w-7 pointer-coarse:bg-transparent pointer-coarse:opacity-100"
          >
            <ChevronDownIcon className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
        )}
      </span>
    </li>
  )
}

/** "Daha fazla" düğmesi: bağlantı değildir, yalnız paneli açar */
function MoreItem({
  current,
  shown,
  open,
  onHover,
  onToggle,
}: {
  current: boolean
  shown: boolean
  open: boolean
  onHover: () => void
  onToggle: (byKeyboard: boolean) => void
}) {
  return (
    <li
      data-category
      data-shown={shown || undefined}
      className="flex shrink-0"
      onPointerEnter={(e) => e.pointerType === 'mouse' && onHover()}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={PANEL_ID}
        // Fareyle üzerine gelince zaten açılır; tıklama yalnız klavye ve dokunma için aç/kapa yapar
        onClick={(e) => {
          const byMouse = e.detail > 0 && e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === 'mouse'
          if (!(open && byMouse)) onToggle(e.detail === 0)
        }}
        className={cn(
          'flex items-center gap-1 text-sm font-medium whitespace-nowrap text-foreground/75 transition-colors outline-none hover:text-foreground focus-visible:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
          (open || current) && 'text-foreground',
          current && 'font-semibold text-primary',
        )}
      >
        Daha fazla
        <ChevronDownIcon className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
    </li>
  )
}

function MorePanel({ categories, onClose }: { categories: CategoryOption[]; onClose: () => void }) {
  return (
    <div className="category-panel-content grid min-h-72 auto-rows-max grid-cols-4 gap-x-10 gap-y-8 px-4 pt-7 pb-8 sm:px-6 xl:grid-cols-5 xl:px-10">
      {categories.map((c) => (
        <div key={c.id} className="min-w-0">
          <Link
            to={searchHref({ kategori: c.id })}
            onClick={onClose}
            className="-mx-2 block rounded-md px-2 py-1 text-base font-semibold break-words outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            {c.name}
          </Link>
          <ul className="mt-1">
            {c.children.map((child) => (
              <li key={child.id}>
                <Link
                  to={searchHref({ kategori: child.id })}
                  onClick={onClose}
                  className="-mx-2 block rounded-md px-2 py-1 text-sm break-words text-foreground/75 outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  {child.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Satıra kaç kategori sığıyor? Hepsi sığmıyorsa "Daha fazla" düğmesine yer ayrılır. */
function useFitCount(list: React.RefObject<HTMLUListElement | null>, ruler: React.RefObject<HTMLUListElement | null>) {
  const [count, setCount] = useState(Infinity)
  useEffect(() => {
    if (!list.current || !ruler.current) return
    const measure = () => {
      if (!list.current || !ruler.current) return
      const widths = [...ruler.current.children].map((el) => el.getBoundingClientRect().width)
      const gap = parseFloat(getComputedStyle(ruler.current).columnGap) || 0
      const room = list.current.getBoundingClientRect().width
      const more = widths.pop() ?? 0
      const [all = 0, ...names] = widths
      const total = all + names.reduce((sum, w) => sum + gap + w, 0)
      if (total <= room) return setCount(Infinity)
      let used = all + gap + more
      let fits = 0
      for (const w of names) {
        used += gap + w
        if (used > room) break
        fits++
      }
      setCount(fits)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(list.current)
    observer.observe(ruler.current) // adlar, yazı tipi ya da yazı boyu değişince
    return () => observer.disconnect()
  }, [list, ruler])
  return count
}

function PanelContent({
  category,
  currentChildId,
  open,
  onClose,
}: {
  category: CategoryOption
  currentChildId: string | undefined
  open: boolean
  onClose: () => void
}) {
  return (
    // En az yükseklik sabit: kategoriler arasında geçerken panelin boyu oynamaz
    <div className="category-panel-content flex min-h-72 gap-12 px-4 pt-7 pb-8 sm:px-6 xl:gap-16 xl:px-10">
      <div className="min-w-40 shrink-0 max-xl:max-w-96 xl:max-w-128">
        <p className="text-xs text-muted-foreground">{category.name}</p>
        {/* Dörtten çok alt kategori yan sütuna geçer: panel aşağı doğru uzamaz */}
        <ul className="mt-2 grid auto-cols-[minmax(0,max-content)] grid-flow-col grid-rows-[repeat(4,auto)] gap-x-14">
          {category.children.map((child) => (
            <li key={child.id} className="min-w-0">
              <Link
                to={searchHref({ kategori: child.id })}
                onClick={onClose}
                aria-current={child.id === currentChildId ? 'page' : undefined}
                className="-mx-2 block rounded-md px-2 py-1.5 text-xl font-semibold tracking-tight break-words text-foreground transition-colors outline-none hover:text-primary hover:underline hover:decoration-2 hover:underline-offset-6 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current=page]:text-primary"
              >
                {child.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="w-48 shrink-0">
        <p className="text-xs text-muted-foreground">Hızlı seçimler</p>
        <ul className="mt-2 space-y-0.5">
          {quickPicks(category).map(({ to, label }) => (
            <li key={to}>
              <Link
                to={to}
                onClick={onClose}
                className="group -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-foreground/80 transition-colors outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="min-w-0 break-words">{label}</span>
                <ArrowRightIcon className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <LatestInCategory category={category} open={open} onClose={onClose} />
    </div>
  )
}

/** Panelin sağı: kategorinin en yeni ilanları. Sığmayan kart görünmez (tek satır kalır). */
function LatestInCategory({ category, open, onClose }: { category: CategoryOption; open: boolean; onClose: () => void }) {
  const { data, isError } = useListingPreview({ kategori: category.id }, open)
  return (
    <div className="min-w-0 flex-1 border-l pl-12 xl:pl-16">
      <p className="text-xs text-muted-foreground">{category.name} · son eklenenler</p>
      {data && data.items.length === 0 ? (
        <div className="mt-3 max-w-md space-y-3 rounded-2xl bg-primary/6 p-6">
          <p className="text-sm">{category.name} kategorisinde henüz yayında ilan yok.</p>
          <Link
            to="/ilan-ver"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-primary outline-none hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            İlk ilanı sen ver
            <ArrowRightIcon className="size-4" aria-hidden />
          </Link>
        </div>
      ) : isError && !data ? (
        <p className="mt-3 text-sm text-muted-foreground">İlanlar yüklenemedi.</p>
      ) : (
        // Tek satır: ikinci satıra düşen kartların yüksekliği 0 olur, taşan kısım kesilir
        <ul className="mt-3 grid auto-rows-[0] grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] grid-rows-[auto] gap-x-5 overflow-hidden">
          {data
            ? data.items.slice(0, 4).map((l) => <LatestCard key={l.id} listing={l} onClose={onClose} />)
            : Array.from({ length: 4 }, (_, i) => (
                <li key={i} aria-hidden>
                  <div className="aspect-[4/3] animate-pulse rounded-xl bg-muted" />
                  <div className="mt-2.5 h-4 w-1/2 animate-pulse rounded bg-muted" />
                </li>
              ))}
        </ul>
      )}
    </div>
  )
}

function LatestCard({ listing: l, onClose }: { listing: SearchListingItem; onClose: () => void }) {
  return (
    <li className="min-w-0">
      <Link
        to={listingHref(l.number)}
        onClick={onClose}
        className="group block rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="block aspect-[4/3] overflow-hidden rounded-xl bg-muted">
          {l.coverThumbUrl ? (
            <img
              src={l.coverThumbUrl}
              alt=""
              decoding="async"
              className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <span className="grid size-full place-items-center text-muted-foreground">
              <ImageIcon className="size-6" aria-hidden />
            </span>
          )}
        </span>
        <span className="mt-2 block font-bold text-primary">{formatPrice(l.price, l.currency)}</span>
        <span className="block truncate text-sm">{l.title}</span>
      </Link>
    </li>
  )
}

/** Hızlı seçimler: İlan Ara'nın hazır filtreleri (adresteki adlar `search-params.ts` ile aynı) */
function quickPicks(category: CategoryOption) {
  const base = { ...readFilters(new URLSearchParams()), kategori: category.id }
  return [
    { to: searchPageHref(base), label: `Tüm ${category.name} ilanları` },
    { to: searchPageHref({ ...base, tarih: 7 }), label: 'Son 7 günde eklenenler' },
    { to: searchPageHref({ ...base, sirala: 'price_asc' }), label: 'Fiyatı en düşükten başla' },
  ]
}
