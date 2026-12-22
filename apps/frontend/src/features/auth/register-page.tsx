import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useLocation } from 'react-router'
import { MailCheckIcon } from 'lucide-react'
import { LEGAL_VERSION, registerSchema, VERIFY_LINK_TTL_HOURS, type RegisterRequest, type RegisterResponse } from '@sepotto/shared'
import { api, ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { PasswordInput } from '@/components/password-input'
import { SubmitButton } from '@/components/submit-button'
import { FieldGroup } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { AuthShell } from './auth-shell'
import { EmailSuggestion } from './email-suggestion'
import { PasswordRules } from './password-rules'
import type { LoginRedirectState } from './redirect'
import { ResendVerification } from './resend-verification'
import { TermsConsent } from './terms-consent'

/** Sunucudan gelen alan hatalarının yazılabileceği form alanları. */
const FIELDS = Object.keys(registerSchema.shape) as (keyof typeof registerSchema.shape)[]

/** Kayıt Ol */
export function RegisterPage() {
  const redirectState = useLocation().state as LoginRedirectState | null
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm({
    // Backend'in kullandığı şemanın aynısı: kurallar iki tarafta birebir aynı
    resolver: zodResolver(registerSchema),
    defaultValues: { firstName: '', lastName: '', email: redirectState?.email ?? '', password: '', passwordConfirm: '', acceptTerms: false },
    mode: 'onTouched', // alandan çıkınca doğrula, sonra yazdıkça güncelle
  })
  const {
    register,
    control,
    formState: { errors, isSubmitting, touchedFields },
  } = form
  const [email, password] = useWatch({ control, name: ['email', 'password'] })

  // İstek sürerken isSubmitting true kalır ve düğme kapanır: çift tıklama ikinci kayıt göndermez.
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      // Bu sayfanın gösterdiği yasal metin sürümü de gider: metin bu arada güncellendiyse sunucu kabulü reddeder (karar #77)
      const body: RegisterRequest = { ...values, termsVersion: LEGAL_VERSION }
      await api<RegisterResponse>('/auth/register', { method: 'POST', body })
      setRegisteredEmail(values.email)
      form.reset() // şifreler tarayıcı belleğinde kalmasın
    } catch (error) {
      // Eski metne verilen onay geçersiz: kutu boşalır, hata altında yazar (sayfayı yenileyip güncel metni onaylar)
      if (error instanceof ApiRequestError && error.code === 'TERMS_OUTDATED') form.setValue('acceptTerms', false)
      setFormError(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  if (registeredEmail) return <RegisterSuccess email={registeredEmail} from={redirectState?.from} />

  return (
    <AuthShell
      title="Kayıt Ol"
      footer={
        <>
          Zaten hesabınız var mı?{' '}
          <Link
            to="/giris"
            viewTransition
            state={{ from: redirectState?.from, email: email.trim() } satisfies LoginRedirectState}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Giriş Yap
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <FieldGroup className="gap-4">
          {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}

          <div className="grid grid-cols-2 items-start gap-3.5 max-[19rem]:grid-cols-1">
            <FormField id="firstName" label="Ad" error={errors.firstName}>
              {(field) => (
                <Input {...field} autoComplete="given-name" autoCapitalize="words" className="h-10" {...register('firstName')} />
              )}
            </FormField>
            <FormField id="lastName" label="Soyad" error={errors.lastName}>
              {(field) => (
                <Input {...field} autoComplete="family-name" autoCapitalize="words" className="h-10" {...register('lastName')} />
              )}
            </FormField>
          </div>

          <FormField id="email" label="E-posta" error={errors.email}>
            {(field) => (
              <Input
                {...field}
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="ornek@eposta.com"
                className="h-10"
                {...register('email')}
              />
            )}
          </FormField>

          {/* Alandan çıkınca görünür, yazarken araya girmez */}
          {touchedFields.email && !errors.email && (
            <EmailSuggestion
              value={email}
              onAccept={(value) => {
                form.setValue('email', value, { shouldValidate: true })
                form.setFocus('password')
              }}
            />
          )}

          <div className="grid grid-cols-2 items-start gap-3.5 max-[19rem]:grid-cols-1">
            <FormField id="password" label="Şifre" error={errors.password}>
              {(field) => (
                <PasswordInput
                  {...field}
                  aria-describedby={[field['aria-describedby'], 'password-rules'].filter(Boolean).join(' ')}
                  autoComplete="new-password"
                  className="h-10"
                  {...register('password', {
                    // Şifre değişince, daha önce doldurulmuş tekrar alanının eşleşmesi yeniden kontrol edilsin
                    onChange: () => form.getFieldState('passwordConfirm').isTouched && form.trigger('passwordConfirm'),
                  })}
                />
              )}
            </FormField>
            <FormField id="passwordConfirm" label="Şifre tekrarı" error={errors.passwordConfirm}>
              {(field) => (
                <PasswordInput {...field} autoComplete="new-password" className="h-10" {...register('passwordConfirm')} />
              )}
            </FormField>
            <PasswordRules id="password-rules" value={password} className="col-span-full" />
          </div>

          {/* Aydınlatma metni + kullanım koşulları: pencerede okunur, "Okudum, kabul ediyorum" */}
          <Controller
            name="acceptTerms"
            control={control}
            render={({ field, fieldState }) => (
              <TermsConsent
                checked={field.value}
                onCheckedChange={field.onChange}
                onBlur={field.onBlur}
                inputRef={field.ref}
                error={fieldState.error}
              />
            )}
          />

          <SubmitButton busy={isSubmitting} busyLabel="Gönderiliyor…">
            Kayıt Ol
          </SubmitButton>
        </FieldGroup>
      </form>
    </AuthShell>
  )
}

/** Kayıt sonrası: e-postadaki bağlantı beklenir (karar #62). Hesap açılmadan giriş yapılamaz. */
function RegisterSuccess({ email, from }: { email: string; from?: string }) {
  return (
    // Başarı ekranı yumuşakça belirir ("animasyonları azalt" ayarında efekt yok)
    <div role="status" className="animate-in duration-500 fade-in zoom-in-95 motion-reduce:animate-none">
      <AuthShell
        icon={<MailCheckIcon className="size-8 text-primary" strokeWidth={1.6} aria-hidden />}
        title="E-postanızı kontrol edin"
        description={
          <>
            <strong className="break-all text-foreground">{email}</strong> adresine doğrulama bağlantısı gönderdik.
            Bağlantıyı açıp şifrenizi girince hesabınız hazır.
          </>
        }
        footer={
          <Link
            to="/giris"
            viewTransition
            state={{ from, email } satisfies LoginRedirectState}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            Giriş sayfasına git
          </Link>
        }
      >
        <ul className="mb-5 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Bağlantı {VERIFY_LINK_TTL_HOURS} saat geçerlidir ve yalnız bir kez kullanılabilir.</li>
          <li>E-posta gelmezse istenmeyen (spam) klasörüne bakın.</li>
        </ul>
        <ResendVerification email={email} justSent />
      </AuthShell>
    </div>
  )
}
