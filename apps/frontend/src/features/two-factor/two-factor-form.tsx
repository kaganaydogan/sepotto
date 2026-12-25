import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { normalizeBackupCode, type SessionUser } from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { SubmitButton } from '@/components/submit-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, ApiRequestError } from '@/lib/api'
import { onApiError } from '@/lib/query-client'
import { CodeInput } from './code-input'

/** Yeşil gözler görünsün diye geçişten önceki kısa durak */
const DONE_MS = 260
const SWITCH = 'text-sm font-medium text-primary underline-offset-4 hover:underline'

export type TwoFactorView = 'code' | 'backup' | 'locked'

/**
 * Uygulamadaki kod ya da yedek kod (karar #110). Giriş ekranı ve panel penceresi aynı formu kullanır; `compact` pencerede altı rakam
 * yazılınca gönderdiği için düğme yoktur.
 */
export function TwoFactorForm({
  compact = false,
  leave,
  onDone,
  onView,
}: {
  compact?: boolean
  leave?: ReactNode
  onDone: (user: SessionUser) => void
  /** Ekranın başlığı forma uysun */
  onView?: (view: TwoFactorView) => void
}) {
  const [backup, setBackup] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [locked, setLocked] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')

  const send = async (typed: string) => {
    if (state !== 'idle') return
    if (backup && normalizeBackupCode(typed).length !== 10) return setError('Yedek kod 10 karakterdir')
    setState('busy')
    setError(null)
    try {
      const user = await api<SessionUser>('/auth/two-factor/verify', { method: 'POST', body: backup ? { backupCode: typed } : { code: typed } })
      setState('done')
      setTimeout(() => onDone(user), DONE_MS)
    } catch (e) {
      setState('idle')
      onApiError(e) // oturum bu arada kapandıysa giriş ekranına döner
      if (!backup) setValue('')
      const message = e instanceof ApiRequestError ? (Object.values(e.fieldErrors ?? {})[0]?.[0] ?? e.message) : 'Doğrulanamadı. Tekrar deneyin.'
      if (e instanceof ApiRequestError && e.code === 'TWO_FACTOR_LOCKED') {
        setLocked(message)
        onView?.('locked')
      } else setError(message)
    }
  }
  const change = (next: string) => {
    setValue(next)
    // Yeni kod yazılmaya başlanınca eski hata kalkar (alan boşaltılırken kalır)
    if (next) setError(null)
  }

  if (locked) {
    return (
      <div className="grid gap-5">
        <FormNotice notice={{ tone: 'error', message: locked }} />
        <Button asChild size="lg" className="h-10 w-full">
          <Link to="/sifremi-unuttum">Şifremi yenile</Link>
        </Button>
        {leave && <div className="text-center">{leave}</div>}
      </div>
    )
  }
  const switchButton = (
    <button
      type="button"
      className={SWITCH}
      onClick={() => {
        setBackup(!backup)
        onView?.(backup ? 'code' : 'backup')
        setValue('')
        setError(null)
      }}
    >
      {backup ? 'Uygulamadaki kodu kullan' : 'Yedek kod kullan'}
    </button>
  )
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        // Pencere başka bir formun içinden açılmış olabilir
        e.stopPropagation()
        if (value) void send(value)
      }}
    >
      {backup ? (
        <FormField id="backup-code" label="Yedek kod" error={error ? { message: error } : undefined}>
          {(f) => (
            <Input
              {...f}
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXXX-XXXXX"
              maxLength={20}
              className="h-10 tracking-[0.06em]"
              value={value}
              onChange={(e) => change(e.target.value)}
            />
          )}
        </FormField>
      ) : (
        <CodeInput
          id="two-factor-code"
          label="Doğrulama kodu"
          value={value}
          onChange={change}
          onComplete={(v) => void send(v)}
          error={error}
          busy={state === 'busy'}
          done={state === 'done'}
        />
      )}
      {(!compact || backup) && (
        <SubmitButton busy={state !== 'idle'} busyLabel="Doğrulanıyor…">
          Doğrula
        </SubmitButton>
      )}
      {compact ? (
        <div className="flex items-center justify-between gap-4">
          {switchButton}
          {leave}
        </div>
      ) : (
        <p className="text-center">{switchButton}</p>
      )}
    </form>
  )
}
