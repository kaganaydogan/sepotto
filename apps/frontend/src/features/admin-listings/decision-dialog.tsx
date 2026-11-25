import { useState } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { ImageIcon, TriangleAlertIcon } from 'lucide-react'
import {
  MODERATION_ACTION_LABELS,
  REASON_MAX,
  formatPrice,
  moderationReasonFormSchema,
  type AdminListingDetail,
  type ModerationAction,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { DECISION_META } from './decision-meta'
import { useListingDecision, useRefreshAdminListings } from './queries'

interface Copy {
  title: string
  effect: string
  reasonLabel?: string
  reasonPlaceholder?: string
  /** Sık kullanılan gerekçeler: tıklayınca kutuya yazılır, moderatör düzenleyebilir */
  presets?: string[]
  submitting: string
  success: string
  destructive?: boolean
}

const COPY: Record<ModerationAction, Copy> = {
  APPROVE: {
    title: 'İlanı onayla',
    effect: 'İlan yayına alınır ve herkes görebilir. İlan sahibi Yayında olarak görür.',
    submitting: 'Onaylanıyor…',
    success: 'İlan onaylandı ve yayına alındı.',
  },
  REJECT: {
    title: 'İlanı reddet',
    effect: 'İlan yayına alınmaz. Sahibi gerekçeyi görür, ilanı düzeltip yeniden onaya gönderebilir.',
    reasonLabel: 'Ret gerekçesi',
    reasonPlaceholder: 'Sahibinin neyi düzeltmesi gerektiğini açıkça yazın.',
    presets: [
      'Fotoğraflar ürünü net göstermiyor veya ilanla uyuşmuyor; ürünün kendi fotoğraflarını ekleyin.',
      'Açıklama yetersiz; ürünün durumunu ve önemli özelliklerini yazın.',
      'Fiyat bilgisi açıklamayla çelişiyor; doğru fiyatı girin.',
      'İlan yanlış kategoride; uygun alt kategoriyi seçin.',
    ],
    submitting: 'Reddediliyor…',
    success: 'İlan reddedildi. Sahibi gerekçeyi görecek.',
    destructive: true,
  },
  REMOVE: {
    title: 'İlanı yayından kaldır',
    effect: 'Kaldırma kesindir: ilan listelerden çıkar ve sahibi yeniden onaya gönderemez. Düzeltilebilir sorunlar için Reddet kullanın.',
    reasonLabel: 'Kaldırma gerekçesi',
    reasonPlaceholder: 'Hangi kurala aykırı olduğunu yazın.',
    presets: [
      'Yasaklı ilan: ilaç ve tıbbi malzeme satışı yapılamaz.',
      'Yasaklı ilan: size ait olmayan ürün satılamaz.',
      'İlan kişisel ya da gizli bilgi içeriyor.',
      'Yasaklı ilan: silah veya tehlikeli ürün.',
    ],
    submitting: 'Kaldırılıyor…',
    success: 'İlan yayından kaldırıldı.',
    destructive: true,
  },
}

const FIELDS = ['reason'] as const
type ReasonForm = { reason: string }

/**
 * Onayla / Reddet / Yayından Kaldır penceresi. Ret ve kaldırmada gerekçe zorunlu (5–500 karakter).
 * Asıl kurallar backend'de; pencere yalnız erken ve anlaşılır geri bildirim verir.
 * İlan bu arada değiştiyse (409) pencere kapanır ve güncel hâl yüklenir.
 */
export function DecisionDialog({
  listing,
  action,
  onClose,
  onDone,
}: {
  listing: AdminListingDetail
  action: ModerationAction | null
  onClose: () => void
  /** Karar başarıyla verildi (ör. "sıradaki ilana geç" önerisi için) */
  onDone: (action: ModerationAction) => void
}) {
  // Gönder'e basıldığı andan sonuç gelene kadar pencere kapanmaz (Esc, X, dışarı tıklama)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="gap-5 sm:max-w-lg">
        {action && (
          <DecisionForm
            key={action}
            listing={listing}
            action={action}
            onBusyChange={setBusy}
            onClose={onClose}
            onDone={onDone}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DecisionForm({
  listing,
  action,
  onBusyChange,
  onClose,
  onDone,
}: {
  listing: AdminListingDetail
  action: ModerationAction
  onBusyChange: (busy: boolean) => void
  onClose: () => void
  onDone: (action: ModerationAction) => void
}) {
  const copy = COPY[action]
  const { icon: Icon, tone } = DECISION_META[action]
  const needsReason = action !== 'APPROVE'
  const decision = useListingDecision(listing)
  const refresh = useRefreshAdminListings()
  const [notice, setNotice] = useState<string | null>(null)

  const form = useForm<ReasonForm>({
    resolver: needsReason ? (zodResolver(moderationReasonFormSchema) as unknown as Resolver<ReasonForm>) : undefined,
    defaultValues: { reason: '' },
    mode: 'onTouched',
  })
  const {
    register,
    setValue,
    formState: { errors, isSubmitting },
  } = form
  const reason = useWatch({ control: form.control, name: 'reason' })

  const submit = form.handleSubmit(async (values) => {
    setNotice(null)
    try {
      await decision.mutateAsync({ action, reason: needsReason ? values.reason : undefined })
      toast.success(copy.success)
      onClose()
      onDone(action)
    } catch (error) {
      // Başka bir moderatör karar verdiyse veya ilan değiştiyse: pencere kapanır, güncel hâl gösterilir
      if (error instanceof ApiRequestError && [403, 404, 409].includes(error.status)) {
        toast.error(error.message)
        onClose()
        void refresh()
        return
      }
      setNotice(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    onBusyChange(true)
    void submit(e).finally(() => onBusyChange(false))
  }

  const cover = listing.photos[0]
  const errorId = 'reason-error'
  const hintId = 'reason-hint'

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <div className="flex gap-4 pr-6">
        <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-full ring-1', tone)}>
          <Icon className="size-5" aria-hidden />
        </span>
        <div className="space-y-1.5">
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.effect}</DialogDescription>
        </div>
      </div>

      {/* Hangi ilana karar verildiği: yanlış ilanda işlem yapılmasın */}
      <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-2.5">
        <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md bg-muted">
          {cover ? (
            <img src={cover.thumbUrl} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
          )}
        </span>
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{listing.title}</p>
          <p className="truncate text-muted-foreground">
            No {listing.number} · {formatPrice(listing.price, listing.currency)} · {listing.owner.name}
          </p>
        </div>
      </div>

      {action === 'APPROVE' && listing.owner.status === 'SUSPENDED' && (
        <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          İlan sahibinin hesabı askıda. Onaylansa da hesap yeniden etkinleşene kadar ilan listelerde görünmez.
        </p>
      )}

      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}

      {needsReason && (
        <Field data-invalid={errors.reason ? true : undefined}>
          <FieldLabel htmlFor="reason">
            {copy.reasonLabel}
            <span className="text-destructive" aria-hidden>
              *
            </span>
          </FieldLabel>
          {copy.presets && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Hazır gerekçeler">
              {copy.presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={reason === p}
                  onClick={() => setValue('reason', p, { shouldValidate: true, shouldDirty: true })}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-left text-xs transition-colors',
                    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    reason === p ? 'border-primary bg-primary/5 text-primary' : 'hover:bg-muted',
                  )}
                >
                  {p.split(';')[0].replace(/\.$/, '')}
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
            aria-required
            aria-invalid={!!errors.reason}
            aria-describedby={errors.reason ? `${errorId} ${hintId}` : hintId}
            {...register('reason')}
          />
          <div className="flex items-start justify-between gap-3">
            <FieldError id={errorId} errors={[errors.reason]} />
            <p className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
              {reason.length}/{REASON_MAX}
            </p>
          </div>
          <p id={hintId} className="text-xs text-muted-foreground">
            Gerekçe <strong className="font-medium text-foreground">ilan sahibine gösterilir</strong> ve durum geçmişine
            yazılır. Kişisel yorum değil, kural ve düzeltme bilgisi yazın.
          </p>
        </Field>
      )}

      {/* Alçak ekranda pencere kayar; düğmeler altta sabit kalır (karar düğmesi hep görünür) */}
      <DialogFooter className="sticky -bottom-6 z-10 -mx-6 -mb-6 border-t bg-card px-6 py-4">
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className={cn(copy.destructive && 'bg-destructive text-white hover:bg-destructive/90')}
        >
          {isSubmitting ? copy.submitting : MODERATION_ACTION_LABELS[action]}
        </Button>
      </DialogFooter>
    </form>
  )
}
