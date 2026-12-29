import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  QUESTIONS_PAGE_MAX,
  isListingNumber,
  type AnswerQuestionInput,
  type AskQuestionInput,
  type ListingQuestions,
  type OwnQuestion,
  type PublicQuestion,
} from '@sepotto/shared'
import { withReauth } from '@/features/admin/reauth-request'
import { ACCOUNT_KEY } from '@/features/account/queries'
import { api, ApiRequestError, INVALID_RESPONSE } from '@/lib/api'

/*
 * Karar #82 · Soru ve cevap: ilan sayfasının "Soru ve cevap" bölümü. Kullanıcı değişince bellek sıfırlanır
 * (lib/query-client.ts): önceki kullanıcının bekleyen soruları ve satıcı kutusu sonrakine görünmez.
 */
export const LISTING_QUESTIONS_KEY = 'listing-questions'

const isString = (v: unknown) => typeof v === 'string'
/** Tarih metni gerçekten okunabilir mi: bozuk tarih biçimlendirilirken hata atar, bütün ilan sayfası çökerdi */
const isDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const isPublicQuestion = (q: unknown) =>
  isObject(q) && [q.id, q.text, q.answer].every(isString) && [q.askedAt, q.answeredAt].every(isDate) && typeof q.mine === 'boolean'
const isOwnQuestion = (q: unknown) =>
  isObject(q) && [q.id, q.text].every(isString) && isDate(q.askedAt) && (q.status === 'PENDING' || q.status === 'REMOVED')
const isInboxQuestion = (q: unknown) => isObject(q) && [q.id, q.text].every(isString) && isDate(q.askedAt)

/**
 * Yanıtın biçimi çalışma anında denetlenir (kurallar: özel biçimli yanıtı çağıran denetler): eksik alanlı yanıt bölümü
 * çökertmesin ya da "henüz soru yok" sanılmasın; `INVALID_RESPONSE` olur, bölüm "Tekrar dene" gösterir.
 */
function isListingQuestions(body: unknown): body is ListingQuestions {
  if (!isObject(body) || !isObject(body.answered)) return false
  const a = body.answered
  return (
    Array.isArray(a.items) &&
    a.items.every(isPublicQuestion) &&
    [a.total, a.page, a.pageSize].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    Array.isArray(body.mine) &&
    body.mine.every(isOwnQuestion) &&
    Array.isArray(body.inbox) &&
    body.inbox.every(isInboxQuestion) &&
    typeof body.canAsk === 'boolean' &&
    (body.askBlocked === null || body.askBlocked === 'OWN_LISTING' || body.askBlocked === 'SOLD_OUT') &&
    typeof body.canModerate === 'boolean'
  )
}

/**
 * GET /listings/:no/questions sayfa sayfa. `mine`, `inbox`, `canAsk` ilk sayfadan okunur (sonraki sayfalarda boş gelir).
 * Bozuk ilan numarasında hiç istenmez.
 */
export function useListingQuestions(no: number) {
  return useInfiniteQuery({
    queryKey: [LISTING_QUESTIONS_KEY, String(no)],
    queryFn: async ({ pageParam }) => {
      const body: unknown = await api(`/listings/${no}/questions?page=${pageParam}`)
      if (!isListingQuestions(body)) throw new ApiRequestError(200, INVALID_RESPONSE)
      return body
    },
    initialPageParam: 1,
    getNextPageParam: (last) => {
      const { page, pageSize, total } = last.answered
      return page * pageSize < total && page < QUESTIONS_PAGE_MAX ? page + 1 : undefined
    },
    enabled: isListingNumber(String(no)),
    staleTime: 30_000,
  })
}

/**
 * Bir işlemden sonra bölüm ve ilan (bölüm çubuğundaki soru sayısı) yeniden istenir. Satıcının İlanlarım kartındaki
 * "N soru cevap bekliyor" da tazelenir.
 */
function useRefreshQuestions(no: number) {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: [LISTING_QUESTIONS_KEY, String(no)] })
    void qc.invalidateQueries({ queryKey: ['listing-detail', String(no)] })
    void qc.invalidateQueries({ queryKey: ['my-listings'] })
  }
}

/** Soru sor. Aynı soru iki kez gönderilmesin: istek sürerken form kilitlidir (sunucu da aynı metni ikinci kez kaydetmez). */
export function useAskQuestion(no: number) {
  const refresh = useRefreshQuestions(no)
  return useMutation({
    mutationFn: (input: AskQuestionInput) => api<OwnQuestion>(`/listings/${no}/questions`, { method: 'POST', body: input }),
    onSettled: refresh,
  })
}

/** Soran cevaplanmamış sorusunu geri çeker (karar #127): ilan sayfası ve Sorularım tazelenir */
export function useWithdrawQuestion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api(`/questions/${id}/withdraw`, { method: 'POST' }),
    onSettled: () =>
      Promise.all([qc.invalidateQueries({ queryKey: [LISTING_QUESTIONS_KEY] }), qc.invalidateQueries({ queryKey: [...ACCOUNT_KEY, 'questions'] })]),
  })
}

/** Satıcı cevaplar (bir kez; sonradan değiştirilemez) */
export function useAnswerQuestion(no: number) {
  const refresh = useRefreshQuestions(no)
  return useMutation({
    mutationFn: ({ id, ...input }: AnswerQuestionInput & { id: string }) =>
      api<PublicQuestion>(`/questions/${id}/answer`, { method: 'POST', body: input }),
    onSettled: refresh,
  })
}

/** Satıcı cevaplanmamış soruyu yayımlamaz */
export function useRejectQuestion(no: number) {
  const refresh = useRefreshQuestions(no)
  return useMutation({
    mutationFn: (id: string) => api(`/questions/${id}/reject`, { method: 'POST' }),
    onSettled: refresh,
  })
}

/** Moderatör / yönetici her soruyu gerekçeyle kaldırır (işlem geçmişine yazılır) */
export function useRemoveQuestion(no: number) {
  const refresh = useRefreshQuestions(no)
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      withReauth(() => api(`/admin/questions/${id}/remove`, { method: 'POST', body: { reason } })),
    onSettled: refresh,
  })
}
