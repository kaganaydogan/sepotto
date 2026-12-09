import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { CartChangeResponse, CartCountResponse, CartLine, CartResponse, UnavailableCartLine } from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { FAVORITES_KEY } from '@/features/favorites/queries'

/*
 * Sepet (karar #83). Sepet sunucuda, hesaba bağlı; tutarlar sunucuda hesaplanır. Üst menüdeki rozet ayrı ve hafif
 * bir uçtan okunur. Kullanıcı değişince bu önbellek `lib/query-client.ts` tarafından silinir (ortak bilgisayar).
 */
export const CART_KEY = ['cart'] as const
const COUNT_KEY = [...CART_KEY, 'count'] as const
const DETAIL_KEY = [...CART_KEY, 'detail'] as const

const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isStr = (v: unknown) => typeof v === 'string'
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function isLine(l: unknown): l is CartLine {
  return (
    isObj(l) &&
    [l.number, l.price, l.quantity, l.savedQuantity, l.stock].every(isNum) &&
    isStr(l.title) &&
    (l.priceAtAdd === null || isNum(l.priceAtAdd)) &&
    (l.shippingFee === null || isNum(l.shippingFee)) &&
    isObj(l.seller) &&
    isStr(l.seller.handle) &&
    isStr(l.seller.displayName) &&
    isNum(l.seller.otherListings)
  )
}
const isGone = (u: unknown): u is UnavailableCartLine =>
  isObj(u) && isNum(u.number) && isStr(u.title) && (u.reason === 'SOLD_OUT' || u.reason === 'NOT_AVAILABLE')

/** Yanıtın biçimi çalışma anında denetlenir: eksik yanıt "sepet boş" ya da yanlış toplam sanılmasın, hata ekranına gitsin */
function isCart(b: unknown): b is CartResponse {
  return (
    isObj(b) &&
    Array.isArray(b.lines) &&
    b.lines.every(isLine) &&
    Array.isArray(b.unavailable) &&
    b.unavailable.every(isGone) &&
    isObj(b.summary) &&
    [b.summary.itemCount, b.summary.itemsTotal, b.summary.shippingTotal, b.summary.total, b.summary.sellerCount].every(isNum)
  )
}

/** Sepet (yalnız oturum açıkken) */
export function useCart() {
  const { data: me } = useMe()
  return useQuery({
    queryKey: DETAIL_KEY,
    queryFn: async () => {
      const body: unknown = await api('/my/cart')
      if (!isCart(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    enabled: !!me,
    staleTime: 0,
  })
}

/** Üst menüdeki rozet: satın alınabilir ürün adedi */
export function useCartCount() {
  const { data: me } = useMe()
  return useQuery({
    queryKey: COUNT_KEY,
    queryFn: async () => {
      const body = await api<CartCountResponse>('/my/cart/count')
      if (!isNum(body?.count)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body.count
    },
    enabled: !!me,
    staleTime: 30_000,
  })
}

/** Sepet değişince: rozet yanıttaki sayıdır (ek istek yok), sepet yeniden okunur */
function settle(qc: QueryClient, change?: CartChangeResponse) {
  if (change) qc.setQueryData(COUNT_KEY, change.count)
  else void qc.invalidateQueries({ queryKey: COUNT_KEY })
  void qc.invalidateQueries({ queryKey: DETAIL_KEY })
}

/** Ekler (sepettekine eklenir). Sayı ve onay sunucu "tamam" deyince değişir: yanlış "eklendi" gösterilmez. */
export function useAddToCart() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ number, quantity }: { number: number; quantity: number }) =>
      api<CartChangeResponse>(`/my/cart/items/${number}`, { method: 'POST', body: { quantity } }),
    onSuccess: (r) => settle(qc, r),
    onError: () => settle(qc),
  })
}

/** Adedi değiştirir. Aynı satırın istekleri sırayla gider (art arda + basınca son basış geçerli olur). */
export function useSetQuantity(number: number) {
  const qc = useQueryClient()
  return useMutation({
    scope: { id: `cart-${number}` },
    mutationFn: (quantity: number) => api<CartChangeResponse>(`/my/cart/items/${number}`, { method: 'PATCH', body: { quantity } }),
    onSuccess: (r) => settle(qc, r),
    onError: () => settle(qc),
  })
}

export function useRemoveFromCart() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (number: number) => api(`/my/cart/items/${number}`, { method: 'DELETE' }),
    onSettled: () => settle(qc),
  })
}

/** Favorilere taşı: favoriye ekler, sepetten çıkarır (sunucuda); kalpler de güncellenir */
export function useSaveForLater() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (number: number) => api(`/my/cart/items/${number}/save-for-later`, { method: 'POST' }),
    onSettled: () => {
      settle(qc)
      void qc.invalidateQueries({ queryKey: FAVORITES_KEY })
    },
  })
}

export function useRemoveUnavailable() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api('/my/cart/unavailable', { method: 'DELETE' }),
    onSettled: () => settle(qc),
  })
}

/** Hata mesajı: sunucunun anlaşılır mesajı varsa o, yoksa genel */
export const cartError = (e: unknown, fallback: string) =>
  e instanceof ApiRequestError && e.status < 500 && e.status > 0 ? e.message : fallback
