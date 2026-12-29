import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CreateReportInput, CreateReportResult, MyOpenReports, ReportTarget } from '@sepotto/shared'
import { api } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'

/** Karar #89 · üyenin şikâyetleri. Açık şikâyetler düğmeyi "Şikâyet ettiniz" yapar. */
export const MY_OPEN_REPORTS_KEY = ['my-open-reports'] as const

export function useMyOpenReports() {
  const me = useMe().data
  return useQuery({
    queryKey: MY_OPEN_REPORTS_KEY,
    queryFn: () => api<MyOpenReports>('/my/reports/open'),
    enabled: !!me,
    staleTime: 60_000,
  })
}

export function useCreateReport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateReportInput) => api<CreateReportResult>('/reports', { method: 'POST', body }),
    onSuccess: (_r, body) => {
      // Sunucuyu beklemeden düğme "Şikâyet ettiniz" olur; ardından gerçek liste okunur
      qc.setQueryData<MyOpenReports>(MY_OPEN_REPORTS_KEY, (prev) => {
        const p = prev ?? { listings: [], reviews: [], questions: [], conversations: [] }
        if (body.type === 'LISTING') return { ...p, listings: [...p.listings, body.listingNo] }
        if (body.type === 'REVIEW') return { ...p, reviews: [...p.reviews, body.reviewId] }
        if (body.type === 'QUESTION') return { ...p, questions: [...p.questions, body.questionId] }
        return { ...p, conversations: [...p.conversations, body.conversationId] }
      })
      void qc.invalidateQueries({ queryKey: MY_OPEN_REPORTS_KEY })
    },
  })
}

/** Hedef açık şikâyetlerde mi (düğme "Şikâyet ettiniz") */
export function useReported(subject: { type: ReportTarget; listingNo?: number; reviewId?: string; questionId?: string; conversationId?: string }) {
  const open = useMyOpenReports().data
  if (!open) return false
  if (subject.type === 'LISTING') return open.listings.includes(subject.listingNo!)
  if (subject.type === 'REVIEW') return open.reviews.includes(subject.reviewId!)
  if (subject.type === 'QUESTION') return open.questions.includes(subject.questionId!)
  return open.conversations.includes(subject.conversationId!)
}
