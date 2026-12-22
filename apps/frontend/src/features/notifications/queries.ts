import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  NOTIFICATION_TABS,
  NOTIFICATION_TYPES,
  type NotificationItem,
  type NotificationOpenResult,
  type NotificationTab,
  type NotificationsPage,
  type UnreadNotifications,
} from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'

/*
 * Karar #90 · Bildirimlerim. Zil rozeti 30 sn'de bir ve sekmeye dönünce yenilenir; liste zil açılınca ve sayfada okunur.
 * Yanıtın biçimi çalışma anında denetlenir: eksik yanıt "bildirim yok" sanılmasın, hata durumuna düşsün.
 */
export const NOTIFICATIONS_KEY = 'notifications'
const unreadKey = [NOTIFICATIONS_KEY, 'unread'] as const
const pageKey = (tab: NotificationTab, page: number) => [NOTIFICATIONS_KEY, 'page', tab, page] as const
const POLL = 30_000

const TYPES = new Set<string>(NOTIFICATION_TYPES)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const isItem = (n: unknown): n is NotificationItem =>
  isObj(n) &&
  isStr(n.id) &&
  isStr(n.type) &&
  TYPES.has(n.type) &&
  isStr(n.title) &&
  isStr(n.subject) &&
  isNum(n.count) &&
  isStr(n.at) &&
  !Number.isNaN(Date.parse(n.at)) &&
  typeof n.read === 'boolean'

/** Okunmamış bildirim sayısı (zil rozeti); oturum yoksa istenmez */
export function useUnreadNotifications() {
  const { data: me } = useMe()
  const q = useQuery({
    queryKey: unreadKey,
    queryFn: async () => {
      const body = await api<UnreadNotifications>('/my/notifications/unread')
      if (!isObj(body) || !isNum(body.count)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body.count
    },
    enabled: !!me,
    refetchInterval: POLL,
    refetchOnWindowFocus: 'always',
    staleTime: POLL / 2,
  })
  return me ? q.data : undefined
}

export function useNotifications({ tab = 'tumu', page = 1 }: { tab?: NotificationTab; page?: number }, enabled = true) {
  return useQuery({
    queryKey: pageKey(tab, page),
    queryFn: async () => {
      const body = await api<NotificationsPage>(`/my/notifications?sekme=${tab}&page=${page}`, { expect: 'page' })
      const { counts } = body
      if (
        !body.items.every(isItem) ||
        !isNum(body.unread) ||
        !isStr(body.asOf) ||
        !isObj(counts) ||
        !NOTIFICATION_TABS.every((t) => isNum(counts[t]))
      ) {
        throw new ApiRequestError(200, INVALID_RESPONSE)
      }
      return body
    },
    enabled,
    placeholderData: (prev) => prev,
  })
}

const refresh = (qc: ReturnType<typeof useQueryClient>) => void qc.invalidateQueries({ queryKey: [NOTIFICATIONS_KEY] })

/** Bildirimi açar: okundu olur, gidilecek adres ya da kısa açıklama döner */
export function useOpenNotification() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const body = await api<NotificationOpenResult>(`/my/notifications/${id}/open`, { method: 'POST' })
      if (!isObj(body) || !(body.href === null || isStr(body.href)) || !(body.notice === null || isStr(body.notice))) {
        throw new ApiRequestError(200, INVALID_RESPONSE)
      }
      // Yalnız site içi adres (sunucu her zaman "/..." döner; başka adrese gidilmez)
      if (body.href !== null && !/^\/(?!\/)/.test(body.href)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    onSettled: () => refresh(qc),
  })
}

/** "Tümünü okundu yap": listenin sayım anına kadar gelenler */
export function useReadAllNotifications() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (asOf: string) => api<void>('/my/notifications/read-all', { method: 'POST', body: { asOf } }),
    onSettled: () => refresh(qc),
  })
}

/** Tek bildirimi siler */
export function useDeleteNotification() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api<void>(`/my/notifications/${id}`, { method: 'DELETE' }),
    onSettled: () => refresh(qc),
  })
}

/** "Okunmuşları sil": listenin sayım anına kadar gelmiş ve okunmuş olanlar */
export function useDeleteReadNotifications() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (asOf: string) => api<void>('/my/notifications/delete-read', { method: 'POST', body: { asOf } }),
    onSettled: () => refresh(qc),
  })
}

/**
 * Bildirime tıklanınca: sunucu okundu yapar ve hedefi yeniden denetler. Gidilebiliyorsa oraya, gidilemiyorsa kısa açıklama
 * (ör. "Bu ilan artık yayında değil."). Hedefi olmayan bildirimde (şikâyet incelendi) yalnız okunur.
 */
export function useGoToNotification() {
  const navigate = useNavigate()
  const open = useOpenNotification()
  return (id: string) =>
    open.mutate(id, {
      onSuccess: (r) => {
        if (r.href) void navigate(r.href)
        else if (r.notice) toast(r.notice)
      },
      onError: () => toast.error('Bildirim açılamadı. Yeniden deneyin.'),
    })
}
