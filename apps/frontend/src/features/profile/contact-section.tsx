import { useEffect, useRef, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleCheckIcon, EyeIcon, EyeOffIcon, PencilIcon, XIcon } from 'lucide-react'
import { updateProfileSchema, type MyProfile, type UpdateProfileInput } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { applyApiErrors } from '@/lib/form-errors'
import { useUpdateProfile } from './queries'

const FIELDS = ['phone', 'showPhone'] as const

const toForm = (p: MyProfile): UpdateProfileInput => ({ phone: p.phone ?? '', showPhone: p.showPhone })

/**
 * İletişim bilgileri: profilde düzenlenebilen tek bölüm (telefon + satıcı özetinde gösterme izni, karar #56).
 * Görünümde değerler ve "Düzenle"; düzenlemede Kaydet / Vazgeç. Hatalı kayıtta girilen değerler formda kalır,
 * hata ilgili alanın altına yazılır. Başarıda kalıcı şerit (kullanıcı kapatana kadar) görünür.
 */
export function ContactSection({ profile }: { profile: MyProfile }) {
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)
  // Düzenleme kapanınca odak "Düzenle"ye döner (klavye kullanıcısı sayfanın başına atılmasın)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (!editing && returnFocus.current) {
      returnFocus.current = false
      editButton.current?.focus()
    }
  }, [editing])

  const close = () => {
    returnFocus.current = true
    setEditing(false)
  }

  return (
    <section aria-labelledby="contact-heading" className="space-y-4 rounded-xl bg-card p-4 ring-1 ring-border sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <h2 id="contact-heading" className="text-base font-semibold">
            İletişim bilgileri
          </h2>
          <p className="text-sm text-muted-foreground">İlanlarınıza ilgi duyan üyeler size bu bilgiyle ulaşabilir; giriş yapmayanlar göremez.</p>
        </div>
        {!editing && (
          <Button
            ref={editButton}
            variant="outline"
            onClick={() => {
              setSaved(false)
              setEditing(true)
            }}
          >
            <PencilIcon aria-hidden /> Düzenle
          </Button>
        )}
      </div>

      {saved && !editing && (
        <div role="status" className="flex gap-3 rounded-lg bg-success-soft px-3.5 py-3 text-sm text-success-strong ring-1 ring-success/20">
          <CircleCheckIcon className="mt-px size-5 shrink-0 text-success" aria-hidden />
          <p className="min-w-0 flex-1 font-medium">İletişim bilgileriniz kaydedildi.</p>
          <Button
            variant="ghost"
            size="icon"
            className="-my-1 -mr-1.5 size-7 shrink-0 text-success-strong hover:bg-success/10"
            onClick={() => setSaved(false)}
          >
            <XIcon aria-hidden />
            <span className="sr-only">Bilgiyi kapat</span>
          </Button>
        </div>
      )}

      {editing ? (
        <ContactForm
          profile={profile}
          onCancel={close}
          onSaved={() => {
            setSaved(true)
            close()
          }}
        />
      ) : (
        <ContactView profile={profile} />
      )}

      <SellerPreview profile={profile} />
    </section>
  )
}

function ContactView({ profile }: { profile: MyProfile }) {
  return (
    <dl className="space-y-3 text-sm">
      <div className="grid grid-cols-1 gap-0.5 min-[420px]:grid-cols-[9rem_minmax(0,1fr)]">
        <dt className="text-muted-foreground">Telefon</dt>
        <dd className="font-medium break-words">
          {profile.phone ?? <span className="font-normal text-muted-foreground">Girilmemiş</span>}
        </dd>
      </div>
      <div className="grid grid-cols-1 gap-0.5 min-[420px]:grid-cols-[9rem_minmax(0,1fr)]">
        <dt className="text-muted-foreground">İlanlarımda</dt>
        <dd className="font-medium">{profile.showPhone ? 'Telefonum gösteriliyor' : 'Telefonum gösterilmiyor'}</dd>
      </div>
    </dl>
  )
}

function ContactForm({ profile, onCancel, onSaved }: { profile: MyProfile; onCancel: () => void; onSaved: () => void }) {
  const update = useUpdateProfile()
  const [formError, setFormError] = useState<string | null>(null)
  const {
    register,
    control,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: toForm(profile),
    mode: 'onSubmit',
  })
  const phone = useWatch({ control, name: 'phone' })
  const hasPhone = (phone ?? '').trim() !== ''

  useEffect(() => setFocus('phone'), [setFocus])

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await update.mutateAsync(values)
      onSaved()
    } catch (e) {
      // Değerler formda kalır; alan hatası ilgili alanın altına, gerisi form üstüne
      setFormError(applyApiErrors(e, setError, FIELDS))
    }
  })

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} aria-label="İletişim bilgilerini düzenle" className="space-y-4">
      {formError && <FormNotice notice={{ tone: 'error', message: formError }} />}

      <FormField
        id="phone"
        label="Telefon"
        error={errors.phone}
        hint="Cep veya dahili numara, ör. 0500 000 45 67 ya da 4521. Boş bırakırsanız silinir."
      >
        {(field) => (
          <Input
            {...field}
            {...register('phone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={25}
            className="h-10 max-w-xs"
          />
        )}
      </FormField>

      <Controller
        name="showPhone"
        control={control}
        render={({ field }) => (
          <div className="space-y-1">
            <div className="flex items-start gap-2.5">
              <Checkbox
                id="showPhone"
                ref={field.ref}
                checked={hasPhone && field.value}
                onCheckedChange={(v) => field.onChange(v === true)}
                onBlur={field.onBlur}
                disabled={!hasPhone}
                aria-describedby="showPhone-hint"
                className="mt-0.5"
              />
              <label htmlFor="showPhone" className="cursor-pointer text-sm leading-snug font-medium peer-disabled:cursor-not-allowed peer-disabled:opacity-60">
                Telefonumu ilanlarımın satıcı özetinde göster
              </label>
            </div>
            <p id="showPhone-hint" className="pl-6.5 text-xs text-muted-foreground">
              {hasPhone
                ? 'Yalnız giriş yapmış üyeler görür. İşaretlemezseniz numaranız kaydedilir ama kimseye gösterilmez.'
                : 'Önce bir telefon numarası girin.'}
            </p>
            {errors.showPhone?.message && <p className="pl-6.5 text-sm text-destructive">{errors.showPhone.message}</p>}
          </div>
        )}
      />

      <div className="flex flex-wrap gap-2 border-t pt-4">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Kaydediliyor…' : 'Kaydet'}
        </Button>
        <Button type="button" variant="outline" disabled={isSubmitting} onClick={onCancel}>
          Vazgeç
        </Button>
      </div>
    </form>
  )
}

/** Giriş yapmış üyelerin İlan Detay'da gördüğü satıcı özeti (karar #12): kişisel profilden ayrı, ne paylaşıldığı açık. */
function SellerPreview({ profile }: { profile: MyProfile }) {
  const lastInitial = profile.lastName.trim().charAt(0).toLocaleUpperCase('tr')
  const shown = profile.showPhone && profile.phone
  return (
    <div className="rounded-lg bg-muted/50 p-3.5 text-sm">
      <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Satıcı özetinizde görünen</p>
      <p className="mt-1.5 font-medium break-words">
        {profile.firstName} {lastInitial && `${lastInitial}.`}
      </p>
      <p className="mt-1 flex items-center gap-1.5 text-muted-foreground">
        {shown ? (
          <>
            <EyeIcon className="size-4" aria-hidden />
            Telefon: {profile.phone}
          </>
        ) : (
          <>
            <EyeOffIcon className="size-4" aria-hidden /> Telefon gösterilmiyor
          </>
        )}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">E-posta adresiniz ve rolünüz gösterilmez.</p>
    </div>
  )
}
