import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BanIcon,
  HeartIcon,
  HeartOffIcon,
  ImageIcon,
  SearchIcon,
  SearchXIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  foldForSearch,
  formatPrice,
  type AvailableFavorite,
  type FavoriteItem,
  type UnavailableFavorite,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { formatDate, formatRelative } from '@/features/admin-users/format'
import { ListingTile, ListingTileSkeleton } from '@/features/search/listing-tile'
import { useLatestListings } from '@/features/search/queries'
import { categorySearchHref, listingHref } from '@/features/search/search-params'
import { useFavoriteList } from './queries'
import { useUndoableRemoval } from './use-undoable-removal'
import { FavoriteCartButton } from '@/features/cart/favorite-cart-button'

/*
 * Favorilerim (karar #79; görünüm C · Hibrit, 2. turda inceltildi). Bütün liste tek seferde gelir (en çok 500);
 * arama, süzme ve sıralama tarayıcıda yapılır (anında, ek istek yok). Seçimler adreste durur:
 * `?goster=dusen&kategori=<kimlik>&sirala=en-cok-dusen&ara=bisiklet`.
 * Geniş ekran: solda süzgeç (Göster, Kategori), başlığın sağında arama ve sıralama; satır = fotoğraf · ad + bilgi · sağa hizalı
 * fiyat sütunu (eklendiğindeki fiyata göre değişim YALNIZ burada) · işlemler. Telefon ayrı düşünülür: süzgeç yana kayan çipler,
 * fiyat adın altında, işlem sağ üstteki kalp. Bütün satır ilana götürür; işlem düğmeleri götürmez.
 */

const FILTERS = [
  { slug: 'tumu', label: 'Tümü' },
  { slug: 'dusen', label: 'Fiyatı düşenler' },
  { slug: 'tukenen', label: 'Tükenenler' },
] as const
type FilterSlug = (typeof FILTERS)[number]['slug']

const SORTS = [
  { slug: 'yeni', label: 'Son eklenen' },
  { slug: 'en-cok-dusen', label: 'En çok düşen' },
  { slug: 'fiyat-artan', label: 'Fiyat: düşükten yükseğe' },
  { slug: 'fiyat-azalan', label: 'Fiyat: yüksekten düşüğe' },
] as const
type SortSlug = (typeof SORTS)[number]['slug']

/** Arama kutusu bu kadar favoriden sonra görünür (az favoride göz zaten tarar) */
const SEARCH_FROM = 8

const priceDrop = (f: AvailableFavorite) =>
  f.price !== null && f.priceAtAdd !== null && f.price < f.priceAtAdd ? f.priceAtAdd - f.price : 0
const dropRatio = (f: AvailableFavorite) => (f.priceAtAdd ? priceDrop(f) / f.priceAtAdd : 0)

const MATCHERS: Record<FilterSlug, (f: AvailableFavorite) => boolean> = {
  tumu: () => true,
  dusen: (f) => priceDrop(f) > 0,
  tukenen: (f) => f.stock === 0,
}

export function FavoritesPage() {
  useDocumentTitle('Favorilerim')
  const list = useFavoriteList()
  const { hidden, remove } = useUndoableRemoval()
  const [params, setParams] = useSearchParams()
  const filter: FilterSlug = FILTERS.find((f) => f.slug === params.get('goster'))?.slug ?? 'tumu'
  const sort: SortSlug = SORTS.find((s) => s.slug === params.get('sirala'))?.slug ?? 'yeni'
  const category = params.get('kategori')
  const rawQuery = params.get('ara') ?? ''

  // Süzgeç, kategori ya da sıralama değişince sayfa baştan görünür: liste kısalınca sayfa ortasında kalınmasın (bilinçli karar).
  // Başlık zaten ekrandaysa sayfa oynamaz; aramada (her harfte) kaydırılmaz.
  // Hedef, liste YENİ seçimle çizildikten SONRA ama ekrana basılmadan ÖNCE hesaplanır ve tek seferde gidilir: yumuşak kaydırmada
  // kısalan sayfa önce en alta (alt bilgiye) düşüp oradan yukarı çıkıyordu (kullanıcı fark etti).
  const listRef = useRef<HTMLElement>(null)
  const pendingTop = useRef(false)
  const toListTop = () => {
    pendingTop.current = true
  }
  useLayoutEffect(() => {
    if (!pendingTop.current) return
    pendingTop.current = false
    // Hedef sayfa başlığı (başlık, sıralama, süzgeçler ve liste birlikte görünür); başlık yoksa listenin kendisi
    const el = listRef.current?.closest('main')?.querySelector('h1') ?? listRef.current
    if (!el) return
    // Başlık üst menünün AÇIK hâlinin altında kalsın: geniş ekranda kapsül sabittir ve aşağı kaydırınca katlanır (yukarı
    // dönünce açılır), yerini önündeki boşluk tutar (--header-space); dar ekranda yapışkan menünün kendi boyu
    const header = document.querySelector<HTMLElement>('.site-header')
    const space = header?.previousElementSibling instanceof HTMLElement ? header.previousElementSibling.offsetHeight : 0
    const offset = (space || header?.offsetHeight || 0) + 16
    const top = el.getBoundingClientRect().top
    if (top < offset) window.scrollTo({ top: Math.max(0, window.scrollY + top - offset), behavior: 'instant' })
  }, [params])
  const setParam = (key: string, value: string | null, replace = false) => {
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace, preventScrollReset: true },
    )
    if (key !== 'ara') toListTop()
  }

  const items = useMemo(() => (list.data?.items ?? []).filter((f) => !hidden.has(f.number)), [list.data, hidden])
  const available = useMemo(() => items.filter((f): f is AvailableFavorite => f.available), [items])
  const gone = useMemo(() => items.filter((f): f is UnavailableFavorite => !f.available), [items])
  // Arama kutusu az favoride gösterilmez; o zaman adreste kalmış arama da süzmez (kaldırılamayan gizli süzgeç olmasın)
  const q = available.length >= SEARCH_FROM ? rawQuery : ''

  const counts = {
    tumu: available.length,
    dusen: available.filter(MATCHERS.dusen).length,
    tukenen: available.filter(MATCHERS.tukenen).length,
  }
  const totalDrop = available.reduce((sum, f) => sum + priceDrop(f), 0)
  const filters = FILTERS.filter((f) => f.slug === 'tumu' || counts[f.slug] > 0 || filter === f.slug)

  // Kategori süzgecinin seçenekleri: favorilerdeki kategoriler, en kalabalık önce
  const categories = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; count: number }>()
    for (const f of available) {
      if (!f.categoryId || !f.categoryName) continue
      const c = byId.get(f.categoryId) ?? { id: f.categoryId, name: f.categoryName, count: 0 }
      c.count++
      byId.set(f.categoryId, c)
    }
    return [...byId.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'tr'))
  }, [available])
  const categoryName = categories.find((c) => c.id === category)?.name

  const shown = useMemo(() => {
    // Site aramasıyla aynı kural: yazılan her kelime başlıkta, markada ya da şehirde geçmeli (sırası önemsiz; "ı" = "i")
    const terms = foldForSearch(q).split(/\s+/).filter(Boolean)
    const rows = available.filter((f) => {
      if (!MATCHERS[filter](f)) return false
      if (category && f.categoryId !== category) return false
      const text = foldForSearch([f.title, f.brand, f.city].filter(Boolean).join(' '))
      return terms.every((t) => text.includes(t))
    })
    if (sort === 'yeni') return rows
    if (sort === 'en-cok-dusen') return [...rows].sort((a, b) => dropRatio(b) - dropRatio(a))
    // Fiyatsız ilan (eski kayıt) sıralamada sona
    const value = (f: AvailableFavorite) => f.price ?? (sort === 'fiyat-artan' ? Infinity : -Infinity)
    return [...rows].sort((a, b) => (sort === 'fiyat-artan' ? value(a) - value(b) : value(b) - value(a)))
  }, [available, filter, category, q, sort])

  const titleOf = (f: FavoriteItem) => f.title ?? `İlan no ${f.number}`
  const removeOne = (f: FavoriteItem) => remove([f.number], `“${titleOf(f)}” favorilerden çıkarıldı.`)

  return (
    <div className="pb-16">
      <header className="flex flex-wrap items-end justify-between gap-x-7 gap-y-4 pt-2 pb-4 sm:pt-1">
        <div className="min-w-0">
          <nav aria-label="Konum" className="text-[0.84rem] text-muted-foreground">
            <ol className="flex items-center gap-1.5">
              <li>
                <Link to="/" className="hover:text-foreground hover:underline">
                  Ana sayfa
                </Link>
              </li>
              <li aria-hidden>›</li>
              <li aria-current="page">Favorilerim</li>
            </ol>
          </nav>
          <h1 tabIndex={-1} className="mt-1.5 text-[1.75rem] leading-tight font-bold tracking-[-0.035em] outline-none sm:text-[2.125rem]">
            Favorilerim
          </h1>
          {list.data && items.length > 0 && (
            <p className="mt-1 text-[0.94rem] text-muted-foreground">
              {available.length} ilan
              {counts.dusen > 0 && (
                <>
                  {' · '}
                  <b className="font-semibold text-success-strong">{counts.dusen} ilanın fiyatı düştü</b>, toplam{' '}
                  <span className="tabular-nums">{formatPrice(totalDrop, 'TRY')}</span>
                </>
              )}
            </p>
          )}
        </div>

        {list.data && available.length > 0 && (
          <div className="flex w-full items-center gap-2 lg:w-auto lg:gap-2.5">
            {available.length >= SEARCH_FROM && <FavoriteSearch value={q} onChange={(v) => setParam('ara', v.trim() ? v : null, true)} />}
            <label className={cn(FIELD, 'shrink-0 pr-1.5 pl-3 text-[0.94rem]', available.length < SEARCH_FROM && 'ml-auto')}>
              <span className="text-muted-foreground max-sm:sr-only">Sırala</span>
              <select
                aria-label="Sırala"
                value={sort}
                onChange={(e) => setParam('sirala', e.target.value === 'yeni' ? null : e.target.value)}
                className="h-full max-w-[9.5rem] cursor-pointer bg-transparent font-semibold outline-none sm:max-w-none"
              >
                {SORTS.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </header>

      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError ? (
        <div
          role="alert"
          className="mt-2 flex flex-wrap items-center gap-3 rounded-md bg-destructive-soft px-4 py-3.5 text-destructive-strong ring-1 ring-destructive/20"
        >
          <TriangleAlertIcon className="size-5 shrink-0 text-destructive" aria-hidden />
          <p className="min-w-0 flex-1">
            <b className="font-semibold">Favorileriniz yüklenemedi.</b> Bağlantınızı kontrol edip yeniden deneyin.
          </p>
          <Button variant="outline" onClick={() => void list.refetch()} disabled={list.isFetching}>
            Yeniden dene
          </Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyFavorites />
      ) : (
        <div className="grid grid-cols-1 gap-x-8 lg:grid-cols-[13.5rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-x-11">
          {/* Geniş ekranda sol sütun; telefonda ve tablette çipler */}
          <aside aria-label="Süzgeç" className="hidden lg:block">
            <div className="sticky top-[calc(var(--header-space)+1.25rem)] border-t">
              <FilterGroup title="Göster">
                {filters.map((f) => (
                  <li key={f.slug}>
                    <button
                      type="button"
                      aria-pressed={filter === f.slug}
                      onClick={() => setParam('goster', f.slug === 'tumu' ? null : f.slug)}
                      className={OPTION}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {f.slug === 'dusen' && <Dot className="bg-success" />}
                        {f.slug === 'tukenen' && <Dot className="bg-destructive" />}
                        {f.label}
                      </span>
                      <Count>{counts[f.slug]}</Count>
                    </button>
                  </li>
                ))}
                {gone.length > 0 && (
                  <li>
                    <a href="#yayinda-olmayanlar" className={OPTION}>
                      Yayında olmayanlar
                      <Count>{gone.length}</Count>
                    </a>
                  </li>
                )}
              </FilterGroup>
              {categories.length > 1 && (
                <FilterGroup title="Kategori">
                  <li>
                    <button type="button" aria-pressed={!category} onClick={() => setParam('kategori', null)} className={OPTION}>
                      Tüm kategoriler
                      <Count>{available.length}</Count>
                    </button>
                  </li>
                  {categories.map((c) => (
                    <li key={c.id}>
                      <button type="button" aria-pressed={category === c.id} onClick={() => setParam('kategori', c.id)} className={OPTION}>
                        <span className="truncate">{c.name}</span>
                        <Count>{c.count}</Count>
                      </button>
                    </li>
                  ))}
                </FilterGroup>
              )}
            </div>
          </aside>

          <section ref={listRef} aria-label="Favori ilanlar" className="min-w-0">
            <div
              role="group"
              aria-label="Göster"
              className="relative -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:hidden [&::-webkit-scrollbar]:hidden"
            >
              {/* Geniş ekranda seçilen kategori dar ekranda da kaldırılabilsin */}
              {categoryName && (
                <button
                  type="button"
                  onClick={() => setParam('kategori', null)}
                  className="flex h-9.5 shrink-0 items-center gap-1.5 rounded-full border border-foreground bg-foreground px-3.5 text-sm whitespace-nowrap text-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {categoryName}
                  <XIcon className="size-3.5" aria-hidden />
                  <span className="sr-only">kategori süzgecini kaldır</span>
                </button>
              )}
              {filters.map((f) => (
                <button
                  key={f.slug}
                  type="button"
                  aria-pressed={filter === f.slug}
                  onClick={() => setParam('goster', f.slug === 'tumu' ? null : f.slug)}
                  className="h-9.5 shrink-0 rounded-full border border-input bg-card px-3.5 text-sm whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background"
                >
                  {f.label} <span className="tabular-nums opacity-70">{counts[f.slug]}</span>
                </button>
              ))}
            </div>

            {available.length === 0 ? (
              <p className="border-t py-8 text-muted-foreground">Yayında olan favoriniz kalmadı.</p>
            ) : shown.length === 0 ? (
              <div className="flex flex-col items-start gap-3 border-t py-8 text-muted-foreground">
                <p className="flex items-center gap-2">
                  <SearchXIcon className="size-5" aria-hidden />
                  {q.trim() ? `“${q.trim()}” ile eşleşen favori yok.` : 'Bu seçimde favori yok.'}
                </p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setParams(new URLSearchParams(sort === 'yeni' ? {} : { sirala: sort }), { preventScrollReset: true })
                    toListTop()
                  }}
                >
                  Bütün favorileri göster
                </Button>
              </div>
            ) : (
              <ul className="border-t">
                {shown.map((f) => (
                  <FavoriteRow key={f.number} item={f} onRemove={() => removeOne(f)} />
                ))}
              </ul>
            )}

            {gone.length > 0 && (
              <section id="yayinda-olmayanlar" aria-labelledby="gone-heading" className="mt-10 scroll-mt-[calc(var(--header-space)+1rem)]">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 id="gone-heading" className="text-[1.06rem] font-semibold tracking-tight">
                    Artık yayında olmayanlar <span className="ml-1 font-normal text-muted-foreground tabular-nums">{gone.length}</span>
                  </h2>
                  {gone.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        remove(
                          gone.map((g) => g.number),
                          `Yayında olmayan ${gone.length} ilan listeden çıkarıldı.`,
                        )
                      }
                      className="rounded-sm text-sm font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                      Hepsini çıkar
                    </button>
                  )}
                </div>
                <ul className="border-t">
                  {gone.map((g) => (
                    <GoneRow key={g.number} item={g} title={titleOf(g)} onRemove={() => removeOne(g)} />
                  ))}
                </ul>
              </section>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

/** Arama, sıralama: aynı yükseklik, çerçeve ve odak halkası */
const FIELD =
  'flex h-10.5 items-center gap-2 rounded-md border border-input bg-card transition-colors hover:border-foreground/25 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 max-md:h-11'

/** Sol sütundaki seçenek (Göster ve Kategori aynı) */
const OPTION =
  'flex h-9.5 w-full items-center justify-between gap-3 rounded-md px-2.5 text-left text-[0.94rem] text-foreground/85 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-accent aria-pressed:font-semibold aria-pressed:text-accent-foreground'

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-b pt-4 pb-4.5">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      <ul className="-mx-2.5 space-y-0.5">{children}</ul>
    </div>
  )
}

const Count = ({ children }: { children: React.ReactNode }) => (
  <span className="shrink-0 text-[0.8rem] font-normal text-muted-foreground tabular-nums">{children}</span>
)

/**
 * Favorilerde arama: yazdıkça süzer (adres de güncellenir, geri tuşu geçmişi şişmez). Adres dışarıdan değişirse ("Bütün
 * favorileri göster", geri / ileri tuşu) kutu da ona uyar.
 */
function FavoriteSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  const [synced, setSynced] = useState(value)
  if (value !== synced) {
    setSynced(value)
    if (value.trim() !== text.trim()) setText(value)
  }
  return (
    <label className={cn(FIELD, 'min-w-0 flex-1 px-3 lg:w-[21rem] lg:flex-none')}>
      <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="sr-only">Favorilerinizde ara</span>
      <input
        type="search"
        value={text}
        placeholder="Favori ara"
        onChange={(e) => {
          setText(e.target.value)
          onChange(e.target.value)
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-[0.94rem] outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {text && (
        <button
          type="button"
          aria-label="Aramayı temizle"
          onClick={() => {
            setText('')
            onChange('')
          }}
          className="-mr-1.5 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      )}
    </label>
  )
}

/**
 * Satır. Telefon (md altı): fotoğraf | ad, bilgi, fiyat | kalp. Tablet ve üstü: fotoğraf | ad, bilgi, eklenme | fiyat sütunu |
 * işlemler. Fotoğraf telefonda üç satır boyunca durur; boş kalan yer son satıra gider (ad ile fiyat arasında boşluk açılmaz).
 */
const ROW =
  'group/row relative grid grid-cols-[6rem_minmax(0,1fr)_2.75rem] grid-rows-[auto_auto_1fr] items-start gap-x-3.5 border-b py-3.5 transition-colors md:grid-cols-[7rem_minmax(0,1fr)_10rem_auto] md:grid-rows-1 md:items-center md:gap-x-5 md:py-4 md:hover:bg-muted/40 lg:grid-cols-[8rem_minmax(0,1fr)_11.5rem_auto] lg:gap-x-6.5'

function FavoriteRow({ item: f, onRemove }: { item: AvailableFavorite; onRemove: () => void }) {
  const out = f.stock === 0
  // Sepete yalnız stoklu ve TL fiyatlı ilan girer (sunucu kuralı, karar #83)
  const purchasable = !out && f.price !== null && f.currency === 'TRY'
  const meta = [f.condition && ITEM_CONDITION_LABELS[f.condition], f.city, f.brand].filter(Boolean)
  return (
    <li className={ROW}>
      <div className="row-span-3 aspect-square overflow-hidden rounded-md bg-muted ring-1 ring-foreground/5 ring-inset md:row-span-1">
        {f.coverThumbUrl ? (
          <img
            src={f.coverThumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className={cn(
              'size-full object-cover transition-transform duration-500 ease-[cubic-bezier(.22,1,.36,1)] md:group-hover/row:scale-[1.03]',
              out && 'opacity-70 grayscale-[.65]',
            )}
          />
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">
            <ImageIcon className="size-5" aria-hidden />
          </span>
        )}
      </div>

      <div className="min-w-0 space-y-1 md:space-y-1.5">
        <h3 className="line-clamp-2 text-[0.97rem] leading-snug font-semibold tracking-[-0.01em] break-words md:text-[1.06rem]">
          <Link
            to={listingHref(f.number)}
            className="outline-none group-hover/row:underline group-hover/row:underline-offset-3 focus-visible:underline after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-md focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
          >
            {f.title}
          </Link>
        </h3>
        {meta.length > 0 && <p className="truncate text-[0.84rem] text-muted-foreground md:text-[0.9rem]">{meta.join(' · ')}</p>}
        {out && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.84rem] font-semibold">
            <span className="flex items-center gap-1.5 text-destructive-strong">
              <Dot className="bg-destructive" />
              Tükendi
            </span>
            {/* Telefonda işlem sütunu yok: bağlantı burada; geniş ekranda işlem sütununda düğme olarak */}
            {f.categoryId && <SimilarLink categoryId={f.categoryId} className="md:hidden" />}
          </p>
        )}
        <p className="hidden text-[0.8rem] text-muted-foreground md:block">{addedLabel(f.addedAt)}</p>
      </div>


      <PriceCell favorite={f} />
      {purchasable && (
        <div className="relative z-10 col-start-2 row-start-3 mt-2.5 md:hidden">
          <FavoriteCartButton number={f.number} title={f.title} className="h-9" />
        </div>
      )}

      <div className="relative z-10 col-start-3 row-start-1 -mt-1.5 -mr-2 flex flex-col items-stretch gap-1.5 md:col-start-auto md:row-start-auto md:m-0 md:min-w-[7.5rem]">
        {/* Sepete ekle (karar #83): geniş ekranda işlem sütununda; telefonda fiyatın altında (aşağıda) */}
        {purchasable && <FavoriteCartButton number={f.number} title={f.title} className="hidden md:inline-flex" />}
        {out && f.categoryId && (
          <Button asChild variant="outline" className="hidden h-10 md:flex">
            <Link to={categorySearchHref(f.categoryId)}>Benzerlerini gör</Link>
          </Button>
        )}
        <button
          type="button"
          aria-label={`Favorilerden kaldır: ${f.title}`}
          onClick={(e) => {
            focusNeighbour(e.currentTarget)
            onRemove()
          }}
          className="grid size-11 place-items-center rounded-md text-favorite outline-none hover:bg-favorite-soft focus-visible:ring-3 focus-visible:ring-ring/50 md:flex md:h-9 md:w-auto md:items-center md:justify-center md:gap-1.5 md:px-2.5 md:text-[0.88rem] md:font-medium md:text-muted-foreground md:hover:text-favorite-strong"
        >
          <HeartIcon className="size-5 fill-current md:hidden" aria-hidden />
          <HeartOffIcon className="hidden size-4 md:block" aria-hidden />
          <span className="hidden md:inline">Kaldır</span>
        </button>
      </div>
    </li>
  )
}

/**
 * Fiyat ve eklendiğindeki fiyata göre değişim (tek yerde): düştüyse üstü çizili eski fiyat + yeşil "↓ 1.600 TL düştü · %10",
 * arttıysa "Eklerken …" + "↑ … arttı", değişmediyse (geniş ekranda) "Eklediğinizden beri aynı". Eklenme fiyatı kaydedilmeden önce
 * eklenmiş favoride (priceAtAdd null) değişim yazılmaz.
 */
function PriceCell({ favorite: f }: { favorite: AvailableFavorite }) {
  const drop = priceDrop(f)
  const rise = f.price !== null && f.priceAtAdd !== null && f.price > f.priceAtAdd ? f.price - f.priceAtAdd : 0
  return (
    <div className="col-start-2 row-start-2 mt-2 flex flex-col items-start gap-1 tabular-nums md:col-start-auto md:row-start-auto md:mt-0 md:items-end md:gap-1.5 md:text-right">
      <p
        className={cn('text-[1.125rem] leading-none font-bold tracking-tight md:text-[1.375rem]', f.stock === 0 && 'text-muted-foreground')}
      >
        {formatPrice(f.price, f.currency)}
      </p>
      {drop > 0 ? (
        <>
          <p className="text-[0.84rem] text-muted-foreground">
            <span className="sr-only">Eklediğinizde </span>
            <s>{formatPrice(f.priceAtAdd, f.currency)}</s>
          </p>
          <p className="flex items-center gap-1 rounded-sm bg-success-soft px-1.5 py-0.5 text-[0.78rem] font-bold whitespace-nowrap text-success-strong">
            <ArrowDownIcon className="size-3.5" aria-hidden strokeWidth={2.5} />
            {formatPrice(drop, f.currency)} düştü · {dropPercent(f)}
          </p>
        </>
      ) : rise > 0 ? (
        <>
          <p className="text-[0.84rem] text-muted-foreground">Eklerken {formatPrice(f.priceAtAdd, f.currency)}</p>
          <p className="flex items-center gap-1 text-[0.8rem] font-semibold whitespace-nowrap text-foreground/80">
            <ArrowUpIcon className="size-3.5" aria-hidden strokeWidth={2.3} />
            {formatPrice(rise, f.currency)} arttı
          </p>
        </>
      ) : (
        f.priceAtAdd !== null && <p className="hidden text-[0.8rem] text-muted-foreground md:block">Eklediğinizden beri aynı</p>
      )}
    </div>
  )
}

/** Düşüş yüzdesi; %1'in altı yuvarlanıp büyütülmez (10.000 TL'den 9.999 TL'ye düşen ürün "%1" değil) */
function dropPercent(f: AvailableFavorite) {
  const pct = dropRatio(f) * 100
  return pct < 1 ? "%1'den az" : `%${Math.round(pct)}`
}

/** "3 gün önce eklendi"; bir aydan eskiyse tarihiyle */
function addedLabel(iso: string) {
  const old = Date.now() - new Date(iso).getTime() >= 30 * 86_400_000
  return old ? `${formatDate(iso)} tarihinde eklendi` : `${capitalize(formatRelative(iso))} eklendi`
}

const Dot = ({ className }: { className: string }) => <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', className)} />

/** Satırın bağlantısının üstünde durur (z-10): aynı kategorideki yayında ilanlar */
function SimilarLink({ categoryId, className }: { categoryId: string; className?: string }) {
  return (
    <Link
      to={categorySearchHref(categoryId)}
      className={cn(
        'relative z-10 flex items-center gap-1 rounded-sm font-semibold whitespace-nowrap text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50',
        className,
      )}
    >
      Benzerlerini gör
      <ArrowRightIcon className="size-3.5" aria-hidden />
    </Link>
  )
}

function GoneRow({ item: g, title, onRemove }: { item: UnavailableFavorite; title: string; onRemove: () => void }) {
  return (
    <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2 border-b py-3.5 md:grid-cols-[4rem_minmax(0,1fr)_auto] md:gap-x-5">
      <span className="grid size-13 place-items-center rounded-md bg-muted text-muted-foreground md:size-16" aria-hidden>
        <BanIcon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-[0.94rem] font-medium break-words text-foreground/75">{title}</p>
        <p className="mt-0.5 text-[0.8rem] text-muted-foreground">
          Satıcı ilanı kaldırdı ya da ilan yayından alındı · {formatRelative(g.addedAt)} eklendi
        </p>
      </div>
      <div className="col-start-2 flex items-center gap-4 text-[0.88rem] md:col-start-auto">
        {g.categoryId && <SimilarLink categoryId={g.categoryId} />}
        <Button
          variant="outline"
          size="sm"
          onClick={(e) => {
            focusNeighbour(e.currentTarget)
            onRemove()
          }}
          aria-label={`Listeden çıkar: ${title}`}
        >
          Listeden çıkar
        </Button>
      </div>
    </li>
  )
}

/** Boş liste: kısa açıklama + aramaya bağlantı + gerçek son ilanlar (doğal bir keşif başlangıcı) */
function EmptyFavorites() {
  const latest = useLatestListings()
  const items = latest.data?.items.slice(0, 4)
  return (
    <div className="mt-2">
      <div className="mx-auto max-w-md py-10 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-md bg-favorite-soft text-favorite" aria-hidden>
          <HeartIcon className="size-7" />
        </span>
        <h2 className="mt-5 text-xl font-semibold tracking-tight">Favori listeniz boş</h2>
        <Button asChild size="lg" className="mt-6 h-11 px-5">
          <Link to="/ilanlar">İlanlara göz at</Link>
        </Button>
      </div>
      {(latest.isPending || (items && items.length > 0)) && (
        <section aria-labelledby="latest-heading" className="border-t pt-8">
          <h2 id="latest-heading" className="mb-5 text-lg font-semibold tracking-tight">
            Son eklenen ilanlar
          </h2>
          <ul className="grid grid-cols-2 gap-x-3.5 gap-y-7 md:grid-cols-4 md:gap-x-5">
            {(items ?? Array.from({ length: 4 }, () => null)).map((l, i) => (
              <li key={l?.id ?? i} className="flex min-w-0">
                {l ? <ListingTile listing={l} /> : <ListingTileSkeleton />}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function ListSkeleton() {
  return (
    <div
      aria-busy
      aria-label="Yükleniyor"
      className="grid grid-cols-1 gap-x-8 lg:grid-cols-[13.5rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-x-11"
    >
      <div className="hidden lg:block" />
      <ul className="border-t">
        {Array.from({ length: 5 }, (_, i) => (
          <li key={i} className={ROW}>
            <span className="row-span-3 aspect-square animate-pulse rounded-md bg-muted md:row-span-1" />
            <span className="space-y-2">
              <span className="block h-4 w-3/4 animate-pulse rounded-sm bg-muted" />
              <span className="block h-3 w-1/3 animate-pulse rounded-sm bg-muted" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Satır kalkınca klavye odağı sayfanın başına düşmesin: sonraki (yoksa önceki) satırın aynı düğmesine geçer; liste boşaldıysa
 * sayfa başlığına. Satır bir sonraki çizimde kalktığı için odak bir kare sonra taşınır.
 */
function focusNeighbour(button: HTMLElement) {
  const row = button.closest('li')
  const neighbour = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector<HTMLElement>('button[aria-label]')
  requestAnimationFrame(() => (neighbour ?? document.querySelector<HTMLElement>('main h1'))?.focus())
}

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1)
