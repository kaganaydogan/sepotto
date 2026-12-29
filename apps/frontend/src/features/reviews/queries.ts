import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { REVIEWS_PAGE_MAX, type MyReview, type PendingReviews, type PublicReview, type ReviewSort, type ReviewsPage } from '@sepotto/shared'
import { withReauth } from '@/features/admin/reauth-request'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'

/*
 * Karar #87 · Değerlendirme. Kullanıcı değişince bellek sıfırlanır (lib/query-client.ts): "Yanıtla" ve "Kaldır" önceki kullanıcıya
 * göre kalmaz.
 */
export const REVIEWS_KEY = 'reviews'

export type ReviewScope = { kind: 'listing'; number: number } | { kind: 'seller'; handle: string }

export interface ReviewFilters {
  star: number | null
  photos: boolean
  sort: ReviewSort
}

export const NO_FILTERS: ReviewFilters = { star: null, photos: false, sort: 'yeni' }

const isString = (v: unknown) => typeof v === 'string'
const isDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const isPhoto = (p: unknown) => isObject(p) && [p.id, p.url, p.thumbUrl].every(isString)
const isReply = (r: unknown) => r === null || (isObject(r) && isString(r.text) && isDate(r.at) && typeof r.stale === 'boolean')

const isPublicReview = (r: unknown): r is PublicReview =>
  isObject(r) &&
  [r.id, r.author].every(isString) &&
  isNum(r.rating) &&
  (r.comment === null || isString(r.comment)) &&
  isDate(r.createdAt) &&
  (r.editedAt === null || isDate(r.editedAt)) &&
  Array.isArray(r.photos) &&
  r.photos.every(isPhoto) &&
  isReply(r.reply) &&
  (r.item === null || (isObject(r.item) && isString(r.item.title) && (r.item.listingNo === null || isNum(r.item.listingNo)))) &&
  typeof r.canReply === 'boolean'

const isStats = (s: unknown) =>
  s === null ||
  (isObject(s) &&
    [s.average, s.count, s.withContent, s.withPhotos].every(isNum) &&
    Array.isArray(s.distribution) &&
    s.distribution.length === 5 &&
    s.distribution.every(isNum))

/** Yanıtın biçimi çalışma anında denetlenir: eksik alanlı yanıt bölümü çökertmesin, "Tekrar dene" göstersin */
function isReviewsPage(body: unknown): body is ReviewsPage {
  if (!isObject(body) || !isObject(body.reviews)) return false
  const r = body.reviews
  return (
    isStats(body.stats) &&
    Array.isArray(r.items) &&
    r.items.every(isPublicReview) &&
    [r.total, r.page, r.pageSize].every(isNum) &&
    typeof body.canModerate === 'boolean'
  )
}

const scopeKey = (s: ReviewScope) => (s.kind === 'listing' ? `ilan-${s.number}` : `satici-${s.handle}`)
const scopePath = (s: ReviewScope) => (s.kind === 'listing' ? `/listings/${s.number}/reviews` : `/sellers/${s.handle}/reviews`)

/** Sayfa sayfa değerlendirmeler; `stats` süzgeçten bağımsızdır (ilk sayfadan okunur) */
export function useReviews(scope: ReviewScope, filters: ReviewFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: [REVIEWS_KEY, scopeKey(scope), filters],
    queryFn: async ({ pageParam }) => {
      const q = new URLSearchParams({ page: String(pageParam), sirala: filters.sort })
      if (filters.star) q.set('puan', String(filters.star))
      if (filters.photos) q.set('foto', '1')
      const body: unknown = await api(`${scopePath(scope)}?${q}`)
      if (!isReviewsPage(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    initialPageParam: 1,
    getNextPageParam: (last) => {
      const { page, pageSize, total } = last.reviews
      return page * pageSize < total && page < REVIEWS_PAGE_MAX ? page + 1 : undefined
    },
    // Süzgeç değişince önceki liste görünür kalır (yer zıplamaz), yenisi gelince değişir
    placeholderData: (prev) => prev,
    enabled,
    staleTime: 30_000,
  })
}

/** Bir işlemden sonra: listeler, ilan sayfası (puan satırı), satıcı sayfası ve Siparişlerim tazelenir */
export function useRefreshReviews() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: [REVIEWS_KEY] })
    void qc.invalidateQueries({ queryKey: ['listing-detail'] })
    void qc.invalidateQueries({ queryKey: ['seller-page'] })
    void qc.invalidateQueries({ queryKey: ['my-orders'] })
    void qc.invalidateQueries({ queryKey: ['order'] })
    // Hesabım: özet, Değerlendirmelerim (karar #91)
    void qc.invalidateQueries({ queryKey: ['account'] })
  }
}

export interface ReviewDraft {
  rating: number
  comment: string
  /** Kalacak eski fotoğraflar (düzenlemede) */
  keepPhotoIds: string[]
  files: File[]
}

function formOf(d: ReviewDraft, extra: Record<string, string>) {
  const f = new FormData()
  for (const [k, v] of Object.entries(extra)) f.append(k, v)
  f.append('rating', String(d.rating))
  f.append('comment', d.comment)
  for (const id of d.keepPhotoIds) f.append('keepPhotoIds', id)
  for (const file of d.files) f.append('photos', file)
  return f
}

export function useSaveReview() {
  const refresh = useRefreshReviews()
  return useMutation({
    mutationFn: ({ orderItemId, reviewId, draft }: { orderItemId: string; reviewId: string | null; draft: ReviewDraft }) =>
      reviewId
        ? api<MyReview>(`/my/reviews/${reviewId}`, { method: 'PATCH', body: formOf(draft, {}) })
        : api<MyReview>('/my/reviews', { method: 'POST', body: formOf({ ...draft, keepPhotoIds: [] }, { orderItemId }) }),
    onSettled: refresh,
  })
}

export function useDeleteReview() {
  const refresh = useRefreshReviews()
  return useMutation({
    mutationFn: (id: string) => api(`/my/reviews/${id}`, { method: 'DELETE' }),
    onSettled: refresh,
  })
}

export function useReplyReview() {
  const refresh = useRefreshReviews()
  return useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api<{ text: string; at: string }>(`/reviews/${id}/reply`, { method: 'POST', body: { text } }),
    onSettled: refresh,
  })
}

export function useRemoveReview() {
  const refresh = useRefreshReviews()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      withReauth(() => api(`/admin/reviews/${id}/remove`, { method: 'POST', body: { reason } })),
    onSettled: refresh,
  })
}

const isPending = (body: unknown): body is PendingReviews =>
  isObject(body) &&
  isNum(body.total) &&
  Array.isArray(body.items) &&
  body.items.every(
    (p) =>
      isObject(p) && isObject(p.item) && isString(p.item.id) && isString(p.item.title) && isString(p.sellerName) && isString(p.orderNumber),
  )

/**
 * Siparişlerim'in üstündeki "Değerlendirmeni bekleyenler" (karar #87). Anahtar Siparişlerim'in altında: paket işlemi (teslim aldım) ve
 * değerlendirme bunu da tazeler.
 */
export function usePendingReviews(enabled: boolean) {
  return useQuery({
    queryKey: ['my-orders', 'pending-reviews'],
    queryFn: async () => {
      const body: unknown = await api('/my/reviews/pending')
      if (!isPending(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    enabled,
    staleTime: 30_000,
  })
}
