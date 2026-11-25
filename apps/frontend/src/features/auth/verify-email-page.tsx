import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleCheckIcon, ClockIcon, LinkIcon, type LucideIcon } from 'lucide-react'
import { homePathFor, verifyPasswordFormSchema, type SessionUser, type VerifyTokenInfo } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { AuthShell } from './auth-shell'
import { ME_QUERY_KEY } from './use-me'

const FIELDS = ['password'] as const

/** Bağlantı neden kullanılamıyor? Sunucunun hata kodları (email-verification.service.ts). */
type LinkProblemCode = 'VERIFY_LINK_INVALID' | 'VERIFY_LINK_USED' | 'VERIFY_LINK_EXPIRED'

const PROBLEMS: Record<LinkProblemCode, { icon: LucideIcon; title: string; done?: boolean }> = {
  VERIFY_LINK_EXPIRED: { icon: ClockIcon, title: 'Bağlantının süresi doldu' },
  VERIFY_LINK_USED: { icon: CircleCheckIcon, title: 'Hesap zaten doğrulanmış', done: true },
  VERIFY_LINK_INVALID: { icon: LinkIcon, title: 'Bağlantı geçersiz' },
}

interface LinkProblem {
  code: LinkProblemCode
  message: string
}

const INVALID_LINK: LinkProblem = {
  code: 'VERIFY_LINK_INVALID',
  message: 'Bağlantı eksik veya hatalı. E-postadaki bağlantıyı eksiksiz açtığınızdan emin olun ya da yeni bağlantı isteyin.',
}

function linkProblemFrom(error: unknown): LinkProblem | null {
  if (!(error instanceof ApiRequestError)) return null
  if (error.code in PROBLEMS) return { code: error.code as LinkProblemCode, message: error.message }
  if (error.fieldErrors?.token) return INVALID_LINK
  return null
}

/**
 * E-posta doğrulama (karar #62). E-postadaki bağlantı: /eposta-dogrula#<token> (`#` sonrası sunucuya gönderilmez).
 * Bağlantı tek başına yetmez: kayıttaki şifre de istenir, ikisi doğruysa hesap etkinleşir ve oturum açılır.
 */
export function VerifyEmailPage() {
  const token = useLocation().hash.slice(1)
  const link = useQuery({
    queryKey: ['verify-link', token],
    queryFn: () => api<VerifyTokenInfo>('/auth/verification/check', { method: 'POST', body: { token } }),
    enabled: token !== '',
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  const [submitProblem, setSubmitProblem] = useState<LinkProblem | null>(null)

  const problem = submitProblem ?? (token === '' ? INVALID_LINK : linkProblemFrom(link.error))
  if (problem) return <LinkProblemView problem={problem} />

  if (link.isPending) {
    return (
      <p role="status" className="py-10 text-center text-sm text-muted-foreground">
        Bağlantı kontrol ediliyor…
      </p>
    )
  }
  if (link.isError) {
    return (
      <AuthShell title="E-postanı doğrula">
        <FormNotice notice={{ tone: 'error', message: link.error.message }} />
        <Button type="button" size="lg" className="mt-5 h-10 w-full" onClick={() => void link.refetch()}>
          Tekrar dene
        </Button>
      </AuthShell>
    )
  }
  return <VerifyForm token={token} email={link.data.email} onLinkProblem={setSubmitProblem} />
}

function VerifyForm({
  token,
  email,
  onLinkProblem,
}: {
  token: string
  email: string
  onLinkProblem: (problem: LinkProblem) => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm({
    resolver: zodResolver(verifyPasswordFormSchema),
    defaultValues: { password: '' },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setFormError(null)
    try {
      const user = await api<SessionUser>('/auth/verification/confirm', { method: 'POST', body: { token, password } })
      queryClient.removeQueries({ queryKey: ['verify-link'] })
      queryClient.setQueryData(ME_QUERY_KEY, user)
      void navigate(homePathFor(user.role), { replace: true })
    } catch (error) {
      const problem = linkProblemFrom(error)
      if (problem) return onLinkProblem(problem)
      setFormError(applyApiErrors(error, form.setError, FIELDS))
      form.resetField('password', { keepError: true })
      form.setFocus('password')
    }
  })

  return (
    <AuthShell
      title="E-postanı doğrula"
      description={
        <>
          <strong className="break-all text-foreground">{email}</strong> hesabını açmak için kayıt olurken belirlediğin
          şifreyi gir.
        </>
      }
      footer={
        <Link to="/sifremi-unuttum" viewTransition state={{ email }} className="font-medium text-primary underline-offset-4 hover:underline">
          Şifremi unuttum
        </Link>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        {/* Şifre yöneticisi doğru hesabın şifresini getirsin diye (görünmez) */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <FieldGroup className="gap-5">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}
          <FormField id="password" label="Şifre" error={errors.password}>
            {(field) => (
              <PasswordInput {...field} autoComplete="current-password" autoFocus className="h-10" {...register('password')} />
            )}
          </FormField>
          <Button type="submit" size="lg" className="h-10 w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Doğrulanıyor…' : 'Doğrula ve giriş yap'}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}

/** Süresi dolmuş, kullanılmış veya geçersiz bağlantı. Yeni bağlantı Giriş Yap ekranından istenir (e-posta orada yazılır). */
function LinkProblemView({ problem }: { problem: LinkProblem }) {
  const { icon: Icon, title, done } = PROBLEMS[problem.code]
  return (
    <div role="alert" className="animate-in duration-300 fade-in motion-reduce:animate-none">
      <AuthShell
        icon={
          <span
            className={cn(
              'mb-3 flex size-12 items-center justify-center rounded-full',
              done ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning',
            )}
          >
            <Icon className="size-6" aria-hidden />
          </span>
        }
        title={title}
        description={problem.message}
      >
        <Button asChild size="lg" className="h-10 w-full">
          <Link to="/giris" viewTransition>
            Giriş Yap
          </Link>
        </Button>
      </AuthShell>
    </div>
  )
}
