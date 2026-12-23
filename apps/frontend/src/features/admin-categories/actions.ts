import { useState } from 'react'
import { toast } from 'sonner'
import { ApiRequestError } from '@/lib/api'
import { useRefreshCategories } from './queries'

/**
 * Kayıt bu arada başka bir yöneticinin işlemiyle değişti veya bulunamadı mı? (pencere kapanır, liste yenilenir)
 * Ad çakışması gibi forma ait hatalar bu gruba girmez; onlar ilgili alanın altına yazılır.
 */
function isStaleError(error: unknown): error is ApiRequestError {
  return (
    error instanceof ApiRequestError && ['STATE_CHANGED', 'CATEGORY_NOT_FOUND', 'FIELD_NOT_FOUND', 'CANNOT_MOVE'].includes(error.code)
  )
}

/** Listedeki tek tıklık işlemlerin (sıralama) hatası: kullanıcıya bildir, güncel listeyi göster. */
export function useReportError() {
  const refresh = useRefreshCategories()
  return (error: unknown) => {
    toast.error(error instanceof Error ? error.message : 'İşlem yapılamadı')
    if (isStaleError(error)) void refresh()
  }
}

/** Kategori pencerelerinin ortak gönderimi: alan hatası alanın altına, öteki hata üste; kayıt değişmişse pencere kapanır */
export function useCategorySubmit(onClose: () => void) {
  const refresh = useRefreshCategories()
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setErrors({})
    setProblem(null)
    try {
      await work()
      toast.success(done)
      onClose()
    } catch (e) {
      if (isStaleError(e)) {
        toast.error(e.message)
        onClose()
        void refresh()
        return
      }
      const fields = e instanceof ApiRequestError ? Object.entries(e.fieldErrors ?? {}) : []
      if (fields.length > 0) setErrors(Object.fromEntries(fields.map(([k, v]) => [k, v[0]])))
      else setProblem(e instanceof ApiRequestError ? e.message : 'Kaydedilemedi. Tekrar deneyin.')
    } finally {
      setBusy(false)
    }
  }
  return { errors, setErrors, problem, busy, run }
}

/** zod hatasını alan → ilk mesaj biçimine çevirir */
export function fieldMessages(issues: readonly { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const i of issues) out[String(i.path[0])] ??= i.message
  return out
}
