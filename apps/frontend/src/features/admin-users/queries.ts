import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AdminUserDetail, AdminUserListResponse, AdminUserSort, AdminUserSummary, UserAction, UserStatus } from '@sepotto/shared'
import { withReauth } from '@/features/admin/reauth'
import { api } from '@/lib/api'
import { refreshPublicListings } from '@/features/search/queries'
import { INBOX_KEY } from '@/features/admin/inbox'

/** Kullanıcı yönetimi API çağrıları. Bütün anahtarlar ['admin-users', ...] altında. */
const KEY = ['admin-users'] as const

export interface UserListParams {
  q: string
  status: UserStatus | undefined
  openRequest: boolean
  /** Kayıt günü aralığı (Raporlar'dan gelinir) */
  from?: string
  to?: string
  /** Yalnız yönetim ekibi */
  staff?: boolean
  /** Karar #110 · iki adımlı girişi kurmamış ekip üyeleri */
  noTwoFactor?: boolean
  sort?: AdminUserSort
  page: number
}

export function useAdminUsers(params: UserListParams, enabled = true) {
  const search = new URLSearchParams({ page: String(params.page) })
  if (params.q) search.set('q', params.q)
  if (params.status) search.set('status', params.status)
  if (params.openRequest) search.set('openRequest', '1')
  if (params.from) search.set('from', params.from)
  if (params.to) search.set('to', params.to)
  if (params.staff) search.set('staff', '1')
  if (params.noTwoFactor) search.set('noTwoFactor', '1')
  if (params.sort) search.set('sirala', params.sort)

  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<AdminUserListResponse>(`/admin/users?${search}`, { expect: 'page' }),
    enabled,
    // Sayfa/sekme değişirken eski liste ekranda kalır (titreme olmaz)
    placeholderData: keepPreviousData,
  })
}

/**
 * Yönetim paneli sayaçları + bildirim zili. 30 sn'de bir ve sekmeye dönünce yenilenir
 * (başka bir yönetici işlem yaptıysa veya yeni kayıt geldiyse sayı güncellensin).
 * `enabled: false` → istek hiç atılmaz (ör. ADMIN olmayan kullanıcı).
 */
export function useAdminSummary(enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'summary'],
    queryFn: () => api<AdminUserSummary>('/admin/users/summary'),
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: 'always',
  })
}

export function useAdminUser(id: string) {
  return useQuery({
    queryKey: [...KEY, 'detail', id],
    queryFn: () => api<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}`),
  })
}

const ACTION_PATHS: Record<UserAction, string> = {
  APPROVE: 'approve',
  REJECT: 'reject',
  SUSPEND: 'suspend',
  ACTIVATE: 'activate',
}

/**
 * Onay / ret / askı / etkinleştirme. Başarılı olunca dönen güncel detay önbelleğe yazılır,
 * listeler ve işlem geçmişi yeniden çekilir (sekme sayıları güncellensin).
 */
export function useUserDecision(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    // Karar #93: askıya alma hassas işlem (şifre doğrulaması istenebilir)
    mutationFn: ({ action, reason, cancelOpenSales }: { action: UserAction; reason?: string; cancelOpenSales?: boolean }) =>
      withReauth(() =>
        api<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}/${ACTION_PATHS[action]}`, {
          method: 'POST',
          body: { ...(reason && { reason }), ...(action === 'SUSPEND' && cancelOpenSales && { cancelOpenSales: true }) },
        }),
      ),
    onSuccess: (detail) => {
      queryClient.setQueryData([...KEY, 'detail', id], detail)
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] })
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'summary'] })
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
      // Askıya alınanın ilanları listelerden çıkar, etkinleştirilince geri gelir (karar #23)
      refreshPublicListings(queryClient)
      // Karar #92: askıyla iptal edilen satışlar sipariş ekranlarına yansısın
      void queryClient.invalidateQueries({ queryKey: ['admin-orders'] })
    },
  })
}

export type AccountCare = { kind: 'close'; sessionId?: string } | { kind: 'password-link' }

/** Karar #105 · Oturum kapat ya da şifre bağlantısı gönder. Oturum bu arada kapanmış olabilir: hata da olsa kayıt tazelenir. */
export function useAccountCare(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (care: AccountCare) =>
      withReauth(() =>
        api<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}/${care.kind === 'close' ? 'sessions/close' : 'password-link'}`, {
          method: 'POST',
          body: care.kind === 'close' && care.sessionId ? { sessionId: care.sessionId } : {},
        }),
      ),
    onSuccess: (detail) => queryClient.setQueryData([...KEY, 'detail', id], detail),
    onError: () => void queryClient.invalidateQueries({ queryKey: [...KEY, 'detail', id] }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['admin-audit'] }),
  })
}

/** Karar #110 · İki adımlı girişi sıfırla: kişi bütün cihazlardan çıkar, yeniden kurar */
export function useResetTwoFactor(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reason: string) =>
      withReauth(() => api<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}/two-factor/reset`, { method: 'POST', body: { reason } })),
    onSuccess: (detail) => {
      queryClient.setQueryData([...KEY, 'detail', id], detail)
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] })
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: [...KEY, 'detail', id] }),
  })
}

/** Karar #91 · Silme talebini uygula (kişisel veriler silinir) ya da gerekçeyle reddet (hesap açılır). */
export function useDeletionDecision(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    // Karar #93: uygulama hassas işlem (şifre doğrulaması istenebilir)
    mutationFn: ({ apply, reason }: { apply: boolean; reason?: string }) =>
      withReauth(() =>
        api<AdminUserDetail>(`/admin/users/${encodeURIComponent(id)}/deletion/${apply ? 'apply' : 'reject'}`, {
          method: 'POST',
          body: apply ? undefined : { reason },
        }),
      ),
    onSuccess: (detail) => {
      queryClient.setQueryData([...KEY, 'detail', id], detail)
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'list'] })
      void queryClient.invalidateQueries({ queryKey: ['admin-audit'] })
      void queryClient.invalidateQueries({ queryKey: [...KEY, 'summary'] })
      void queryClient.invalidateQueries({ queryKey: INBOX_KEY })
      refreshPublicListings(queryClient)
    },
  })
}

/** Kayıt başka bir yöneticinin işlemiyle değiştiyse (409) güncel hâli göstermek için. */
export function useRefreshAdminUsers() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: KEY })
}
