import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { PackageOpenIcon, PlusIcon, SlidersHorizontalIcon } from 'lucide-react'
import {
  ITEM_CONDITIONS,
  ITEM_CONDITION_LABELS,
  SEARCH_PAGE_MAX,
  SEARCH_SORTS,
  SEARCH_SORT_LABELS,
  type CategoryOption,
  type ItemCondition,
  type SearchFacets,
  type SearchSort,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { LoadError } from '@/features/admin/page-parts'
import { useCategoryOptions } from '@/features/catalog/queries'
import { ListingTile, ListingTileSkeleton } from './listing-tile'
import { useListingSearch } from './queries'
import { ActiveFilters, FilterPanel } from './search-filters'
import { SearchBand } from './search-band'
import { useCountUp, useFlipGrid, useSiteHeader } from './search-motion'
import {
  apiQuery,
  appliedFilters,
  clearedFilters,
  findCategory,
  hasFilters,
  readFilters,
  searchPageHref,
  withFilter,
  type AppliedFilter,
  type SearchFilters,
} from './search-params'
import './search.css'

/** Sona yaklaşınca kendiliğinden yüklenen sayfa sayısı; sonrasında "Daha fazla göster" (alt bilgiye ulaşılabilsin) */
const AUTO_PAGES = 2
/** Adresteki `sayfa` en çok bu kadar sayfayı geri yükler (bağlantıyla veritabanı yorulmasın) */
const RESTORE_PAGES = 10

/**
 * İlan Ara (karar #52, #69; tasarım #71). Kelime üst menüdeki arama kutusundan gelir; kategori, şehir, marka,
 * fiyat ve tarih solda (telefonda alttan açılan çekmecede), ürün durumu ve sıralama sonuçların üstündeki yapışan çubukta.
 * Süzgeçler ve kaç sayfa yüklendiği adreste durur; sonuçlar sunucuda süzülür. Liste sona yaklaşınca sonraki 24 ilan
 * kendiliğinden eklenir (iki kez), sonra düğmeyle. Yalnız yayındaki, sahibi aktif, stoğu olan ilanlar çıkar (sunucu kuralı).
 */
export function SearchPage() {
  const [params] = useSearchParams()
  const filters = readFilters(params)
  const navigate = useNavigate()
  const categoryQuery = useCategoryOptions()
  const categories = categoryQuery.data
  useDocumentTitle(pageTitle(filters, categories))
  const results = useListingSearch(filters)
  const [sheetOpen, setSheetOpen] = useState(false)
  const header = useSiteHeader()

  const pages = results.data?.pages ?? []
  const first = pages[0]
  const items = uniqueById(pages.flatMap((p) => p.items))
  const total = first?.total
  const options = first ? { facets: first.facets, brands: first.brands } : undefined
  const applied = appliedFilters(filters, categories, first?.brands)
  const lastAdded = useLastAdded(applied)
  // Telefonda "Filtreler (2)": çekmecedeki seçimler (kelime üst menüde, durum çubukta; sayılmaz)
  const sheetCount = applied.filter((a) => a.key !== 'q' && a.key !== 'durum').length

  // Kaç sayfa yüklendiği adreste: geri tuşu / yenileme aynı yere döner
  const loadedPages = pages.length
  const wantPages = Math.min(filters.sayfa, RESTORE_PAGES)
  const { hasNextPage, isFetchingNextPage, isFetching, isFetchNextPageError, fetchNextPage } = results
  // Yükleme hata verdiyse durulur (kullanıcı "Tekrar dene"ye basar): yoksa aynı istek durmadan yinelenir, istek sınırı (#51) dolar
  useEffect(() => {
    if (loadedPages > 0 && loadedPages < wantPages && hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [loadedPages, wantPages, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage])

  // Kendiliğinden yükleme sayısı süzgece bağlıdır: süzgeç değişince baştan
  const filterKey = apiQuery({ ...filters, sayfa: 1 })
  const [auto, setAuto] = useState({ key: filterKey, count: 0 })
  const autoCount = Math.max(auto.key === filterKey ? auto.count : 0, loadedPages - 1)
  const showButton = !!hasNextPage && autoCount >= AUTO_PAGES
  // Yanıt gelene kadar süzgeç değişmiş olabilir: adres o anki süzgeçle karşılaştırılarak yazılır
  const currentKey = useRef(filterKey)
  useLayoutEffect(() => {
    currentKey.current = filterKey
  })
  const loadMore = (byScroll: boolean) => {
    if (!hasNextPage || isFetchingNextPage) return
    if (byScroll) setAuto({ key: filterKey, count: autoCount + 1 })
    const key = filterKey
    void fetchNextPage().then((r) => {
      // Hata verdiyse ya da arada süzgeç değiştiyse adrese dokunulmaz (yeni süzgeç eskisiyle ezilmesin)
      if (r.isError || currentKey.current !== key || !r.data) return
      navigate(searchPageHref({ ...filters, sayfa: r.data.pages.length }), { replace: true, preventScrollReset: true })
    })
  }
  // Adres, ekran ve sorgu aynı şeyi söylesin: adresteki geçersiz ya da sınırı aşan değer
  // (11. marka, ters fiyat aralığı, bilinmeyen parametre, olmayan sayfa) sorguya girmez; adres de ondan arındırılır.
  // `sayfa`: yükleme bitince ekranda gerçekten kaç sayfa varsa o (ör. `sayfa=50` → geri yüklenen 10). Sonraki sayfa hata
  // verdiyse kısaltılmaz: "Tekrar dene" kalan sayfaları geri yükleyebilsin.
  const location = useLocation()
  const settled = loadedPages > 0 && !isFetching && !isFetchNextPageError && !(loadedPages < wantPages && hasNextPage)
  const canonical = searchPageHref({ ...filters, sayfa: settled ? Math.min(filters.sayfa, loadedPages) : filters.sayfa })
  const here = `${location.pathname}${location.search}`
  useEffect(() => {
    if (here !== canonical) navigate(canonical, { replace: true, preventScrollReset: true })
  }, [here, canonical, navigate])

  const loadMoreRef = useRef(loadMore)
  useLayoutEffect(() => {
    loadMoreRef.current = loadMore
  })
  const sentinel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el || showButton || !hasNextPage || isFetchNextPageError) return
    const seen = new IntersectionObserver(([e]) => e.isIntersecting && loadMoreRef.current(true), { rootMargin: '0px 0px 600px 0px' })
    seen.observe(el)
    return () => seen.disconnect()
  }, [showButton, hasNextPage, isFetchNextPageError, loadedPages])

  const grid = useRef<HTMLUListElement>(null)
  useFlipGrid(grid, items.map((l) => l.id).join(','))

  const [toolbarMark, stuck] = useStuck(header.height)
  const [asideRef, asideTop] = useStickyAside(header)
  useScrollToResults(filterKey, toolbarMark, header)

  const go = (change: Partial<SearchFilters>) =>
    navigate(searchPageHref(withFilter(filters, change)), { preventScrollReset: true })

  return (
    <>
      <SearchBand
        filters={filters}
        title={pageTitle(filters, categories)}
        total={total}
        categories={categories}
        counts={options?.facets?.categories}
      />

      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-8 px-4 pb-16 sm:px-6 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:gap-10">
        <aside aria-label="Filtreler" className="hidden lg:block">
          {/* Sayfayla kayar, sonu gelince yapışır: kendi kaydırma çubuğu yok, alt bölümlere hep ulaşılır */}
          <div ref={asideRef} style={{ top: asideTop }} className="sticky pt-6">
            {!sheetOpen && <FilterPanel filters={filters} categories={categoryQuery} options={options} />}
          </div>
        </aside>

        <section aria-label="Arama sonuçları" className="min-w-0">
          <div ref={toolbarMark} aria-hidden />
          <div
            style={{ top: header.hidden ? 0 : header.height }}
            className={cn(
              '@container sticky z-20 -mx-4 flex flex-wrap items-center gap-2 bg-background px-4 py-3 transition-[top,transform,box-shadow] duration-300 sm:-mx-6 sm:px-6 lg:mx-0 lg:gap-3 lg:px-0 lg:pt-6',
              stuck && 'shadow-[0_1px_0_var(--color-border)] lg:pt-3',
              // Telefonda üst menüyle birlikte gizlenir, yukarı kayınca birlikte gelir
              header.hidden && stuck && 'max-lg:-translate-y-full',
            )}
          >
            <p
              aria-hidden
              className={cn(
                'hidden overflow-hidden text-sm whitespace-nowrap text-muted-foreground transition-all duration-300 lg:block',
                stuck ? 'max-w-32 opacity-100' : 'max-w-0 opacity-0',
              )}
            >
              <b className="font-semibold text-foreground tabular-nums">{total?.toLocaleString('tr-TR')}</b> ilan
            </p>
            <ConditionSwitch value={filters.durum} counts={options?.facets?.conditions} onChange={(durum) => go({ durum })} />
            <Button variant="outline" size="lg" className="h-10 flex-1 bg-card px-3 lg:hidden" onClick={() => setSheetOpen(true)}>
              <SlidersHorizontalIcon aria-hidden />
              Filtreler
              {sheetCount > 0 && (
                <span className="min-w-5 rounded-full bg-primary px-1.5 text-xs leading-5 text-primary-foreground tabular-nums">
                  {sheetCount}
                </span>
              )}
            </Button>
            <label className="flex flex-1 items-center gap-2 text-sm lg:ml-auto lg:flex-none">
              <span className="text-muted-foreground max-lg:sr-only">Sırala</span>
              <select
                value={filters.sirala}
                onChange={(e) => go({ sirala: e.target.value as SearchSort })}
                className="h-10 w-full cursor-pointer rounded-md border border-input bg-card px-2.5 text-sm font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 lg:w-auto"
              >
                {SEARCH_SORTS.map((s) => (
                  <option key={s} value={s}>
                    {SEARCH_SORT_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-2">
            <ActiveFilters filters={filters} applied={applied} />
          </div>

          <div className="relative mt-5">
            {results.isPlaceholderData && <span aria-hidden className="search-loading-line" />}
            {results.isPending ? (
              <TileGrid aria-busy="true" aria-label="Yükleniyor">
                {Array.from({ length: 8 }, (_, i) => (
                  <li key={i}>
                    <ListingTileSkeleton />
                  </li>
                ))}
              </TileGrid>
            ) : results.isError && !first ? (
              <div className="rounded-xl border bg-card">
                <LoadError message={results.error.message} onRetry={() => void results.refetch()} />
              </div>
            ) : total === 0 ? (
              <NoResults filters={filters} applied={applied} lastAdded={lastAdded} />
            ) : (
              <div className={cn('transition-opacity duration-200', results.isPlaceholderData && 'opacity-50')}>
                <TileGrid ref={grid}>
                  {items.map((l) => (
                    <li key={l.id} data-flip={l.id} className="flex">
                      <ListingTile listing={l} />
                    </li>
                  ))}
                  {isFetchingNextPage &&
                    Array.from({ length: 4 }, (_, i) => (
                      <li key={`yukleniyor-${i}`} aria-hidden>
                        <ListingTileSkeleton />
                      </li>
                    ))}
                </TileGrid>
                <div ref={sentinel} aria-hidden />
                {total !== undefined && total > (first?.pageSize ?? Infinity) && (
                  <MoreBar
                    shown={items.length}
                    total={total}
                    button={showButton}
                    busy={isFetchingNextPage}
                    limited={!hasNextPage && loadedPages >= SEARCH_PAGE_MAX && items.length < total}
                    onMore={() => loadMore(false)}
                  />
                )}
                {results.isFetchNextPageError && (
                  <p role="alert" className="mt-4 text-center text-sm text-destructive-strong">
                    Sonraki ilanlar yüklenemedi.{' '}
                    <button type="button" className="font-semibold underline" onClick={() => loadMore(false)}>
                      Tekrar dene
                    </button>
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Telefon ve tablet: süzgeçler alttan açılan çekmecede; seçim hemen uygulanır, düğme kalan ilanı sayar */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="bottom"
          className="bg-background"
          // Açılınca ilk alana odaklanmasın: telefonda klavye kendiliğinden açılıp listeyi kapatıyordu
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div className="relative border-b px-4 pt-5 pb-3.5 pr-12">
            <span aria-hidden className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />
            <SheetTitle>Filtreler</SheetTitle>
            <SheetDescription className="sr-only">Kategori, şehir, marka, fiyat aralığı ve yayın tarihi</SheetDescription>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            {sheetOpen && <FilterPanel filters={filters} categories={categoryQuery} options={options} />}
          </div>
          <div className="flex gap-2 border-t p-3">
            {hasFilters(filters) && (
              <Button asChild variant="outline" size="lg" className="h-11">
                <Link to={searchPageHref(clearedFilters(filters))} preventScrollReset>
                  Temizle
                </Link>
              </Button>
            )}
            <Button size="lg" className="h-11 flex-1" onClick={() => setSheetOpen(false)}>
              <SheetCount total={total} />
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

/**
 * Aynı ilan bir kez: sayfalar sırayla (atlayarak) istenir; arada yeni ilan yayına girerse 1. sayfanın sonu 2. sayfanın
 * başına kayar. İkinci kopya atılır (aynı `key` React'i ve kayma hareketini bozar).
 */
function uniqueById<T extends { id: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter((l) => {
    if (seen.has(l.id)) return false
    seen.add(l.id)
    return true
  })
}

function SheetCount({ total }: { total: number | undefined }) {
  const shown = useCountUp(total)
  return <>{shown === undefined ? 'Sonuçları gör' : `${shown.toLocaleString('tr-TR')} ilanı gör`}</>
}

/** Telefonda iki, tablette üç, geniş ekranda dört sütun */
function TileGrid({ children, ref, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul ref={ref} className="relative grid grid-cols-2 gap-x-3.5 gap-y-8 sm:gap-x-4 md:grid-cols-3 xl:grid-cols-4" {...props}>
      {children}
    </ul>
  )
}

/** Tümü / Sıfır / İkinci el: beyaz parça seçilene kayar; yanlarında seçilirse kaç ilan kalacağı */
function ConditionSwitch({
  value,
  counts,
  onChange,
}: {
  value: ItemCondition | undefined
  counts: SearchFacets['conditions'] | undefined
  onChange: (value: ItemCondition | undefined) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const pill = useRef<HTMLSpanElement>(null)
  const options = [undefined, ...ITEM_CONDITIONS]
  useLayoutEffect(() => {
    const btn = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!btn || !pill.current) return
    pill.current.style.transform = `translateX(${btn.offsetLeft}px)`
    pill.current.style.width = `${btn.offsetWidth}px`
  })
  return (
    <div ref={box} role="group" aria-label="Ürün durumu" className="relative flex h-10 shrink-0 rounded-full bg-muted p-[3px] max-lg:w-full">
      <span
        ref={pill}
        aria-hidden
        className="absolute inset-y-[3px] left-0 rounded-full bg-card shadow-sm ring-1 ring-foreground/5 transition-[transform,width] duration-500 ease-[cubic-bezier(.22,1,.36,1)]"
      />
      {options.map((c) => {
        const n = counts?.[c ?? 'all']
        return (
          <button
            key={c ?? 'all'}
            type="button"
            aria-pressed={value === c}
            onClick={() => onChange(c)}
            className="relative flex min-w-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors aria-pressed:font-semibold aria-pressed:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-lg:flex-1 max-lg:px-2"
          >
            {c ? ITEM_CONDITION_LABELS[c] : 'Tümü'}
            {/* Dar ekranda ya da büyük yazıda sayılar çekilir, adlar kalır (araç çubuğunun genişliğine bakılır) */}
            {n !== undefined && <span className="hidden text-xs font-normal text-muted-foreground tabular-nums @[20rem]:inline">{n}</span>}
          </button>
        )
      })}
    </div>
  )
}

/**
 * "120 ilanın 48 tanesini görüyorsunuz" + dolan çizgi; kendiliğinden yükleme bitince düğme. `limited`: en derin sayfaya
 * (`SEARCH_PAGE_MAX`) gelindi, sonrası istenmez: aramayı daraltmak önerilir.
 */
function MoreBar({
  shown,
  total,
  button,
  busy,
  limited,
  onMore,
}: {
  shown: number
  total: number
  button: boolean
  busy: boolean
  limited: boolean
  onMore: () => void
}) {
  const all = shown >= total
  return (
    <div className="mt-12 grid grid-cols-1 justify-items-center gap-3 text-center text-sm text-muted-foreground">
      <p>{all ? `${total.toLocaleString('tr-TR')} ilanın hepsini gördünüz` : `${total.toLocaleString('tr-TR')} ilanın ${shown.toLocaleString('tr-TR')} tanesini görüyorsunuz`}</p>
      <span aria-hidden className="h-[3px] w-48 max-w-full overflow-hidden rounded-full bg-border">
        <span
          className="block h-full origin-left bg-foreground transition-transform duration-600 ease-[cubic-bezier(.22,1,.36,1)]"
          style={{ transform: `scaleX(${Math.min(1, shown / total)})` }}
        />
      </span>
      {limited && <p>Daha fazlası için aramayı daraltın: kategori, fiyat ya da şehir seçin.</p>}
      {button && !all && (
        <Button size="lg" className="h-11 w-56 max-w-full" onClick={onMore} disabled={busy}>
          {busy ? 'Yükleniyor…' : 'Daha fazla göster'}
        </Button>
      )}
    </div>
  )
}

/** Başlık aramayı anlatır: "bisiklet" için sonuçlar · Telefon · Elektronik · Tüm ilanlar */
function pageTitle(f: SearchFilters, categories: CategoryOption[] | undefined): string {
  if (f.q) return `"${f.q}" için sonuçlar`
  const cat = findCategory(categories, f.kategori)
  if (cat) return cat.child?.name ?? cat.main.name
  return 'Tüm ilanlar'
}

/** Sonuç yoksa: en son eklenen süzgeci tek tıkla kaldırma önerisi (çıkmaz sokak olmasın) */
function NoResults({ filters, applied, lastAdded }: { filters: SearchFilters; applied: AppliedFilter[]; lastAdded: string | undefined }) {
  if (hasFilters(filters)) {
    const last = applied.find((a) => a.key === lastAdded) ?? applied.at(-1)
    return (
      <div className="animate-in rounded-xl bg-muted/70 px-6 py-16 text-center duration-500 fade-in-0 slide-in-from-bottom-2">
        <p className="text-lg font-semibold tracking-tight">Aramanıza uygun ilan bulunamadı</p>
        <p className="mx-auto mt-1 max-w-md text-sm break-words text-muted-foreground">
          {last?.key === 'q' ? (
            'Farklı bir kelime deneyin.'
          ) : last ? (
            <>
              En son <b className="font-semibold text-foreground">{last.label}</b> filtresini eklediniz; onu kaldırınca ilanlar geri gelir.
            </>
          ) : (
            'Farklı bir kelime deneyin veya filtrelerin bir kısmını kaldırın.'
          )}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {last && (
            // Uzun arama kelimesi düğmeyi ekrandan taşırmasın: ad kısalır, "süzgecini kaldır" hep okunur
            <Button asChild size="lg" className="h-10 max-w-full">
              <Link to={searchPageHref(withFilter(filters, last.without))} preventScrollReset>
                {last.key === 'q' ? (
                  'Aramayı temizle'
                ) : (
                  <>
                    <span className="min-w-0 truncate">“{last.label}”</span>
                    <span className="shrink-0">filtresini kaldır</span>
                  </>
                )}
              </Link>
            </Button>
          )}
          <Button asChild variant="outline" size="lg" className="h-10 bg-card">
            <Link to={searchPageHref(clearedFilters(filters))} preventScrollReset>
              Filtreleri temizle
            </Link>
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border bg-card px-6 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary">
        <PackageOpenIcon className="size-8" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="text-lg font-semibold">Henüz yayında ilan yok</p>
      </div>
      <Button asChild variant="cta" size="lg" className="h-10 px-5">
        <Link to="/ilan-ver">
          <PlusIcon aria-hidden /> İlan ver
        </Link>
      </Button>
    </div>
  )
}

/**
 * En son eklenen ya da DEĞİŞTİRİLEN süzgecin anahtarı (önceki listeyle anahtar + değer karşılaştırılır: İkinci el → Sıfır
 * da "son değişen"dir).
 */
function useLastAdded(applied: AppliedFilter[]) {
  const entries = applied.map((a) => `${a.key}\u0000${a.label}`).join('\u0001')
  const prev = useRef<string[]>([])
  const [last, setLast] = useState<string>()
  useEffect(() => {
    const now = entries ? entries.split('\u0001') : []
    const changed = now.find((e) => !prev.current.includes(e))
    if (changed) setLast(changed.split('\u0000')[0])
    prev.current = now
  }, [entries])
  return last
}

/**
 * Süzgeç ya da sıralama değişince, sonuçların başı ekranın üstünde kaldıysa (kullanıcı aşağıdaysa) oraya yumuşakça kayılır:
 * sonuç kısalınca boş bir alana bakılmasın. Sonuçlar zaten görünüyorsa sayfa yerinde kalır (zıplama yok).
 */
function useScrollToResults(filterKey: string, mark: React.RefObject<HTMLElement | null>, header: { height: number; hidden: boolean }) {
  const last = useRef(filterKey)
  const headerNow = useRef(header)
  useLayoutEffect(() => {
    headerNow.current = header
  })
  useEffect(() => {
    if (last.current === filterKey) return
    last.current = filterKey
    const el = mark.current
    if (!el) return
    const offset = headerNow.current.hidden ? 0 : headerNow.current.height
    const top = el.getBoundingClientRect().top
    if (top < offset) window.scrollTo({ top: window.scrollY + top - offset, behavior: 'smooth' })
  }, [filterKey, mark])
}

/** Araç çubuğu yapıştı mı (gölge ve sayı ancak o zaman çıkar): çubuğun hemen üstündeki işaret ekrandan çıkınca */
function useStuck(headerHeight: number) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const seen = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < headerHeight + 1), {
      rootMargin: `-${headerHeight + 1}px 0px 0px 0px`,
    })
    seen.observe(el)
    return () => seen.disconnect()
  }, [headerHeight])
  return [sentinel, stuck] as const
}

/**
 * Sol sütun: kısaysa üst menünün altına yapışır; ekrandan uzunsa sayfayla kayar ve sonu gelince alttan yapışır
 * (negatif `top`). Böylece kendi kaydırma çubuğu olmaz, en alttaki "Yayın tarihi"ne de hep ulaşılır.
 */
function useStickyAside(header: { height: number; hidden: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const place = () => {
      const offset = header.hidden ? 0 : header.height
      const room = window.innerHeight - offset
      setTop(el.offsetHeight <= room ? offset : window.innerHeight - el.offsetHeight - 16)
    }
    place()
    const size = new ResizeObserver(place)
    size.observe(el)
    window.addEventListener('resize', place)
    return () => {
      size.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [header.height, header.hidden])
  return [ref, top] as const
}
