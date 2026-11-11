import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from 'react-router'
import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react'
import { registerSchema, type RegisterResponse } from '@sepotto/shared'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { PasswordInput } from '@/components/password-input'
import { Alert, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldContent, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

/** Sunucudan gelen alan hatalarının yazılabileceği form alanları. */
const FIELDS = Object.keys(registerSchema.shape) as (keyof typeof registerSchema.shape)[]

/** Kayıt Ol */
export function RegisterPage() {
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const form = useForm({
    // Backend'in kullandığı şemanın aynısı: kurallar iki tarafta birebir aynı
    resolver: zodResolver(registerSchema),
    defaultValues: { firstName: '', lastName: '', email: '', password: '', passwordConfirm: '', acceptTerms: false },
    mode: 'onTouched', // alandan çıkınca doğrula, sonra yazdıkça güncelle
  })
  const {
    register,
    control,
    formState: { errors, isSubmitting },
  } = form

  // İstek sürerken isSubmitting true kalır ve düğme kapanır: çift tıklama ikinci başvuru göndermez.
  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await api<RegisterResponse>('/auth/register', { method: 'POST', body: values })
      setRegisteredEmail(values.email)
      form.reset() // şifreler tarayıcı belleğinde kalmasın
    } catch (error) {
      setFormError(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  if (registeredEmail) return <RegisterSuccess email={registeredEmail} />

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Kayıt Ol</h1>
        </CardTitle>
        <CardDescription>Üyelere özel ilan platformuna katılmak için başvurun.</CardDescription>
      </CardHeader>

      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <FieldGroup className="gap-5">
            {formError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{formError}</AlertTitle>
              </Alert>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <FormField id="firstName" label="Ad" error={errors.firstName}>
                {(field) => <Input {...field} autoComplete="given-name" autoCapitalize="words" {...register('firstName')} />}
              </FormField>
              <FormField id="lastName" label="Soyad" error={errors.lastName}>
                {(field) => <Input {...field} autoComplete="family-name" autoCapitalize="words" {...register('lastName')} />}
              </FormField>
            </div>

            <FormField id="email" label="E-posta" error={errors.email} hint="Kullandığınız e-posta adresi">
              {(field) => (
                <Input
                  {...field}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  {...register('email')}
                />
              )}
            </FormField>

            <FormField id="password" label="Şifre" error={errors.password} hint="En az 8 karakter; harf ve rakam içermeli">
              {(field) => (
                <PasswordInput
                  {...field}
                  autoComplete="new-password"
                  {...register('password', {
                    // Şifre değişince, daha önce doldurulmuş tekrar alanının eşleşmesi yeniden kontrol edilsin
                    onChange: () => form.getFieldState('passwordConfirm').isTouched && form.trigger('passwordConfirm'),
                  })}
                />
              )}
            </FormField>

            <FormField id="passwordConfirm" label="Şifre tekrarı" error={errors.passwordConfirm}>
              {(field) => <PasswordInput {...field} autoComplete="new-password" {...register('passwordConfirm')} />}
            </FormField>

            <InstitutionNotice />

            <Controller
              name="acceptTerms"
              control={control}
              render={({ field, fieldState }) => (
                <Field orientation="horizontal" data-invalid={fieldState.invalid || undefined}>
                  <Checkbox
                    id="acceptTerms"
                    ref={field.ref}
                    name={field.name}
                    checked={field.value}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                    onBlur={field.onBlur}
                    aria-invalid={fieldState.invalid}
                    aria-describedby={fieldState.invalid ? 'acceptTerms-error' : undefined}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor="acceptTerms" className="font-normal">
                      <span>
                        <Link to="/kullanim-kosullari" target="_blank" className="underline underline-offset-4">
                          Kullanım koşullarını
                        </Link>{' '}
                        okudum ve kabul ediyorum.
                      </span>
                    </FieldLabel>
                    <FieldError id="acceptTerms-error" errors={[fieldState.error]} />
                  </FieldContent>
                </Field>
              )}
            />

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Gönderiliyor…' : 'Kayıt Ol'}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>

      <CardFooter className="justify-center text-sm text-muted-foreground">
        Zaten hesabınız var mı?&nbsp;
        <Link to="/giris" className="font-medium text-foreground underline underline-offset-4">
          Giriş Yap
        </Link>
      </CardFooter>
    </Card>
  )
}

/** Bilgilendirme metni (kısa). Ayrıntısı Aydınlatma Metni sayfasında. */
function InstitutionNotice() {
  return (
    <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">Bilgilendirme</p>
      <p>
        Bu platform yalnız üyelerin kişisel ilanları içindir. Başvurunuz yönetici tarafından incelenir;
        onaylanana kadar giriş yapamazsınız.
      </p>
      <p>
        Ad, soyad ve e-posta bilginiz hesabınızı doğrulamak ve platformu işletmek amacıyla işlenir. Ayrıntılar:{' '}
        <Link to="/aydinlatma-metni" target="_blank" className="underline underline-offset-4">
          Aydınlatma Metni
        </Link>
      </p>
    </div>
  )
}

function RegisterSuccess({ email }: { email: string }) {
  return (
    <Card className="mx-auto w-full max-w-md" role="status">
      <CardHeader>
        <CircleCheckIcon className="mb-2 size-8 text-green-600" aria-hidden />
        <CardTitle>
          <h1 className="text-xl font-semibold">Yönetici onayı bekleniyor</h1>
        </CardTitle>
        <CardDescription>
          <strong className="break-all text-foreground">{email}</strong> adresiyle başvurunuz alındı. Hesabınız
          onaylandığında bu e-posta ve şifrenizle giriş yapabilirsiniz.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <Button asChild className="w-full">
          <Link to="/giris">Giriş sayfasına git</Link>
        </Button>
      </CardFooter>
    </Card>
  )
}
