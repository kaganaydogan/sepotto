import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { AuditPage } from '@sepotto/shared'
import { api } from '@/lib/api'

/** Karar #94 · Yönetim › İşlem geçmişi (süzgeçler adreste: `alan`, `yapan`, `hedef`, `from`, `to`, `q`, `sayfa`) */
export function useAudit(search: string, enabled = true) {
  return useQuery({
    queryKey: ['admin-audit', search],
    queryFn: () => api<AuditPage>(`/admin/audit?${search}`),
    enabled,
    placeholderData: keepPreviousData,
  })
}
