import { useEffect, useId, useState } from 'react'
import { LockKeyholeIcon, Loader2Icon } from 'lucide-react'
import { ApiRequestError, api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

/*
 * Karar #93 · hassas işlemde şifre doğrulaması. Sunucu 403 REAUTH_REQUIRED dönerse şifre penceresi açılır; doğrulanınca işlem bir kez
 * yinelenir. Doğrulama yalnız bu oturumda 15 dakika geçerli. Pencere yönetim iskeletinde bir kez durur (`ReauthHost`).
 */

type Waiter = (ok: boolean) => void
let open: ((resolve: Waiter) => void) | null = null

/** Şifre penceresini açar; doğrulanırsa true, vazgeçilirse false */
function requestReauth(): Promise<boolean> {
  return new Promise((resolve) => {
    if (!open) resolve(false)
    else open(resolve)
  })
}

/** Şifre penceresinde vazgeçildi: işlem yapılmadı, hata gösterilmez (pencere olduğu gibi kalır) */
export class ReauthCancelled extends Error {
  constructor() {
    super('Şifre doğrulanmadı')
    this.name = 'ReauthCancelled'
  }
}

/** İşlemi çalıştırır; şifre doğrulaması istenirse sorup bir kez yineler. Vazgeçilirse `ReauthCancelled` atar. */
export async function withReauth<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (!(e instanceof ApiRequestError) || e.code !== 'REAUTH_REQUIRED') throw e
    if (await requestReauth()) return run()
    throw new ReauthCancelled()
  }
}

export function ReauthHost() {
  const [waiter, setWaiter] = useState<Waiter | null>(null)
  useEffect(() => {
    open = (resolve) => setWaiter(() => resolve)
    return () => {
      open = null
    }
  }, [])
  const close = (ok: boolean) => {
    waiter?.(ok)
    setWaiter(null)
  }
  return (
    <Dialog open={waiter !== null} onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="gap-4 sm:max-w-[26rem]">{waiter && <ReauthForm onDone={close} />}</DialogContent>
    </Dialog>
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
