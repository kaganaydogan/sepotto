import { useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isStaff, type BackupCodes, type SessionUser, type TwoFactorEmailSent, type TwoFactorSecret } from '@sepotto/shared'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { FormNotice } from '@/components/form-notice'
import { SubmitButton } from '@/components/submit-button'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ReauthCancelled, ReauthHost, withReauth } from '@/features/admin/reauth'
import { AuthShell } from '@/features/auth/auth-shell'
import { TWO_FACTOR_PATH, TWO_FACTOR_SETUP_PATH, afterLoginPath, type LoginRedirectState } from '@/features/auth/redirect'
import { ME_QUERY_KEY, useRawSession } from '@/features/auth/use-me'
import { api, ApiRequestError } from '@/lib/api'
import { onApiError } from '@/lib/query-client'
import { CodeInput } from './code-input'
import { BackupCodeList, LogoutLine } from './parts'
import { useCopy } from './use-copy'

const SECURITY = '/hesabim/guvenlik'

/**
 * Karar #110 · İki adımlı girişi kur: e-postadaki kod → uygulama → yedek kodlar. Canlıda ekip üyesi kurmadan devam edemez; kurulu
 * hesapta aynı ekran telefonu değiştirir. Anahtar ve yedek kodlar yalnız bu sayfanın belleğinde durur.
 */
export function TwoFactorSetupPage() {
  const { data: me, isPending, isError, isFetching, refetch } = useRawSession()
  const { state } = useLocation() as { state: LoginRedirectState | null }
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  // Biten kurulum. Zorunlu kurulum biter bitmez oturum bilgisi değişir; "Panele geç" yine de panele götürsün
  const [done, setDone] = useState<{ codes: string[]; email: string; forced: boolean } | null>(null)

  // Oturum bilgisinden ÖNCE: kodlar bir daha gösterilmez, bu arada oturum kapansa da ekranda kalır
  if (done) {
    const leave = async () => {
      const fresh = await queryClient
        .fetchQuery<SessionUser | null>({ queryKey: ME_QUERY_KEY, queryFn: () => api<SessionUser>('/auth/me'), staleTime: 0 })
        .catch((e: unknown) => {
          if (e instanceof ApiRequestError && e.status === 401) return null
          throw e
        })
      // Bu sayfaya giriş ekranından dönüldüyse `from` yine burasıdır: oraya gitmek hiçbir şey yapmazdı
      const from = state?.from?.startsWith(TWO_FACTOR_SETUP_PATH) ? undefined : state?.from
      void navigate(!fresh ? '/giris' : done.forced ? afterLoginPath(fresh, from) : SECURITY, { replace: true })
    }
    return <CodesStep codes={done.codes} email={done.email} submitLabel={done.forced ? 'Panele geç' : 'Bitir'} onDone={leave} />
  }
  if (isPending) return null
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  if (!me) return <Navigate to="/giris" replace state={{ from: TWO_FACTOR_SETUP_PATH, ...state }} />
  if (me.twoFactor === 'code') return <Navigate to={TWO_FACTOR_PATH} replace state={state} />
  if (!isStaff(me.role)) return <Navigate to="/" replace />
  return (
    <>
      <Setup
        me={me}
        onDone={(codes) => setDone({ codes, email: me.email, forced: me.twoFactor === 'setup' })}
      />
      <ReauthHost />
    </>
  )
}

function Setup({ me, onDone }: { me: SessionUser; onDone: (codes: string[]) => void }) {
  const [secret, setSecret] = useState<TwoFactorSecret | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const phone = me.twoFactor === 'on'
  const footer = me.twoFactor === 'setup' ? <LogoutLine /> : <BackToAccount />
  // Süresi geçen kurulum baştan başlar
  const restart = (message: string) => {
    setSecret(null)
    setNotice(message)
  }
  return secret ? (
    <AppStep secret={secret} footer={footer} onDone={onDone} onExpired={restart} />
  ) : (
    <EmailStep title={phone ? 'Telefonu değiştirin' : 'İki adımlı girişi kurun'} notice={notice} footer={footer} onDone={setSecret} />
  )
}

function BackToAccount() {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      className="font-medium text-foreground underline-offset-4 hover:underline"
      onClick={() => void navigate(SECURITY, { replace: true })}
    >
      Vazgeç
    </button>
  )
}

function Steps({ at }: { at: 1 | 2 | 3 }) {
  return (
    <div className="tf-steps tf-setup" role="img" aria-label={`3 adımın ${at}. adımı`}>
      {[1, 2, 3].map((n) => (
        <span key={n} data-on={n <= at || undefined} />
      ))}
    </div>
  )
}

const messageOf = (e: unknown) =>
  e instanceof ApiRequestError ? (Object.values(e.fieldErrors ?? {})[0]?.[0] ?? e.message) : 'Bir sorun oluştu. Tekrar deneyin.'

/** Bir kod kutusunun hâli: altı rakam yazılınca gönderir */
function useCodeStep(run: (code: string) => Promise<void>) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async (code: string) => {
    if (busy || code.length !== 6) return
    setBusy(true)
    setError(null)
    try {
      await run(code)
    } catch (e) {
      setValue('')
      setBusy(false)
      onApiError(e) // oturum bu arada kapandıysa giriş ekranına döner
      if (!(e instanceof ReauthCancelled)) setError(messageOf(e))
    }
  }
  const change = (next: string) => {
    setValue(next)
    if (next) setError(null)
  }
  return { value, change, error, busy, send }
}

function EmailStep({
  title,
  notice,
  footer,
  onDone,
}: {
  title: string
  notice: string | null
  footer: React.ReactNode
  onDone: (secret: TwoFactorSecret) => void
}) {
  const navigate = useNavigate()
  const sent = useQuery({
    queryKey: ['two-factor-email'],
    queryFn: () => withReauth(() => api<TwoFactorEmailSent>('/auth/two-factor/setup/email', { method: 'POST' })),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const cancelled = sent.error instanceof ReauthCancelled
  useEffect(() => {
    if (cancelled) void navigate(SECURITY, { replace: true })
  }, [cancelled, navigate])
  const step = useCodeStep(async (code) =>
    onDone(await withReauth(() => api<TwoFactorSecret>('/auth/two-factor/setup/check-email', { method: 'POST', body: { code } }))),
  )
  const wait = useWait(sent.data?.resendIn, sent.dataUpdatedAt)

  return (
    <div>
      <Steps at={1} />
      <AuthShell
        title={title}
        description={
          sent.data ? (
            <>
              <strong className="font-semibold break-words text-foreground">{sent.data.email}</strong> adresine gönderdiğimiz kodu yazın.
            </>
          ) : (
            'E-postanıza kod gönderiliyor.'
          )
        }
        footer={footer}
      >
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void step.send(step.value)
          }}
        >
          {sent.isError && !cancelled ? (
            <FormNotice notice={{ tone: 'error', message: messageOf(sent.error) }} />
          ) : (
            notice && !step.value && !step.error && <FormNotice notice={{ tone: 'warning', message: notice }} />
          )}
          <CodeInput
            id="setup-email-code"
            label="E-postadaki kod"
            value={step.value}
            onChange={step.change}
            onComplete={(v) => void step.send(v)}
            error={step.error}
            busy={step.busy}
          />
          <SubmitButton busy={step.busy} busyLabel="Doğrulanıyor…">
            Devam et
          </SubmitButton>
          <p className="text-center text-[0.95rem] text-muted-foreground">
            {wait > 0 && !sent.isError ? (
              <>
                Yeni kod: <span className="tabular-nums">{`${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, '0')}`}</span>
              </>
            ) : (
              <button
                type="button"
                className="font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50"
                disabled={sent.isFetching}
                onClick={() => {
                  step.change('')
                  void sent.refetch()
                }}
              >
                {sent.isFetching ? 'Gönderiliyor…' : 'Yeni kod gönder'}
              </button>
            )}
          </p>
        </form>
      </AuthShell>
    </div>
  )
}

/** Yeni kod istenene kadar kalan saniye */
function useWait(seconds: number | undefined, since: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return seconds === undefined ? 0 : Math.min(seconds, Math.max(0, Math.ceil((since + seconds * 1000 - now) / 1000)))
}

function AppStep({
  secret,
  footer,
  onDone,
  onExpired,
}: {
  secret: TwoFactorSecret
  footer: React.ReactNode
  onDone: (codes: string[]) => void
  onExpired: (message: string) => void
}) {
  const { copied, copy, Icon } = useCopy(secret.secret)
  const step = useCodeStep(async (code) => {
    try {
      onDone((await withReauth(() => api<BackupCodes>('/auth/two-factor/setup/finish', { method: 'POST', body: { code } }))).codes)
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === 'CODE_EXPIRED') return onExpired(e.message)
      throw e
    }
  })
  return (
    <div className="tf-step">
      <Steps at={2} />
      <AuthShell title="Uygulamayı bağlayın" description="Google Authenticator ya da benzeri bir uygulama kullanın." footer={footer}>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void step.send(step.value)
          }}
        >
          <Button asChild size="lg" variant="outline" className="tf-phone h-10 w-full">
            <a href={secret.uri}>Uygulamada aç</a>
          </Button>
          <div className="tf-qr">
            <QrCode text={secret.uri} />
            <div>
              <p className="mb-1 text-sm text-muted-foreground">
                <span className="tf-desktop">Okutamıyorsanız</span>
                <span className="tf-phone">Açılmıyorsa</span> anahtarı yazın
              </p>
              <p className="tf-key">
                {secret.secret.match(/.{4}/g)?.map((part, i) => (
                  <span key={i}>{part}</span>
                ))}
              </p>
              <button
                type="button"
                className="mt-2 inline-flex items-center gap-1.5 text-[0.9rem] font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => void copy()}
              >
                <Icon className="size-4" aria-hidden /> {copied ? 'Kopyalandı' : 'Kopyala'}
              </button>
            </div>
          </div>
          <div className="grid gap-2">
            <label htmlFor="setup-app-code" className="text-sm font-medium">
              Uygulamadaki kod
            </label>
            <CodeInput
              id="setup-app-code"
              label="Uygulamadaki kod"
              value={step.value}
              onChange={step.change}
              onComplete={(v) => void step.send(v)}
              error={step.error}
              busy={step.busy}
            />
          </div>
          <SubmitButton busy={step.busy} busyLabel="Doğrulanıyor…">
            Doğrula
          </SubmitButton>
        </form>
      </AuthShell>
    </div>
  )
}

/** Karekod bu tarayıcıda çizilir: anahtar dışarıdaki bir karekod servisine gönderilmez */
function QrCode({ text }: { text: string }) {
  const [lib, setLib] = useState<typeof import('uqr') | null>(null)
  useEffect(() => {
    import('uqr').then(setLib, () => {}) // inmezse anahtar elle yazılır
  }, [])
  const qr = useMemo(() => {
    if (!lib) return null
    const { data, size } = lib.encode(text, { ecc: 'M', border: 3 })
    const path = data.flatMap((row, y) => row.flatMap((on, x) => (on ? `M${x} ${y}h1v1h-1z` : []))).join('')
    return { path, size }
  }, [lib, text])
  if (!qr) return <div className="tf-qr-wait" />
  return (
    <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="Karekod" shapeRendering="crispEdges">
      <path d={qr.path} fill="#000" />
    </svg>
  )
}

function CodesStep({
  codes,
  email,
  submitLabel,
  onDone,
}: {
  codes: string[]
  email: string
  submitLabel: string
  onDone: () => Promise<void>
}) {
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  // Kodlar bir daha gösterilmez: saklanmadan sekme kapatılırsa tarayıcı sorar
  useEffect(() => {
    if (saved) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saved])
  return (
    <div className="tf-step">
      <Steps at={3} />
      <AuthShell
        title="Yedek kodlarınız"
        description="Telefonunuz yanınızda değilken bunlarla girersiniz. Her kod bir kez geçer, yeniden gösterilmez."
      >
        <div className="grid gap-5">
          <BackupCodeList codes={codes} email={email} />
          <label className="flex cursor-pointer items-center gap-3 text-[0.95rem]">
            <Checkbox checked={saved} onCheckedChange={(v) => setSaved(v === true)} />
            Kodları güvenli bir yere kaydettim
          </label>
          <Button
            type="button"
            size="lg"
            className="h-10 w-full"
            disabled={!saved || busy}
            onClick={() => {
              setBusy(true)
              onDone().catch(() => setBusy(false))
            }}
          >
            {submitLabel}
          </Button>
        </div>
      </AuthShell>
    </div>
  )
}
