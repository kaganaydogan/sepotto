import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ListingSearchResponse } from '@sepotto/shared'
import { api } from '@/lib/api'
import { apiQuery, type SearchFilters } from './search-params'

/** İlan Ara: GET /listings. Filtre/sayfa değişirken eski sonuçlar ekranda kalır (titreme olmaz). */
export function useListingSearch(filters: SearchFilters) {
  const query = apiQuery(filters)
  return useQuery({
    queryKey: ['listing-search', query],
    queryFn: () => api<ListingSearchResponse>(`/listings?${query}`),
    placeholderData: keepPreviousData,
    // Geri tuşuyla dönülen sonuç sayfası hemen açılsın; 30 sn sonra arka planda tazelenir
    staleTime: 30_000,
  })
}
