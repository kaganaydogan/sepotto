import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { PackageOpenIcon, PlusIcon, SearchXIcon, SlidersHorizontalIcon } from 'lucide-react'
import { SEARCH_SORTS, SEARCH_SORT_LABELS, type CategoryOption, type ListingSearchResponse, type SearchSort } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { EmptyState, LoadError, Pager } from '@/features/admin/page-parts'
import { useCategoryOptions } from '@/features/catalog/queries'
import { ListingTile, ListingTileSkeleton } from './listing-tile'
import { useListingSearch } from './queries'
import { ActiveFilters, FilterPanel } from './search-filters'
import {
  clearedFilters,
  findCategory,
  hasFilters,
  hasPrice,
  readFilters,
  searchPageHref,
  withFilter,
  type SearchFilters,
} from './search-params'

/**
 * İlan Ara (karar #52). Kelime üst menüdeki arama kutusundan gelir; kategori, fiyat ve tarih filtreleri
 * solda (telefonda "Filtreler" çekmecesinde). Filtre, sıralama ve sayfa adreste durur, sonuçlar sunucuda süzülür
 * ve sıralanır. Sonuçlarda yalnız yayındaki ve sahibi aktif ilanlar çıkar (sunucu kuralı). Kart → İlan Detay.
 */
export function SearchPage() {
  const [params] = useSearchParams()
  const filters = readFilters(params)
  const navigate = useNavigate()
  const categoryQuery = useCategoryOptions()
  const categories = categoryQuery.data
  const results = useListingSearch(filters)
  const [sheetOpen, setSheetOpen] = useState(false)
  const total = results.data?.total
  // Telefonda "Filtreler (2)": çekmecedeki seçili filtre sayısı (kelime üst menüde, sayılmaz)
  const filterCount = [filters.kategori, hasPrice(filters) || undefined, filters.tarih].filter(Boolean).length

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight break-words sm:text-3xl">{pageTitle(filters, categories)}</h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          Moderatör onayından geçmiş, yayındaki ilanlar.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <aside aria-label="Filtreler" className="hidden lg:block">
          {/* Üst menünün altında sabit durur; uzun kategori listesinde kendi içinde kayar (alt bölümler erişilebilir kalsın) */}
          <div className="sticky top-26 max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-xl border bg-card p-4 shadow-xs">
            <FilterPanel filters={filters} categories={categoryQuery} />
          </div>
        </aside>

        <section aria-label="Arama sonuçları" className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              variant="outline"
              size="lg"
              className="h-9 bg-card px-3 lg:hidden"
              onClick={() => setSheetOpen(true)}
            >
              <SlidersHorizontalIcon aria-hidden />
              Filtreler
              {filterCount > 0 && (
                <span className="min-w-5 rounded-full bg-primary px-1.5 text-xs leading-5 text-primary-foreground tabular-nums">
                  {filterCount}
                </span>
              )}
            </Button>
            {/* Sonuç sayısı değişince ekran okuyucu da duyurur. Telefonda "Filtreler" ile sıralama aynı satırda, sayı altta. */}
            <p aria-live="polite" className="text-sm text-muted-foreground max-lg:order-last max-lg:w-full lg:mr-auto">
              {total === undefined ? (
                'Aranıyor…'
              ) : (
                <>
                  <span className="font-semibold text-foreground tabular-nums">{total.toLocaleString('tr-TR')}</span> ilan
                </>
              )}
            </p>
            <label className="flex items-center gap-2 text-sm max-lg:ml-auto">
              <span className="text-muted-foreground max-sm:sr-only">Sırala</span>
              <select
                value={filters.sirala}
                onChange={(e) =>
                  navigate(searchPageHref(withFilter(filters, { sirala: e.target.value as SearchSort })), {
                    preventScrollReset: true,
                  })
                }
                className="h-9 cursor-pointer rounded-md border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {SEARCH_SORTS.map((s) => (
                  <option key={s} value={s}>
                    {SEARCH_SORT_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <ActiveFilters filters={filters} categories={categories} />

          {results.isPending ? (
            <TileGrid aria-busy="true" aria-label="Yükleniyor">
              {Array.from({ length: 8 }, (_, i) => (
                <li key={i}>
                  <ListingTileSkeleton />
                </li>
              ))}
            </TileGrid>
          ) : results.isError ? (
            <div className="rounded-xl border bg-card">
              <LoadError message={results.error.message} onRetry={() => void results.refetch()} />
            </div>
          ) : results.data.items.length === 0 ? (
            <div className="rounded-xl border bg-card">
              <NoResults data={results.data} filters={filters} />
            </div>
          ) : (
            <div className={cn('space-y-5 transition-opacity', results.isPlaceholderData && 'opacity-60')}>
              <TileGrid>
                {results.data.items.map((l) => (
                  <li key={l.id} className="flex">
                    <ListingTile listing={l} />
                  </li>
                ))}
              </TileGrid>
              {/* Tek sayfalık sonuçta sayfa çubuğu gereksiz (sayı zaten üstte yazıyor) */}
              {results.data.total > results.data.pageSize && (
                <Pager
                  page={filters.sayfa}
                  pageSize={results.data.pageSize}
                  total={results.data.total}
                  hrefFor={(p) => searchPageHref({ ...filters, sayfa: p })}
                  className="rounded-xl border bg-card px-4 py-3"
                />
              )}
            </div>
          )}
        </section>
      </div>

      {/* Telefon ve tablet: filtreler çekmecede; seçim hemen uygulanır, arkadaki sonuçlar güncellenir */}
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          side="right"
          className="w-80 bg-background"
          // Açılınca ilk alana (fiyat kutusu) odaklanmasın: telefonda klavye kendiliğinden açılıp listeyi kapatıyordu
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div className="border-b px-4 py-3.5 pr-12">
            <SheetTitle>Filtreler</SheetTitle>
            <SheetDescription className="sr-only">Kategori, fiyat aralığı ve yayın tarihi</SheetDescription>
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            <FilterPanel filters={filters} categories={categoryQuery} />
          </div>
          <div className="flex gap-2 border-t p-3">
            {hasFilters(filters) && (
              <Button asChild variant="ghost" size="lg" className="h-10">
                <Link to={searchPageHref(clearedFilters(filters))} preventScrollReset>
                  Temizle
                </Link>
              </Button>
            )}
            <Button size="lg" className="h-10 flex-1" onClick={() => setSheetOpen(false)}>
              {total === undefined ? 'Sonuçları gör' : `${total.toLocaleString('tr-TR')} ilanı gör`}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

/** Telefonda iki, geniş ekranda üç-dört sütun */
function TileGrid({ children, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul className="grid grid-cols-2 gap-x-3.5 gap-y-7 sm:gap-x-4 sm:gap-y-8 md:grid-cols-3 xl:grid-cols-4" {...props}>
      {children}
    </ul>
  )
}

/** Başlık aramayı anlatır: "bisiklet" için sonuçlar · Elektronik › Telefon · Tüm ilanlar */
function pageTitle(f: SearchFilters, categories: CategoryOption[] | undefined): string {
  if (f.q) return `"${f.q}" için sonuçlar`
  const cat = findCategory(categories, f.kategori)
  if (cat) return cat.child ? `${cat.main.name} › ${cat.child.name}` : `${cat.main.name} ilanları`
  return 'Tüm ilanlar'
}

function NoResults({ data, filters }: { data: ListingSearchResponse; filters: SearchFilters }) {
  // Son sayfadan sonrası (ör. bağlantıdaki eski sayfa numarası)
  if (data.total > 0) {
    return (
      <EmptyState icon={SearchXIcon} title="Bu sayfada ilan yok" description={`Aramanızda ${data.total} ilan var.`}>
        <Button asChild variant="outline" size="sm">
          <Link to={searchPageHref({ ...filters, sayfa: 1 })}>İlk sayfaya dön</Link>
        </Button>
      </EmptyState>
    )
  }
  if (hasFilters(filters)) {
    return (
      <EmptyState
        icon={SearchXIcon}
        title="Aramanıza uygun ilan bulunamadı"
        description="Farklı bir kelime deneyin veya filtrelerin bir kısmını kaldırın."
      >
        <Button asChild variant="outline" size="sm">
          <Link to={searchPageHref(clearedFilters(filters))}>Filtreleri temizle</Link>
        </Button>
      </EmptyState>
    )
  }
  return (
    <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-2xl bg-primary/10 text-primary">
        <PackageOpenIcon className="size-8" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="text-lg font-semibold">Henüz yayında ilan yok</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Onaylanan ilanlar burada listelenir. Kullanmadığınız bir eşyanız varsa ilk ilanı siz verin.
        </p>
      </div>
      <Button asChild variant="cta" size="lg" className="h-10 px-5">
        <Link to="/ilan-ver">
          <PlusIcon aria-hidden /> İlan ver
        </Link>
      </Button>
    </div>
  )
}
