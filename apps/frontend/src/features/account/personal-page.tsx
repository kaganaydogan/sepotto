import { useState } from 'react'
import { Link } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import {
  changeNameSchema,
  isStaff,
  ROLE_LABELS,
  updateProfileSchema,
  type ChangeNameInput,
  type MyProfile,
  type UpdateProfileInput,
} from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { BTN_DARK } from '@/components/list-page-styles'
import { Input } from '@/components/ui/input'
import { useMyProfile, useUpdateProfile } from '@/features/profile/queries'
import { formatRating } from '@/features/reviews/rating-format'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { AccountPage, LINK, LoadFailed, Panel, Row, Skeleton } from './account-shell'
import { useAccountOverview, useChangeName } from './queries'
import { dateShort, phoneText } from './format'

type Editing = 'name' | 'phone' | null

/**
 * Karar #91 · Kişisel bilgiler: ad soyad (üye kendisi değiştirir, #56'nın değişikliği), telefon ve ilanlarda görünürlüğü, e-posta (Giriş ve
 * güvenlik'te değişir), üyelik. Sağda ilan sayfasındaki satıcı kartının bugünkü görünümü. Düzenleme satırın içinde açılır, aynı anda tek satır.
 */
export function PersonalPage() {
  const profile = useMyProfile()
  const overview = useAccountOverview()
  const [editing, setEditing] = useState<Editing>(null)
  const p = profile.data

  return (
    <AccountPage
      title="Kişisel bilgiler"
      aside={p && <SellerCard p={p} rating={overview.data?.sellerRating ?? null} handle={overview.data?.sellerHandle ?? null} />}
    >
      {profile.isPending ? (
        <Skeleton rows={1} height="h-80" />
      ) : profile.isError ? (
        <LoadFailed
          message={profile.error instanceof ApiRequestError ? profile.error.message : 'Bilgileriniz yüklenemedi.'}
          onRetry={() => void profile.refetch()}
        />
      ) : (
        <Panel>
          <ul>
            <Row
              label="Ad soyad"
              value={
                editing === 'name' ? undefined : (
                  <b className="font-medium text-foreground">
                    {p!.firstName} {p!.lastName}
                  </b>
                )
              }
              action={
                <EditLink
                  what="Ad soyad"
                  open={editing === 'name'}
                  other={editing !== null && editing !== 'name'}
                  onClick={() => setEditing(editing === 'name' ? null : 'name')}
                />
              }
            >
              {editing === 'name' && <NameForm p={p!} onDone={() => setEditing(null)} />}
            </Row>
            <Row
              label="Telefon"
              value={
                editing === 'phone' ? undefined : p!.phone ? (
                  <>
                    <b className="font-medium text-foreground tabular-nums">{phoneText(p!.phone)}</b> ·{' '}
                    {p!.showPhone ? 'ilanlarınızda görünüyor' : 'ilanlarınızda görünmüyor'}
                  </>
                ) : (
                  'Eklenmemiş'
                )
              }
              action={
                <EditLink
                  what="Telefon"
                  open={editing === 'phone'}
                  other={editing !== null && editing !== 'phone'}
                  label={p!.phone ? 'Düzenle' : 'Ekle'}
                  onClick={() => setEditing(editing === 'phone' ? null : 'phone')}
                />
              }
            >
              {editing === 'phone' && <PhoneForm p={p!} onDone={() => setEditing(null)} />}
            </Row>
            <Row
              label="E-posta"
              value={<b className="font-medium text-foreground">{p!.email}</b>}
              action={
                <Link to="/hesabim/guvenlik" className={LINK}>
                  Değiştir
                </Link>
              }
            />
            <Row
              label="Üyelik"
              value={
                <>
                  <b className="font-medium text-foreground">{dateShort(p!.memberSince, true)}</b> · e-posta doğrulandı
                </>
              }
            />
            {isStaff(p!.role) && (
              <Row
                label="Rol"
                value={
                  <>
                    <b className="font-medium text-foreground">{ROLE_LABELS[p!.role]}</b> · yönetim değiştirir
                  </>
                }
              />
            )}
          </ul>
        </Panel>
      )}
    </AccountPage>
  )
}

function EditLink({
  open,
  other,
  label = 'Düzenle',
  what,
  onClick,
}: {
  open: boolean
  other: boolean
  label?: string
  what: string
  onClick: () => void
}) {
  return (
    <button type="button" className={LINK} disabled={other} aria-expanded={open} onClick={onClick}>
      {open ? 'Vazgeç' : label}
      <span className="sr-only">: {what}</span>
    </button>
  )
}

const NAME_FIELDS = ['firstName', 'lastName'] as const

function NameForm({ p, onDone }: { p: MyProfile; onDone: () => void }) {
  const save = useChangeName()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<ChangeNameInput>({
    resolver: zodResolver(changeNameSchema),
    defaultValues: { firstName: p.firstName, lastName: p.lastName },
  })
  const { errors, isSubmitting } = form.formState
  const short = `${form.watch('firstName').trim() || p.firstName} ${(form.watch('lastName').trim() || p.lastName)[0]?.toLocaleUpperCase('tr') ?? ''}.`
  return (
    <form
      noValidate
      className="account-open mt-4 grid gap-4"
      onSubmit={form.handleSubmit(async (values) => {
        setError(null)
        try {
          await save.mutateAsync(values)
          toast.success('Adınız kaydedildi')
          onDone()
        } catch (e) {
          setError(applyApiErrors(e, form.setError, NAME_FIELDS))
        }
      })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="acc-first" label="Ad" error={errors.firstName}>
          {(f) => <Input {...f} autoComplete="given-name" className="h-11" autoFocus {...form.register('firstName')} />}
        </FormField>
        <FormField id="acc-last" label="Soyad" error={errors.lastName}>
          {(f) => <Input {...f} autoComplete="family-name" className="h-11" {...form.register('lastName')} />}
        </FormField>
      </div>
      <p className="text-[0.88rem] text-muted-foreground">Satıcı sayfanızda ve değerlendirmelerinizde “{short}” görünür.</p>
      {error && (
        <p role="alert" className="text-sm text-destructive-strong">
          {error}
        </p>
      )}
      <div>
        <button type="submit" className={cn(BTN_DARK, 'h-10.5')} disabled={isSubmitting}>
          {isSubmitting ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
      </div>
    </form>
  )
}

const PHONE_FIELDS = ['phone', 'showPhone'] as const

function PhoneForm({ p, onDone }: { p: MyProfile; onDone: () => void }) {
  const save = useUpdateProfile()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { phone: p.phone ? phoneText(p.phone) : '', showPhone: p.showPhone },
  })
  const { errors, isSubmitting } = form.formState
  return (
    <form
      noValidate
      className="account-open mt-4 grid gap-4"
      onSubmit={form.handleSubmit(async (values) => {
        setError(null)
        try {
          await save.mutateAsync(values)
          toast.success(values.phone ? 'Telefonunuz kaydedildi' : 'Telefonunuz silindi')
          onDone()
        } catch (e) {
          setError(applyApiErrors(e, form.setError, PHONE_FIELDS))
        }
      })}
    >
      <div className="max-w-xs">
        <FormField id="acc-phone" label="Cep telefonu" error={errors.phone}>
          {(f) => (
            <Input
              {...f}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="05XX XXX XX XX"
              className="h-11 tabular-nums"
              autoFocus
              {...form.register('phone')}
            />
          )}
        </FormField>
      </div>
      <label className="flex items-start gap-3 text-[0.95rem] text-foreground/85">
        <input type="checkbox" className="mt-1 size-4.5 accent-[var(--brand-deep)]" {...form.register('showPhone')} />
        İlanlarımda görünsün (yalnız giriş yapmış üyelere)
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive-strong">
          {error}
        </p>
      )}
      <div>
        <button type="submit" className={cn(BTN_DARK, 'h-10.5')} disabled={isSubmitting}>
          {isSubmitting ? 'Kaydediliyor…' : 'Kaydet'}
        </button>
      </div>
    </form>
  )
}

function SellerCard({ p, rating, handle }: { p: MyProfile; rating: { average: number; count: number } | null; handle: string | null }) {
  const initials = `${p.firstName[0] ?? ''}${p.lastName[0] ?? ''}`.toLocaleUpperCase('tr')
  return (
    <Panel pad>
      <h2 className="text-[1.02rem] font-semibold tracking-[-0.01em]">İlan sayfalarınızda böyle görünüyorsunuz</h2>
      <div className="mt-4 flex items-center gap-3.5 border-t pt-4">
        <span aria-hidden className="grid size-13 shrink-0 place-items-center rounded-md bg-muted font-bold text-primary">
          {initials}
        </span>
        <div className="min-w-0">
          <p className="font-semibold break-words">
            {p.firstName} {p.lastName[0]?.toLocaleUpperCase('tr')}.
          </p>
          <p className="mt-0.5 text-[0.875rem] text-muted-foreground">
            {rating ? (
              <>
                <b className="font-semibold text-foreground tabular-nums">{formatRating(rating.average)}</b> ★ · {rating.count}{' '}
                değerlendirme
              </>
            ) : (
              `${dateShort(p.memberSince, true).split(' ').slice(1).join(' ')} tarihinden beri üye`
            )}
          </p>
        </div>
      </div>
      <p className="mt-4 text-[0.9rem] text-muted-foreground">
        E-postanız hiçbir üyeye gösterilmez.{' '}
        {p.phone && p.showPhone ? 'Telefonunuz giriş yapmış üyelere görünür.' : 'Telefonunuz gösterilmiyor.'}
      </p>
      {handle && (
        <Link to={`/satici/${handle}`} className={cn(LINK, 'mt-4 inline-block text-[0.9rem]')}>
          Satıcı sayfamı aç
        </Link>
      )}
    </Panel>
  )
}
