import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { PackageOpenIcon, PlusIcon } from 'lucide-react'
import { HOME_SHELF_SIZE, LISTING_TITLE_MAX, type CategoryOption, type HomeShelvesResponse, type SearchListingItem } from '@sepotto/shared'
import { LoadError } from '@/features/admin/page-parts'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { searchHref, type useCategoryOptions } from '@/features/catalog/queries'
import { ListingTile, ListingTileSkeleton } from '@/features/search/listing-tile'
import { useLatestListings, useListingPreview } from '@/features/search/queries'
import { readFilters, searchPageHref, type SearchFilters } from '@/features/search/search-params'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { categoryPhoto, collectionPhotos } from './home-images'

/*
 * Ana sayfanın bölümleri (karar #67). Sıra home-page.tsx'te, vitrin hero-carousel.tsx'te, geçişler home.css'te.
 * Çizgi: ince, köşe 6 px; kutu içinde kutu yok, simge yerine fotoğraf ve düz yazı.
 */

/** Kaydırınca yumuşakça belirir. Tarayıcı izlemeyi desteklemezse hemen görünür. */
export function Reveal({ className, ...props }: React.ComponentProps<'div'>) {
  const ref = useRef<HTMLDivElement>(null)
  const [waiting, setWaiting] = useState(() => 'IntersectionObserver' in window)
  useEffect(() => {
    const el = ref.current
    if (!el || !waiting) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setWaiting(false), {
      rootMargin: '0px 0px -8% 0px',
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [waiting])
  return <div ref={ref} data-waiting={waiting || undefined} className={cn('home-reveal', className)} {...props} />
}

const textLink =
  'rounded-sm font-semibold underline decoration-1 underline-offset-4 transition-colors outline-none hover:text-primary hover:decoration-2 focus-visible:ring-3 focus-visible:ring-ring/50'

/** Bölüm başlığı, yanında yazı sekmeleri, sağda devam bağlantısı */
function ShelfHeading({
  id,
  title,
  link,
  children,
}: {
  id: string
  title: string
  link: { to: string; label: string }
  children?: React.ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-baseline gap-x-8 gap-y-3">
      <h2 id={id} className="text-2xl leading-tight font-semibold tracking-tight">
        {title}
      </h2>
      {children && <div className="order-3 w-full min-w-0 md:order-none md:w-auto">{children}</div>}
      <Link to={link.to} className={cn(textLink, 'ml-auto text-[0.92rem]')}>
        {link.label}
      </Link>
    </div>
  )
}

/** Sayfa değişmeden süzen yazı sekmeleri */
function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="-my-1.5 flex flex-wrap gap-x-5 text-[0.92rem]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className="group/choice rounded-sm py-1.5 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:font-semibold aria-pressed:text-foreground"
        >
          <span className="border-b-[1.5px] border-transparent pb-0.5 group-aria-pressed/choice:border-foreground">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Kategoriler: ürünün kendi fotoğrafıyla yuvarlak bağlantılar; fotoğrafı olmayan kategoride simge */
export function CategoryCircles({ query }: { query: ReturnType<typeof useCategoryOptions> }) {
  if (query.isError) {
    return (
      <div className="pt-9">
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  if (query.data?.length === 0) {
    return <p className="pt-9 text-sm text-muted-foreground">Şu an ilan verilebilecek kategori yok.</p>
  }
  const circle = 'mx-auto mb-2.5 block aspect-square w-full max-w-27 overflow-hidden rounded-full bg-muted'
  return (
    <section aria-label="Kategoriler" className="home-rise pt-9" style={{ '--n': 2 } as React.CSSProperties}>
      <ul
        aria-busy={query.isPending || undefined}
        className="-mx-4 flex gap-x-4 gap-y-6 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 md:mx-0 md:grid md:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] md:overflow-visible md:px-0"
      >
        {query.isPending
          ? Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="w-21 shrink-0 md:w-auto" aria-hidden>
                <span className={cn(circle, 'animate-pulse')} />
                <span className="mx-auto block h-5 w-14 animate-pulse rounded-sm bg-muted" />
              </li>
            ))
          : query.data.map((c) => {
              const photo = categoryPhoto(c.name)
              return (
                <li key={c.id} className="w-21 shrink-0 md:w-auto">
                  <Link
                    to={searchHref({ kategori: c.id })}
                    className="group/circle block rounded-md text-center text-[0.82rem] font-medium outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[0.9rem]"
                  >
                    <span className={circle}>
                      {photo ? (
                        <img
                          src={photo}
                          alt=""
                          width={240}
                          height={240}
                          decoding="async"
                          className="size-full object-cover transition-transform duration-500 ease-out group-hover/circle:scale-[1.07]"
                        />
                      ) : (
                        <span className="grid size-full place-items-center text-primary">
                          <CategoryIcon name={c.name} className="size-7" />
                        </span>
                      )}
                    </span>
                    <span className="break-words">{c.name}</span>
                  </Link>
                </li>
              )
            })}
      </ul>
    </section>
  )
}

/** Geniş ekranda iki, tablette üç, telefonda beş dolu satır */
const LATEST_COUNT = 10
/** Süzgeçler ancak bir satırdan çok ilan varsa işe yarar */
const MIN_FOR_CHOICES = 6
const CHEAP = 1000

type LatestFilter = 'tumu' | 'hafta' | 'ucuz'
const LATEST_FILTERS: { value: LatestFilter; label: string; change: Partial<SearchFilters> }[] = [
  { value: 'tumu', label: 'Tümü', change: {} },
  { value: 'hafta', label: 'Son 7 gün', change: { tarih: 7 } },
  { value: 'ucuz', label: `${CHEAP.toLocaleString('tr-TR')} TL ve altı`, change: { max: CHEAP } },
]
const NO_FILTERS = readFilters(new URLSearchParams())

/** Yeni eklenenler: en son yayımlanan ilanlar, yerinde süzme, devamı İlan Ara'da (seçili süzgeçle). */
export function LatestListings() {
  const [filter, setFilter] = useState<LatestFilter>('tumu')
  const all = useLatestListings()
  const { change } = LATEST_FILTERS.find((f) => f.value === filter)!
  const filtered = useListingPreview(change, filter !== 'tumu')
  const { data, error, refetch } = filter === 'tumu' ? all : filtered

  return (
    <section aria-labelledby="yeni-eklenenler" className="home-rise pt-14" style={{ '--n': 3 } as React.CSSProperties}>
      <ShelfHeading
        id="yeni-eklenenler"
        title="Yeni eklenenler"
        link={{ to: searchPageHref({ ...NO_FILTERS, ...change }), label: 'Tüm ilanlar' }}
      >
        {(all.data?.total ?? 0) >= MIN_FOR_CHOICES && (
          <Choices label="Yeni eklenenleri süz" options={LATEST_FILTERS} value={filter} onChange={setFilter} />
        )}
      </ShelfHeading>
      {/* Eldeki kartlar yenileme başarısız olsa da kalır; hata yalnız gösterecek hiçbir şey yokken yazılır */}
      {!data && error ? (
        <div className="rounded-lg border">
          <LoadError message={error.message} onRetry={() => void refetch()} />
        </div>
      ) : data?.items.length === 0 ? (
        filter === 'tumu' ? <NoListings /> : <p className="py-10 text-muted-foreground">Bu seçimde yayında ilan yok.</p>
      ) : (
        <Tiles items={data?.items} count={LATEST_COUNT} className="md:max-lg:[&>li:nth-child(n+10)]:hidden" />
      )}
    </section>
  )
}

/** Ürün ızgarası; `items` gelene kadar aynı boyda iskelet */
function Tiles({ items, count, className }: { items: SearchListingItem[] | undefined; count: number; className?: string }) {
  return (
    <ul
      className={cn('grid grid-cols-2 gap-x-3.5 gap-y-7 md:grid-cols-3 md:gap-x-5 md:gap-y-9 lg:grid-cols-5', className)}
      {...(!items && { 'aria-busy': true, 'aria-label': 'Yükleniyor' })}
    >
      {items
        ? items.slice(0, count).map((l) => (
            <li key={l.id} className="flex min-w-0">
              <ListingTile listing={l} />
            </li>
          ))
        : Array.from({ length: count }, (_, i) => (
            <li key={i} className="min-w-0">
              <ListingTileSkeleton />
            </li>
          ))}
    </ul>
  )
}

function NoListings() {
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed px-6 py-12 text-center">
      <PackageOpenIcon className="size-8 text-muted-foreground" aria-hidden />
      <div className="space-y-1.5">
        <h3 className="text-lg font-semibold">Henüz yayında ilan yok</h3>
        <p className="max-w-md text-sm text-muted-foreground">
          Moderatörün onayladığı ilanlar burada en yeniden eskiye listelenir. İlk ilanı vermek ister misin?
        </p>
      </div>
      <Button asChild variant="cta" size="lg" className="h-11 px-5">
        <Link to="/ilan-ver">
          <PlusIcon className="size-4.5" aria-hidden />
          İlan Ver
        </Link>
      </Button>
    </div>
  )
}

/** Derlemeler: hangi kategoriye gider, hangi fotoğraf. Dördünden birinde ilan yoksa bölüm hiç çıkmaz (yarım durmasın). */
const COLLECTIONS = [
  { title: 'Evini yenile', category: 'Ev ve Yaşam', photo: collectionPhotos.ev },
  { title: 'Çalışma alanı', category: 'Mobilya', photo: collectionPhotos.calisma },
  { title: 'Okuma listesi', category: 'Kitap', photo: collectionPhotos.kitap },
  { title: 'Çocuk odası', category: 'Bebek ve Çocuk', photo: collectionPhotos.cocuk },
]

export function Collections({ categories, counts }: { categories: CategoryOption[]; counts: Record<string, number> }) {
  const all = categories.flatMap((c) => [c, ...c.children])
  const found = COLLECTIONS.flatMap((x) => {
    const category = all.find((c) => c.name === x.category)
    const count = category && counts[category.id]
    return count ? [{ ...x, count, to: searchHref({ kategori: category.id }) }] : []
  })
  if (found.length < COLLECTIONS.length) return null
  const shape = ['aspect-[16/11.2]', 'aspect-[16/8.4]', 'aspect-[4/3.1]', 'aspect-[4/3.1]']
  const figure = (i: number) => {
    const c = found[i]
    return (
      <Link
        to={c.to}
        className={cn('group/figure block rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50', i === 1 && 'col-span-2')}
      >
        <span className={cn('block overflow-hidden rounded-lg bg-muted', shape[i])}>
          <img
            src={c.photo}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-1000 ease-out group-hover/figure:scale-[1.025]"
          />
        </span>
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 pt-3">
          <span className={cn('font-semibold group-hover/figure:text-primary', i === 0 ? 'text-[1.35rem] tracking-tight' : 'text-[1.02rem]')}>
            {c.title}
          </span>
          <span className="text-sm text-muted-foreground">{c.count.toLocaleString('tr-TR')} ilan</span>
        </span>
      </Link>
    )
  }
  return (
    <Reveal>
      <section aria-label="Derlemeler" className="grid grid-cols-1 gap-5 pt-18 lg:grid-cols-[7fr_5fr]">
        {figure(0)}
        <div className="grid grid-cols-2 content-between gap-5">
          {figure(1)}
          {figure(2)}
          {figure(3)}
        </div>
      </section>
    </Reveal>
  )
}

const BUDGETS = [250, 500, 1000, 2500, 5000]

/** Bütçeye göre: İlan Ara'yı en yüksek fiyatla açar */
export function Budgets({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <Reveal>
      <section
        aria-labelledby="butce"
        className="mt-18 grid grid-cols-2 items-center border-y py-3 sm:grid-cols-4 lg:grid-cols-[1.15fr_repeat(5,1fr)] lg:py-0"
      >
        <h2 id="butce" className="text-xl font-semibold tracking-tight max-lg:col-span-full max-lg:py-2">
          Bütçene göre
        </h2>
        {BUDGETS.map((max) => (
          <Link
            key={max}
            to={searchPageHref({ ...NO_FILTERS, max })}
            className="py-3.5 transition-colors outline-none first-of-type:max-lg:hidden hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset lg:border-l lg:py-6 lg:pl-6 lg:hover:bg-muted"
          >
            <span className="block text-2xl font-semibold tracking-tight">{max.toLocaleString('tr-TR')} TL</span>
            <span className="text-sm text-muted-foreground">ve altı</span>
          </Link>
        ))}
      </section>
    </Reveal>
  )
}

/** Kategoride son ilanlar: yalnız bir satırı dolduran kategoriler; sekme sayfayı değiştirmez. */
export function CategoryShelf({ categories, shelves }: { categories: CategoryOption[]; shelves: HomeShelvesResponse['shelves'] }) {
  const [chosen, setChosen] = useState<string | null>(null)
  const full = shelves.flatMap((s) => {
    const category = categories.find((c) => c.id === s.categoryId)
    return category && s.items.length >= HOME_SHELF_SIZE ? [{ ...s, name: category.name }] : []
  })
  const shown = full.find((s) => s.categoryId === chosen) ?? full[0]
  if (!shown) return null
  const single = full.length === 1
  return (
    <Reveal>
      <section aria-labelledby="kategoride-son" className="pt-16">
        <ShelfHeading
          id="kategoride-son"
          title={single ? shown.name : 'Kategoride son ilanlar'}
          link={{ to: searchHref({ kategori: shown.categoryId }), label: 'Kategoriye git' }}
        >
          {!single && (
            <Choices
              label="Kategori seç"
              options={full.map((s) => ({ value: s.categoryId, label: s.name }))}
              value={shown.categoryId}
              onChange={setChosen}
            />
          )}
        </ShelfHeading>
        {/* Satırlar dolu kalsın: telefonda 4, tablette 3, geniş ekranda 5 */}
        <Tiles
          items={shown.items}
          count={HOME_SHELF_SIZE}
          className="max-md:[&>li:nth-child(n+5)]:hidden md:max-lg:[&>li:nth-child(n+4)]:hidden"
        />
      </section>
    </Reveal>
  )
}

/** Yazılan üründen alt kategori önerisi; kategori sitede yoksa öneri çıkmaz */
const HINTS: [words: RegExp, category: string][] = [
  [/koltuk|masa|sandalye|dolap|kitaplık|yatak|lamba/, 'Mobilya'],
  [/buzdolabı|çamaşır|bulaşık|fırın|ütü/, 'Beyaz Eşya'],
  [/telefon|iphone|galaxy/, 'Telefon'],
  [/bilgisayar|laptop|dizüstü|monitör|klavye/, 'Bilgisayar'],
  [/bisiklet/, 'Bisiklet'],
  [/kitap|roman/, 'Kitap'],
  [/bebek|çocuk|oyuncak|puset/, 'Bebek ve Çocuk'],
]

/** Satış alanı: yazılan başlıkla ilan formu açılır (`/ilan-ver?baslik=`; misafir girişten sonra aynı yere döner). */
export function SellBox({ categories }: { categories: CategoryOption[] }) {
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const title = text.trim()
  const lower = title.toLocaleLowerCase('tr')
  const hint = HINTS.find(([words, name]) => words.test(lower) && categories.some((c) => c.children.some((x) => x.name === name)))?.[1]
  const main = categories.find((c) => c.children.some((x) => x.name === hint))

  return (
    <Reveal>
      <section aria-labelledby="satis" className="grid grid-cols-1 bg-muted lg:grid-cols-2">
        <div className="min-w-0 self-center px-4 py-10 sm:px-6 lg:py-16 xl:pr-16 xl:pl-[max(2.5rem,calc((100vw-90rem)/2))]">
          <h2 id="satis" className="text-[clamp(1.8rem,2.6vw,2.5rem)] leading-[1.1] font-semibold tracking-tight text-balance">
            Kullanmadığın şeyin bir değeri var.
          </h2>
          <p className="mt-3.5 mb-7 max-w-[42ch] text-[1.02rem] text-muted-foreground">
            Ne sattığını yaz, gerisini adım adım tamamla. İlanın onaylanınca herkes görür.
          </p>
          <form
            aria-label="Satışa başla"
            onSubmit={(e) => {
              e.preventDefault()
              void navigate(title ? `/ilan-ver?baslik=${encodeURIComponent(title)}` : '/ilan-ver')
            }}
          >
            <label htmlFor="ne-satiyorsun" className="mb-1.5 block text-sm font-semibold">
              Ne satmak istiyorsun?
            </label>
            <div className="flex max-w-120 flex-wrap gap-2">
              <input
                id="ne-satiyorsun"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={LISTING_TITLE_MAX}
                autoComplete="off"
                placeholder="Örn. çalışma masası"
                className="h-12 min-w-40 flex-1 rounded-lg border border-input bg-card px-4 text-base outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <Button type="submit" className="h-12 px-6 text-[0.94rem] font-semibold">
                İlanı başlat
              </Button>
            </div>
          </form>
        </div>
        <div className="relative min-h-72 overflow-hidden lg:min-h-100">
          <img src={collectionPhotos.yatak} alt="" loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
          <div className="absolute bottom-6 left-4 w-62 max-w-[calc(100%-2rem)] rounded-lg bg-card p-4 shadow-xl sm:left-8" role="status">
            <p className="text-xs text-muted-foreground">İlan taslağın</p>
            <p className="mt-0.5 line-clamp-2 font-semibold break-words">{title || 'Ürün adı'}</p>
            <p className="mt-3 border-t pt-3 text-sm text-muted-foreground">
              {hint && main ? `Önerilen kategori: ${main.name} › ${hint}` : 'Kategoriyi sonraki adımda seçersin'}
            </p>
          </div>
        </div>
      </section>
    </Reveal>
  )
}

const NOTES = [
  { title: 'Üyeler doğrulanır', text: 'E-posta adresi doğrulanmayan hesap ilan veremez, giriş yapamaz.' },
  { title: 'İlanlar incelenir', text: 'Her ilan yayına girmeden önce moderatör onayından geçer.' },
  { title: 'Bilgilerin sende kalır', text: 'Soyadın ve e-postan gösterilmez; telefonunu yalnız sen istersen üyeler görür.' },
]

/** Güven: simgesiz, düz yazı */
export function TrustNotes() {
  return (
    <section aria-labelledby="guven" className="grid grid-cols-1 gap-x-10 gap-y-7 py-16 sm:grid-cols-2 lg:grid-cols-[1.1fr_repeat(3,1fr)]">
      <h2 id="guven" className="text-2xl leading-tight font-semibold tracking-tight">
        {BRAND.name}’da alışveriş
      </h2>
      {NOTES.map((n) => (
        <div key={n.title}>
          <h3 className="font-semibold">{n.title}</h3>
          <p className="mt-1.5 max-w-[36ch] text-[0.92rem] leading-relaxed text-muted-foreground">{n.text}</p>
        </div>
      ))}
    </section>
  )
}
