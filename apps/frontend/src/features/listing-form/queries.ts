import { useQuery } from '@tanstack/react-query'
import type { CreateListingInput, ListingDraftInput, ListingLimits, MyListing, ReorderPhotosInput } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'

export const myListingKey = (id: string) => ['my-listings', id] as const

/** Fotoğraf adedi/boyutu/türü ve açıklama sınırı (sistem ayarı; sonra yönetici değiştirir). */
export function useListingLimits() {
  return useQuery({
    queryKey: ['listing-limits'],
    queryFn: () => api<ListingLimits>('/my/listings/limits'),
    staleTime: 5 * 60_000,
  })
}

/** Sahibinin kendi ilanı (taslak dahil). Başkasının ilanı 404 döner; tekrar denenmez. */
export function useMyListing(id: string | undefined) {
  return useQuery({
    queryKey: myListingKey(id ?? ''),
    queryFn: () => api<MyListing>(`/my/listings/${id}`),
    enabled: !!id,
    retry: (count, error) => !(error instanceof ApiRequestError && error.status < 500) && count < 2,
    // Form açıkken sekmeye dönünce sunucudan yeniden çekilip yazılanların üstüne yazılmasın
    refetchOnWindowFocus: false,
  })
}

/** İlan formu istekleri. Her biri ilanın güncel hâlini döndürür. */
export const listingApi = {
  create: (body: CreateListingInput) => api<MyListing>('/my/listings', { method: 'POST', body }),
  save: (id: string, body: ListingDraftInput) => api<MyListing>(`/my/listings/${id}`, { method: 'PATCH', body }),
  submit: (id: string) => api<MyListing>(`/my/listings/${id}/submit`, { method: 'POST' }),
  addPhoto: (id: string, file: File) => {
    const form = new FormData()
    form.append('photo', file)
    return api<MyListing>(`/my/listings/${id}/photos`, { method: 'POST', body: form })
  },
  removePhoto: (id: string, photoId: string) =>
    api<MyListing>(`/my/listings/${id}/photos/${photoId}`, { method: 'DELETE' }),
  reorderPhotos: (id: string, body: ReorderPhotosInput) =>
    api<MyListing>(`/my/listings/${id}/photos/order`, { method: 'PUT', body }),
}
