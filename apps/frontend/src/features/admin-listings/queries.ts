import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  ListingDetail,
  AdminListingDetail,
  AdminListingListResponse,
  AdminListingSort,
  AdminNextPendingResponse,
  BulkListingsInput,
  BulkResult,
  ModerationAction,
  ModerationStatus,
} from '@sepotto/shared'
import { listingIdSchema } from '@sepotto/shared'
import { ApiRequestError, INVALID_RESPONSE, api } from '@/lib/api'
import { refreshPublicListings } from '@/features/search/queries'
import { INBOX_KEY } from '@/features/admin/inbox'

/** İlan yönetimi API çağrıları. Bütün anahtarlar ['admin-listings', ...] altında. */
const KEY = ['admin-listings'] as const

export interface ListingListParams {
  q: string
  status: ModerationStatus | undefined
  /** Ana veya alt kategori kimliği (ana kategoride altındakiler de gelir) */
  categoryId?: string
  /** Yalnız bu hesabın ilanları (kullanıcı detayındaki "İlanları") */
  ownerId?: string
  /** İlk kez onaya geldiği gün aralığı (Raporlar'dan gelinir) */
  from?: string
  to?: string
  sort?: AdminListingSort
  page: number
}

export function useAdminListings(params: ListingListParams, enabled = true) {
  const search = new URLSearchParams({ page: String(params.page) })
  if (params.q) search.set('q', params.q)
  if (params.status) search.set('status', params.status)
  if (params.categoryId) search.set('categoryId', params.categoryId)
  if (params.ownerId) search.set('ownerId', params.ownerId)
  if (params.from) search.set('from', params.from)
  if (params.to) search.set('to', params.to)
  if (params.sort) search.set('sirala', params.sort)
  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<AdminListingListResponse>(`/admin/listings?${search}`, { expect: 'page' }),
    enabled,
    // Sayfa/sekme değişirken eski liste ekranda kalır (titreme olmaz). Kuyruk 30 sn'de bir tazelenir.
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
}

/** Genel bakıştaki onay kuyruğu ve İlanlar sayıları aynı istekten (İlanlar ekranının "Onay bekleyen" sekmesiyle aynı uç). */
export const usePendingQueue = (enabled = true) => useAdminListings({ q: '', status: 'PENDING_REVIEW', page: 1 }, enabled)

export function useAdminListing(id: string) {
  return useQuery({
    queryKey: [...KEY, 'detail', id],
    queryFn: () => api<AdminListingDetail>(`/admin/listings/${encodeURIComponent(id)}`),
  })
}

const ACTION_PATHS: Record<ModerationAction, string> = { APPROVE: 'approve', REJECT: 'reject', REMOVE: 'remove' }

/**
 * Onayla / Reddet / Yayından Kaldır. `version` olarak ekranda incelenen sürüm (updatedAt) gönderilir:
 * ilan bu arada değiştiyse sunucu 409 döner. Başarıda dönen güncel detay önbelleğe yazılır, listeler tazelenir.
 */
/** Karar #93 · "Sitede nasıl görünecek": ilanın sitedeki sayfasının verisi (yalnız istenince) */
export function useListingSitePreview(id: string, enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, 'preview', id],
    queryFn: () => api<ListingDetail>(`/admin/listings/${encodeURIComponent(id)}/preview`),
    enabled,
  })
}

export function useListingDecision(listing: Pick<AdminListingDetail, 'id' | 'updatedAt'>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ action, reason }: { action: ModerationAction; reason?: string }) =>
      api<AdminListingDetail>(`/admin/listings/${encodeURIComponent(listing.id)}/${ACTION_PATHS[action]}`, {
        method: 'POST',
        body: { version: listing.updatedAt, ...(reason !== undefined && { reason }) },
      }),
    onSuccess: (detail) => {
      queryClient.setQueryData([...KEY, 'detail', listing.id], detail)
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] })
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'summary'] })
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
      refreshPublicListings(queryClient)
    },
  })
}

/** Karar #129 · seçilen ilanlara aynı karar */
export function useBulkListings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: BulkListingsInput) => api<BulkResult>('/admin/listings/bulk', { method: 'POST', body }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY })
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
      refreshPublicListings(queryClient)
    },
  })
}

/** İlan başka bir işlemle değiştiyse (409) güncel hâli göstermek için. */
export function useRefreshAdminListings() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: KEY })
}

/**
 * Kuyrukta sıradaki bekleyen ilan (karardan sonra "Sıradakine geç" için, karar #76): sunucu bütün kuyrukta arar, moderatörün kendi
 * ilanı ve bu ilan hariç. Boş kuyruk `null`; istek başarısız olursa HATA fırlatır (ekran "kuyruk boş" ile "bakılamadı"yı ayırır).
 */
export async function fetchNextPending(excludeId: string): Promise<string | null> {
  const res = await api<AdminNextPendingResponse>(`/admin/listings/next?exclude=${encodeURIComponent(excludeId)}`)
  // Biçimi çalışma anında denetle: kimlik ya da null değilse yanıt bozuk (yanlış ilana gidilmesin)
  if (res?.id !== null && !listingIdSchema.safeParse(res?.id).success) throw new ApiRequestError(200, INVALID_RESPONSE)
  return res.id
}
