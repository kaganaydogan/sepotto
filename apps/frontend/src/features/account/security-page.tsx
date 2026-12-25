import { useState } from 'react'
import { Link } from 'react-router'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { CheckIcon, CircleAlertIcon } from 'lucide-react'
import {
  ACCOUNT_EVENT_LABELS,
  changeEmailSchema,
  changePasswordSchema,
  type AccountEventType,
  type AccountSession,
  type ChangeEmailInput,
  type ChangePasswordInput,
} from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { PasswordInput } from '@/components/password-input'
import { BTN_DARK, BTN_LINE } from '@/components/list-page-styles'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { ReauthHost } from '@/features/admin/reauth'
import { TwoFactorPanel } from '@/features/two-factor/account-panel'
import { AccountPage, LINK, LoadFailed, Panel, Row, Skeleton } from './account-shell'
import {
  useAccountEvents,
  useAccountSecurity,
  useCancelEmailChange,
  useChangeEmail,
  useChangePassword,
  useCloseOtherSessions,
  useCloseSession,
  useResendEmailChange,
  useSessions,
} from './queries'
import { ago, dateShort, when } from './format'

/**
 * Karar #91 · Giriş ve güvenlik: e-posta ve şifre (pencereyle, mevcut şifre sorulur), açık oturumlar (tek tek ya da hepsinden çıkış), son
 * 90 günün hareketleri. Sağda hesabı koruyan ayarlar ve "tanımadığınız giriş" kısa yolu.
 */
export function SecurityPage() {
  const security = useAccountSecurity()
  const [dialog, setDialog] = useState<'password' | 'email' | null>(null)
  const s = security.data

  return (
    <AccountPage
      title="Giriş ve güvenlik"
      aside={
        <>
          <Panel pad>
            <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">Hesabınız korunuyor</h2>
            <ul className="mt-3.5 grid gap-3 text-[0.94rem]">
              {[
                ...(s?.twoFactor?.enabledAt ? ['Girişte telefonunuzdaki kod istenir'] : []),
                s?.emailVerified ? 'E-postanız doğrulandı' : 'E-postanız doğrulanmadı',
                'Yeni cihazdan girişte e-posta alırsınız',
                'Şifre değişince diğer cihazlardan çıkılır',
              ].map((t) => (
                <li key={t} className="flex gap-2.5">
                  <CheckIcon className="mt-0.5 size-4.5 shrink-0 text-success" strokeWidth={2.4} aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel pad>
            <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">Tanımadığınız bir giriş mi var?</h2>
            <p className="mt-1.5 text-[0.92rem] text-muted-foreground">O cihazdan çıkış yapın ve şifrenizi değiştirin.</p>
            <button type="button" className={cn(BTN_DARK, 'mt-4 h-10.5')} onClick={() => setDialog('password')}>
              Şifreyi değiştir
            </button>
          </Panel>
        </>
      }
    >
      {security.isPending ? (
        <Skeleton rows={3} />
      ) : security.isError ? (
        <LoadFailed
          message={security.error instanceof ApiRequestError ? security.error.message : 'Bilgileriniz yüklenemedi.'}
          onRetry={() => void security.refetch()}
        />
      ) : (
        <>
          <Panel title="Giriş">
            <ul>
              <Row
                label="E-posta"
                value={<b className="font-medium text-foreground">{s!.email}</b>}
                action={
                  s!.pendingEmail ? (
                    <CancelEmail />
                  ) : (
                    <button type="button" className={LINK} onClick={() => setDialog('email')}>
                      Değiştir
                    </button>
                  )
                }
              >
                {s!.pendingEmail && <PendingEmail email={s!.pendingEmail.email} />}
              </Row>
              <Row
                label="Şifre"
                value={s!.passwordChangedAt ? `${dateShort(s!.passwordChangedAt, true)} tarihinde değiştirildi` : '••••••••'}
                action={
                  <button type="button" className={LINK} onClick={() => setDialog('password')}>
                    Değiştir
                  </button>
                }
              />
            </ul>
          </Panel>
          {s!.twoFactor && <TwoFactorPanel info={s!.twoFactor} email={s!.email} />}
          <Sessions />
          <Events />
        </>
      )}
      <PasswordDialog open={dialog === 'password'} onClose={() => setDialog(null)} />
      <EmailDialog open={dialog === 'email'} onClose={() => setDialog(null)} />
      {s?.twoFactor && <ReauthHost />}
    </AccountPage>
  )
}

function PendingEmail({ email }: { email: string }) {
  const resend = useResendEmailChange()
  return (
    <p className="account-open mt-3 rounded-lg bg-info-soft px-3.5 py-2.5 text-[0.9rem] text-info-strong ring-1 ring-info/20">
      <b className="font-semibold break-words">{email}</b> adresine doğrulama bağlantısı gönderildi; açılınca e-postanız değişir.{' '}
      <button
        type="button"
        className="font-semibold underline underline-offset-2"
        disabled={resend.isPending}
        onClick={() =>
          resend.mutate(undefined, {
            onSuccess: () => toast.success('Bağlantı yeniden gönderildi'),
            onError: (e) => toast.error(e instanceof ApiRequestError ? e.message : 'Gönderilemedi'),
          })
        }
      >
        Yeniden gönder
      </button>
    </p>
  )
}

function CancelEmail() {
  const cancel = useCancelEmailChange()
  return (
    <button
      type="button"
      className={LINK}
      disabled={cancel.isPending}
      onClick={() => cancel.mutate(undefined, { onSuccess: () => toast.success('E-posta değişikliğinden vazgeçildi') })}
    >
      Vazgeç
    </button>
  )
}

function Sessions() {
  const sessions = useSessions()
  const closeOne = useCloseSession()
  const closeOthers = useCloseOtherSessions()
  const [leaving, setLeaving] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [all, setAll] = useState(false)
  const list = sessions.data ?? []
  // Uzun listede önce bu cihaz ve son etkin dört cihaz; kalanı istenince
  const shown = all ? list : list.slice(0, SESSIONS_SHOWN)
  const others = list.filter((x) => !x.current).length

  const close = (s: AccountSession) => {
    setLeaving(s.id)
    // Satır kayarak çıkar, sonra liste yenilenir
    setTimeout(
      () =>
        closeOne.mutate(s.id, {
          onSuccess: () => toast.success('O cihazdan çıkış yapıldı'),
          onError: (e) => toast.error(e instanceof ApiRequestError ? e.message : 'Çıkış yapılamadı'),
          onSettled: () => setLeaving(null),
        }),
      250,
    )
  }

  return (
    <Panel
      title="Açık oturumlar"
      tools={
        others > 0 && (
          <button type="button" className={LINK} onClick={() => setConfirm(true)}>
            Diğerlerinden çıkış yap
          </button>
        )
      }
    >
      {sessions.isPending ? (
        <div className="py-4">
          <Skeleton rows={2} height="h-12" />
        </div>
      ) : sessions.isError ? (
        <p className="py-5 text-sm text-destructive-strong">Oturumlar yüklenemedi.</p>
      ) : (
        <ul>
          {shown.map((s, i) => (
            <Row
              key={s.id}
              // "Diğer N cihazı göster" ile açılanlar yükselerek gelir
              className={cn(i >= SESSIONS_SHOWN && 'account-open', leaving === s.id && 'account-leaving')}
              label={
                <>
                  {s.device}
                  {s.current && <span className="ml-2 text-[0.84rem] font-semibold text-success-strong">Bu cihaz</span>}
                </>
              }
              value={`${s.current ? 'Şu an etkin' : `${ago(s.lastSeenAt)} etkin`} · ${dateShort(s.createdAt)} tarihinde giriş yapıldı`}
              action={
                !s.current && (
                  <button type="button" className={LINK} disabled={closeOne.isPending} onClick={() => close(s)}>
                    Çıkış yap<span className="sr-only">: {s.device}</span>
                  </button>
                )
              }
            />
          ))}
          {!all && list.length > SESSIONS_SHOWN && (
            <li className="flex justify-center py-4">
              <button type="button" className={BTN_LINE} onClick={() => setAll(true)}>
                Diğer {list.length - SESSIONS_SHOWN} cihazı göster
              </button>
            </li>
          )}
        </ul>
      )}
      <Dialog open={confirm} onOpenChange={(o) => !o && !closeOthers.isPending && setConfirm(false)}>
        <DialogContent showCloseButton={false} className="gap-4 sm:max-w-[28rem]">
          <DialogHeader>
            <DialogTitle>Diğer cihazlardan çıkış yapılsın mı?</DialogTitle>
            <DialogDescription>Bu cihaz dışındaki {others} oturum kapanır.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
            <Button variant="outline" className="h-11 rounded-full px-5" onClick={() => setConfirm(false)} disabled={closeOthers.isPending}>
              Vazgeç
            </Button>
            <button
              type="button"
              className={BTN_DARK}
              disabled={closeOthers.isPending}
              onClick={() =>
                closeOthers.mutate(undefined, {
                  onSuccess: () => {
                    toast.success('Diğer cihazlardan çıkış yapıldı')
                    setConfirm(false)
                  },
                })
              }
            >
              Çıkış yap
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  )
}

function Events() {
  const events = useAccountEvents()
  // İlk sayfadan sonra yüklenenler yükselerek gelir
  const items = events.data?.pages.flatMap((p, n) => p.items.map((e) => ({ ...e, later: n > 0 }))) ?? []
  return (
    <Panel title="Hesap hareketleri" tools={<span className="text-[0.9rem] text-muted-foreground">Son 90 gün</span>}>
      {events.isPending ? (
        <div className="py-4">
          <Skeleton rows={3} height="h-10" />
        </div>
      ) : events.isError ? (
        <p className="py-5 text-sm text-destructive-strong">Hareketler yüklenemedi.</p>
      ) : (
        <ul>
          {items.map((e) => (
            <Row
              key={e.id}
              className={cn(e.later && 'account-open')}
              label={ACCOUNT_EVENT_LABELS[e.type]}
              value={
                [
                  e.device,
                  MAILED.has(e.type) && 'size e-postayla bildirildi',
                  e.count && e.type !== 'SESSION_CLOSED' && `${e.count} oturum kapatıldı`,
                ]
                  .filter(Boolean)
                  .join(' · ') || '—'
              }
              action={
                <time dateTime={e.createdAt} className="shrink-0 text-[0.9rem] whitespace-nowrap text-muted-foreground">
                  {when(e.createdAt)}
                </time>
              }
            />
          ))}
          {events.hasNextPage && (
            <li className="flex justify-center py-4">
              <button type="button" className={BTN_LINE} disabled={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>
                {events.isFetchingNextPage ? 'Yükleniyor…' : 'Daha eski hareketler'}
              </button>
            </li>
          )}
        </ul>
      )}
    </Panel>
  )
}

/** Kişiye e-postayla da bildirilen hareketler */
const MAILED = new Set<AccountEventType>([
  'NEW_DEVICE_LOGIN',
  'ROLE_CHANGED',
  'PERMISSIONS_CHANGED',
  'TWO_FACTOR_ENABLED',
  'TWO_FACTOR_RESET',
  'BACKUP_CODE_USED',
  'BACKUP_CODES_RENEWED',
])
const PW_FIELDS = ['currentPassword', 'newPassword', 'newPasswordConfirm'] as const
const SESSIONS_SHOWN = 5

const RULES = [
  { label: 'En az 8 karakter', ok: (v: string) => v.length >= 8 },
  { label: 'Harf', ok: (v: string) => /\p{L}/u.test(v) },
  { label: 'Rakam', ok: (v: string) => /\d/.test(v) },
]

function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const save = useChangePassword()
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-[30rem]">
        {open && <PasswordForm save={save} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function PasswordForm({ save, onClose }: { save: ReturnType<typeof useChangePassword>; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', newPasswordConfirm: '' },
    mode: 'onTouched',
  })
  const { errors, isSubmitting } = form.formState
  const typed = useWatch({ control: form.control, name: 'newPassword' })
  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(async (values) => {
        setError(null)
        try {
          await save.mutateAsync(values)
          toast.success('Şifreniz değişti, diğer cihazlardan çıkış yapıldı')
          onClose()
        } catch (e) {
          setError(applyApiErrors(e, form.setError, PW_FIELDS))
        }
      })}
      className="grid gap-5"
    >
      <DialogHeader>
        <DialogTitle>Şifreyi değiştir</DialogTitle>
        <DialogDescription>Bu cihaz dışındaki oturumlarınız kapanır.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <FormField id="pw-current" label="Mevcut şifre" error={errors.currentPassword}>
            {(f) => (
              <PasswordInput {...f} autoComplete="current-password" className="h-11" autoFocus {...form.register('currentPassword')} />
            )}
          </FormField>
          <Link
            to="/sifremi-unuttum"
            className="justify-self-start text-[0.875rem] text-muted-foreground underline underline-offset-3 hover:text-foreground"
          >
            Şifremi unuttum
          </Link>
        </div>
        <div className="grid gap-2">
          <FormField id="pw-new" label="Yeni şifre" error={errors.newPassword}>
            {(f) => <PasswordInput {...f} autoComplete="new-password" className="h-11" {...form.register('newPassword')} />}
          </FormField>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[0.84rem]" aria-label="Şifre kuralları">
            {RULES.map((r) => {
              const ok = r.ok(typed)
              return (
                <li
                  key={r.label}
                  className={cn('flex items-center gap-1 transition-colors', ok ? 'text-success-strong' : 'text-muted-foreground')}
                >
                  <CheckIcon
                    className={cn('size-3.5 transition-opacity', ok ? 'opacity-100' : 'opacity-30')}
                    strokeWidth={2.6}
                    aria-hidden
                  />
                  {r.label}
                  <span className="sr-only">{ok ? ': tamam' : ': eksik'}</span>
                </li>
              )
            })}
          </ul>
        </div>
        <FormField id="pw-new2" label="Yeni şifre tekrar" error={errors.newPasswordConfirm}>
          {(f) => <PasswordInput {...f} autoComplete="new-password" className="h-11" {...form.register('newPasswordConfirm')} />}
        </FormField>
      </div>
      {error && <ErrorNote text={error} />}
      <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
        <Button type="button" variant="outline" className="h-11 rounded-full px-5" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <button type="submit" className={BTN_DARK} disabled={isSubmitting}>
          {isSubmitting ? 'Değiştiriliyor…' : 'Şifreyi değiştir'}
        </button>
      </DialogFooter>
    </form>
  )
}

const EMAIL_FIELDS = ['newEmail', 'password'] as const

function EmailDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const save = useChangeEmail()
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-[30rem]">
        {open && <EmailForm save={save} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function EmailForm({ save, onClose }: { save: ReturnType<typeof useChangeEmail>; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const form = useForm<ChangeEmailInput>({
    resolver: zodResolver(changeEmailSchema),
    defaultValues: { newEmail: '', password: '' },
    mode: 'onTouched',
  })
  const { errors, isSubmitting } = form.formState
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={form.handleSubmit(async (values) => {
        setError(null)
        try {
          await save.mutateAsync(values)
          toast.success('Doğrulama bağlantısı gönderildi')
          onClose()
        } catch (e) {
          setError(applyApiErrors(e, form.setError, EMAIL_FIELDS))
        }
      })}
    >
      <DialogHeader>
        <DialogTitle>E-postayı değiştir</DialogTitle>
        <DialogDescription>Yeni adrese gelen bağlantıyı açtığınızda e-postanız değişir.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <FormField id="em-new" label="Yeni e-posta" error={errors.newEmail}>
          {(f) => (
            <Input
              {...f}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              className="h-11"
              autoFocus
              {...form.register('newEmail')}
            />
          )}
        </FormField>
        <FormField id="em-pw" label="Şifreniz" error={errors.password}>
          {(f) => <PasswordInput {...f} autoComplete="current-password" className="h-11" {...form.register('password')} />}
        </FormField>
      </div>
      {error && <ErrorNote text={error} />}
      <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
        <Button type="button" variant="outline" className="h-11 rounded-full px-5" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <button type="submit" className={BTN_DARK} disabled={isSubmitting}>
          {isSubmitting ? 'Gönderiliyor…' : 'Bağlantı gönder'}
        </button>
      </DialogFooter>
    </form>
  )
}

export function ErrorNote({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="flex gap-2.5 rounded-md bg-destructive-soft px-3 py-2.5 text-sm text-destructive-strong ring-1 ring-destructive/20"
    >
      <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
      {text}
    </p>
  )
}
