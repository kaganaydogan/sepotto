import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'
import { ApiRequestError } from './api'

/**
 * API hatasını forma yansıtır: `fieldErrors` ilgili alanın altına yazılır, ilk hatalı alana odaklanılır.
 * Alana bağlanamayan hatalar (çok fazla deneme, sunucuya ulaşılamadı...) için form üstünde
 * gösterilecek mesajı döner; hepsi alanlara yazıldıysa null döner.
 */
export function applyApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  fields: readonly Path<T>[],
): string | null {
  if (!(error instanceof ApiRequestError)) return 'Beklenmeyen bir hata oluştu'

  let shown = 0
  let unmatched = 0
  for (const [key, messages] of Object.entries(error.fieldErrors ?? {})) {
    const field = fields.find((f) => f === key)
    if (field && messages[0]) {
      setError(field, { type: 'server', message: messages[0] }, { shouldFocus: shown === 0 })
      shown++
    } else {
      unmatched++
    }
  }
  return shown > 0 && unmatched === 0 ? null : error.message
}
