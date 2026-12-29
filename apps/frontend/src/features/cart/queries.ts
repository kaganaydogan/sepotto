import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { CartChangeResponse, CartCountResponse, CartLine, CartResponse, UnavailableCartLine } from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { FAVORITES_KEY } from '@/features/favorites/queries'
import { guestCart, useGuestCartItems } from './guest-cart-store'

/*
 * Sepet (karar #83). Sepet sunucuda, hesaba bağlı; tutarlar sunucuda hesaplanır. Üst menüdeki rozet ayrı ve hafif
 * bir uçtan okunur. Kullanıcı değişince bu önbellek `lib/query-client.ts` tarafından silinir (ortak bilgisayar).
 * Misafir (karar #83 değişikliği): sepet tarayıcıda (`guest-cart-store.ts`), tutarı sunucu hesaplar (`/cart/preview`); aşağıdaki
 * kancalar oturuma göre ikisinden birini kullanır, ekranlar farkı bilmez. "Favorilere taşı" yalnız üyede.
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
    isObj(b.summary.shippingBySeller) &&
    [b.summary.itemCount, b.summary.itemsTotal, b.summary.shippingTotal, b.summary.total, b.summary.sellerCount].every(isNum)
  )
}

const EMPTY: CartResponse = {
  lines: [],
  unavailable: [],
  summary: {
    itemCount: 0,
    itemsTotal: 0,
    shippingTotal: 0,
    shippingBySeller: {},
    total: 0,
    sellerCount: 0,
    contentKey: '',
    installments: { options: [], limitedBy: null },
  },
  limit: 50,
}

/** Sepet: üyede hesaptaki, misafirde tarayıcıdaki (tutarı sunucu hesaplar; adet değişirken eski hâl ekranda kalır) */
export function useCart() {
  const { data: me, isPending: mePending } = useMe()
  const guest = useGuestCartItems()
  return useQuery({
    queryKey: me ? DETAIL_KEY : [...DETAIL_KEY, 'guest', guest],
    queryFn: async () => {
      if (!me && !guest.length) return EMPTY
      const body: unknown = me ? await api('/my/cart') : await api('/cart/preview', { method: 'POST', body: { items: guest } })
      if (!isCart(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    enabled: !mePending,
    staleTime: 0,
    placeholderData: me ? undefined : (prev) => prev,
  })
}

/** Üst menüdeki rozet: üyede satın alınabilir ürün adedi (sunucu), misafirde tarayıcıdaki adetlerin toplamı */
export function useCartCount(): number | undefined {
  const { data: me } = useMe()
  const guest = useGuestCartItems()
  const q = useQuery({
    queryKey: COUNT_KEY,
    queryFn: async () => {
      const body = await api<CartCountResponse>('/my/cart/count')
      if (!isNum(body?.count)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body.count
    },
    enabled: !!me,
    staleTime: 30_000,
  })
  // Oturum bilinmiyorsa rozet yok (misafirin tarayıcıdaki sayısı üyeye gösterilmesin)
  return me ? q.data : me === null ? guest.reduce((a, i) => a + i.quantity, 0) : undefined
}

/**
 * Oturum bilinmiyorsa (`/auth/me` sunucu ya da ağ hatası verdi: `undefined`) sepete yazılmaz: üye sanılıp
 * misafir sepetine, ya da misafir sanılıp hesaba yazılmasın. Kesin misafir `null`dır (401).
 */
function requireKnownSession(me: unknown) {
  if (me === undefined) {
    throw new ApiRequestError(0, { code: 'SESSION_UNKNOWN', message: 'Oturum bilgisi alınamadı. Sayfayı yenileyip yeniden deneyin.' })
  }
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
  const { data: me } = useMe()
  return useMutation({
    mutationFn: async ({ number, quantity }: { number: number; quantity: number }) => {
      requireKnownSession(me)
      return me
        ? api<CartChangeResponse>(`/my/cart/items/${number}`, { method: 'POST', body: { quantity } })
        : { quantity: guestCart.add(number, quantity), count: guestCart.count() }
    },
    onSuccess: (r) => settle(qc, r),
    onError: () => settle(qc),
  })
}

/** Adedi değiştirir. Aynı satırın istekleri sırayla gider (art arda + basınca son basış geçerli olur). */
export function useSetQuantity(number: number) {
  const qc = useQueryClient()
  const { data: me } = useMe()
  return useMutation({
    scope: { id: `cart-${number}` },
    mutationFn: async (quantity: number): Promise<CartChangeResponse> => {
      requireKnownSession(me)
      if (me) return api<CartChangeResponse>(`/my/cart/items/${number}`, { method: 'PATCH', body: { quantity } })
      guestCart.set(number, quantity)
      return { quantity, count: guestCart.count() }
    },
    onSuccess: (r) => settle(qc, r),
    onError: () => settle(qc),
  })
}

export function useRemoveFromCart() {
  const qc = useQueryClient()
  const { data: me } = useMe()
  return useMutation({
    mutationFn: async (number: number) => {
      requireKnownSession(me)
      return me ? api(`/my/cart/items/${number}`, { method: 'DELETE' }) : guestCart.remove([number])
    },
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

/** Satın alınamayanları çıkarır; misafirde ekrandaki numaralar tarayıcıdaki sepetten silinir */
export function useRemoveUnavailable() {
  const qc = useQueryClient()
  const { data: me } = useMe()
  return useMutation({
    mutationFn: async (numbers: number[]) => {
      requireKnownSession(me)
      return me ? api('/my/cart/unavailable', { method: 'DELETE' }) : guestCart.remove(numbers)
    },
    onSettled: () => settle(qc),
  })
}

/** Hata mesajı: sunucunun anlaşılır mesajı varsa o, yoksa genel */
export const cartError = (e: unknown, fallback: string) =>
  e instanceof ApiRequestError && e.status < 500 && e.status > 0 ? e.message : fallback
