import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { RecentStatistics, Statistics } from '@sepotto/shared'
import { api } from '@/lib/api'

/** Karar #94 · Yönetim › Raporlar. Bütün anahtarlar ['admin-statistics', ...] altında. */
const KEY = ['admin-statistics'] as const

/** `search`: "aralik=30" ya da "from=…&to=…" */
export function useStatistics(search: string) {
  return useQuery({
    queryKey: [...KEY, 'report', search],
    queryFn: () => api<Statistics>(`/admin/statistics?${search}`),
    // Aralık değişirken eski rapor soluk kalır (sayfa boşalıp zıplamaz)
    placeholderData: keepPreviousData,
  })
}

/** Genel bakış › Son 14 gün */
export function useRecentStatistics() {
  return useQuery({
    queryKey: [...KEY, 'recent'],
    queryFn: () => api<RecentStatistics>('/admin/statistics/recent'),
    refetchInterval: 60_000,
  })
}
