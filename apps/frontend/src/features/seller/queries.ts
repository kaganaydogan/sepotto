import { useInfiniteQuery } from '@tanstack/react-query'
import { isSellerHandle, nextSearchPage, type SellerPage } from '@sepotto/shared'
import { api } from '@/lib/api'

/** Satıcı sayfasının adresi (karar #81) */
export const sellerHref = (handle: string) => `/satici/${handle}`

/**
 * Karar #81 · satıcı sayfası: GET /sellers/:handle sayfa sayfa ("Daha fazla göster" sonrakini ekler). Biçimi bozuk adres API'ye
 * hiç sorulmaz (sayfa doğrudan "Satıcı bulunamadı" der). Kullanıcı değişince bellek sıfırlanır (lib/query-client.ts): kartlardaki
 * "Sizin ilanınız" yeni hesaba göre gelir.
 */
export function useSellerPage(handle: string | undefined) {
  return useInfiniteQuery({
    queryKey: ['seller-page', handle],
    queryFn: ({ pageParam }) => api<SellerPage>(`/sellers/${handle}?page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (last) => nextSearchPage(last.listings),
    enabled: isSellerHandle(handle),
    staleTime: 30_000,
  })
}
