import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation } from 'react-router'
import { MailCheckIcon } from 'lucide-react'
import { forgotPasswordSchema, RESET_LINK_TTL_MINUTES } from '@sepotto/shared'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { AuthShell } from './auth-shell'

const FIELDS = ['email'] as const

/** Giriş Yap ekranından gelirken yazılmış e-posta taşınır, kullanıcı yeniden yazmasın. */
export interface ForgotPasswordState {
  email?: string
}

const backToLogin = (
  <Link to="/giris" viewTransition className="font-medium text-primary underline-offset-4 hover:underline">
    Giriş Yap'a dön
  </Link>
)

/** Şifremi Unuttum: e-posta, bağlantı isteği, Giriş Yap'a dön. */
export function ForgotPasswordPage() {
  const initialEmail = (useLocation().state as ForgotPasswordState | null)?.email ?? ''
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: initialEmail },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      // Sunucu e-posta kayıtlı olsa da olmasa da aynı yanıtı verir; ekran da hep aynı mesajı gösterir
      await api('/auth/forgot-password', { method: 'POST', body: values })
      setSentTo(values.email)
    } catch (error) {
      setFormError(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  if (sentTo) return <LinkSent email={sentTo} onRetry={() => setSentTo(null)} />

  return (
    <AuthShell
      title="Şifremi Unuttum"
      description="E-posta adresinizi yazın; şifrenizi yenilemeniz için bir bağlantı gönderelim."
      footer={backToLogin}
    >
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup className="gap-5">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}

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

          <Button type="submit" size="lg" className="h-10 w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Gönderiliyor…' : 'Bağlantı Gönder'}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}

/**
 * İstek sonrası ekran. Metin bilerek "kayıtlıysa" der: e-posta sistemde olsa da olmasa da
 * AYNI ekran görünür (kayıtlı olsa da olmasa da), böylece kimin kayıtlı olduğu öğrenilemez.
 */
function LinkSent({ email, onRetry }: { email: string; onRetry: () => void }) {
  return (
    <div role="status" className="animate-in duration-500 fade-in zoom-in-95 motion-reduce:animate-none">
      <AuthShell
        icon={
          <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-accent text-primary">
            <MailCheckIcon className="size-6" aria-hidden />
          </span>
        }
        title="E-postanızı kontrol edin"
        description={
          <>
            <strong className="break-all text-foreground">{email}</strong> adresiyle kayıtlı bir hesap varsa şifre
            yenileme bağlantısı birkaç dakika içinde bu adrese ulaşacak.
          </>
        }
        footer={backToLogin}
      >
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Bağlantı {RESET_LINK_TTL_MINUTES} dakika geçerlidir ve yalnız bir kez kullanılabilir.</li>
          <li>E-posta gelmezse istenmeyen (spam) klasörüne bakın.</li>
          <li>Hâlâ gelmediyse adresi doğru yazdığınızdan emin olup yeniden deneyin.</li>
        </ul>
        <Button type="button" variant="outline" size="lg" className="mt-5 h-10 w-full" onClick={onRetry}>
          Başka bir e-posta dene
        </Button>
      </AuthShell>
    </div>
  )
}
