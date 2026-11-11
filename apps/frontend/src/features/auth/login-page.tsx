import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { CircleAlertIcon, InfoIcon } from 'lucide-react'
import { loginSchema, type SessionUser } from '@sepotto/shared'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { PasswordInput } from '@/components/password-input'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ME_QUERY_KEY } from './use-me'
import type { LoginRedirectState } from './redirect'

const FIELDS = ['email', 'password'] as const

/** Giriş Yap */
export function LoginPage() {
  const queryClient = useQueryClient()
  const cameFromProtectedPage = Boolean((useLocation().state as LoginRedirectState | null)?.from)
  const [formError, setFormError] = useState<string | null>(null)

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
    setFormError(null)
    try {
      const user = await api<SessionUser>('/auth/login', { method: 'POST', body: values })
      // Oturum bilgisi önbelleğe yazılır; GuestOnly bunu görüp kullanıcıyı rolüne göre yönlendirir.
      queryClient.setQueryData(ME_QUERY_KEY, user)
    } catch (error) {
      // Yanlış bilgi, onay bekleyen hesap, çok fazla deneme: form üstünde genel uyarı
      setFormError(applyApiErrors(error, form.setError, FIELDS))
      form.resetField('password', { keepError: true })
      form.setFocus('password')
    }
  })

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Giriş Yap</h1>
        </CardTitle>
        <CardDescription>E-posta adresiniz ve şifrenizle giriş yapın.</CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup className="gap-5">
            {formError ? (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{formError}</AlertTitle>
              </Alert>
            ) : (
              cameFromProtectedPage && (
                <Alert>
                  <InfoIcon />
                  <AlertTitle>Bu sayfayı görmek için giriş yapın.</AlertTitle>
                </Alert>
              )
            )}

            <FormField id="email" label="E-posta" error={errors.email}>
              {(field) => (
                <Input
                  {...field}
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  {...register('email')}
                />
              )}
            </FormField>

            <div className="space-y-2">
              <FormField id="password" label="Şifre" error={errors.password}>
                {(field) => <PasswordInput {...field} autoComplete="current-password" {...register('password')} />}
              </FormField>
              <div className="text-right text-sm">
                <Link to="/sifremi-unuttum" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
                  Şifremi Unuttum
                </Link>
              </div>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Giriş yapılıyor…' : 'Giriş Yap'}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>

      <CardFooter className="justify-center text-sm text-muted-foreground">
        Hesabınız yok mu?&nbsp;
        <Link to="/kayit" className="font-medium text-foreground underline underline-offset-4">
          Kayıt Ol
        </Link>
      </CardFooter>
    </Card>
  )
}
