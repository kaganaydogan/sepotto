import { useQuery } from '@tanstack/react-query'
import { isListingNumber, type ListingDetail } from '@sepotto/shared'
import { api } from '@/lib/api'

/**
 * İlan Detay: GET /listings/:no. Adresteki numara bozuksa ("abc", "012") API'ye hiç sorulmaz, sayfa
 * doğrudan "İlan bulunamadı" der. 404 yeniden denenmez (genel kural: 4xx yanıtlar tekrar istenmez).
 * Aramadan açılıp geri dönülen ilan 30 sn içinde yeniden istenmez.
 */
export function useListingDetail(no: string | undefined) {
  return useQuery({
    queryKey: ['listing-detail', no],
    queryFn: () => api<ListingDetail>(`/listings/${no}`),
    enabled: isListingNumber(no),
    staleTime: 30_000,
  })
}
