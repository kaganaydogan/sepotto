import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AdminSettings, ListingLimitsUpdate } from '@sepotto/shared'
import { api } from '@/lib/api'
import { withReauth } from '@/features/admin/reauth'

const KEY = ['admin-settings'] as const

/** Karar #94 · Yönetim › Ayarlar */
export function useAdminSettings() {
  return useQuery({ queryKey: KEY, queryFn: () => api<AdminSettings>('/admin/settings') })
}

/** Kaydet (şifre doğrulaması istenebilir). Satıcıların ilan formundaki sınırlar ve son işlemler de yenilenir. */
export function useSaveSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: ListingLimitsUpdate) => withReauth(() => api<AdminSettings>('/admin/settings', { method: 'PUT', body })),
    onSuccess: (data) => {
      queryClient.setQueryData(KEY, data)
      void queryClient.invalidateQueries({ queryKey: ['listing-limits'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-activity'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] })
    },
  })
}
