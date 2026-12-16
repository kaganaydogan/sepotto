import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  REPORT_TARGET_SLUGS,
  type ReportCaseDetail,
  type ReportCasesPage,
  type ReportDecision,
  type ReportStatus,
  type ReportTarget,
} from '@sepotto/shared'
import { api } from '@/lib/api'
import { INBOX_KEY } from '@/features/admin/inbox'
import { refreshPublicListings } from '@/features/search/queries'

/** Karar #89 · Yönetim › Şikâyetler. Bütün anahtarlar ['admin-reports', ...] altında. */
const KEY = ['admin-reports'] as const

export interface CaseListParams {
  status: ReportStatus
  type: ReportTarget | undefined
  q: string
  page: number
}

export function useReportCases(params: CaseListParams) {
  const search = new URLSearchParams({ status: params.status, page: String(params.page) })
  if (params.type) search.set('type', params.type)
  if (params.q) search.set('q', params.q)
  return useQuery({
    queryKey: [...KEY, 'list', params],
    queryFn: () => api<ReportCasesPage>(`/admin/reports?${search}`, { expect: 'page' }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  })
}

export const caseHref = (type: ReportTarget, id: string) => `/yonetim/sikayetler/${REPORT_TARGET_SLUGS[type]}/${id}`

export function useReportCase(type: ReportTarget, id: string) {
  return useQuery({
    queryKey: [...KEY, 'detail', type, id],
    queryFn: () => api<ReportCaseDetail>(`/admin/reports/${REPORT_TARGET_SLUGS[type]}/${encodeURIComponent(id)}`),
  })
}

export function useReportDecision(c: ReportCaseDetail) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ decision, reason }: { decision: ReportDecision; reason: string }) =>
      api<ReportCaseDetail>(`/admin/reports/${REPORT_TARGET_SLUGS[c.type]}/${c.targetId}/decision`, {
        method: 'POST',
        body: { decision, reason, upTo: c.upTo, version: c.version },
      }),
    onSuccess: (detail, { decision }) => {
      qc.setQueryData([...KEY, 'detail', c.type, c.targetId], detail)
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

/** Karar 409 / 403 döndüyse güncel hâl okunur */
export function useRefreshReportCase(type: ReportTarget, id: string) {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: [...KEY, 'detail', type, id] })
}
