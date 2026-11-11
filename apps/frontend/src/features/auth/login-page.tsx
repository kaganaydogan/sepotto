import { useState } from 'react'
import { useForm } from 'react-hook-form'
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
import { ME_QUERY_KEY } from './use-me'
import type { LoginRedirectState } from './redirect'

const FIELDS = ['email', 'password'] as const

/** Giriş Yap */
export function LoginPage() {
  const queryClient = useQueryClient()
  const cameFromProtectedPage = Boolean((useLocation().state as LoginRedirectState | null)?.from)
  const [notice, setNotice] = useState<Notice | null>(null)

  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null)
    try {
      const user = await api<SessionUser>('/auth/login', { method: 'POST', body: values })
      // Oturum bilgisi önbelleğe yazılır; GuestOnly bunu görüp kullanıcıyı rolüne göre yönlendirir.
      queryClient.setQueryData(ME_QUERY_KEY, user)
    } catch (error) {
      // Yanlış bilgi, çok fazla deneme: kırmızı uyarı. Onay bekleyen hesap bir hata değil: sarı bilgi.
      const message = applyApiErrors(error, form.setError, FIELDS)
      if (message) {
        const pending = error instanceof ApiRequestError && error.code === 'ACCOUNT_PENDING'
        setNotice({ tone: pending ? 'warning' : 'error', message })
      }
      form.resetField('password', { keepError: true })
      form.setFocus('password')
    }
  })

  const shownNotice: Notice | null =
    notice ?? (cameFromProtectedPage ? { tone: 'info', message: 'Bu sayfayı görmek için giriş yapın.' } : null)

  return (
    <AuthShell
      title="Giriş Yap"
      description="E-posta adresiniz ve şifrenizle giriş yapın."
      footer={
        <>
          Hesabınız yok mu?{' '}
          <Link to="/kayit" className="font-medium text-primary underline-offset-4 hover:underline">
            Kayıt Ol
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup className="gap-5">
          {shownNotice && <FormNotice notice={shownNotice} />}

          <FormField id="email" label="E-posta" error={errors.email}>
            {(field) => (
              <Input
                {...field}
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="ad.soyad@sepotto.test"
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
              <Link to="/sifremi-unuttum" className="font-medium text-primary underline-offset-4 hover:underline">
                Şifremi Unuttum
              </Link>
            </div>
          </div>

          <Button type="submit" size="lg" className="h-10 w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Giriş yapılıyor…' : 'Giriş Yap'}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}
