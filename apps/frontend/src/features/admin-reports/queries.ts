import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  REPORT_TARGET_SLUGS,
  type BulkCloseReportsInput,
  type BulkResult,
  type ReportCaseDetail,
  type ReportCasesPage,
  type ReportDecision,
  type ReportStatus,
  type ReportTarget,
} from '@sepotto/shared'
import { api } from '@/lib/api'
import { withReauth } from '@/features/admin/reauth'
import { INBOX_KEY } from '@/features/admin/inbox'
import { refreshPublicListings } from '@/features/search/queries'

/** Karar #89 · Yönetim › Şikâyetler. Bütün anahtarlar ['admin-reports', ...] altında. */
const KEY = ['admin-reports'] as const

export interface CaseListParams {
  status: ReportStatus | 'ALL'
  type: ReportTarget | undefined
  q: string
  /** Bu günlerde şikâyet gelen vakalar (Raporlar'dan gelinir) */
  from?: string
  to?: string
  page: number
}

export function useReportCases(params: CaseListParams, enabled = true) {
  const search = new URLSearchParams({ status: params.status, page: String(params.page) })
  if (params.type) search.set('type', params.type)
  if (params.q) search.set('q', params.q)
  if (params.from) search.set('from', params.from)
  if (params.to) search.set('to', params.to)
  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<ReportCasesPage>(`/admin/reports?${search}`, { expect: 'page' }),
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
}

/** Konuşma vakası kişi kişidir: adreste `?kisi=` (ilan ve değerlendirmede kişi zaten tek) */
const personQuery = (type: ReportTarget, person?: string) => (type === 'CONVERSATION' && person ? `?kisi=${encodeURIComponent(person)}` : '')
const detailKey = (type: ReportTarget, id: string, person?: string) => [...KEY, 'detail', type, id, type === 'CONVERSATION' ? (person ?? '') : '']

export const caseHref = (type: ReportTarget, id: string, person?: string) =>
  `/yonetim/sikayetler/${REPORT_TARGET_SLUGS[type]}/${id}${personQuery(type, person)}`

export function useReportCase(type: ReportTarget, id: string, person?: string) {
  return useQuery({
    queryKey: detailKey(type, id, person),
    queryFn: () => api<ReportCaseDetail>(`/admin/reports/${REPORT_TARGET_SLUGS[type]}/${encodeURIComponent(id)}${personQuery(type, person)}`),
  })
}

export function useReportDecision(c: ReportCaseDetail) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ decision, reason }: { decision: ReportDecision; reason: string }) =>
      // Hesabı askıya almak şifre ister (karar #93)
      withReauth(() =>
        api<ReportCaseDetail>(`/admin/reports/${REPORT_TARGET_SLUGS[c.type]}/${c.targetId}/decision${personQuery(c.type, c.person.id)}`, {
          method: 'POST',
          body: { decision, reason, upTo: c.upTo, version: c.version },
        }),
      ),
    onSuccess: (detail, { decision }) => {
      qc.setQueryData(detailKey(c.type, c.targetId, c.person.id), detail)
      void qc.invalidateQueries({ queryKey: [...KEY, 'list'] })
      void qc.invalidateQueries({ queryKey: INBOX_KEY })
      // İlan kalktıysa İlanlar ekranı ve herkese açık listeler de tazelenir
      if (decision === 'ACTION') {
        void qc.invalidateQueries({ queryKey: ['admin-listings'] })
        void qc.invalidateQueries({ queryKey: ['admin-users'] })
        if (c.type === 'LISTING') refreshPublicListings(qc)
      }
    },
  })
}

/** Karar #129 · seçilen açık dosyaları aynı gerekçeyle kapatır */
export function useBulkClose() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: BulkCloseReportsInput) => api<BulkResult>('/admin/reports/bulk-close', { method: 'POST', body }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: KEY })
      void qc.invalidateQueries({ queryKey: INBOX_KEY })
    },
  })
}

/** Karar 409 / 403 döndüyse güncel hâl okunur */
export function useRefreshReportCase(type: ReportTarget, id: string, person?: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: detailKey(type, id, person) })
}
