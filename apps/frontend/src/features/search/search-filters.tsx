import { useId } from 'react'
import { Link, useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import type { UseQueryResult } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import { XIcon } from 'lucide-react'
import {
  CURRENCIES,
  CURRENCY_SHORT,
  SEARCH_DAYS,
  SEARCH_DAYS_LABELS,
  priceRangeSchema,
  type CategoryOption,
  type Currency,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import {
  clearedFilters,
  findCategory,
  hasFilters,
  hasPrice,
  priceLabel,
  searchPageHref,
  withFilter,
  type SearchFilters,
} from './search-params'

/**
 * Filtreler: kategori (ana → alt), fiyat aralığı, yayın tarihi. Masaüstünde sonuçların solunda, telefonda çekmecede.
 * Kategori ve tarih seçilince hemen uygulanır; fiyat yazılıp "Uygula" ile (her tuşta istek gitmesin).
 * Her değişiklik adresi değiştirir; sonuçlar adresten okunur.
 */
export function FilterPanel({
  filters,
  categories,
}: {
  filters: SearchFilters
  /** Kategori sorgusu (yükleniyor / hata / veri) */
  categories: UseQueryResult<CategoryOption[]>
}) {
  return (
    <div className="divide-y">
      <CategoryFilter filters={filters} categories={categories} />
      <PriceFilter
        // Adres değişince (temizle, geri tuşu) form yeni değerlerle baştan kurulur
        key={`${filters.min}-${filters.max}-${filters.para}`}
        filters={filters}
      />
      <DateFilter filters={filters} />
    </div>
  )
}

function Section({ title, children, id }: { title: string; children: React.ReactNode; id: string }) {
  return (
    <section aria-labelledby={id} className="space-y-2.5 py-4 first:pt-0 last:pb-0">
      <h2 id={id} className="text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

function CategoryFilter({ filters, categories: query }: { filters: SearchFilters; categories: UseQueryResult<CategoryOption[]> }) {
  const id = useId()
  const categories = query.data
  const selected = findCategory(categories, filters.kategori)
  const item = (to: string | undefined, label: string, active: boolean, sub = false) => (
    <li key={to ?? 'all'}>
      <Link
        to={searchPageHref(withFilter(filters, { kategori: to }))}
        preventScrollReset
        aria-current={active ? 'true' : undefined}
        className={cn(
          'block rounded-md px-2.5 py-1.5 text-sm break-words transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          sub && 'pl-6',
          active ? 'bg-primary/8 font-semibold text-primary' : 'text-foreground/85',
        )}
      >
        {label}
      </Link>
    </li>
  )

  return (
    <Section title="Kategori" id={id}>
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
      ) : (
        <ul className="-mx-2.5 space-y-0.5">
          {item(undefined, 'Tüm kategoriler', !filters.kategori)}
          {categories.map((main) => (
            <li key={main.id}>
              <ul className="space-y-0.5">
                {item(main.id, main.name, selected?.main.id === main.id && !selected.child)}
                {/* Alt kategoriler yalnız ana kategori seçiliyken açılır (liste kısa kalsın) */}
                {selected?.main.id === main.id &&
                  main.children.map((c) => item(c.id, c.name, selected.child?.id === c.id, true))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/** Fiyat formu: ortak şemayla doğrulanır (`priceRangeSchema`: eksi olamaz, en yüksek ≥ en düşük). */
function PriceFilter({ filters }: { filters: SearchFilters }) {
  const navigate = useNavigate()
  const id = useId()
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(priceRangeSchema),
    defaultValues: {
      minPrice: filters.min?.toString() ?? '',
      maxPrice: filters.max?.toString() ?? '',
      currency: filters.para,
    },
  })
  // Yalnız rakam: "1.500" yazan kullanıcıda nokta silinir (Number("1.500") 1,5 olurdu)
  const digitsOnly = (name: 'minPrice' | 'maxPrice') => ({
    ...register(name),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setValue(name, e.target.value.replace(/\D/g, '').slice(0, 8))
    },
  })
  const error = errors.minPrice?.message ?? errors.maxPrice?.message
  const errorId = `${id}-error`
  const field = {
    inputMode: 'numeric' as const,
    autoComplete: 'off',
    'aria-invalid': !!error,
    'aria-describedby': error ? errorId : undefined,
    className: 'h-9 bg-card tabular-nums',
  }

  return (
    <Section title="Fiyat aralığı" id={`${id}-title`}>
      <form
        noValidate
        onSubmit={handleSubmit((v) =>
          navigate(searchPageHref(withFilter(filters, { min: v.minPrice, max: v.maxPrice, para: v.currency })), {
            preventScrollReset: true,
          }),
        )}
        className="space-y-2.5"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
          <Input {...field} {...digitsOnly('minPrice')} placeholder="En az" aria-label="En düşük fiyat" />
          <span aria-hidden className="text-muted-foreground">
            –
          </span>
          <Input {...field} {...digitsOnly('maxPrice')} placeholder="En çok" aria-label="En yüksek fiyat" />
        </div>
        {error && (
          <p id={errorId} className="text-xs text-destructive-strong">
            {error}
          </p>
        )}
        <div className="flex gap-1.5">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Para birimi</span>
            <select
              {...register('currency')}
              className="h-9 w-full cursor-pointer rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {CURRENCIES.map((c: Currency) => (
                <option key={c} value={c}>
                  {CURRENCY_SHORT[c]}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline" className="h-9 bg-card px-4">
            Uygula
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Yalnız seçilen para birimindeki ilanlar aranır.</p>
      </form>
    </Section>
  )
}

function DateFilter({ filters }: { filters: SearchFilters }) {
  const navigate = useNavigate()
  const id = useId()
  const options = [undefined, ...SEARCH_DAYS]
  return (
    <Section title="Yayın tarihi" id={id}>
      <fieldset aria-labelledby={id} className="space-y-1">
        {options.map((days) => (
          <label
            key={days ?? 'all'}
            className="flex cursor-pointer items-center gap-2.5 rounded-md py-1 text-sm text-foreground/85 has-checked:font-semibold has-checked:text-primary"
          >
            <input
              type="radio"
              name={`${id}-tarih`}
              checked={filters.tarih === days}
              onChange={() =>
                navigate(searchPageHref(withFilter(filters, { tarih: days })), { preventScrollReset: true })
              }
              className="size-4 accent-primary"
            />
            {days ? SEARCH_DAYS_LABELS[days] : 'Tümü'}
          </label>
        ))}
      </fieldset>
    </Section>
  )
}

/**
 * Aktif filtreler: her biri tek tıkla kaldırılır; birden fazlaysa "Filtreleri temizle".
 * Seçili kategori artık kullanılmıyorsa (pasife alındı) "Seçili kategori" yazar, yine kaldırılabilir.
 */
export function ActiveFilters({ filters, categories }: { filters: SearchFilters; categories: CategoryOption[] | undefined }) {
  if (!hasFilters(filters)) return null
  const cat = findCategory(categories, filters.kategori)
  const chips: { key: string; label: string; without: Partial<SearchFilters> }[] = []
  if (filters.q) chips.push({ key: 'q', label: `"${filters.q}"`, without: { q: '' } })
  if (filters.kategori) {
    const name = cat ? (cat.child ? `${cat.main.name} › ${cat.child.name}` : cat.main.name) : 'Seçili kategori'
    chips.push({ key: 'kategori', label: name, without: { kategori: undefined } })
  }
  if (hasPrice(filters)) {
    chips.push({ key: 'fiyat', label: priceLabel(filters), without: { min: undefined, max: undefined, para: 'TRY' } })
  }
  if (filters.tarih) chips.push({ key: 'tarih', label: SEARCH_DAYS_LABELS[filters.tarih], without: { tarih: undefined } })

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Uygulanan filtreler" role="group">
      {chips.map((c) => (
        <Link
          key={c.key}
          to={searchPageHref(withFilter(filters, c.without))}
          preventScrollReset
          className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full bg-primary/8 py-1 pr-2 pl-3 text-sm font-medium text-primary ring-1 ring-primary/15 transition-colors hover:bg-primary/12 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="truncate">{c.label}</span>
          <XIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="sr-only">filtresini kaldır</span>
        </Link>
      ))}
      {chips.length > 1 && (
        <Link
          to={searchPageHref(clearedFilters(filters))}
          preventScrollReset
          className="px-1 text-sm font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Filtreleri temizle
        </Link>
      )}
    </div>
  )
}
