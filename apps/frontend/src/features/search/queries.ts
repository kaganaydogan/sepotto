import { keepPreviousData, useQuery, type QueryClient } from '@tanstack/react-query'
import type { HomeShelvesResponse, ListingSearchResponse } from '@sepotto/shared'
import { api } from '@/lib/api'
import { apiQuery, readFilters, type SearchFilters } from './search-params'

const KEY = 'listing-search'

/** İlan Ara: GET /listings. Filtre/sayfa değişirken eski sonuçlar ekranda kalır (titreme olmaz). */
export function useListingSearch(filters: SearchFilters) {
  const query = apiQuery(filters)
  return useQuery({
    queryKey: [KEY, query],
    queryFn: () => api<ListingSearchResponse>(`/listings?${query}`),
    placeholderData: keepPreviousData,
    // Geri tuşuyla dönülen sonuç sayfası hemen açılsın; 30 sn sonra arka planda tazelenir
    staleTime: 30_000,
  })
}

/** Filtresiz İlan Ara'nın 1. sayfası ("Tüm ilanlar", en yeni) */
const LATEST_QUERY = apiQuery(readFilters(new URLSearchParams()))

/**
 * Ana Sayfa "Yeni eklenenler": İlan Ara'nın filtresiz ilk sayfası (karar #55). Görünürlük kuralı tek
 * yerde kalır, "Tümünü gör" bekletmeden açılır. Ana sayfa her açılışta sunucuya sorar (`staleTime: 0`): başkasının
 * kaldırılan ilanı önbellekten gelmesin; bellekteki kartlar o sırada ekranda kalır.
 */
export function useLatestListings() {
  return useQuery({
    queryKey: [KEY, LATEST_QUERY],
    queryFn: () => api<ListingSearchResponse>(`/listings?${LATEST_QUERY}`),
    staleTime: 0,
  })
}

/**
 * Ana sayfanın kategori rafları ve bölümlerin görünüp görünmeyeceği (karar #67), tek istek. Anahtarı aramayla aynı aileden:
 * `refreshPublicListings` bunu da yeniler. `staleTime: 0`: kaldırılan ilan önbellekten gelmesin.
 */
export function useHomeShelves() {
  return useQuery({
    queryKey: [KEY, 'home'],
    queryFn: () => api<HomeShelvesResponse>('/listings/home'),
    staleTime: 0,
  })
}

/**
 * Üst menünün kısa listeleri (karar #61): arama önerileri ve kategori panelindeki son ilanlar. İlan Ara ile aynı sorgu ve
 * önbellek: görünürlük kuralı tek yerde kalır, arkasından İlan Ara açılınca sonuç hazırdır. Yalnız `enabled` iken istenir.
 */
export function useListingPreview(filters: Partial<SearchFilters>, enabled: boolean) {
  const query = apiQuery({ ...readFilters(new URLSearchParams()), ...filters })
  return useQuery({
    queryKey: [KEY, query],
    queryFn: () => api<ListingSearchResponse>(`/listings?${query}`),
    enabled,
    staleTime: 30_000,
  })
}

/** Yayındaki ilanlar değişti (onay, kaldırma, pasife alma, askı…): ana sayfa, arama ve detay yeniden istensin. */
export function refreshPublicListings(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: [KEY] })
  void queryClient.invalidateQueries({ queryKey: ['listing-detail'] })
}
