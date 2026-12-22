import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ClockIcon, LinkIcon, type LucideIcon } from 'lucide-react'
import { newPasswordFormSchema, type ResetTokenInfo } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { PasswordInput } from '@/components/password-input'
import { SubmitButton } from '@/components/submit-button'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { AuthShell } from './auth-shell'
import { PasswordRules } from './password-rules'
import { ME_QUERY_KEY } from './use-me'
import type { LoginRedirectState } from './redirect'

const FIELDS = ['password', 'passwordConfirm'] as const

/** Bağlantı neden kullanılamıyor? Sunucunun hata kodları (password-reset.service.ts). */
type LinkProblemCode = 'RESET_LINK_INVALID' | 'RESET_LINK_USED' | 'RESET_LINK_EXPIRED'

const PROBLEMS: Record<LinkProblemCode, { icon: LucideIcon; title: string }> = {
  RESET_LINK_EXPIRED: { icon: ClockIcon, title: 'Bağlantının süresi doldu' },
  RESET_LINK_USED: { icon: LinkIcon, title: 'Bu bağlantı kullanıldı' },
  RESET_LINK_INVALID: { icon: LinkIcon, title: 'Bağlantı geçersiz' },
}

interface LinkProblem {
  code: LinkProblemCode
  message: string
}

const INVALID_LINK: LinkProblem = {
  code: 'RESET_LINK_INVALID',
  message: 'Bağlantı eksik veya hatalı. E-postadaki bağlantıyı eksiksiz açtığınızdan emin olun ya da yeni bağlantı isteyin.',
}

/** API hatası bağlantıyla ilgiliyse (geçersiz, kullanılmış, süresi dolmuş) ekranda gösterilecek sorun; değilse null. */
function linkProblemFrom(error: unknown): LinkProblem | null {
  if (!(error instanceof ApiRequestError)) return null
  if (error.code in PROBLEMS) return { code: error.code as LinkProblemCode, message: error.message }
  // Token biçimi bozuksa sunucu doğrulama hatası döner (token alanı): bu da geçersiz bağlantıdır
  if (error.fieldErrors?.token) return INVALID_LINK
  return null
}

/**
 * Yeni Şifre. E-postadaki bağlantı: /yeni-sifre#<token>
 * Token `#` sonrasında durur; bu kısım tarayıcıdan sunucuya hiç gönderilmez, kayıtlara düşmez.
 */
export function ResetPasswordPage() {
  const token = useLocation().hash.slice(1)

  const link = useQuery({
    queryKey: ['reset-link', token],
    queryFn: () => api<ResetTokenInfo>('/auth/reset-password/check', { method: 'POST', body: { token } }),
    enabled: token !== '',
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  // Form gönderilirken bağlantı geçersiz çıkarsa (ör. başka sekmede kullanıldı) bu ekran gösterilir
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
    // Bağlantıyla ilgisi olmayan hata (sunucuya ulaşılamadı vb.): yeniden denenebilir
    return (
      <AuthShell title="Yeni Şifre">
        <FormNotice notice={{ tone: 'error', message: link.error.message }} />
        <Button type="button" size="lg" className="mt-5 h-10 w-full" onClick={() => void link.refetch()}>
          Tekrar dene
        </Button>
      </AuthShell>
    )
  }

  return <NewPasswordForm token={token} email={link.data.email} onLinkProblem={setSubmitProblem} />
}

function NewPasswordForm({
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
    resolver: zodResolver(newPasswordFormSchema),
    defaultValues: { password: '', passwordConfirm: '' },
    mode: 'onTouched',
  })
  const {
    register,
    control,
    formState: { errors, isSubmitting },
  } = form
  const password = useWatch({ control, name: 'password' })

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, ...values } })
    } catch (error) {
      const problem = linkProblemFrom(error)
      if (problem) return onLinkProblem(problem)
      setFormError(applyApiErrors(error, form.setError, FIELDS))
      return
    }
    form.reset() // şifreler tarayıcı belleğinde kalmasın
    // Sunucu bu tarayıcıdaki oturumu da kapattı: önbellekteki oturum bilgisi silinir
    queryClient.setQueryData(ME_QUERY_KEY, null)
    queryClient.removeQueries({ queryKey: ['reset-link'] })
    void navigate('/giris', { replace: true, state: { passwordChanged: true } satisfies LoginRedirectState })
  })

  return (
    <AuthShell
      title="Yeni Şifre"
      description={
        <>
          <strong className="break-all text-foreground">{email}</strong> hesabı için yeni şifrenizi belirleyin.
        </>
      }
      footer={
        <Link to="/giris" viewTransition className="font-medium text-primary underline-offset-4 hover:underline">
          Giriş Yap'a dön
        </Link>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        {/* Şifre yöneticisi yeni şifreyi doğru hesaba kaydetsin diye (görünmez) */}
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        <FieldGroup className="gap-5">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}

          <FormField id="password" label="Yeni şifre" error={errors.password}>
            {(field) => (
              <PasswordInput
                {...field}
                aria-describedby={[field['aria-describedby'], 'password-rules'].filter(Boolean).join(' ')}
                autoComplete="new-password"
                autoFocus
                className="h-10"
                {...register('password', {
                  // Şifre değişince, daha önce doldurulmuş tekrar alanının eşleşmesi yeniden kontrol edilsin
                  onChange: () => form.getFieldState('passwordConfirm').isTouched && form.trigger('passwordConfirm'),
                })}
              />
            )}
          </FormField>

          <PasswordRules id="password-rules" value={password} className="-mt-2" />

          <FormField id="passwordConfirm" label="Yeni şifre tekrarı" error={errors.passwordConfirm}>
            {(field) => (
              <PasswordInput {...field} autoComplete="new-password" className="h-10" {...register('passwordConfirm')} />
            )}
          </FormField>

          <SubmitButton busy={isSubmitting} busyLabel="Kaydediliyor…">
            Şifreyi Kaydet
          </SubmitButton>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}

/** Süresi dolmuş, kullanılmış veya geçersiz bağlantı: nedenini söyle, yeni bağlantı iste. */
function LinkProblemView({ problem }: { problem: LinkProblem }) {
  const { icon: Icon, title } = PROBLEMS[problem.code]
  return (
    <div role="alert" className="animate-in duration-300 fade-in motion-reduce:animate-none">
      <AuthShell
        icon={<Icon className="size-8 text-warning" strokeWidth={1.6} aria-hidden />}
        title={title}
        description={problem.message}
        footer={
          <Link to="/giris" viewTransition className="font-medium text-primary underline-offset-4 hover:underline">
            Giriş Yap'a dön
          </Link>
        }
      >
        <Button asChild size="lg" className="h-10 w-full">
          <Link to="/sifremi-unuttum" viewTransition>Yeni bağlantı iste</Link>
        </Button>
      </AuthShell>
    </div>
  )
}
