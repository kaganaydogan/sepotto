import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from 'react-router'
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
import { ResendVerification } from './resend-verification'
import { DevAccounts } from './dev-accounts'
import { FrozenAccount, type FrozenState } from './frozen-account'
import { ME_QUERY_KEY } from './use-me'
import type { ForgotPasswordState } from './forgot-password-page'

const FIELDS = ['email', 'password'] as const

/**
 * Giriş formu. Giriş Yap sayfası ve sepetin misafir ekranı (karar #83) aynı formu kullanır. Başarıda oturum bilgisi
 * önbelleğe yazılır: Giriş Yap sayfasında GuestOnly kullanıcıyı yönlendirir; sepette sayfa yerinde kalır, sepet yüklenir.
 * `idPrefix`: aynı sayfada başka form varsa alan kimlikleri çakışmasın.
 */
export function LoginForm({
  initialNotice = null,
  idPrefix = '',
  submitClassName,
}: {
  initialNotice?: Notice | null
  idPrefix?: string
  submitClassName?: string
}) {
  const queryClient = useQueryClient()
  const [notice, setNotice] = useState<Notice | null>(null)
  // Şifre doğru ama e-posta doğrulanmamış: bu adrese yeni bağlantı gönderilebilir (karar #62)
  const [unverified, setUnverified] = useState<string | null>(null)
  // Karar #91 · şifre doğru ama hesap dondurulmuş: "Hesabımı aç" ekranı. Bilgiler yalnız bu bileşenin belleğinde durur.
  const [frozen, setFrozen] = useState<FrozenState | null>(null)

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
      queryClient.setQueryData(ME_QUERY_KEY, user)
    } catch (error) {
      if (error instanceof ApiRequestError && (error.code === 'ACCOUNT_FROZEN' || error.code === 'ACCOUNT_DELETION_PENDING')) {
        setFrozen({
          email: values.email,
          password: values.password,
          deletion: error.code === 'ACCOUNT_DELETION_PENDING',
          message: error.message,
        })
        return
      }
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

  const shownNotice = notice ?? initialNotice
  if (frozen) {
    return (
      <FrozenAccount
        state={frozen}
        onBack={() => {
          setFrozen(null)
          form.resetField('password')
        }}
      />
    )
  }
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup className="gap-5">
        {shownNotice && <FormNotice notice={shownNotice} />}
        {unverified && <ResendVerification key={unverified} email={unverified} />}

        <FormField id={`${idPrefix}email`} label="E-posta" error={errors.email}>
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
          <FormField id={`${idPrefix}password`} label="Şifre" error={errors.password}>
            {(field) => <PasswordInput {...field} autoComplete="current-password" className="h-10" {...register('password')} />}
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

        <Button type="submit" size="lg" className={submitClassName ?? 'h-10 w-full'} disabled={isSubmitting}>
          {isSubmitting ? 'Giriş yapılıyor…' : 'Giriş Yap'}
        </Button>
      </FieldGroup>
    </form>
  )
}
