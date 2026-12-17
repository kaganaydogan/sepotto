import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { SessionUser } from '@sepotto/shared'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import { api, ApiRequestError } from '@/lib/api'
import { ME_QUERY_KEY } from './use-me'

export interface FrozenState {
  email: string
  password: string
  /** Silme talebi var: "Vazgeç, hesabımı aç" */
  deletion: boolean
  /** Sunucunun mesajı (silme talebinde son günü içerir) */
  message: string
}

/**
 * Karar #91 · Dondurulmuş hesabın girişi. Şifre doğruydu; "Hesabımı aç" aynı bilgilerle hesabı açar ve oturumu başlatır (açık silme talebi
 * "vazgeçildi" olur). Bilgiler yalnız bu ekranın belleğinde durur, tarayıcıya yazılmaz.
 */
export function FrozenAccount({ state, onBack }: { state: FrozenState; onBack: () => void }) {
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
    <section aria-labelledby="frozen-title" className="flex flex-col items-center text-center">
      <BrandLogo variant="mark" className="h-10" />
      <h2 id="frozen-title" className="mt-6 text-[1.6rem] leading-tight font-bold tracking-[-0.035em]">
        {state.deletion ? 'Hesabınız kapanmak üzere' : 'Tekrar hoş geldiniz'}
      </h2>
      <p className="mt-2.5 text-[0.97rem] leading-relaxed text-foreground/85">{state.message}</p>
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive-strong">
          {error}
        </p>
      )}
      <Button
        className="mt-7 h-11 w-full rounded-full bg-foreground font-semibold text-background hover:bg-primary"
        disabled={busy}
        onClick={() => void reopen()}
      >
        {busy ? 'Açılıyor…' : state.deletion ? 'Vazgeç, hesabımı aç' : 'Hesabımı aç'}
      </Button>
      <button
        type="button"
        className="mt-4 text-sm text-muted-foreground underline underline-offset-3 hover:text-foreground"
        disabled={busy}
        onClick={onBack}
      >
        Başka bir hesapla giriş yap
      </button>
    </section>
  )
}
