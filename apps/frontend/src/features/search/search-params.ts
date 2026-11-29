import {
  BRAND_MAX,
  ITEM_CONDITION_LABELS,
  LISTING_PRICE_MAX,
  SEARCH_BRANDS_MAX,
  SEARCH_DAYS,
  SEARCH_PAGE_MAX,
  brandKeyOf,
  cityByCode,
  SEARCH_DAYS_LABELS,
  type BrandFacet,
  type CategoryOption,
  type ItemCondition,
  type SearchDays,
  type SearchSort,
} from '@sepotto/shared'

/**
 * İlan Ara filtreleri adreste durur (karar #36, #52, #69): yenileme, geri tuşu ve bağlantı paylaşımı aynı sonucu açar.
 *   /ilanlar?q=bisiklet&kategori=<id>&min=100&max=500&durum=ikinci-el&sehir=34&marka=apple,samsung&tarih=7&sirala=fiyat-artan&sayfa=2
 * Adres elle bozulmuşsa (ör. `min=abc`, `tarih=3`, `sehir=99`) o değer yok sayılır: sayfa hata vermez, filtresiz açılır.
 * Fiyat yalnız TL'dir (karar #69); eski adreslerdeki `para=` yok sayılır.
 */
export interface SearchFilters {
  q: string
  kategori: string | undefined
  min: number | undefined
  max: number | undefined
  /** Sıfır / İkinci el */
  durum: ItemCondition | undefined
  /** İlin plaka kodu (1–81) */
  sehir: number | undefined
  /** Marka anahtarları (`brandKeyOf`), seçiliş sırasıyla */
  marka: string[]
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

/** Adresteki Türkçe ürün durumu adları */
export const CONDITION_SLUGS: Record<ItemCondition, string> = { NEW: 'sifir', USED: 'ikinci-el' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function price(value: string | null): number | undefined {
  if (!value || !/^\d{1,8}$/.test(value)) return undefined
  const n = Number(value)
  return n <= LISTING_PRICE_MAX ? n : undefined
}

/** "apple,Samsung,,apple" → ["apple", "samsung"]; çok uzun anahtar atılır, en fazla `SEARCH_BRANDS_MAX` marka */
function brands(value: string | null): string[] {
  if (!value) return []
  const keys = value.split(',').map(brandKeyOf).filter((k) => k && k.length <= BRAND_MAX)
  return [...new Set(keys)].slice(0, SEARCH_BRANDS_MAX)
}

export function readFilters(params: URLSearchParams): SearchFilters {
  let min = price(params.get('min'))
  let max = price(params.get('max'))
  if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min]
  const kategori = params.get('kategori') ?? ''
  const durum = (Object.keys(CONDITION_SLUGS) as ItemCondition[]).find((c) => CONDITION_SLUGS[c] === params.get('durum'))
  const sehir = Number(params.get('sehir'))
  const tarih = Number(params.get('tarih'))
  const sirala = (Object.keys(SORT_SLUGS) as SearchSort[]).find((s) => SORT_SLUGS[s] === params.get('sirala'))
  const sayfa = Number(params.get('sayfa'))
  return {
    q: (params.get('q') ?? '').trim().slice(0, 100),
    kategori: UUID.test(kategori) ? kategori : undefined,
    min,
    max,
    durum,
    sehir: Number.isInteger(sehir) && cityByCode(sehir) ? sehir : undefined,
    marka: brands(params.get('marka')),
    tarih: (SEARCH_DAYS as readonly number[]).includes(tarih) ? (tarih as SearchDays) : undefined,
    sirala: sirala ?? 'newest',
    sayfa: Number.isInteger(sayfa) && sayfa >= 1 && sayfa <= SEARCH_PAGE_MAX ? sayfa : 1,
  }
}

export const hasPrice = (f: SearchFilters) => f.min !== undefined || f.max !== undefined

/** Sıralama ve sayfa dışında bir filtre var mı? ("Filtreleri temizle" düğmesi bunu gösterir) */
export const hasFilters = (f: SearchFilters) =>
  !!f.q || !!f.kategori || hasPrice(f) || !!f.durum || f.sehir !== undefined || f.marka.length > 0 || f.tarih !== undefined

/** Filtreleri adrese çevirir. Varsayılan değerler (en yeni, 1. sayfa) yazılmaz: adres kısa kalır. */
export function searchPageHref(f: SearchFilters): string {
  const sp = new URLSearchParams()
  if (f.q) sp.set('q', f.q)
  if (f.kategori) sp.set('kategori', f.kategori)
  if (f.min !== undefined) sp.set('min', String(f.min))
  if (f.max !== undefined) sp.set('max', String(f.max))
  if (f.durum) sp.set('durum', CONDITION_SLUGS[f.durum])
  if (f.sehir !== undefined) sp.set('sehir', String(f.sehir))
  if (f.marka.length > 0) sp.set('marka', f.marka.join(','))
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
  ...readFilters(new URLSearchParams()),
  sirala: f.sirala,
})

/** API sorgusu (`GET /listings`): adlar `listingSearchQuerySchema` ile aynı. */
export function apiQuery(f: SearchFilters): string {
  const sp = new URLSearchParams({ sort: f.sirala, page: String(f.sayfa) })
  if (f.q) sp.set('q', f.q)
  if (f.kategori) sp.set('categoryId', f.kategori)
  if (f.min !== undefined) sp.set('minPrice', String(f.min))
  if (f.max !== undefined) sp.set('maxPrice', String(f.max))
  if (f.durum) sp.set('condition', f.durum)
  if (f.sehir !== undefined) sp.set('city', String(f.sehir))
  if (f.marka.length > 0) sp.set('brands', f.marka.join(','))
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

/** Fiyat aralığının kısa yazımı: "100 – 500 TL", "100 TL ve üzeri", "500 TL ve altı" */
export function priceLabel(f: SearchFilters): string {
  if (f.min !== undefined && f.max !== undefined) return `${amount.format(f.min)} – ${amount.format(f.max)} TL`
  if (f.min !== undefined) return `${amount.format(f.min)} TL ve üzeri`
  return `${amount.format(f.max ?? 0)} TL ve altı`
}

export const conditionLabel = (c: ItemCondition) => ITEM_CONDITION_LABELS[c]

/** Uygulanan süzgeçlerin her biri: ekrandaki adı ve kaldırılınca adres */
export interface AppliedFilter {
  key: string
  label: string
  without: Partial<SearchFilters>
}

export function appliedFilters(f: SearchFilters, categories: CategoryOption[] | undefined, brands: BrandFacet[] | undefined): AppliedFilter[] {
  const list: AppliedFilter[] = []
  if (f.q) list.push({ key: 'q', label: `"${f.q}"`, without: { q: '' } })
  if (f.kategori) {
    const cat = findCategory(categories, f.kategori)
    list.push({ key: 'kategori', label: cat ? (cat.child?.name ?? cat.main.name) : 'Seçili kategori', without: { kategori: undefined } })
  }
  if (f.durum) list.push({ key: 'durum', label: ITEM_CONDITION_LABELS[f.durum], without: { durum: undefined } })
  if (f.sehir !== undefined) list.push({ key: 'sehir', label: cityByCode(f.sehir)?.name ?? 'Seçili şehir', without: { sehir: undefined } })
  for (const key of f.marka) {
    list.push({
      key: `marka:${key}`,
      label: brands?.find((b) => b.key === key)?.label ?? key,
      without: { marka: f.marka.filter((k) => k !== key) },
    })
  }
  if (hasPrice(f)) list.push({ key: 'fiyat', label: priceLabel(f), without: { min: undefined, max: undefined } })
  if (f.tarih) list.push({ key: 'tarih', label: SEARCH_DAYS_LABELS[f.tarih], without: { tarih: undefined } })
  return list
}

/** İlan Detay adresi: ilan numarasıyla, kısa ve paylaşılabilir. */
export const listingHref = (number: number) => `/ilan/${number}`

/** Bir kategorinin bütün ilanları (İlan Detay'daki kategori ve "Benzer ilanlar" bağlantıları, karar #36) */
export const categorySearchHref = (categoryId: string) => `/ilanlar?kategori=${categoryId}`
