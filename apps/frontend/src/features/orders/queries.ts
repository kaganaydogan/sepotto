import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  OpenDisputeInput,
  BuyerCancelInput,
  MyOrderTab,
  MyOrdersPage,
  MySaleTab,
  MySalesPage,
  OrderPeriod,
  RejectReturnInput,
  ReturnRequestInput,
  SellerCancelInput,
  ShipPackageInput,
} from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'

/*
 * Siparişlerim ve Satışlarım (karar #86). Kişisel veridir: kullanıcı değişince önbellek `lib/query-client.ts` tarafından
 * silinir. Yanıtların biçimi çalışma anında denetlenir. Her işlemden sonra (başarı ya da "durum değişti" hatası) iki liste, sipariş
 * ayrıntısı ve stoğu değişen ilanlar tazelenir.
 */
const ORDERS_KEY = ['my-orders'] as const
const SALES_KEY = ['my-sales'] as const

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown) => typeof v === 'string'
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)

const isPackage = (p: unknown) =>
  isObj(p) &&
  isStr(p.id) &&
  isStr(p.status) &&
  isStr(p.shipBy) &&
  isNum(p.itemsTotal) &&
  isNum(p.shippingFee) &&
  isNum(p.paidTotal) &&
  Array.isArray(p.items) &&
  Array.isArray(p.events)

const isCounts = (c: unknown, keys: readonly string[]) => isObj(c) && keys.every((k) => isNum(c[k]))

export function useMyOrders(params: { tab: MyOrderTab; period: OrderPeriod; q: string; page: number }) {
  const search = new URLSearchParams({ sekme: params.tab, donem: params.period, page: String(params.page) })
  if (params.q) search.set('q', params.q)
  return useQuery({
    queryKey: [...ORDERS_KEY, params],
    queryFn: async () => {
      const body = await api<MyOrdersPage>(`/my/orders?${search}`, { expect: 'page' })
      const ok =
        isCounts(body.counts, ['tumu', 'devam', 'teslim', 'iptal']) &&
        body.items.every((o) => isObj(o) && isStr(o.number) && isNum(o.total) && isObj(o.shipTo) && o.packages.every(isPackage))
      if (!ok) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    placeholderData: keepPreviousData,
  })
}

export function useMySales(params: { tab: MySaleTab; q: string; page: number }) {
  const search = new URLSearchParams({ sekme: params.tab, page: String(params.page) })
  if (params.q) search.set('q', params.q)
  return useQuery({
    queryKey: [...SALES_KEY, params],
    queryFn: async () => {
      const body = await api<MySalesPage>(`/my/sales?${search}`, { expect: 'page' })
      const ok =
        isCounts(body.counts, ['bekleyen', 'kargo', 'teslim', 'iptal', 'tumu']) &&
        isNum(body.dueToday) &&
        isNum(body.overdue) &&
        body.items.every((s) => isPackage(s) && isStr(s.orderNumber) && isObj(s.buyer))
      if (!ok) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    placeholderData: keepPreviousData,
  })
}

export type PackageRequest =
  | { kind: 'buyer-cancel'; id: string; body: BuyerCancelInput }
  | { kind: 'deliver'; id: string }
  | { kind: 'return'; id: string; body: ReturnRequestInput }
  | { kind: 'prepare'; id: string }
  | { kind: 'ship'; id: string; body: ShipPackageInput }
  | { kind: 'seller-cancel'; id: string; body: SellerCancelInput }
  | { kind: 'approve-return'; id: string }
  | { kind: 'reject-return'; id: string; body: RejectReturnInput }
  | { kind: 'dispute'; id: string; body: OpenDisputeInput }

function requestOf(r: PackageRequest): { path: string; body?: unknown } {
  const id = encodeURIComponent(r.id)
  switch (r.kind) {
    case 'buyer-cancel':
      return { path: `/my/orders/packages/${id}/cancel`, body: r.body }
    case 'deliver':
      return { path: `/my/orders/packages/${id}/deliver` }
    case 'return':
      return { path: `/my/orders/packages/${id}/return`, body: r.body }
    case 'prepare':
      return { path: `/my/sales/${id}/prepare` }
    case 'ship':
      return { path: `/my/sales/${id}/ship`, body: r.body }
    case 'seller-cancel':
      return { path: `/my/sales/${id}/cancel`, body: r.body }
    case 'approve-return':
      return { path: `/my/sales/${id}/return/approve` }
    case 'reject-return':
      return { path: `/my/sales/${id}/return/reject`, body: r.body }
    case 'dispute':
      return { path: `/my/orders/packages/${id}/dispute`, body: r.body }
  }
}

/** Bütün paket işlemleri. Başarıda ve 404 / 409'da (paket o arada değişti) ekranlar tazelenir. */
export function usePackageAction() {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ORDERS_KEY })
    void qc.invalidateQueries({ queryKey: SALES_KEY })
    void qc.invalidateQueries({ queryKey: ['order'] })
    // İptal ve iade stoğu ilana geri ekler
    void qc.invalidateQueries({ queryKey: ['listing-detail'] })
    void qc.invalidateQueries({ queryKey: ['my-listings'] })
  }
  return useMutation({
    mutationFn: (r: PackageRequest) => {
      const { path, body } = requestOf(r)
      return api(path, { method: 'POST', body })
    },
    onSuccess: refresh,
    onError: (e) => {
      if (e instanceof ApiRequestError && (e.status === 404 || e.status === 409)) refresh()
    },
  })
}
