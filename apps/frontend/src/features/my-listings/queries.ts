import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { MyListingListResponse, OwnerAction, OwnerTabStatus } from '@sepotto/shared'
import { api } from '@/lib/api'
import { refreshPublicListings } from '@/features/search/queries'
import { PROFILE_KEY } from '@/features/profile/queries'

/**
 * İlanlarım API çağrıları. Anahtarlar ['my-listings', ...] altında: İlan Ver formundaki tek ilan
 * (`myListingKey`) de aynı önekte, böylece bir işlemden sonra liste ve açık form birlikte tazelenir.
 */
const KEY = ['my-listings'] as const

export function useMyListings(params: { q: string; status: OwnerTabStatus | undefined; page: number }) {
  const search = new URLSearchParams({ page: String(params.page) })
  if (params.q) search.set('q', params.q)
  if (params.status) search.set('status', params.status)
  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<MyListingListResponse>(`/my/listings?${search}`, { expect: 'page' }),
    // Sekme/sayfa değişirken eski liste ekranda kalır (titreme olmaz)
    placeholderData: keepPreviousData,
  })
}

const ACTION_REQUEST: Record<OwnerAction, (id: string) => { path: string; method: 'POST' | 'DELETE' }> = {
  SUBMIT: (id) => ({ path: `/my/listings/${id}/submit`, method: 'POST' }),
  DEACTIVATE: (id) => ({ path: `/my/listings/${id}/deactivate`, method: 'POST' }),
  COMPLETE: (id) => ({ path: `/my/listings/${id}/complete`, method: 'POST' }),
  DELETE: (id) => ({ path: `/my/listings/${id}`, method: 'DELETE' }),
}

/** Pasife Al / Tamamlandı / Yeniden yayına al / Sil. Başarıda ve "ilan değişmiş" hatasında listeler tazelenir. */
export function useOwnerAction() {
  const queryClient = useQueryClient()
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: KEY })
    // İlan sahibi moderatörse yönetimdeki sayaçlar da güncellensin (onay kuyruğu değişmiş olabilir)
    void queryClient.invalidateQueries({ queryKey: ['admin-listings'] })
    // Profilim'deki yayında / tamamlanan sayıları
    void queryClient.invalidateQueries({ queryKey: PROFILE_KEY })
    refreshPublicListings(queryClient)
  }
  const mutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: OwnerAction }) => {
      const { path, method } = ACTION_REQUEST[action](encodeURIComponent(id))
      return api(path, { method })
    },
    onSuccess: refresh,
  })
  return { ...mutation, refresh }
}

/**
 * Stok (karar #69): yeniden onaya düşmez. 0'a inen ya da 0'dan çıkan ilan listelere girip çıkar: herkese açık
 * listeler de tazelenir (karar #55).
 */
export function useUpdateStock() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, stock }: { id: string; stock: number }) =>
      api(`/my/listings/${encodeURIComponent(id)}/stock`, { method: 'PATCH', body: { stock } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY })
      refreshPublicListings(queryClient)
    },
  })
}
