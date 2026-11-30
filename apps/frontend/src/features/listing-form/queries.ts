import { useQuery } from '@tanstack/react-query'
import { photoIdSchema } from '@sepotto/shared'
import type {
  CreateListingInput,
  EditSessionStatus,
  UpdateListingInput,
  ListingLimits,
  ItemCondition,
  ListingPhotoView,
  MyListing,
  PriceHintResponse,
  PublishedEditInput,
  ReorderPhotosInput,
} from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'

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

/**
 * Fiyat yardımcısı: seçili alt kategoride (ve durumda) başka satıcıların fiyat aralığı. Kategori ya da durum
 * değişince bir istek; sonuç 5 dakika önbellekte (yazarken her tuşta istek gitmez).
 */
export function usePriceHint(categoryId: string | null, condition: ItemCondition | null) {
  return useQuery({
    queryKey: ['price-hint', categoryId, condition],
    queryFn: () => {
      const q = new URLSearchParams({ categoryId: categoryId ?? '' })
      if (condition) q.set('condition', condition)
      return api<PriceHintResponse>(`/my/listings/price-hint?${q}`)
    },
    enabled: !!categoryId,
    staleTime: 5 * 60_000,
    // Yardımcı bilgidir: hata olursa sessizce gösterilmez
    retry: false,
  })
}

/** İlan formu istekleri. Her biri ilanın güncel hâlini döndürür. */
export const listingApi = {
  create: (body: CreateListingInput) => api<MyListing>('/my/listings', { method: 'POST', body }),
  save: (id: string, body: UpdateListingInput) => api<MyListing>(`/my/listings/${id}`, { method: 'PATCH', body }),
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

  // ── Yayındaki ilanı düzenleme: kaydedilene kadar ilan değişmez ──
  /** Yeni hâli kaydeder, ilan yeniden onaya gider */
  editPublished: (id: string, body: PublishedEditInput) =>
    api<MyListing>(`/my/listings/${id}/edit`, { method: 'POST', body }),
  /**
   * Bekleyen fotoğraf: yalnız sahibi görür, kaydedilince ilana eklenir. `session`: bu düzenleme ekranının (sekmenin) oturumu;
   * başka sekmenin açılışı, kaydı ya da vazgeçmesi bu fotoğrafları silemez.
   */
  addStagedPhoto: (id: string, session: string, file: File) => {
    const form = new FormData()
    form.append('photo', file)
    return api<ListingPhotoView>(`/my/listings/${id}/edit-photos/${session}`, { method: 'POST', body: form })
  },
  /**
   * Açık düzenleme ekranının "buradayım" bildirimi: bu oturumun bekleyen fotoğrafları bırakılmış sayılmaz. Yanıt, oturumun
   * sunucuda duran bekleyen fotoğrafları (ekran uzun süre uykuda kaldıysa temizlenenler listede yoktur).
   */
  touchEditSession: async (id: string, session: string): Promise<EditSessionStatus> => {
    const status: unknown = await api(`/my/listings/${id}/edit-photos/${session}/keepalive`, { method: 'POST' })
    // Biçim çalışma anında denetlenir: `{}` gibi bozuk bir yanıt "sunucuda bekleyen fotoğraf yok" sayılırsa ekrandaki fotoğraflar
    // kaybolmuş diye kaldırılırdı (kimlik olmayan eleman da: ekrandaki fotoğraf "listede yok" sayılırdı). Geçerli boş dizi ise
    // gerçekten "hepsi temizlenmiş" demektir.
    const ids = (status as { photoIds?: unknown } | null)?.photoIds
    if (!Array.isArray(ids) || !ids.every((x) => photoIdSchema.safeParse(x).success)) throw new ApiRequestError(200, INVALID_RESPONSE)
    return { photoIds: ids as string[] }
  },
  /** Ekran açılırken: bırakılmış (eski) düzenlemelerin bekleyen fotoğrafları */
  discardAbandonedStagedPhotos: (id: string) => api<void>(`/my/listings/${id}/edit-photos`, { method: 'DELETE' }),
  /** "Kaydetmeden çık": bu oturumun bekleyen fotoğrafları */
  discardStagedPhotos: (id: string, session: string) =>
    api<void>(`/my/listings/${id}/edit-photos/${session}`, { method: 'DELETE' }),
  discardStagedPhoto: (id: string, session: string, photoId: string) =>
    api<void>(`/my/listings/${id}/edit-photos/${session}/${photoId}`, { method: 'DELETE' }),
}
