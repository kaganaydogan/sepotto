import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  AccountEventsPage,
  AccountOverview,
  AccountSecurity,
  AccountSession,
  BlockedPerson,
  ChangeEmailInput,
  ChangeNameInput,
  ChangePasswordInput,
  DeleteAccountInput,
  FreezeAccountInput,
  MyQuestionsPage,
  NotificationSettings,
  UpdateNotificationSettingsInput,
  WrittenReviewsPage,
} from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { ME_QUERY_KEY } from '@/features/auth/use-me'
import { PROFILE_KEY } from '@/features/profile/queries'
import { refreshPublicListings } from '@/features/search/queries'
import { MESSAGES_KEY } from '@/features/messages/queries'

/*
 * Karar #91 · Hesabım. Hepsi kişiye özel: kullanıcı değişince `lib/query-client.ts` önbelleği siler (#55). Sayfa her açılışta sunucuya
 * sorar (staleTime 0), elde eski veri varsa yenilenirken ekranda kalır.
 */
export const ACCOUNT_KEY = ['account'] as const
const key = (...parts: unknown[]) => [...ACCOUNT_KEY, ...parts] as const

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
function checked<T>(ok: (v: unknown) => boolean) {
  return (body: unknown): T => {
    if (!ok(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
    return body as T
  }
}

export function useAccountOverview(enabled = true) {
  return useQuery({
    queryKey: key('overview'),
    queryFn: async () =>
      checked<AccountOverview>((b) => isObj(b) && isObj(b.counts) && Array.isArray(b.ongoing))(await api('/my/account/overview')),
    enabled,
    staleTime: 0,
  })
}

export function useAccountSecurity() {
  return useQuery({
    queryKey: key('security'),
    queryFn: async () => checked<AccountSecurity>((b) => isObj(b) && typeof b.email === 'string')(await api('/my/account/security')),
    staleTime: 0,
  })
}

export function useSessions() {
  return useQuery({
    queryKey: key('sessions'),
    queryFn: async () => checked<AccountSession[]>(Array.isArray)(await api('/my/account/sessions', { expect: 'array' })),
    staleTime: 0,
  })
}

export function useAccountEvents() {
  return useInfiniteQuery({
    queryKey: key('events'),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      checked<AccountEventsPage>((b) => isObj(b) && Array.isArray(b.items))(
        await api(`/my/account/events${pageParam ? `?before=${pageParam}` : ''}`),
      ),
    getNextPageParam: (last) => (last.hasMore ? (last.items.at(-1)?.id ?? null) : null),
    staleTime: 0,
  })
}

/** Hesapla ilgili bir şey değişince: özet, güvenlik, oturumlar, hareketler yeniden sorulur */
function useRefreshAccount() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: ACCOUNT_KEY })
}

export function useChangePassword() {
  const refresh = useRefreshAccount()
  return useMutation({
    mutationFn: (body: ChangePasswordInput) => api('/my/account/password', { method: 'POST', body }),
    onSuccess: refresh,
  })
}

export function useChangeName() {
  const qc = useQueryClient()
  const refresh = useRefreshAccount()
  return useMutation({
    mutationFn: (body: ChangeNameInput) => api('/my/account/name', { method: 'PATCH', body }),
    onSuccess: () => {
      void refresh()
      // Üst menüdeki ad ve satıcı özeti (İlan Detay) de yeni adı göstersin
      void qc.invalidateQueries({ queryKey: ME_QUERY_KEY })
      void qc.invalidateQueries({ queryKey: PROFILE_KEY })
      refreshPublicListings(qc)
    },
  })
}

export function useChangeEmail() {
  const refresh = useRefreshAccount()
  return useMutation({ mutationFn: (body: ChangeEmailInput) => api('/my/account/email', { method: 'POST', body }), onSuccess: refresh })
}

export function useResendEmailChange() {
  return useMutation({ mutationFn: () => api('/my/account/email/resend', { method: 'POST' }) })
}

export function useCancelEmailChange() {
  const refresh = useRefreshAccount()
  return useMutation({ mutationFn: () => api('/my/account/email', { method: 'DELETE' }), onSuccess: refresh })
}

export function useCloseSession() {
  const refresh = useRefreshAccount()
  return useMutation({ mutationFn: (id: string) => api(`/my/account/sessions/${id}`, { method: 'DELETE' }), onSettled: refresh })
}

export function useCloseOtherSessions() {
  const refresh = useRefreshAccount()
  return useMutation({
    mutationFn: () => api<{ closed: number }>('/my/account/sessions/close-others', { method: 'POST' }),
    onSettled: refresh,
  })
}

export function useNotificationSettings() {
  return useQuery({
    queryKey: key('notification-settings'),
    queryFn: async () => checked<NotificationSettings>((b) => isObj(b) && isObj(b.ORDERS))(await api('/my/notification-settings')),
    staleTime: 0,
  })
}

/** Tercih anında yazılır: ekran hemen değişir, sunucu reddederse eski hâline döner */
export function useUpdateNotificationSettings() {
  const qc = useQueryClient()
  const settingsKey = key('notification-settings')
  return useMutation({
    mutationFn: (body: UpdateNotificationSettingsInput) =>
      api<NotificationSettings>('/my/notification-settings', { method: 'PATCH', body }),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: settingsKey })
      const previous = qc.getQueryData<NotificationSettings>(settingsKey)
      if (previous) {
        const next = { ...previous }
        for (const [topic, patch] of Object.entries(body) as [keyof NotificationSettings, { inApp?: boolean; email?: boolean }][]) {
          next[topic] = { ...next[topic], ...patch }
        }
        qc.setQueryData(settingsKey, next)
      }
      return { previous }
    },
    onError: (_e, _b, ctx) => ctx?.previous && qc.setQueryData(settingsKey, ctx.previous),
    onSuccess: (data) => qc.setQueryData(settingsKey, data),
    onSettled: () => qc.invalidateQueries({ queryKey: key('overview') }),
  })
}

export interface Blocker {
  side: 'BUYER' | 'SELLER'
  orderNumber: string
  packageId: string
  title: string
  status: string
}

/** Dondurma / silme penceresi açılınca sorulur */
export function useBlockers(enabled: boolean) {
  return useQuery({
    queryKey: key('blockers'),
    queryFn: async () => checked<Blocker[]>(Array.isArray)(await api('/my/account/blockers', { expect: 'array' })),
    enabled,
    staleTime: 0,
  })
}

/**
 * Dondurma ve silme talebi: sunucu bütün oturumları kapatır; giriş ekranı sayfa yenilenerek açılır (çıkıştaki gibi: tarayıcı belleğinde
 * önceki oturumun verisi kalmasın).
 */
export function useFreeze() {
  return useMutation({ mutationFn: (body: FreezeAccountInput) => api('/my/account/freeze', { method: 'POST', body }) })
}
export function useRequestDeletion() {
  return useMutation({ mutationFn: (body: DeleteAccountInput) => api('/my/account/delete-request', { method: 'POST', body }) })
}

/**
 * Verilerim: dosya tarayıcının indirmesiyle alınır (bağlantı + `download`). Önce uç denenir: saatte bir sınırı aşıldıysa hata mesajı
 * ekranda gösterilir, boş dosya inmez.
 */
export function useExportData() {
  return useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/v1/my/account/export', { credentials: 'same-origin' })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null
        throw new ApiRequestError(res.status, {
          code: body?.code ?? 'EXPORT_FAILED',
          message: body?.message ?? 'Verileriniz hazırlanamadı. Tekrar deneyin.',
        })
      }
      const blob = await res.blob()
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'sepotto-verilerim.json'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      document.body.append(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      return name
    },
  })
}

export function useWrittenReviews(page: number) {
  return useQuery({
    queryKey: key('written-reviews', page),
    queryFn: async () =>
      checked<WrittenReviewsPage>((b) => isObj(b) && Array.isArray(b.items))(await api(`/my/reviews?page=${page}`, { expect: 'page' })),
    staleTime: 0,
  })
}

export function useMyQuestions(tab: 'all' | 'waiting', page: number) {
  return useQuery({
    queryKey: key('questions', tab, page),
    queryFn: async () =>
      checked<MyQuestionsPage>((b) => isObj(b) && Array.isArray(b.items) && isObj(b.counts))(
        await api(`/my/questions?tab=${tab}&page=${page}`, { expect: 'page' }),
      ),
    staleTime: 0,
  })
}

export function useBlockedPeople() {
  return useQuery({
    queryKey: key('blocks'),
    queryFn: async () => checked<BlockedPerson[]>(Array.isArray)(await api('/my/blocks', { expect: 'array' })),
    staleTime: 0,
  })
}

export function useUnblock() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (handle: string) => api(`/my/blocks/${handle}`, { method: 'DELETE' }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key('blocks') })
      void qc.invalidateQueries({ queryKey: key('overview') })
      void qc.invalidateQueries({ queryKey: [MESSAGES_KEY] })
    },
  })
}

export function useSetDefaultAddress() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api(`/my/addresses/${id}/default`, { method: 'POST' }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['addresses'] })
      void qc.invalidateQueries({ queryKey: key('overview') })
    },
  })
}
