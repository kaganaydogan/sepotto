import { toast } from 'sonner'
import { ApiRequestError } from '@/lib/api'

/**
 * Kayıt bu arada başka bir yöneticinin işlemiyle değişti veya bulunamadı mı? (pencere kapanır, liste yenilenir)
 * Ad çakışması gibi forma ait hatalar bu gruba girmez; onlar ilgili alanın altına yazılır.
 */
export function isStaleError(error: unknown): error is ApiRequestError {
  return (
    error instanceof ApiRequestError &&
    ['STATE_CHANGED', 'CATEGORY_NOT_FOUND', 'FIELD_NOT_FOUND', 'CANNOT_MOVE'].includes(error.code)
  )
}

/** Listedeki tek tıklık işlemlerin (sıralama) hatası: kullanıcıya bildir, güncel listeyi göster. */
export function reportActionError(error: unknown, refresh: () => void) {
  toast.error(error instanceof Error ? error.message : 'İşlem yapılamadı')
  if (isStaleError(error)) refresh()
}

/**
 * Gönderim kilidi: tıklamayla birlikte konur (doğrulama ile isteğin başlaması arasındaki anda da geçerli),
 * sonuç ne olursa olsun kaldırılır. Kullanıcılar ekranındaki pencerelerle aynı davranış.
 */
export function lockedSubmit(
  submit: (e: React.FormEvent<HTMLFormElement>) => Promise<void>,
  setBusy: (busy: boolean) => void,
) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    setBusy(true)
    void submit(e).finally(() => setBusy(false))
  }
}
