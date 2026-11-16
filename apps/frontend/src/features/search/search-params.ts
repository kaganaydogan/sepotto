import {
  CURRENCIES,
  CURRENCY_SHORT,
  LISTING_PRICE_MAX,
  SEARCH_DAYS,
  type CategoryOption,
  type Currency,
  type SearchDays,
  type SearchSort,
} from '@sepotto/shared'

/**
 * İlan Ara filtreleri adreste durur (karar #36, #52): yenileme, geri tuşu ve bağlantı paylaşımı aynı sonucu açar.
 *   /ilanlar?q=bisiklet&kategori=<id>&min=100&max=500&para=USD&tarih=7&sirala=fiyat-artan&sayfa=2
 * Adres elle bozulmuşsa (ör. `min=abc`, `tarih=3`) o değer yok sayılır: sayfa hata vermez, filtresiz açılır.
 */
export interface SearchFilters {
  q: string
  kategori: string | undefined
  min: number | undefined
  max: number | undefined
  /** Fiyat aralığının para birimi; aralık yoksa anlamı yok */
  para: Currency
  tarih: SearchDays | undefined
  sirala: SearchSort
  sayfa: number
}

/** Adresteki Türkçe sıralama adları */
export const SORT_SLUGS: Record<SearchSort, string> = {
  newest: 'en-yeni',
  oldest: 'en-eski',
  price_asc: 'fiyat-artan',
  price_desc: 'fiyat-azalan',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function price(value: string | null): number | undefined {
  if (!value || !/^\d{1,8}$/.test(value)) return undefined
  const n = Number(value)
  return n <= LISTING_PRICE_MAX ? n : undefined
}

export function readFilters(params: URLSearchParams): SearchFilters {
  let min = price(params.get('min'))
  let max = price(params.get('max'))
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min]
  const kategori = params.get('kategori') ?? ''
  const para = params.get('para') as Currency
  const tarih = Number(params.get('tarih'))
  const sirala = (Object.keys(SORT_SLUGS) as SearchSort[]).find((s) => SORT_SLUGS[s] === params.get('sirala'))
  const sayfa = Number(params.get('sayfa'))
  return {
    q: (params.get('q') ?? '').trim().slice(0, 100),
    kategori: UUID.test(kategori) ? kategori : undefined,
    min,
    max,
    para: CURRENCIES.includes(para) ? para : 'TRY',
    tarih: (SEARCH_DAYS as readonly number[]).includes(tarih) ? (tarih as SearchDays) : undefined,
    sirala: sirala ?? 'newest',
    sayfa: Number.isInteger(sayfa) && sayfa >= 1 && sayfa <= 1000 ? sayfa : 1,
  }
}

export const hasPrice = (f: SearchFilters) => f.min !== undefined || f.max !== undefined

/** Sıralama ve sayfa dışında bir filtre var mı? ("Filtreleri temizle" düğmesi bunu gösterir) */
export const hasFilters = (f: SearchFilters) => !!f.q || !!f.kategori || hasPrice(f) || f.tarih !== undefined

/** Filtreleri adrese çevirir. Varsayılan değerler (TL, en yeni, 1. sayfa) yazılmaz: adres kısa kalır. */
export function searchPageHref(f: SearchFilters): string {
  const sp = new URLSearchParams()
  if (f.q) sp.set('q', f.q)
  if (f.kategori) sp.set('kategori', f.kategori)
  if (f.min !== undefined) sp.set('min', String(f.min))
  if (f.max !== undefined) sp.set('max', String(f.max))
  if (hasPrice(f) && f.para !== 'TRY') sp.set('para', f.para)
  if (f.tarih !== undefined) sp.set('tarih', String(f.tarih))
  if (f.sirala !== 'newest') sp.set('sirala', SORT_SLUGS[f.sirala])
  if (f.sayfa > 1) sp.set('sayfa', String(f.sayfa))
  const qs = sp.toString()
  return qs ? `/ilanlar?${qs}` : '/ilanlar'
}

/** Filtre değişince 1. sayfaya dönülür (yeni sonuç kümesinde eski sayfa numarası anlamsız). */
export const withFilter = (f: SearchFilters, change: Partial<SearchFilters>): SearchFilters => ({ ...f, sayfa: 1, ...change })

/** Bütün filtreler kalkar; seçilen sıralama korunur. */
export const clearedFilters = (f: SearchFilters): SearchFilters => ({
  q: '',
  kategori: undefined,
  min: undefined,
  max: undefined,
  para: 'TRY',
  tarih: undefined,
  sirala: f.sirala,
  sayfa: 1,
})

/** API sorgusu (`GET /listings`): adlar `listingSearchQuerySchema` ile aynı. */
export function apiQuery(f: SearchFilters): string {
  const sp = new URLSearchParams({ sort: f.sirala, page: String(f.sayfa) })
  if (f.q) sp.set('q', f.q)
  if (f.kategori) sp.set('categoryId', f.kategori)
  if (f.min !== undefined) sp.set('minPrice', String(f.min))
  if (f.max !== undefined) sp.set('maxPrice', String(f.max))
  if (hasPrice(f)) sp.set('currency', f.para)
  if (f.tarih !== undefined) sp.set('days', String(f.tarih))
  return sp.toString()
}

/** Seçili kategori ve (alt kategoriyse) üst kategorisi. Pasife alınmış veya bilinmeyen kategoride null. */
export function findCategory(categories: CategoryOption[] | undefined, id: string | undefined) {
  if (!id || !categories) return null
  for (const main of categories) {
    if (main.id === id) return { main, child: null }
    const child = main.children.find((c) => c.id === id)
    if (child) return { main, child }
  }
  return null
}

const amount = new Intl.NumberFormat('tr-TR')

/** Fiyat aralığının kısa yazımı: "100 – 500 TL", "100 TL ve üzeri", "500 $ ve altı" */
export function priceLabel(f: SearchFilters): string {
  const unit = CURRENCY_SHORT[f.para]
  if (f.min !== undefined && f.max !== undefined) return `${amount.format(f.min)} – ${amount.format(f.max)} ${unit}`
  if (f.min !== undefined) return `${amount.format(f.min)} ${unit} ve üzeri`
  return `${amount.format(f.max ?? 0)} ${unit} ve altı`
}

/** İlan Detay adresi: ilan numarasıyla, kısa ve paylaşılabilir. */
export const listingHref = (number: number) => `/ilan/${number}`

/** Bir kategorinin bütün ilanları (İlan Detay'daki kategori ve "Benzer ilanlar" bağlantıları, karar #36) */
export const categorySearchHref = (categoryId: string) => `/ilanlar?kategori=${categoryId}`
