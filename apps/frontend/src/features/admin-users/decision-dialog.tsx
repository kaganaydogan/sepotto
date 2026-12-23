import { useState } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import {
  REASON_MAX,
  USER_ACTION_LABELS,
  USER_TRANSITIONS,
  reasonOptionalFormSchema,
  reasonRequiredSchema,
  type AdminUserDetail,
  type UserAction,
} from '@sepotto/shared'
import { useCan } from '@/features/admin/can'
import { ApiRequestError } from '@/lib/api'
import { ReauthCancelled } from '@/features/admin/reauth'
import { applyApiErrors } from '@/lib/form-errors'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { UserAvatar } from '@/components/user-avatar'
import { useRefreshAdminUsers, useUserDecision } from './queries'

interface Copy {
  title: string
  /** Pencerede işlemin sonucunu anlatan metin */
  effect: string
  reasonLabel?: string
  reasonPlaceholder?: string
  /** Sık kullanılan gerekçeler: tıklayınca kutuya yazılır, istenirse düzenlenir (moderatör panelindeki gibi, karar #75) */
  quickReasons?: string[]
  submitting: string
  success: string
  destructive?: boolean
}

const COPY: Record<UserAction, Copy> = {
  APPROVE: {
    title: 'Kaydı onayla',
    effect: 'E-posta doğrulanmadan hesap elle etkinleşir. Yalnız kişinin bu e-postanın sahibi olduğundan eminseniz kullanın.',
    submitting: 'Onaylanıyor…',
    success: 'Kayıt onaylandı. Kullanıcı artık giriş yapabilir.',
  },
  REJECT: {
    title: 'Kaydı reddet',
    effect: 'Ret kesindir: bu e-posta adresiyle yeniden kayıt olunamaz.',
    reasonLabel: 'Ret gerekçesi',
    reasonPlaceholder: 'Ör. Sahte kayıt olduğu anlaşıldı.',
    quickReasons: ['Sahte kayıt olduğu anlaşıldı.', 'E-posta adresi geçersiz ya da başkasına ait.'],
    submitting: 'Reddediliyor…',
    success: 'Kayıt reddedildi.',
    destructive: true,
  },
  SUSPEND: {
    title: 'Hesabı askıya al',
    effect: 'Kullanıcının açık oturumları hemen kapanır; hesap yeniden etkinleştirilene kadar giriş yapamaz.',
    reasonLabel: 'Askı gerekçesi',
    reasonPlaceholder: 'Ör. Kurallara aykırı ilan paylaşımı.',
    quickReasons: ['Kurallara aykırı ilan paylaşımı.', 'İlanda telefon veya e-posta paylaşımı.', 'Sahte veya yanıltıcı ilan.'],
    submitting: 'Askıya alınıyor…',
    success: 'Hesap askıya alındı, açık oturumları kapatıldı.',
    destructive: true,
  },
  ACTIVATE: {
    title: 'Hesabı etkinleştir',
    effect: 'Hesap yeniden aktif olacak ve kullanıcı giriş yapabilecek.',
    reasonLabel: 'Not',
    reasonPlaceholder: 'Ör. İnceleme tamamlandı.',
    submitting: 'Etkinleştiriliyor…',
    success: 'Hesap etkinleştirildi.',
  },
}

const FIELDS = ['reason'] as const
type ReasonForm = { reason: string }

/**
 * Onay / ret / askı / etkinleştirme penceresi. Ret ve askıda gerekçe zorunlu (karar #22).
 * Asıl kurallar backend'de; bu pencere yalnız kullanıcıya erken ve anlaşılır geri bildirim verir.
 */
export function DecisionDialog({
  user,
  action,
  onClose,
}: {
  user: AdminUserDetail
  action: UserAction | null
  onClose: () => void
}) {
  // Gönder'e basıldığı andan sonuç gelene kadar pencere kapanmaz (Esc, X, dışarı tıklama).
  // Kilit tıklamayla birlikte konur: doğrulama ile isteğin başlaması arasındaki kısa anda da geçerli.
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="gap-5 sm:max-w-md">
        {/* Her açılışta form sıfırdan kurulsun (önceki gerekçe/hata kalmasın) */}
        {action && (
          <DecisionForm key={action} user={user} action={action} onBusyChange={setBusy} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DecisionForm({
  user,
  action,
  onBusyChange,
  onClose,
}: {
  user: AdminUserDetail
  action: UserAction
  onBusyChange: (busy: boolean) => void
  onClose: () => void
}) {
  const copy = COPY[action]
  const reasonRule = USER_TRANSITIONS[action].reason
  const decision = useUserDecision(user.id)
  const refresh = useRefreshAdminUsers()
  const [notice, setNotice] = useState<string | null>(null)
  // Karar #92: askıda kargoya verilmemiş satışlar varsa alıcılar beklemesin diye iptal önerilir (varsayılan açık)
  const may = useCan()
  const openSales = action === 'SUSPEND' && may('order.cancel') ? (user.seller?.openToShip ?? 0) : 0
  const [cancelOpenSales, setCancelOpenSales] = useState(true)

  const schema = reasonRule === 'required' ? reasonRequiredSchema : reasonOptionalFormSchema
  const form = useForm<ReasonForm>({
    resolver: zodResolver(schema) as unknown as Resolver<ReasonForm>,
    defaultValues: { reason: '' },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const reasonLength = useWatch({ control: form.control, name: 'reason' }).length

  const submit = form.handleSubmit(async ({ reason }) => {
    setNotice(null)
    try {
      const updated = await decision.mutateAsync({
        action,
        reason: reasonRule === 'none' ? undefined : reason,
        cancelOpenSales: openSales > 0 && cancelOpenSales,
      })
      toast.success(updated.status === 'FROZEN' ? 'Askı kaldırıldı. Hesap, üyenin dondurduğu hâliyle duruyor.' : copy.success)
      onClose()
    } catch (error) {
      if (error instanceof ReauthCancelled) return
      // Başka bir yönetici bu arada işlem yaptıysa: pencere kapanır, güncel durum gösterilir
      if (error instanceof ApiRequestError && (error.status === 409 || error.status === 404)) {
        toast.error(error.message)
        onClose()
        void refresh()
        return
      }
      setNotice(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  /** Kilit doğrulamadan ÖNCE konur ve sonuç ne olursa olsun (başarı, hata) kaldırılır. */
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    onBusyChange(true)
    void submit(e).finally(() => onBusyChange(false))
  }

  const errorId = 'reason-error'
  const hintId = 'reason-hint'

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <DialogTitle className="pr-6">{copy.title}</DialogTitle>

      <div className="flex items-center gap-3 rounded-md border px-3 py-2.5">
        <UserAvatar firstName={user.firstName} lastName={user.lastName} size="sm" />
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">
            {user.firstName} {user.lastName}
          </p>
          <p className="truncate text-muted-foreground">{user.email}</p>
        </div>
      </div>

      {/* İşlemin sonucu: geri alınamaz / oturumu kapatır gibi etkiler okunmadan geçilmesin */}
      <DialogDescription
        className={cn(
          'rounded-r-md border-l-[3px] px-3 py-2.5 text-sm',
          copy.destructive
            ? 'border-destructive bg-destructive-soft text-destructive-strong'
            : 'border-warning bg-warning-soft text-warning-strong',
        )}
      >
        {copy.effect}
      </DialogDescription>

      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}

      {openSales > 0 && (
        <label className="flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 text-sm">
          <input
            type="checkbox"
            checked={cancelOpenSales}
            onChange={(e) => setCancelOpenSales(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
          />
          <span>
            <span className="block font-medium">Kargoya verilmemiş {openSales} satışını iptal et</span>
            <span className="block text-muted-foreground">
              Tutar alıcılara iade edilir, ürünler stoğa döner; iki tarafa "Satıcı hesabı askıya alındı" yazar. Kargodakiler sürer.
            </span>
          </span>
        </label>
      )}

      {reasonRule !== 'none' && (
        <Field data-invalid={errors.reason ? true : undefined}>
          <FieldLabel htmlFor="reason">
            {copy.reasonLabel}
            {reasonRule === 'optional' ? (
              <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
            ) : (
              <span className="text-destructive" aria-hidden>
                *
              </span>
            )}
          </FieldLabel>
          {copy.quickReasons && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Hazır gerekçeler">
              {copy.quickReasons.map((text) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => {
                    form.setValue('reason', text, { shouldValidate: true, shouldDirty: true })
                    form.setFocus('reason')
                  }}
                  className="rounded-md border bg-card px-2 py-1 text-xs transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {text}
                </button>
              ))}
            </div>
          )}
          <Textarea
            id="reason"
            rows={4}
            maxLength={REASON_MAX}
            placeholder={copy.reasonPlaceholder}
            className="max-h-48 min-h-24 resize-none"
            aria-required={reasonRule === 'required'}
            aria-invalid={!!errors.reason}
            aria-describedby={errors.reason ? `${errorId} ${hintId}` : hintId}
            {...register('reason')}
          />
          <div className="flex items-start justify-between gap-3">
            <FieldError id={errorId} errors={[errors.reason]} />
            {/* Sayaç her zaman görünür (hata çıksa da) */}
            <p className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {reasonLength}/{REASON_MAX}
            </p>
          </div>
          <p id={hintId} className="text-xs text-muted-foreground">
            {reasonRule === 'required'
              ? 'Gerekçe yalnız yönetimde ve işlem geçmişinde görünür; kullanıcıya gösterilmez.'
              : 'İşlem geçmişine yazılır.'}
          </p>
        </Field>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className={cn(copy.destructive && 'bg-destructive-solid text-white hover:bg-destructive-solid/90')}
        >
          {isSubmitting ? copy.submitting : USER_ACTION_LABELS[action]}
        </Button>
      </DialogFooter>
    </form>
  )
}
