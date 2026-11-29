import { useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import type { UseQueryResult } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronLeftIcon, MapPinIcon, SearchIcon, XIcon } from 'lucide-react'
import {
  CITIES_BY_NAME,
  PRICE_BUCKET_EDGES,
  SEARCH_BRANDS_MAX,
  SEARCH_DAYS,
  SEARCH_DAYS_LABELS,
  cityByCode,
  foldForSearch,
  priceRangeTextSchema,
  type BrandFacet,
  type CategoryOption,
  type SearchFacets,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  clearedFilters,
  findCategory,
  hasFilters,
  hasPrice,
  searchPageHref,
  withFilter,
  type AppliedFilter,
  type SearchFilters,
} from './search-params'

/*
 * İlan Ara süzgeçleri (karar #52, #69, #71): kategori, şehir, marka, fiyat, yayın tarihi. Masaüstünde sonuçların solunda,
 * telefonda alttan açılan çekmecede (aynı panel). Her seçeneğin yanında, seçilirse kaç ilan kalacağı yazar (sunucunun
 * `facets` sayıları); sonuç getirmeyecek seçenek sönüktür. Seçim hemen uygulanır ve adrese yazılır; sayfa zıplamaz.
 */

/** Sunucudan gelen seçenekler: 1. sayfanın `facets` ve `brands` alanı (yüklenirken yok, sayılar yazılmaz) */
export interface FilterOptions {
  facets: SearchFacets | null
  brands: BrandFacet[]
}

/** Süzgeç değiştir: adres değişir, 1. sayfaya dönülür, kaydırma yerinde kalır */
function useApply(filters: SearchFilters) {
  const navigate = useNavigate()
  return (change: Partial<SearchFilters>) =>
    navigate(searchPageHref(withFilter(filters, change)), { preventScrollReset: true })
}

export function FilterPanel({
  filters,
  categories,
  options,
}: {
  filters: SearchFilters
  /** Kategori sorgusu (yükleniyor / hata / veri) */
  categories: UseQueryResult<CategoryOption[]>
  options: FilterOptions | undefined
}) {
  return (
    <div className="divide-y">
      <CategoryFilter filters={filters} categories={categories} counts={options?.facets?.categories} />
      <CityFilter filters={filters} facets={options?.facets ?? null} />
      <BrandFilter filters={filters} brands={options?.brands} />
      <PriceFilter
        // Adres değişince (temizle, geri tuşu, kaydırıcı) form yeni değerlerle baştan kurulur
        key={`${filters.min}-${filters.max}`}
        filters={filters}
        buckets={options?.facets?.prices}
      />
      <DateFilter filters={filters} counts={options?.facets?.days} />
    </div>
  )
}

/** Bölüm: başlık solda, seçim varsa sağda "Temizle" (yalnız o süzgeci kaldırır) */
function Section({
  title,
  clearHref,
  children,
}: {
  title: string
  clearHref?: string
  children: React.ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="space-y-2.5 py-4 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-[0.95rem] font-semibold">
          {title}
        </h2>
        {clearHref && (
          <Link
            to={clearHref}
            preventScrollReset
            aria-label={`${title} seçimini temizle`}
            className="text-[0.8rem] font-semibold text-primary underline-offset-2 hover:underline"
          >
            Temizle
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

/** Seçenek satırı: ad solda, ilan sayısı sağda */
const ROW =
  'flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
const Count = ({ n }: { n: number | undefined }) =>
  n === undefined ? null : <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{n}</span>

function CategoryFilter({
  filters,
  categories: query,
  counts,
}: {
  filters: SearchFilters
  categories: UseQueryResult<CategoryOption[]>
  counts: Record<string, number> | undefined
}) {
  const categories = query.data
  const selected = findCategory(categories, filters.kategori)
  const href = (id: string | undefined) => searchPageHref(withFilter(filters, { kategori: id }))
  const item = (id: string, label: string, active: boolean, sub = false) => {
    const n = counts ? (counts[id] ?? 0) : undefined
    const cls = cn(ROW, sub && 'pl-5', active ? 'bg-primary/8 font-semibold text-primary' : 'text-foreground/85')
    // İlan getirmeyecek kategori bağlantı değildir (çıkmaz sokak olmasın); seçiliyse kaldırılabilsin diye bağlantı kalır
    return (
      <li key={id}>
        {n === 0 && !active ? (
          <span className={cn(cls, 'text-muted-foreground/60')}>
            <span className="min-w-0 truncate">{label}</span>
            <Count n={n} />
          </span>
        ) : (
          <Link to={href(id)} preventScrollReset aria-current={active ? 'true' : undefined} className={cn(cls, !active && 'hover:bg-muted')}>
            <span className="min-w-0 truncate">{label}</span>
            <Count n={n} />
          </Link>
        )}
      </li>
    )
  }

  return (
    <Section title="Kategori" clearHref={filters.kategori ? href(undefined) : undefined}>
      {query.isError ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Kategoriler yüklenemedi.</p>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Tekrar dene
          </Button>
        </div>
      ) : !categories ? (
        <div className="space-y-2" aria-hidden>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-6 animate-pulse rounded bg-muted" />
          ))}
        </div>
      ) : selected ? (
        <div className="-mx-2">
          <Link
            to={href(undefined)}
            preventScrollReset
            className="mb-1 inline-flex items-center gap-1 px-2 text-[0.85rem] font-semibold text-muted-foreground hover:text-foreground"
          >
            <ChevronLeftIcon className="size-4" aria-hidden />
            Tüm kategoriler
          </Link>
          <ul className="space-y-0.5">
            {item(selected.main.id, selected.main.name, !selected.child)}
            {selected.main.children.map((c) => item(c.id, c.name, selected.child?.id === c.id, true))}
          </ul>
        </div>
      ) : (
        <ul className="-mx-2 space-y-0.5">{categories.map((main) => item(main.id, main.name, false))}</ul>
      )}
    </Section>
  )
}

/**
 * Şehir: en çok ilanı olan iller tek tıkla seçilir; öbür iller arama kutusundan (81 il, ok tuşları + Enter).
 * Kutu ARIA "combobox" kalıbında: liste kutunun altında açılır, seçili satır `aria-activedescendant` ile duyurulur.
 */
function CityFilter({ filters, facets }: { filters: SearchFilters; facets: SearchFacets | null }) {
  const apply = useApply(filters)
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const counts = new Map(facets?.cities.map((c) => [c.code, c.count]))
  const typed = foldForSearch(text.trim())
  const matches = typed
    ? CITIES_BY_NAME.filter((c) => foldForSearch(c.name).startsWith(typed) || String(c.code) === typed)
    : CITIES_BY_NAME
  const choose = (code: number) => {
    setText('')
    setOpen(false)
    apply({ sehir: code })
  }
  const selected = filters.sehir !== undefined ? cityByCode(filters.sehir) : undefined
  // Hızlı seçim: sunucunun en kalabalık illeri (seçili il her zaman içinde)
  const quick = facets?.cities ?? (selected ? [{ code: selected.code, name: selected.name, count: undefined }] : [])

  return (
    <Section title="Şehir" clearHref={selected ? searchPageHref(withFilter(filters, { sehir: undefined })) : undefined}>
      <div className="relative">
        <div className="flex h-10 items-center gap-2 rounded-md border border-input bg-card px-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <MapPinIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            role="combobox"
            aria-label="İl ara"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={open && matches[active] ? `${id}-${matches[active].code}` : undefined}
            placeholder="İl ara (81 il)"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setActive(0)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                setOpen(true)
                setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % Math.max(1, matches.length))
              } else if (e.key === 'Enter' && open && matches[active]) {
                e.preventDefault()
                choose(matches[active].code)
              } else if (e.key === 'Escape') {
                setOpen(false)
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>
        {open && (
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label="İller"
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-md bg-popover p-1 text-sm shadow-lg ring-1 ring-foreground/10"
          >
            {matches.length === 0 ? (
              <li className="px-2 py-1.5 text-muted-foreground">“{text.trim()}” diye bir il yok</li>
            ) : (
              matches.map((c, i) => (
                <li
                  key={c.code}
                  id={`${id}-${c.code}`}
                  role="option"
                  aria-selected={i === active}
                  // Tıklama kutunun odağını almadan seçer (onBlur listeyi kapatmadan önce)
                  onMouseDown={(e) => {
                    e.preventDefault()
                    choose(c.code)
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={cn('flex cursor-pointer justify-between rounded-sm px-2 py-1.5', i === active && 'bg-muted')}
                >
                  <span>{c.name}</span>
                  {counts.has(c.code) && <span className="text-xs text-muted-foreground">{counts.get(c.code)} ilan</span>}
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {quick.length > 0 && (
        <fieldset className="-mx-2 space-y-0.5">
          <legend className="sr-only">En çok ilanı olan iller</legend>
          {quick.map((c) => (
            <label
              key={c.code}
              className={cn(
                ROW,
                'cursor-pointer hover:bg-muted',
                filters.sehir === c.code ? 'font-semibold text-primary' : 'text-foreground/85',
                c.count === 0 && filters.sehir !== c.code && 'text-muted-foreground/60',
              )}
            >
              <input
                type="radio"
                name={`${id}-sehir`}
                checked={filters.sehir === c.code}
                onChange={() => apply({ sehir: c.code })}
                className="size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 truncate">{c.name}</span>
              <Count n={c.count} />
            </label>
          ))}
        </fieldset>
      )}
    </Section>
  )
}

/** Gösterilen marka sayısı; fazlası "Tümünü göster" ile açılır (liste uzayıp alttaki süzgeçleri itmesin) */
const BRANDS_SHOWN = 6

function BrandFilter({ filters, brands }: { filters: SearchFilters; brands: BrandFacet[] | undefined }) {
  const apply = useApply(filters)
  const [all, setAll] = useState(false)
  const [text, setText] = useState('')
  const brandLimitId = useId()
  if (!brands) return null
  // Üst sınır seçim anında görünür: 10 marka seçiliyken seçilmemiş kutular kapanır, nedeni yazar.
  // Yoksa 11. seçim adreste görünür ama sorguya girmez (adres, ekran ve sonuç birbirini tutmaz).
  const full = filters.marka.length >= SEARCH_BRANDS_MAX
  const toggle = (key: string, on: boolean) => {
    if (on && full) return
    apply({ marka: on ? [...filters.marka, key] : filters.marka.filter((k) => k !== key) })
  }
  const typed = foldForSearch(text.trim())
  let list = typed ? brands.filter((b) => foldForSearch(b.label).includes(typed)) : brands
  // Seçili markalar başta kalır: kısa listede de görünür, kaldırılabilir
  if (!typed && !all) {
    list = [...list.filter((b) => filters.marka.includes(b.key)), ...list.filter((b) => !filters.marka.includes(b.key))].slice(
      0,
      Math.max(BRANDS_SHOWN, filters.marka.length),
    )
  }

  return (
    <Section title="Marka" clearHref={filters.marka.length > 0 ? searchPageHref(withFilter(filters, { marka: [] })) : undefined}>
      {brands.length === 0 ? (
        <p className="text-sm text-muted-foreground">Bu aramada markası yazılmış ilan yok.</p>
      ) : (
        <>
          {brands.length > BRANDS_SHOWN && (
            <div className="flex h-9 items-center gap-2 rounded-md bg-muted px-2.5">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <input
                type="search"
                aria-label="Marka ara"
                placeholder="Marka ara"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
          )}
          <div className="-mx-2 space-y-0.5">
            {list.length === 0 && <p className="px-2 text-sm text-muted-foreground">Eşleşen marka yok.</p>}
            {list.map((b) => {
              const on = filters.marka.includes(b.key)
              const locked = full && !on
              return (
                <label
                  key={b.key}
                  className={cn(
                    ROW,
                    'relative',
                    locked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-muted',
                    b.count === 0 && !on ? 'text-muted-foreground/60' : 'text-foreground/85',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={locked}
                    aria-describedby={locked ? brandLimitId : undefined}
                    onChange={(e) => toggle(b.key, e.target.checked)}
                    className="peer absolute top-1/2 left-2 size-4 -translate-y-1/2 cursor-pointer opacity-0 disabled:cursor-not-allowed"
                  />
                  <span
                    aria-hidden
                    className="grid size-4 shrink-0 place-items-center rounded-[4px] ring-[1.5px] ring-muted-foreground/50 ring-inset transition-colors peer-checked:bg-primary peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
                  >
                    <svg viewBox="0 0 18 18" className="search-check size-full fill-none stroke-primary-foreground stroke-[2.4]">
                      <path d="M4.5 9.5 7.5 12.5 13.5 6" />
                    </svg>
                  </span>
                  <span className="min-w-0 truncate">{b.label}</span>
                  <Count n={b.count} />
                </label>
              )
            })}
          </div>
          {full && (
            <p id={brandLimitId} role="status" className="text-xs text-warning-strong">
              En fazla {SEARCH_BRANDS_MAX} marka seçilebilir. Başka marka için seçilenlerden birini kaldırın.
            </p>
          )}
          {brands.length > BRANDS_SHOWN && !typed && (
            <button type="button" onClick={() => setAll((v) => !v)} className="text-sm font-semibold text-primary hover:underline">
              {all ? 'Daha az göster' : `Tümünü göster (${brands.length})`}
            </button>
          )}
        </>
      )}
    </Section>
  )
}

const EDGES = PRICE_BUCKET_EDGES
/** Kaydırıcının en sağı: "üst sınır yok" */
const TOP = EDGES.length
/** Bu kadardan az ilanda dağılım grafiği anlamsız (boşluklu çubuklar): yalnız kutular kalır */
const HISTOGRAM_MIN = 10
const amount = new Intl.NumberFormat('tr-TR')

/** Fiyat sınırının kaydırıcıdaki yeri: en yakın dilim sınırı (yazılan değer yuvarlanmaz, yalnız tutamak oraya oturur) */
const lowerStep = (min: number | undefined) => (min === undefined ? 0 : Math.max(0, EDGES.findLastIndex((e) => e <= min)))
const upperStep = (max: number | undefined) => {
  if (max === undefined) return TOP
  const i = EDGES.findIndex((e) => e >= max)
  return i < 0 ? TOP : Math.max(1, i)
}

/**
 * Fiyat: dağılım grafiği + iki uçlu kaydırıcı (yuvarlak sınırlara oturur, bırakınca uygulanır) ve elle yazılan aralık
 * (ortak şemayla doğrulanır: eksi olamaz, en yüksek ≥ en düşük). Grafik, fiyat DIŞINDAKİ süzgeçlere uyan ilanlardır.
 */
function PriceFilter({ filters, buckets }: { filters: SearchFilters; buckets: number[] | undefined }) {
  const apply = useApply(filters)
  const id = useId()
  const [range, setRange] = useState(() => [lowerStep(filters.min), upperStep(filters.max)] as const)
  const [a, b] = range
  const total = buckets?.reduce((s, n) => s + n, 0) ?? 0
  const peak = Math.max(1, ...(buckets ?? [0]))
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm({
    // Türkçe yazımla okunur, tam TL ister ("19,99" hata, "1.500" = 1500); aralık kuralları arama uç noktasıyla aynı
    resolver: zodResolver(priceRangeTextSchema),
    defaultValues: { minPrice: filters.min?.toString() ?? '', maxPrice: filters.max?.toString() ?? '' },
  })
  // Rakam ve ayırıcılar kalır, yazılan sessizce başka sayıya dönmez ("19,99" eskiden virgülü silinip 1999 oluyordu)
  const amountField = (name: 'minPrice' | 'maxPrice') => ({
    ...register(name),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValue(name, e.target.value.replace(/[^\d.,]/g, '').slice(0, 14)),
  })
  const error = errors.minPrice?.message ?? errors.maxPrice?.message
  const errorId = `${id}-error`
  // Kaydırırken kutular canlı değişir; bırakınca uygulanır. Yalnız OYNAYAN uç değişir: Tab ile üstüne gelmek, tıklayıp
  // bırakmak ya da öbür ucu kaydırmak, elle yazılmış sınırı (1.200 / 4.500) en yakın basamağa (1.000 / 5.000) çevirmez.
  const moved = useRef({ lo: false, hi: false })
  const slide = (next: readonly [number, number]) => {
    const lo = Math.min(next[0], next[1] - 1)
    const hi = Math.max(next[1], lo + 1)
    if (lo !== a) {
      moved.current.lo = true
      setValue('minPrice', lo > 0 ? String(EDGES[lo]) : '')
    }
    if (hi !== b) {
      moved.current.hi = true
      setValue('maxPrice', hi < TOP ? String(EDGES[hi]) : '')
    }
    setRange([lo, hi])
  }
  const commit = () => {
    const { lo, hi } = moved.current
    if (!lo && !hi) return
    moved.current = { lo: false, hi: false }
    apply({
      min: lo ? (a > 0 ? EDGES[a] : undefined) : filters.min,
      max: hi ? (b < TOP ? EDGES[b] : undefined) : filters.max,
    })
  }

  return (
    <Section title="Fiyat" clearHref={hasPrice(filters) ? searchPageHref(withFilter(filters, { min: undefined, max: undefined })) : undefined}>
      {buckets && total >= HISTOGRAM_MIN && (
        <div className="pt-1">
          <div className="search-histogram flex h-14 items-end gap-0.5" aria-hidden>
            {buckets.map((n, i) => (
              <span
                key={i}
                className={cn('h-full flex-1 rounded-t-[2px]', i >= a && i < b ? 'bg-primary' : 'bg-border')}
                style={{ transform: `scaleY(${Math.max(0.05, n / peak)})` }}
              />
            ))}
          </div>
          <div className="relative -mt-2.5 h-5">
            <span aria-hidden className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-border" />
            <span
              aria-hidden
              className="absolute top-1/2 left-0 h-0.5 w-full origin-left -translate-y-1/2 bg-primary"
              style={{ transform: `translateX(${(a / TOP) * 100}%) scaleX(${(b - a) / TOP})` }}
            />
            <input
              type="range"
              min={0}
              max={TOP}
              value={a}
              aria-label="En düşük fiyat sınırı"
              aria-valuetext={a > 0 ? `${amount.format(EDGES[a])} TL` : 'Sınır yok'}
              onChange={(e) => slide([Number(e.target.value), b])}
              onPointerUp={commit}
              onKeyUp={commit}
              className="search-range"
            />
            <input
              type="range"
              min={0}
              max={TOP}
              value={b}
              aria-label="En yüksek fiyat sınırı"
              aria-valuetext={b < TOP ? `${amount.format(EDGES[b])} TL` : 'Sınır yok'}
              onChange={(e) => slide([a, Number(e.target.value)])}
              onPointerUp={commit}
              onKeyUp={commit}
              className="search-range"
            />
          </div>
        </div>
      )}
      <form
        noValidate
        onSubmit={handleSubmit((v) => apply({ min: v.minPrice, max: v.maxPrice }))}
        className="space-y-2.5"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
          {(['minPrice', 'maxPrice'] as const).map((name, i) => (
            <Input
              key={name}
              {...amountField(name)}
              inputMode="decimal"
              autoComplete="off"
              placeholder={i === 0 ? 'En az' : 'En çok'}
              aria-label={i === 0 ? 'En düşük fiyat' : 'En yüksek fiyat'}
              aria-invalid={!!error}
              aria-describedby={error ? errorId : undefined}
              className={cn('h-9 bg-card tabular-nums', i === 1 && 'order-last')}
            />
          ))}
          <span aria-hidden className="text-muted-foreground">
            –
          </span>
        </div>
        {error && (
          <p id={errorId} className="text-xs text-destructive-strong">
            {error}
          </p>
        )}
        <Button type="submit" variant="outline" className="h-9 w-full bg-card px-4">
          Uygula
        </Button>
      </form>
    </Section>
  )
}

function DateFilter({ filters, counts }: { filters: SearchFilters; counts: SearchFacets['days'] | undefined }) {
  const apply = useApply(filters)
  const id = useId()
  return (
    <Section title="Yayın tarihi" clearHref={filters.tarih ? searchPageHref(withFilter(filters, { tarih: undefined })) : undefined}>
      <fieldset aria-label="Yayın tarihi" className="-mx-2 space-y-0.5">
        {[undefined, ...SEARCH_DAYS].map((days) => {
          const n = counts?.[days ?? 'all']
          return (
            <label
              key={days ?? 'all'}
              className={cn(
                ROW,
                'cursor-pointer hover:bg-muted has-checked:font-semibold has-checked:text-primary',
                n === 0 && filters.tarih !== days ? 'text-muted-foreground/60' : 'text-foreground/85',
              )}
            >
              <input
                type="radio"
                name={`${id}-tarih`}
                checked={filters.tarih === days}
                onChange={() => apply({ tarih: days })}
                className="size-4 shrink-0 accent-primary"
              />
              {days ? SEARCH_DAYS_LABELS[days] : 'Tümü'}
              <Count n={n} />
            </label>
          )
        })}
      </fieldset>
    </Section>
  )
}

/** Uygulanan süzgeçler: her biri tek tıkla kalkar (yeni gelen kısa bir büyümeyle belirir); birden fazlaysa "Tümünü temizle" */
export function ActiveFilters({ filters, applied }: { filters: SearchFilters; applied: AppliedFilter[] }) {
  if (!hasFilters(filters)) return null
  return (
    <div className="flex flex-wrap items-center gap-2 max-lg:-mx-4 max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:px-4 max-lg:[scrollbar-width:none]" aria-label="Uygulanan filtreler" role="group">
      {/* `relative`: içindeki sr-only metin (position: absolute) yana kayan satırın kırpmasından kaçıp sayfayı genişletmesin */}
      {applied.map((c) => (
        <Link
          key={c.key}
          to={searchPageHref(withFilter(filters, c.without))}
          preventScrollReset
          className="relative inline-flex max-w-full min-w-0 shrink-0 animate-in items-center gap-1 rounded-full bg-muted py-1 pr-2 pl-3 text-sm font-medium duration-300 zoom-in-90 fade-in-0 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="truncate">{c.label}</span>
          <XIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="sr-only">filtresini kaldır</span>
        </Link>
      ))}
      {applied.length > 1 && (
        <Link
          to={searchPageHref(clearedFilters(filters))}
          preventScrollReset
          className="shrink-0 px-1 text-sm font-semibold text-primary underline-offset-2 hover:underline"
        >
          Tümünü temizle
        </Link>
      )}
    </div>
  )
}
