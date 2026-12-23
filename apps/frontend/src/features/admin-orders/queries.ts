import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AdminCancelPackageInput,
  AdminDeliverPackageInput,
  AdminOrderAttention,
  AdminOrderDetail,
  AdminOrderNote,
  AdminOrderSort,
  AdminOrderStage,
  AdminOrdersPage,
  AdminOrdersSummary,
  DisputeDecisionInput,
} from '@sepotto/shared'
import { api } from '@/lib/api'
import { INBOX_KEY } from '@/features/admin/inbox'
import { withReauth } from '@/features/admin/reauth'

/** Karar #92 · Yönetim › Siparişler. Bütün anahtarlar ['admin-orders', ...] altında. */
const KEY = ['admin-orders'] as const

export interface OrderListParams {
  q: string
  asama: AdminOrderStage | undefined
  sirala: AdminOrderSort | undefined
  dikkat: AdminOrderAttention | undefined
  kullanici: string | undefined
  from: string | undefined
  to: string | undefined
  page: number
}

export function useAdminOrders(params: OrderListParams, enabled = true) {
  const search = new URLSearchParams({ page: String(params.page) })
  for (const k of ['q', 'asama', 'sirala', 'dikkat', 'kullanici', 'from', 'to'] as const) {
    const v = params[k]
    if (v) search.set(k, v)
  }
  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<AdminOrdersPage>(`/admin/orders?${search}`, { expect: 'page' }),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
}

export function useAdminOrdersSummary(enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'summary'],
    queryFn: () => api<AdminOrdersSummary>('/admin/orders/summary'),
    enabled,
    refetchInterval: 60_000,
  })
}

const detailKey = (number: string) => [...KEY, 'detail', number]

export function useAdminOrder(number: string) {
  return useQuery({
    queryKey: detailKey(number),
    queryFn: () => api<AdminOrderDetail>(`/admin/orders/${encodeURIComponent(number)}`),
  })
}

export type AdminPackageAction =
  | { kind: 'cancel'; id: string; body: AdminCancelPackageInput }
  | { kind: 'deliver'; id: string; body: AdminDeliverPackageInput }
  | { kind: 'decide'; id: string; body: DisputeDecisionInput }

const PATHS: Record<AdminPackageAction['kind'], string> = { cancel: 'cancel', deliver: 'deliver', decide: 'dispute' }

/** Müdahale: sonra sipariş, liste, özet, zil ve kullanıcı ekranları (karne) tazelenir. 409 / 403'te de tazelenir. */
export function useAdminPackageAction(number: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: KEY })
    void qc.invalidateQueries({ queryKey: INBOX_KEY })
    void qc.invalidateQueries({ queryKey: ['admin-users'] })
    void qc.invalidateQueries({ queryKey: ['admin-activity'] })
  }
  return useMutation({
    // Karar #93: müdahale hassas işlem (şifre doğrulaması istenebilir)
    mutationFn: (a: AdminPackageAction) =>
      withReauth(() => api<void>(`/admin/orders/packages/${encodeURIComponent(a.id)}/${PATHS[a.kind]}`, { method: 'POST', body: a.body })),
    onSettled: () => {
      refresh()
      void qc.invalidateQueries({ queryKey: detailKey(number) })
    },
  })
}

export function useAddOrderNote(number: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) =>
      api<AdminOrderNote>(`/admin/orders/${encodeURIComponent(number)}/notes`, { method: 'POST', body: { text } }),
    onSuccess: (note) => {
      qc.setQueryData<AdminOrderDetail>(detailKey(number), (d) => d && { ...d, notes: [...d.notes, note] })
    },
  })
}
