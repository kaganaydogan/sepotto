import { useQuery } from '@tanstack/react-query'
import type { ActivityItem } from '@sepotto/shared'
import { api } from '@/lib/api'

/** Karar #93 · yönetimin genel işlem akışı (Genel bakış › Son işlemler) */
export function useActivity(limit = 6) {
  return useQuery({
    queryKey: ['admin-activity', limit],
    queryFn: () => api<ActivityItem[]>(`/admin/activity?limit=${limit}`),
    refetchInterval: 60_000,
  })
}
