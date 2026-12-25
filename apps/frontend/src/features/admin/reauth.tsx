import { useEffect, useId, useRef, useState } from 'react'
import { LockKeyholeIcon, Loader2Icon } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiRequestError, api } from '@/lib/api'
import { onApiError } from '@/lib/query-client'
import { useLogout } from '@/features/auth/use-logout'
import { TwoFactorForm } from '@/features/two-factor/two-factor-form'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { setHost, type Ask } from './reauth-request'

export { ReauthCancelled, withReauth } from './reauth-request'

/**
 * Şifre ve doğrulama kodu pencereleri. `panel`: kodun 12 saati dolunca pencere panelin üstünde kendiliğinden açılır ve kod girilmeden
 * kapanmaz; altındaki yazılanlar yerinde kalır (karar #110).
 */
export function ReauthHost({ panel = false }: { panel?: boolean }) {
  // Sıra: şifre penceresi açıkken kodun süresi dolarsa kod penceresi onun yerine geçmez, ardından açılır
  const [asks, setAsks] = useState<Ask[]>([])
  const open = useRef<Ask[]>([])
  const ask = asks[0] ?? null
  const queryClient = useQueryClient()
  useEffect(() => {
    const show = (next: Ask) => {
      open.current = [...open.current, next]
      setAsks(open.current)
    }
    const release = setHost({ panel, show })
    return () => {
      release()
      // Sayfadan çıkıldı: bekleyen işlem askıda kalmasın
      for (const a of open.current) a.done(false)
      open.current = []
    }
  }, [panel])
  const close = (ok: boolean) => {
    ask?.done(ok)
    open.current = open.current.slice(1)
    setAsks(open.current)
    // Süre dolunca hata alan ekranlar verisini yeniden ister
    if (ok && ask?.kind === 'panel-code') void queryClient.invalidateQueries()
  }
  const locked = ask?.kind === 'panel-code'
  return (
    <Dialog open={ask !== null} onOpenChange={(o) => !o && !locked && close(false)}>
      <DialogContent className="gap-4 sm:max-w-[26rem]" showCloseButton={!locked}>
        {ask?.kind === 'password' && <ReauthForm onDone={close} />}
        {ask && ask.kind !== 'password' && <CodeForm locked={locked} onDone={close} />}
      </DialogContent>
    </Dialog>
  )
}

function CodeForm({ locked, onDone }: { locked: boolean; onDone: (ok: boolean) => void }) {
  const logout = useLogout()
  return (
    <>
      <DialogHeader>
        <DialogTitle>Doğrulama kodu</DialogTitle>
        <DialogDescription>{locked ? 'Panel 12 saatte bir kod ister.' : 'Uygulamanızdaki 6 haneli kodu yazın.'}</DialogDescription>
      </DialogHeader>
      <TwoFactorForm
        compact
        onDone={() => onDone(true)}
        leave={
          <button
            type="button"
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:underline"
            disabled={logout.isPending}
            onClick={() => (locked ? logout.mutate() : onDone(false))}
          >
            {locked ? 'Çıkış yap' : 'Vazgeç'}
          </button>
        }
      />
    </>
  )
}

function ReauthForm({ onDone }: { onDone: (ok: boolean) => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const uid = useId()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password) {
      setError('Şifrenizi yazın')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api('/my/account/confirm-password', { method: 'POST', body: { password } })
      onDone(true)
    } catch (err) {
      onApiError(err)
      setError(err instanceof ApiRequestError ? err.message : 'Doğrulanamadı. Tekrar deneyin.')
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="contents">
      <DialogHeader>
        <span aria-hidden className="mb-1 grid size-11 place-items-center rounded-full bg-accent text-primary">
          <LockKeyholeIcon className="size-5" strokeWidth={1.8} />
        </span>
        <DialogTitle>Şifrenizi doğrulayın</DialogTitle>
        <DialogDescription>Hassas işlemler için 15 dakikada bir sorulur.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <label htmlFor={`${uid}-pw`} className="text-sm font-medium">
          Şifreniz
        </label>
        <Input
          id={`${uid}-pw`}
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={!!error}
          className="h-10"
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive-strong">
            {error}
          </p>
        )}
      </div>
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => onDone(false)}>
          Vazgeç
        </Button>
        <Button
          type="submit"
          disabled={busy}
          className="bg-brand-deep text-white hover:bg-primary dark:bg-primary dark:text-primary-foreground"
        >
          {busy && <Loader2Icon className="animate-spin" aria-hidden />}
          Doğrula ve devam et
        </Button>
      </DialogFooter>
    </form>
  )
}
