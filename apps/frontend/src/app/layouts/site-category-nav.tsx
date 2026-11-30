import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useSearchParams } from 'react-router'
import { ArrowRightIcon, ChevronDownIcon, ImageIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, formatPrice, type CategoryOption, type SearchListingItem } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, useCategoryOptions } from '@/features/catalog/queries'
import { useHomeShelves } from '@/features/search/queries'
import { findCategory, listingHref, readFilters, searchPageHref, type SearchFilters } from '@/features/search/search-params'
import { cn } from '@/lib/utils'
import './site-category-nav.css'

/** Fare bir kategoriden geçip giderken panel açılıp kapanmasın diye kısa beklemeler (ms) */
const OPEN_DELAY = 120
const SWITCH_DELAY = 80
const CLOSE_DELAY = 220
const PANEL_ID = 'kategori-paneli'
/** "Daha fazla": satıra sığmayan kategoriler */
const MORE = 'daha-fazla'
/** Kapsülün alt katında öğeler arası boşluk (ölçü cetveli de aynısını kullanır) */
const GAP = 'gap-5 xl:gap-[1.6rem]'
/** Satır sonundaki kısa yollar: alıcının ilk sorduğu iki şey */
const NO_FILTERS = readFilters(new URLSearchParams())
const SHORTCUTS: { label: string; durum: SearchFilters['durum'] }[] = [
  { label: 'Sıfır ürünler', durum: 'NEW' },
  { label: ITEM_CONDITION_LABELS.USED, durum: 'USED' },
]
/** Cetvelde kategorilerden önce ölçülen sabit öğeler: "Tüm ilanlar", ayraç, kısa yollar */
const FIXED_ITEMS = 2 + SHORTCUTS.length
/** 1.000 TL ve altı (ana sayfadaki süzgeçle aynı sınır) */
const CHEAP = 1000

/**
 * Üst menüdeki kategoriler (yalnız geniş ekran; kapsülün alt katında, ortalı). Satıra sığmayanlar "Daha fazla"
 * altına girer; satırın sonunda Sıfır ürünler / İkinci el kısa yolları durur. Kategori adı bir bağlantıdır: tıklayınca o kategorinin ilanları açılır.
 * Fareyle üzerine gelince kapsülün altında, onunla aynı genişlikte panel açılır: başlık + sayı ve "Bu kategoride" kısa yolları |
 * alt kategoriler (sayılarıyla) | bu kategoride yeni iki ilan. Sayılar ve ilanlar ana sayfanın tek isteğinden (`GET /listings/home`):
 * ana sayfada ek istek yok, öteki sayfalarda yalnız panel ilk açılınca istenir. Panel TEKTİR: ilk açılış ve kapanış
 * yumuşaktır, yandaki kategoriye geçince yalnız içeriği değişir (yeniden açılmaz; geçişler: site-category-nav.css).
 * Klavyede ve dokunmatik ekranda paneli adın yanındaki ok düğmesi açar (fare kullananda gizli).
 * Esc, dışarı tıklama ve bağlantıya tıklama kapatır.
 */
export function CategoryNav({ inert }: { inert: boolean }) {
  const { data: categories, isPending, isError } = useCategoryOptions()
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
  const filters = readFilters(params)
  const activeId = onSearchPage ? filters.kategori : undefined
  const activeDurum = onSearchPage && !activeId ? filters.durum : undefined
  const active = findCategory(categories, activeId)
  const fit = useFitCount(listRef, rulerRef)
  const visible = categories?.slice(0, fit) ?? []
  const overflow = categories?.slice(fit) ?? []
  // Panel hiç açılmamışken de dolu durur: ilk açılışta içerik o an kurulup takılmasın
  const shown = categories?.find((c) => c.id === shownId) ?? categories?.find((c) => c.children.length > 0)
  // Panelin sayıları ve son ilanları: panel bir kez açılınca istenir, sonra önbellekte kalır (ana sayfada zaten vardır)
  // (Effect yerine çizim sırasında: ek bir çizim turu olmaz)
  const [wanted, setWanted] = useState(false)
  if (open && !wanted) setWanted(true)
  const home = useHomeShelves(wanted, true)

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
      className="site-header-fade min-h-0 min-w-0"
      onPointerLeave={(e) => e.pointerType === 'mouse' && show(null, CLOSE_DELAY)}
      onBlur={(e) => {
        if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      {/* Kapsül tek kata inerken kategori satırı bu kutuda kesilir; panel kutunun dışında durur, kesilmez */}
      <div className="site-cats-clip h-full overflow-hidden">
        <ul ref={listRef} aria-busy={isPending || undefined} className={cn('flex h-[2.125rem] items-stretch justify-center px-4', GAP)}>
          {/* Satır ortalı: kategoriler gelmeden hiçbir şey çizilmez, gelince hepsi birlikte belirir (yer tutucudan ada geçerken bağlantılar yana kaymasın, CLS) */}
          {!isPending && (
            <>
              <li className="flex shrink-0" onPointerEnter={(e) => e.pointerType === 'mouse' && show(null, SWITCH_DELAY)}>
                <BarLink to="/ilanlar" current={onSearchPage && !activeId && !activeDurum && 'page'} onClick={close}>
                  Tüm ilanlar
                </BarLink>
              </li>
              {isError ? (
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
              <li aria-hidden className="flex shrink-0 items-center">
                <span className="h-3.5 w-px bg-foreground/15" />
              </li>
              {SHORTCUTS.map((s) => (
                <li key={s.label} className="flex shrink-0" onPointerEnter={(e) => e.pointerType === 'mouse' && show(null, SWITCH_DELAY)}>
                  <BarLink
                    to={searchPageHref({ ...NO_FILTERS, durum: s.durum })}
                    current={activeDurum === s.durum && 'page'}
                    onClick={close}
                    className="font-normal text-foreground/55"
                  >
                    {s.label}
                  </BarLink>
                </li>
              ))}
            </>
          )}
        </ul>
      </div>

      {/* Ölçü: bütün adların genişliği (görünmez). Kaçının satıra sığdığı buradan hesaplanır. */}
      <div aria-hidden className="pointer-events-none invisible h-0 overflow-hidden">
        <ul ref={rulerRef} className={cn('flex w-max text-[0.8125rem] font-semibold whitespace-nowrap', GAP)}>
          <li>Tüm ilanlar</li>
          <li className="w-px" />
          {SHORTCUTS.map((s) => (
            <li key={s.label}>{s.label}</li>
          ))}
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
        className="category-panel absolute inset-x-0 top-[calc(100%+0.45rem)] max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain rounded-[0.625rem] bg-card"
      >
        {shownId === MORE ? (
          <MorePanel categories={overflow} onClose={close} />
        ) : (
          shown && <PanelContent category={shown} home={home} currentChildId={active?.child?.id} onClose={close} />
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
        'relative flex min-w-0 items-center text-[0.8125rem] font-medium text-foreground/75 transition-colors outline-none hover:text-foreground focus-visible:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        'after:absolute after:inset-x-0 after:bottom-1.5 after:h-[1.5px] after:origin-left after:scale-x-0 after:bg-primary after:transition-transform after:duration-200 hover:after:scale-x-100 motion-reduce:after:transition-none',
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
          'flex items-center gap-1 text-[0.8125rem] font-medium whitespace-nowrap text-foreground/75 transition-colors outline-none hover:text-foreground focus-visible:rounded-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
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
      const fixed = widths.slice(0, FIXED_ITEMS)
      const names = widths.slice(FIXED_ITEMS)
      // Kapsülün iç boşlukları (px-4) da yer kaplar
      const pad = parseFloat(getComputedStyle(list.current).paddingLeft) * 2
      const all = fixed.reduce((sum, w) => sum + w, 0) + gap * (fixed.length - 1) + pad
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

/**
 * Kategori paneli (karar #76): solda kategorinin adı, yayındaki ilan sayısı ve "Bu kategoride" kısa yolları; ortada alt
 * kategoriler (sayısıyla; ilanı yoksa soluk ve "—"); sağda bu kategoriye en son eklenen iki ilan. Alt kategorinin küçük görseli
 * oradaki fotoğraflı en yeni ilanın kapağıdır (sunucu `covers`, rafın beş ilanından bağımsız), yoksa kategori simgesi (gerçek verisi
 * olmayan fotoğraf gösterilmez, karar #67).
 */
function PanelContent({
  category,
  home,
  currentChildId,
  onClose,
}: {
  category: CategoryOption
  home: ReturnType<typeof useHomeShelves>
  currentChildId: string | undefined
  onClose: () => void
}) {
  const counts = home.data?.counts
  const total = counts?.[category.id] ?? 0
  const items = home.data?.shelves.find((s) => s.categoryId === category.id)?.items ?? []
  return (
    // En az yükseklik sabit: kategoriler arasında geçerken panelin boyu oynamaz
    <div className="category-panel-content grid min-h-72 grid-cols-[10.5rem_minmax(0,1fr)_minmax(0,18rem)] gap-7 p-6 xl:grid-cols-[12rem_minmax(0,1fr)_21rem] xl:gap-9">
      <div className="min-w-0">
        <p className="text-lg leading-tight font-semibold tracking-tight break-words">{category.name}</p>
        <p className="mt-1 min-h-5 text-[0.8125rem] text-muted-foreground">
          {counts && (total ? `${total.toLocaleString('tr-TR')} ilan yayında` : 'Henüz ilan yok')}
        </p>
        <p className="mt-5 text-xs text-muted-foreground">Bu kategoride</p>
        <ul className="mt-1">
          {quickPicks(category).map(({ to, label }) => (
            <li key={to}>
              <Link
                to={to}
                onClick={onClose}
                className="group flex items-center justify-between gap-2 border-b border-border/70 py-2 text-[0.85rem] text-foreground/85 transition-colors outline-none hover:text-primary focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
              >
                <span className="min-w-0 break-words">{label}</span>
                <ArrowRightIcon
                  className="size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden
                />
              </Link>
            </li>
          ))}
        </ul>
        <Link
          to={searchHref({ kategori: category.id })}
          onClick={onClose}
          className="mt-4 inline-flex items-center gap-1 rounded-sm text-[0.85rem] font-semibold break-words text-primary outline-none hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Tüm {category.name} ilanları
          <ArrowRightIcon className="size-3.5 shrink-0" aria-hidden />
        </Link>
      </div>

      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">Alt kategoriler</p>
        <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-0.5">
          {category.children.map((child) => {
            const n = counts?.[child.id] ?? 0
            const photo = home.data?.covers?.[child.id]
            return (
              <li key={child.id} className="min-w-0">
                <Link
                  to={searchHref({ kategori: child.id })}
                  onClick={onClose}
                  aria-current={child.id === currentChildId ? 'page' : undefined}
                  className={cn(
                    '-mx-2 flex items-center gap-3 rounded-md px-2 py-1.5 text-[0.875rem] transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current=page]:font-semibold aria-[current=page]:text-primary',
                    counts && !n ? 'text-muted-foreground' : 'text-foreground/85',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-primary',
                      counts && !n && 'opacity-60',
                    )}
                  >
                    {photo ? (
                      <img src={photo} alt="" decoding="async" className="size-full object-cover" />
                    ) : (
                      <CategoryIcon name={child.name} className="size-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 break-words">{child.name}</span>
                  {/* Sayı yalnız göz için: bağlantının adı kategorinin adıdır (İlan Ara ile aynı) */}
                  <span aria-hidden className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {counts && (n ? n.toLocaleString('tr-TR') : '—')}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="min-w-0 border-l pl-7 xl:pl-9">
        <p className="text-xs text-muted-foreground">Bu kategoride yeni</p>
        {home.isError && !home.data ? (
          <p className="mt-3 text-sm text-muted-foreground">İlanlar yüklenemedi.</p>
        ) : home.data && items.length === 0 ? (
          <div className="mt-3 space-y-2">
            <p className="text-sm text-muted-foreground">Bu kategoride henüz ilan yok. Satacak bir şeyin varsa ilk ilanı sen ver.</p>
            <Link
              to="/ilan-ver"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-primary outline-none hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              İlk ilanı sen ver
              <ArrowRightIcon className="size-4" aria-hidden />
            </Link>
          </div>
        ) : (
          <ul className="mt-2 grid grid-cols-2 gap-4">
            {home.data
              ? items.slice(0, 2).map((l) => <LatestCard key={l.id} listing={l} onClose={onClose} />)
              : Array.from({ length: 2 }, (_, i) => (
                  <li key={i} aria-hidden>
                    <div className="aspect-[4/3] animate-pulse rounded-md bg-muted" />
                    <div className="mt-2.5 h-4 w-1/2 animate-pulse rounded bg-muted" />
                  </li>
                ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function LatestCard({ listing: l, onClose }: { listing: SearchListingItem; onClose: () => void }) {
  return (
    <li className="min-w-0">
      <Link
        to={listingHref(l.number)}
        onClick={onClose}
        className="group block rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-offset-2"
      >
        <span className="block aspect-[4/3] overflow-hidden rounded-md bg-muted">
          {l.coverThumbUrl ? (
            <img
              src={l.coverThumbUrl}
              alt=""
              decoding="async"
              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
            />
          ) : (
            <span className="grid size-full place-items-center text-muted-foreground">
              <ImageIcon className="size-6" aria-hidden />
            </span>
          )}
        </span>
        <span className="mt-2 block text-[0.94rem] font-bold tracking-tight">{formatPrice(l.price, l.currency)}</span>
        <span className="block truncate text-[0.8125rem] text-foreground/85 group-hover:underline group-hover:underline-offset-2">
          {l.title}
        </span>
        {l.city && <span className="block truncate text-xs text-muted-foreground">{l.city}</span>}
      </Link>
    </li>
  )
}

/** "Bu kategoride" kısa yolları: İlan Ara'nın hazır filtreleri (adresteki adlar `search-params.ts` ile aynı) */
function quickPicks(category: CategoryOption) {
  const base = { ...NO_FILTERS, kategori: category.id }
  return [
    { to: searchPageHref({ ...base, durum: 'NEW' }), label: 'Sıfır ürünler' },
    {
      to: searchPageHref({ ...base, durum: 'USED' }),
      label: ITEM_CONDITION_LABELS.USED,
    },
    {
      to: searchPageHref({ ...base, max: CHEAP }),
      label: `${CHEAP.toLocaleString('tr-TR')} TL ve altı`,
    },
  ]
}
