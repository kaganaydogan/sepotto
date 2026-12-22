import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SessionUser } from '@sepotto/shared'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { api, ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { frozenTitle, type FrozenState } from './frozen-state'
import { ME_QUERY_KEY } from './use-me'

/**
 * Karar #91 · Dondurulmuş hesabın girişi. Şifre doğruydu; "Hesabımı aç" aynı bilgilerle hesabı açar ve oturumu başlatır (açık silme talebi
 * "vazgeçildi" olur). Bilgiler yalnız bu ekranın belleğinde durur, tarayıcıya yazılmaz.
 */
export function FrozenAccount({
  state,
  onBack,
  submitClassName,
  titled = false,
}: {
  state: FrozenState
  onBack: () => void
  submitClassName?: string
  /** Başlığı sayfa yazdıysa burada tekrarlanmaz */
  titled?: boolean
}) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reopen = async () => {
    setBusy(true)
    setError(null)
    try {
      const user = await api<SessionUser>('/auth/reopen', { method: 'POST', body: { email: state.email, password: state.password } })
      qc.setQueryData(ME_QUERY_KEY, user)
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Hesabınız açılamadı. Tekrar deneyin.')
      setBusy(false)
    }
  }

  return (
    <div className="animate-in duration-300 ease-out fade-in slide-in-from-bottom-2">
      {!titled && <h2 className="mb-2.5 text-xl leading-tight font-semibold tracking-[-0.02em]">{frozenTitle(state)}</h2>}
      <p role="status" className="text-[0.97rem] leading-relaxed text-foreground/85">{state.message}</p>
      {error && (
        <div className="mt-4">
          <FormNotice notice={{ tone: 'error', message: error }} />
        </div>
      )}
      <Button
        size="lg"
        className={cn('mt-6 h-10 w-full', submitClassName)}
        disabled={busy}
        onClick={() => void reopen()}
      >
        {busy ? 'Açılıyor…' : state.deletion ? 'Vazgeç, hesabımı aç' : 'Hesabımı aç'}
      </Button>
      <button
        type="button"
        className="mx-auto mt-2 flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
        disabled={busy}
        onClick={onBack}
      >
        Başka bir hesapla giriş yap
      </button>
    </div>
  )
}
