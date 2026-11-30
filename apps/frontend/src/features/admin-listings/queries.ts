import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AdminListingDetail,
  AdminListingListResponse,
  AdminListingSummary,
  ModerationAction,
  ModerationStatus,
} from '@sepotto/shared'
import { api } from '@/lib/api'
import { refreshPublicListings } from '@/features/search/queries'

/** İlan yönetimi API çağrıları. Bütün anahtarlar ['admin-listings', ...] altında. */
const KEY = ['admin-listings'] as const

export interface ListingListParams {
  q: string
  status: ModerationStatus | undefined
  /** Ana veya alt kategori kimliği (ana kategoride altındakiler de gelir) */
  categoryId?: string
  page: number
}

export function useAdminListings(params: ListingListParams) {
  const search = new URLSearchParams({ page: String(params.page) })
  if (params.q) search.set('q', params.q)
  if (params.status) search.set('status', params.status)
  if (params.categoryId) search.set('categoryId', params.categoryId)
  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<AdminListingListResponse>(`/admin/listings?${search}`, { expect: 'page' }),
    // Sayfa/sekme değişirken eski liste ekranda kalır (titreme olmaz). Kuyruk 30 sn'de bir tazelenir.
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
}

/** Yan menü rozeti, panel sayacı ve bildirim zili. 30 sn'de bir ve sekmeye dönünce yenilenir. */
export function useListingSummary(enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'summary'],
    queryFn: () => api<AdminListingSummary>('/admin/listings/summary'),
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: 'always',
  })
}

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
      refreshPublicListings(queryClient)
    },
  })
}

/** İlan başka bir işlemle değiştiyse (409) güncel hâli göstermek için. */
export function useRefreshAdminListings() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: KEY })
}

/** Kuyrukta sıradaki bekleyen ilan (karardan sonra "Sıradakine geç" için). Kendi ilanı ve bu ilan hariç. */
export async function fetchNextPending(excludeId: string, meId: string): Promise<string | null> {
  const res = await api<AdminListingListResponse>('/admin/listings?status=PENDING_REVIEW&page=1', { expect: 'page' })
  return res.items.find((i) => i.id !== excludeId && i.owner.id !== meId)?.id ?? null
}
