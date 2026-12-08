import { keepPreviousData, useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query'
import { nextSearchPage, type HomeShelvesResponse, type ListingSearchResponse } from '@sepotto/shared'
import { api } from '@/lib/api'
import { SELLER_PAGE_KEY } from '@/features/seller/queries'
import { LISTING_QUESTIONS_KEY } from '@/features/questions/queries'
import { apiQuery, readFilters, type SearchFilters } from './search-params'

const KEY = 'listing-search'

/**
 * İlan Ara (karar #71): GET /listings sayfa sayfa; sonraki sayfa listenin sonuna eklenir. Anahtar yalnız
 * süzgeçlerdir: kaç sayfa yüklendiği adreste (`sayfa`) durur ama anahtarı değiştirmez. Seçenek sayıları (`facets`) yalnız
 * 1. sayfada gelir. Süzgeç değişirken eski sonuçlar ekranda kalır (titreme olmaz).
 */
export function useListingSearch(filters: SearchFilters) {
  const key = apiQuery({ ...filters, sayfa: 1 })
  return useInfiniteQuery({
    queryKey: [KEY, 'list', key],
    // Seçenek sayıları (süzgeçlerin yanındaki rakamlar) yalnız 1. sayfayla istenir
    queryFn: ({ pageParam }) =>
      api<ListingSearchResponse>(`/listings?${apiQuery({ ...filters, sayfa: pageParam })}${pageParam === 1 ? '&facets=1' : ''}`, {
        expect: 'page',
      }),
    initialPageParam: 1,
    // Ortak sayfa sınırının ötesi istenmez (sunucu o sayfayı 400 ile reddeder)
    getNextPageParam: nextSearchPage,
    placeholderData: keepPreviousData,
    // Geri tuşuyla dönülen sonuç sayfası hemen açılsın; 30 sn sonra arka planda tazelenir
    staleTime: 30_000,
  })
}

/** Filtresiz İlan Ara'nın 1. sayfası ("Tüm ilanlar", en yeni) */
const LATEST_QUERY = apiQuery(readFilters(new URLSearchParams()))

/**
 * Ana Sayfa "Yeni eklenenler": İlan Ara ile aynı uç noktanın filtresiz ilk sayfası (karar #55): görünürlük kuralı
 * tek yerde kalır. Önbellek İlan Ara ile paylaşılmaz (o sayfa sayfa yüklenir, karar #71; "Tümünü gör" kendi isteğini atar).
 * Ana sayfa her açılışta sunucuya sorar (`staleTime: 0`): başkasının
 * kaldırılan ilanı önbellekten gelmesin; bellekteki kartlar o sırada ekranda kalır.
 */
export function useLatestListings() {
  return useQuery({
    queryKey: [KEY, LATEST_QUERY],
    queryFn: () => api<ListingSearchResponse>(`/listings?${LATEST_QUERY}`, { expect: 'page' }),
    staleTime: 0,
  })
}

/**
 * Ana sayfanın kategori rafları ve bölümlerin görünüp görünmeyeceği (karar #67), tek istek; üst menünün kategori paneli de bunu okur. Anahtarı aramayla aynı aileden:
 * `refreshPublicListings` bunu da yeniler. `staleTime: 0`: kaldırılan ilan önbellekten gelmesin.
 * `menu`: üst menünün kategori paneli (karar #76): yalnız panel ilk açılınca istenir; sayfa ana sayfa değilken her sekme dönüşünde
 * bütün rafları yeniden istemesin diye 1 dakika taze sayılır (yayın değişince `refreshPublicListings` yine yeniler).
 */
export function useHomeShelves(enabled = true, menu = false) {
  return useQuery({
    queryKey: [KEY, 'home'],
    queryFn: () => api<HomeShelvesResponse>('/listings/home'),
    staleTime: menu ? 60_000 : 0,
    refetchOnWindowFocus: !menu,
    enabled,
  })
}

/**
 * Üst menünün kısa listeleri (karar #61): arama önerileri ve kategori panelindeki son ilanlar. İlan Ara ile aynı uç nokta:
 * görünürlük kuralı tek yerde kalır (önbellek paylaşılmaz, İlan Ara sayfa sayfa yüklenir, karar #71). Yalnız `enabled` iken istenir.
 */
export function useListingPreview(filters: Partial<SearchFilters>, enabled: boolean) {
  const query = apiQuery({ ...readFilters(new URLSearchParams()), ...filters })
  return useQuery({
    queryKey: [KEY, query],
    queryFn: () => api<ListingSearchResponse>(`/listings?${query}`, { expect: 'page' }),
    enabled,
    staleTime: 30_000,
  })
}

/** Yayındaki ilanlar değişti (onay, kaldırma, pasife alma, askı…): ana sayfa, arama, detay ve satıcı sayfası yeniden istensin. */
export function refreshPublicListings(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: [KEY] })
  void queryClient.invalidateQueries({ queryKey: ['listing-detail'] })
  void queryClient.invalidateQueries({ queryKey: [SELLER_PAGE_KEY] })
  // Askıya alınan üyenin soruları gizlenir, kapanan ilanın soruları görünmez (karar #82)
  void queryClient.invalidateQueries({ queryKey: [LISTING_QUESTIONS_KEY] })
}
