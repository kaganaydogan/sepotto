import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { StaffInbox } from '@sepotto/shared'
import { api } from '@/lib/api'

/**
 * Yetkilinin bildirim zili (karar #78): bekleyen işler ve zil en son açıldıktan sonra gelenler.
 * Yan menüdeki sayılar da buradan gelir (tek istek). 30 sn'de bir ve sekmeye dönünce yenilenir.
 * Kararı değiştiren işlemler (ilan kararı, hesap işlemi) bu anahtarı da tazeler.
 */
export const INBOX_KEY = ['admin-inbox'] as const

export function useStaffInbox(enabled = true) {
  return useQuery({
    queryKey: INBOX_KEY,
    queryFn: () => api<StaffInbox>('/admin/inbox'),
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: 'always',
  })
}

/** Zildeki yeni iş sayısı (zil açılınca sıfırlanır). */
export const newCount = (inbox: StaffInbox | undefined) =>
  (inbox?.listings?.new ?? 0) +
  (inbox?.reports?.new ?? 0) +
  (inbox?.requests?.new ?? 0) +
  (inbox?.orders?.new ?? 0) +
  (inbox?.permissionRequests?.new ?? 0)

/** Bekleyen iş (sekme başlığı, Genel bakış): kişinin görebildiği alanların toplamı */
export const waitingCount = (inbox: StaffInbox | undefined) =>
  (inbox?.listings?.pending ?? 0) +
  (inbox?.reports?.open ?? 0) +
  (inbox?.requests?.open ?? 0) +
  (inbox?.orders?.attention ?? 0) +
  (inbox?.permissionRequests?.open ?? 0)

/**
 * Zil açıldı: gösterilen sayımın anına (`asOf`) kadar gelenler görüldü. Rozet hemen söner (iyimser); istek başarısız
 * olursa bir sonraki yoklama gerçek sayıyı geri getirir, kullanıcıya hata gösterilmez (zil yine çalışır).
 */
export function useMarkInboxSeen() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (asOf: string) => api<void>('/admin/inbox/seen', { method: 'POST', body: { asOf } }),
    onMutate: async (asOf) => {
      // Yolda olan yoklama "gördüm"den önce sayılmıştır: gelip sıfırı eski sayıyla ezmesin
      await queryClient.cancelQueries({ queryKey: INBOX_KEY })
      queryClient.setQueryData<StaffInbox>(
        INBOX_KEY,
        (prev) =>
          prev && {
            ...prev,
            seenAt: asOf,
            listings: prev.listings && { ...prev.listings, new: 0 },
            reports: prev.reports && { ...prev.reports, new: 0 },
            requests: prev.requests && { ...prev.requests, new: 0 },
            orders: prev.orders && { ...prev.orders, new: 0 },
            permissionRequests: prev.permissionRequests && { ...prev.permissionRequests, new: 0 },
          },
      )
    },
    // Başarılı da olsa sunucunun sayımıyla eşitlenir (arada gelen iş "yeni" görünür)
    onSettled: () => void queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
  })
}
