import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { loginSchema, type SessionUser } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { FormNotice, type Notice } from '@/components/form-notice'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { AuthShell } from './auth-shell'
import { ResendVerification } from './resend-verification'
import { DevAccounts } from './dev-accounts'
import { ME_QUERY_KEY } from './use-me'
import type { LoginRedirectState } from './redirect'
import type { ForgotPasswordState } from './forgot-password-page'

const FIELDS = ['email', 'password'] as const

/** Giriş Yap */
export function LoginPage() {
  const queryClient = useQueryClient()
  const redirectState = useLocation().state as LoginRedirectState | null
  const [notice, setNotice] = useState<Notice | null>(null)
  // Şifre doğru ama e-posta doğrulanmamış: bu adrese yeni bağlantı gönderilebilir (karar #62)
  const [unverified, setUnverified] = useState<string | null>(null)

  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
    mode: 'onTouched',
  })
  const {
    register,
    control,
    formState: { errors, isSubmitting },
  } = form
  // Şifremi Unuttum ekranına yazılmış e-posta taşınır, kullanıcı yeniden yazmasın
  const typedEmail = useWatch({ control, name: 'email' }).trim()

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null)
    setUnverified(null)
    try {
      const user = await api<SessionUser>('/auth/login', { method: 'POST', body: values })
      // Oturum bilgisi önbelleğe yazılır; GuestOnly bunu görüp kullanıcıyı rolüne göre yönlendirir.
      queryClient.setQueryData(ME_QUERY_KEY, user)
    } catch (error) {
      // Yanlış bilgi, çok fazla deneme: kırmızı uyarı. Doğrulanmamış hesap bir hata değil: sarı bilgi.
      const message = applyApiErrors(error, form.setError, FIELDS)
      if (message) {
        const pending = error instanceof ApiRequestError && error.code === 'ACCOUNT_PENDING'
        setNotice({ tone: pending ? 'warning' : 'error', message })
        if (pending) setUnverified(values.email)
      }
      form.resetField('password', { keepError: true })
      form.setFocus('password')
    }
  })

  const shownNotice: Notice | null =
    notice ??
    (redirectState?.passwordChanged
      ? { tone: 'success', message: 'Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.' }
      : redirectState?.from
        ? { tone: 'info', message: 'Bu sayfayı görmek için giriş yapın.' }
        : null)

  return (
    <AuthShell
      title="Giriş Yap"
      description="E-posta adresiniz ve şifrenizle giriş yapın."
      footer={
        <>
          Hesabınız yok mu?{' '}
          <Link to="/kayit" viewTransition className="font-medium text-primary underline-offset-4 hover:underline">
            Kayıt Ol
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup className="gap-5">
          {shownNotice && <FormNotice notice={shownNotice} />}
          {unverified && <ResendVerification key={unverified} email={unverified} />}

          <FormField id="email" label="E-posta" error={errors.email}>
            {(field) => (
              <Input
                {...field}
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="ornek@eposta.com"
                className="h-10"
                {...register('email')}
              />
            )}
          </FormField>

          <div className="space-y-2">
            <FormField id="password" label="Şifre" error={errors.password}>
              {(field) => (
                <PasswordInput {...field} autoComplete="current-password" className="h-10" {...register('password')} />
              )}
            </FormField>
            <div className="text-right text-sm">
              <Link
                to="/sifremi-unuttum"
                viewTransition
                state={typedEmail ? ({ email: typedEmail } satisfies ForgotPasswordState) : undefined}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                Şifremi Unuttum
              </Link>
            </div>
          </div>

          {/* GEÇİCİ: yalnız `pnpm dev`de görünür, yayından önce silinecek (dev-accounts.tsx) */}
          {import.meta.env.DEV && (
            <DevAccounts
              disabled={isSubmitting}
              onSelect={(values) => {
                form.setValue('email', values.email)
                form.setValue('password', values.password)
                form.clearErrors()
                void onSubmit()
              }}
            />
          )}

          <Button type="submit" size="lg" className="h-10 w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Giriş yapılıyor…' : 'Giriş Yap'}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}
