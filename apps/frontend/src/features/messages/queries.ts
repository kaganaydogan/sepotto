import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import {
  CONVERSATIONS_PAGE_MAX,
  MESSAGE_POLL_SECONDS,
  type ConversationDetail,
  type ConversationsPage,
  type ConversationSummary,
  type ListingConversation,
  type MessageFilter,
  type MessageView,
  type MessagesPage,
  type StartConversationResult,
  type UnreadMessages,
} from '@sepotto/shared'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { NOTIFICATIONS_KEY } from '@/features/notifications/queries'

/*
 * Karar #88 · Mesajlar. Açık konuşma, liste ve üst menü rozeti `MESSAGE_POLL_SECONDS` aralıkla yenilenir (sekme arkadayken
 * yenilenmez: TanStack Query'nin varsayılanı). Kullanıcı değişince bellek sıfırlanır (lib/query-client.ts).
 * Yanıtların biçimi çalışma anında denetlenir: eksik yanıt "mesaj yok" sanılmasın, hata durumuna düşsün.
 */
export const MESSAGES_KEY = 'messages'
const POLL = MESSAGE_POLL_SECONDS * 1000

const isStr = (v: unknown) => typeof v === 'string'
const isDate = (v: unknown) => isStr(v) && !Number.isNaN(Date.parse(v as string))
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isLock = (v: unknown) => v === null || v === 'BLOCKED' || v === 'UNAVAILABLE' || v === 'LISTING_CLOSED'

const isListing = (l: unknown) =>
  isObj(l) && isNum(l.number) && isStr(l.title) && (l.thumbUrl === null || isStr(l.thumbUrl)) && (l.price === null || isNum(l.price))
const isPerson = (p: unknown) => isObj(p) && isStr(p.name) && isStr(p.initials)

const isSummary = (c: unknown): c is ConversationSummary =>
  isObj(c) &&
  isStr(c.id) &&
  (c.role === 'buyer' || c.role === 'seller') &&
  isPerson(c.other) &&
  isListing(c.listing) &&
  (c.last === null || (isObj(c.last) && isStr(c.last.body) && isDate(c.last.at))) &&
  isNum(c.unread) &&
  isLock(c.lock)

const isDetailListing = (l: unknown) => isListing(l) && isObj(l) && isNum(l.stock) && typeof l.canBuy === 'boolean'
const isDetailPerson = (p: unknown) => isPerson(p) && isObj(p) && isDate(p.memberSince)

const isDetail = (d: unknown): d is ConversationDetail =>
  isObj(d) &&
  isStr(d.id) &&
  (d.role === 'buyer' || d.role === 'seller') &&
  isDetailPerson(d.other) &&
  isDetailListing(d.listing) &&
  isLock(d.lock)

const isMessage = (m: unknown): m is MessageView =>
  isObj(m) && isStr(m.id) && isStr(m.body) && typeof m.mine === 'boolean' && isDate(m.at) && (m.readAt === null || isDate(m.readAt))

const isMessagesPage = (p: unknown): p is MessagesPage =>
  isObj(p) && Array.isArray(p.items) && p.items.every(isMessage) && typeof p.hasMore === 'boolean'

function check<T>(body: unknown, ok: (b: unknown) => b is T): T {
  if (!ok(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
  return body
}

export const listKey = (filter: MessageFilter, q: string) => [MESSAGES_KEY, 'list', filter, q] as const
export const detailKey = (id: string) => [MESSAGES_KEY, 'detail', id] as const
export const historyKey = (id: string) => [MESSAGES_KEY, 'history', id] as const
const unreadKey = [MESSAGES_KEY, 'unread'] as const

/** Üst menüdeki rozet: bana gelen okunmamış mesaj sayısı */
export function useUnreadMessages(): number | undefined {
  const { data: me } = useMe()
  const q = useQuery({
    queryKey: unreadKey,
    queryFn: async () => {
      const body = await api<UnreadMessages>('/my/messages/unread')
      if (!isObj(body) || !isNum(body.count)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body.count
    },
    enabled: !!me,
    refetchInterval: POLL,
    staleTime: POLL / 2,
  })
  return me ? q.data : undefined
}

export function useConversations(filter: MessageFilter, q: string) {
  return useInfiniteQuery({
    queryKey: listKey(filter, q),
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ filtre: filter, page: String(pageParam) })
      if (q) params.set('q', q)
      const body = await api<ConversationsPage>(`/my/conversations?${params}`, { expect: 'page' })
      if (!body.items.every(isSummary)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.pageSize < last.total && last.page < CONVERSATIONS_PAGE_MAX ? last.page + 1 : undefined),
    refetchInterval: POLL,
    placeholderData: (prev) => prev,
  })
}

export function useConversation(id: string | undefined) {
  return useQuery({
    queryKey: detailKey(id ?? ''),
    queryFn: async () => check(await api(`/my/conversations/${id}`), isDetail),
    enabled: !!id,
    refetchInterval: POLL,
  })
}

/** Yazışma: ilk sayfa en yeni 30 mesaj; "daha eski" sayfalar `before` ile. Sayfalar yeniden eskiye durur, ekran ters çevirir. */
export function useMessages(id: string | undefined) {
  return useInfiniteQuery({
    queryKey: historyKey(id ?? ''),
    queryFn: async ({ pageParam }) => {
      const path = `/my/conversations/${id}/messages${pageParam ? `?before=${pageParam}` : ''}`
      return check(await api(path), isMessagesPage)
    },
    initialPageParam: '' as string,
    getNextPageParam: (last) => (last.hasMore && last.items[0] ? last.items[0].id : undefined),
    enabled: !!id,
    refetchInterval: POLL,
  })
}

export function useListingConversation(no: number) {
  return useQuery({
    queryKey: [MESSAGES_KEY, 'listing', no],
    queryFn: async () => {
      const body = await api<ListingConversation>(`/my/conversations/listing/${no}`)
      if (
        !isObj(body) ||
        !(body.conversationId === null || isStr(body.conversationId)) ||
        !isDetailListing(body.listing) ||
        !isDetailPerson(body.seller)
      ) {
        throw new ApiRequestError(200, INVALID_RESPONSE)
      }
      return body
    },
    retry: false,
  })
}

/** Gönderilen mesajı yazışmanın en yeni sayfasına koyar (yanıt gelir gelmez; sonraki yenileme aynısını getirir) */
function putMessage(qc: QueryClient, id: string, m: MessageView) {
  qc.setQueryData<InfiniteData<MessagesPage, string>>(historyKey(id), (d) => {
    if (!d || d.pages.length === 0) return d
    const [first, ...rest] = d.pages
    if (first.items.some((x) => x.id === m.id)) return d
    return { ...d, pages: [{ ...first, items: [...first.items, m] }, ...rest] }
  })
}

const refreshLists = (qc: QueryClient) => {
  void qc.invalidateQueries({ queryKey: [MESSAGES_KEY, 'list'] })
  void qc.invalidateQueries({ queryKey: unreadKey })
  // Konuşma okununca o konuşmanın bildirimi de okunur (karar #90)
  void qc.invalidateQueries({ queryKey: [NOTIFICATIONS_KEY] })
}

export function useSendMessage(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { body: string; clientMessageId: string }) =>
      api<MessageView>(`/my/conversations/${id}/messages`, { method: 'POST', body: v }).then((b) => check(b, isMessage)),
    onSuccess: (m) => {
      putMessage(qc, id, m)
      refreshLists(qc)
    },
    onError: (e) => {
      // Kilit değişti (engel, ilan kapandı): yazma alanı güncel nedeni göstersin
      if (e instanceof ApiRequestError && e.code === 'MESSAGE_LOCKED') void qc.invalidateQueries({ queryKey: detailKey(id) })
    },
  })
}

export function useStartConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { listingNo: number; body: string; clientMessageId: string }) =>
      api<StartConversationResult>('/my/conversations', { method: 'POST', body: v }),
    onSuccess: () => refreshLists(qc),
  })
}

export function useMarkRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api(`/my/conversations/${id}/read`, { method: 'POST' }),
    onSuccess: () => refreshLists(qc),
  })
}

export function useConversationAction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'block' | 'unblock' | 'clear' }) =>
      api(action === 'clear' ? `/my/conversations/${id}` : `/my/conversations/${id}/block`, {
        method: action === 'block' ? 'POST' : 'DELETE',
      }),
    onSuccess: (_, { id, action }) => {
      refreshLists(qc)
      if (action === 'clear') {
        qc.removeQueries({ queryKey: historyKey(id) })
        qc.removeQueries({ queryKey: detailKey(id) })
      } else {
        void qc.invalidateQueries({ queryKey: detailKey(id) })
      }
    },
  })
}

/** Şikâyetle birlikte engellenince (karar #89): konuşmanın kilidi ve listeler yenilenir */
export function useRefreshConversation() {
  const qc = useQueryClient()
  return (id: string) => {
    refreshLists(qc)
    void qc.invalidateQueries({ queryKey: detailKey(id) })
  }
}
