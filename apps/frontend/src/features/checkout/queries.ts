import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Address, AddressInput, OrderDetail, PlaceOrderInput, PlaceOrderResponse } from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { CART_KEY } from '@/features/cart/queries'

/*
 * Adres ve sipariş (karar #84). Adresler ve sipariş kişiseldir; kullanıcı değişince önbellek `lib/query-client.ts`
 * tarafından silinir. Yanıtların biçimi çalışma anında denetlenir (eksik yanıt boş liste ya da yanlış tutar sanılmasın).
 */
export const ADDRESSES_KEY = ['addresses'] as const
const ORDER_KEY = ['order'] as const

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown) => typeof v === 'string'
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)

const isAddress = (a: unknown): a is Address =>
  isObj(a) &&
  [a.id, a.title, a.fullName, a.phone, a.city, a.district, a.neighborhood, a.line].every(isStr) &&
  typeof a.isDefault === 'boolean'

export function useAddresses() {
  return useQuery({
    queryKey: ADDRESSES_KEY,
    queryFn: async () => {
      const body: unknown = await api('/my/addresses', { expect: 'array' })
      if (!Array.isArray(body) || !body.every(isAddress)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
  })
}

/** Yeni adres (id yoksa) ya da düzenleme. Başarıda liste yenilenir. */
export function useSaveAddress() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: AddressInput }) => {
      const body: unknown = await api(id ? `/my/addresses/${id}` : '/my/addresses', { method: id ? 'PATCH' : 'POST', body: input })
      if (!isAddress(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ADDRESSES_KEY }),
  })
}

export function useDeleteAddress() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api(`/my/addresses/${id}`, { method: 'DELETE' }),
    onSettled: () => qc.invalidateQueries({ queryKey: ADDRESSES_KEY }),
  })
}

/**
 * Sipariş. Sepet burada YENİLENMEZ: ödeme sayfası açıkken sepet boşalırsa sayfa "sepet boş" diye Sepetim'e döner ve sipariş
 * sayfasından önce bir an boş sepet görünürdü. Sepet, Sipariş alındı sayfası açılınca yenilenir (`useRefreshAfterOrder`).
 */
export function usePlaceOrder() {
  return useMutation({
    mutationFn: async (input: PlaceOrderInput) => {
      const body: unknown = await api('/my/orders', { method: 'POST', body: input })
      if (!isObj(body) || !isStr(body.number)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body as unknown as PlaceOrderResponse
    },
  })
}

/** Sipariş alındı sayfası açılınca: sepet (satırlar ve rozet) ve stoğu değişen ilanların önbelleği yenilenir */
export function useRefreshAfterOrder() {
  const qc = useQueryClient()
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: CART_KEY })
    void qc.invalidateQueries({ queryKey: ['listing-detail'] })
  }, [qc])
}

const isOrder = (o: unknown): o is OrderDetail =>
  isObj(o) &&
  isStr(o.number) &&
  [o.itemsTotal, o.shippingTotal, o.total, o.installments, o.installmentTotal].every(isNum) &&
  isObj(o.card) &&
  isStr(o.card.last4) &&
  isObj(o.shippingAddress) &&
  Array.isArray(o.packages) &&
  o.packages.every((p) => isObj(p) && isObj(p.seller) && Array.isArray(p.items) && isStr(p.deliveryFrom) && isStr(p.deliveryTo))

export function useOrder(number: string | undefined) {
  return useQuery({
    queryKey: [...ORDER_KEY, number],
    enabled: !!number,
    queryFn: async () => {
      const body: unknown = await api(`/my/orders/${encodeURIComponent(number!)}`)
      if (!isOrder(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
  })
}
