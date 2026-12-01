import { useEffect, useId, useRef, useState } from 'react'
import { useForm, useWatch, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { TriangleAlertIcon } from 'lucide-react'
import {
  MODERATION_ACTION_LABELS,
  REASON_MAX,
  moderationReasonFormSchema,
  type AdminListingDetail,
  type ModerationAction,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useListingDecision, useRefreshAdminListings } from './queries'

interface Copy {
  /** Seçenek satırının altındaki tek satır: sonucu düğmeye basmadan bilinsin */
  effect: string
  reasonLabel?: string
  reasonPlaceholder?: string
  /** Sık kullanılan gerekçeler: dokununca kutuya eklenir, moderatör düzenleyebilir */
  presets?: string[]
  submitting: string
  success: string
  destructive?: boolean
}

const COPY: Record<ModerationAction, Copy> = {
  APPROVE: {
    effect: 'Yayına alınır, herkes görür.',
    submitting: 'Onaylanıyor…',
    success: 'İlan onaylandı ve yayına alındı.',
  },
  REJECT: {
    effect: 'Sahibi gerekçeyi görür, düzeltip yeniden gönderir.',
    reasonLabel: 'Ret gerekçesi',
    reasonPlaceholder: 'Sahibinin neyi düzeltmesi gerektiğini açıkça yazın.',
    presets: [
      'Fotoğraflar ürünü net göstermiyor veya ilanla uyuşmuyor; ürünün kendi fotoğraflarını ekleyin.',
      'İlanda telefon veya e-posta var; iletişim bilgisini silin, alıcılar size mesajla ulaşır.',
      'Açıklama yetersiz; ürünün durumunu ve önemli özelliklerini yazın.',
      'Fiyat bilgisi açıklamayla çelişiyor; doğru fiyatı girin.',
      'İlan yanlış kategoride; uygun alt kategoriyi seçin.',
    ],
    submitting: 'Reddediliyor…',
    success: 'İlan reddedildi. Sahibi gerekçeyi görecek.',
    destructive: true,
  },
  REMOVE: {
    effect: 'Kesin karar: ilan listelerden çıkar, sahibi yeniden gönderemez. Yalnız yasaklı içerik için.',
    reasonLabel: 'Kaldırma gerekçesi',
    reasonPlaceholder: 'Hangi kurala aykırı olduğunu yazın.',
    presets: [
      'Yasaklı ilan: ilaç ve tıbbi malzeme satışı yapılamaz.',
      'Yasaklı ilan: size ait olmayan ürün satılamaz.',
      'İlan kişisel veya gizli bilgi içeriyor.',
      'Yasaklı ilan: silah veya tehlikeli ürün.',
    ],
    submitting: 'Kaldırılıyor…',
    success: 'İlan yayından kaldırıldı.',
    destructive: true,
  },
}

/** Sıra ve kısayol: 1 Onayla, 2 Reddet, 3 Yayından kaldır */
const ORDER: ModerationAction[] = ['APPROVE', 'REJECT', 'REMOVE']
const SUBMIT_LABELS: Record<ModerationAction, string> = { APPROVE: 'Onayla', REJECT: 'Reddet', REMOVE: 'Yayından kaldır' }

type ReasonForm = { reason: string }
const FIELDS = ['reason'] as const

/**
 * Karar paneli (karar #75): seçenekler, gerekçe ve gönder düğmesi kararın yanında, ayrı pencere yok.
 * - Seçenekler sunucunun izin verdiği işlemlerden (`allowedActions`). Onay bekleyen ilan kapalı kategorideyse "Onayla"
 *   görünür ama kapalıdır ve nedeni yazar (karar #69).
 * - Ret ve kaldırmada gerekçe zorunlu (5–500 karakter, sahibine gösterilir); hazır gerekçeler kutuya eklenir.
 * - Karar, ekranda incelenen SÜRÜME verilir (`version`); ilan bu arada değiştiyse (409) ya da başka bir moderatör karar
 *   verdiyse panel bunu yazar ve güncel hâli yükler (karar #42). Asıl kurallar sunucuda.
 * - Klavye (yalnız `shortcuts` verilen panelde, geniş ekranda): 1 / 2 / 3 seçer, Ctrl+Enter gönderir. Seçmek göndermez.
 */
export function DecisionPanel({
  listing,
  autoNext,
  onAutoNextChange,
  onDecided,
  shortcuts = false,
}: {
  listing: AdminListingDetail
  autoNext: boolean
  onAutoNextChange: (value: boolean) => void
  onDecided: (action: ModerationAction) => void
  shortcuts?: boolean
}) {
  const [action, setAction] = useState<ModerationAction | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const decision = useListingDecision(listing)
  const refresh = useRefreshAdminListings()
  const formRef = useRef<HTMLFormElement>(null)
  const uid = useId()
  const needsReason = action === 'REJECT' || action === 'REMOVE'
  const copy = action ? COPY[action] : null

  const pendingInClosedCategory =
    listing.status === 'PENDING_REVIEW' && !listing.isOwnListing && listing.category !== null && !listing.category.isActive
  const options = ORDER.filter(
    (a) => listing.allowedActions.includes(a) || (a === 'APPROVE' && pendingInClosedCategory),
  )
  const enabled = (a: ModerationAction) => listing.allowedActions.includes(a)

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

  const choose = (a: ModerationAction) => {
    if (!enabled(a)) return
    setAction(a)
    setNotice(null)
    // Ret ve kaldırmanın gerekçeleri ayrıdır: seçenek değişince yazılan gerekçe karışmasın
    if (a !== action) form.reset({ reason: '' })
  }

  const submit = form.handleSubmit(async (values) => {
    if (!action) return
    setNotice(null)
    try {
      await decision.mutateAsync({ action, reason: needsReason ? values.reason.trim() : undefined })
      toast.success(COPY[action].success)
      // Panel aynı ilanda açık kalabilir ("sıradakini aç" kapalı): verilen karar seçili kalmasın, ikinci basış eski kararı
      // yeni duruma göndermesin (409). Seçenekler ilanın yeni durumuna göre yeniden gelir.
      setAction(null)
      form.reset({ reason: '' })
      onDecided(action)
    } catch (error) {
      // Başka bir moderatör karar verdiyse ya da ilan değiştiyse: neden yazılır, güncel hâl yüklenir
      if (error instanceof ApiRequestError && [403, 404, 409].includes(error.status)) {
        setNotice(`${error.message} Ekran güncel hâliyle yenilendi; yeniden inceleyin.`)
        setAction(null)
        void refresh()
        return
      }
      setNotice(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  // Kısayollar: yazı kutusunda 1/2/3 yazıya gider; Ctrl+Enter her yerde gönderir
  useEffect(() => {
    if (!shortcuts) return
    const onKey = (e: KeyboardEvent) => {
      if (!window.matchMedia('(min-width: 64rem)').matches) return
      if (document.querySelector('[role="dialog"]')) return
      const t = e.target as HTMLElement | null
      // Seçenek (radyo) ve onay kutusu yazı alanı değildir: fareyle seçenek seçildikten sonra da 1/2/3 çalışır
      const choice = t instanceof HTMLInputElement && (t.type === 'radio' || t.type === 'checkbox')
      const typing = !!t && !choice && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      // Ctrl+Enter yalnız panelin içindeyken ya da hiçbir alan seçili değilken gönderir (ör. üstteki aramadan gitmez)
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (typing && !formRef.current?.contains(t)) return
        e.preventDefault()
        formRef.current?.requestSubmit()
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing) return
      const a = ({ '1': 'APPROVE', '2': 'REJECT', '3': 'REMOVE' } as const)[e.key as '1' | '2' | '3']
      if (!a || !options.includes(a) || !enabled(a)) return
      e.preventDefault()
      choose(a)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  // Gerekçe isteyen seçenek seçilince kutuya odaklan (kısayolla ya da tıklayarak)
  useEffect(() => {
    if (needsReason) document.getElementById(`${uid}-reason`)?.focus({ preventScroll: true })
  }, [action, needsReason, uid])

  const togglePreset = (p: string) => {
    const now = reason.trim()
    const next = now.includes(p) ? now.replace(p, '').replace(/\s{2,}/g, ' ').trim() : now ? `${now} ${p}` : p
    setValue('reason', next.slice(0, REASON_MAX), { shouldValidate: true, shouldDirty: true })
  }

  const errorId = `${uid}-error`
  const hintId = `${uid}-hint`
  return (
    <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate aria-label="Karar">
      <fieldset disabled={isSubmitting} className="min-w-0">
        <legend className="sr-only">Karar seçin</legend>
        <div className="divide-y" role="radiogroup" aria-label="Karar seçenekleri">
          {options.map((a) => {
            const on = action === a
            const off = !enabled(a)
            return (
              <label
                key={a}
                className={cn(
                  'grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3 transition-colors',
                  off ? 'cursor-not-allowed opacity-60' : 'hover:bg-muted/60',
                  on && (COPY[a].destructive ? 'bg-destructive/[0.06]' : 'bg-primary/[0.07]'),
                )}
              >
                <input
                  type="radio"
                  name={`${uid}-decision`}
                  value={a}
                  checked={on}
                  disabled={off}
                  onChange={() => choose(a)}
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{MODERATION_ACTION_LABELS[a]}</span>
                  <span className="block text-[0.8125rem] text-muted-foreground">
                    {off ? 'Kategori kapalı olduğu için onaylanamaz; reddedin, sahibi yeni kategori seçsin.' : COPY[a].effect}
                  </span>
                </span>
                {shortcuts && (
                  <kbd className="hidden h-5 min-w-5 place-items-center rounded border border-b-2 bg-card px-1 font-sans text-[0.6875rem] font-semibold text-muted-foreground lg:inline-grid">
                    {ORDER.indexOf(a) + 1}
                  </kbd>
                )}
              </label>
            )
          })}
        </div>

        {action === 'APPROVE' && listing.owner.status === 'SUSPENDED' && (
          <p className="flex gap-2 border-t bg-warning-soft px-4 py-2.5 text-sm text-warning-strong">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            İlan sahibinin hesabı askıda. Onaylansa da hesap yeniden etkinleşene kadar ilan listelerde görünmez.
          </p>
        )}

        {needsReason && copy && (
          <div className="space-y-2.5 border-t px-4 py-3.5">
            <label htmlFor={`${uid}-reason`} className="block text-sm font-semibold">
              {copy.reasonLabel}
              <span className="text-destructive" aria-hidden>
                {' '}
                *
              </span>
            </label>
            {copy.presets && (
              <div className="grid gap-1.5" role="group" aria-label="Hazır gerekçeler">
                {copy.presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={reason.includes(p)}
                    onClick={() => togglePreset(p)}
                    className={cn(
                      'rounded-md border px-2.5 py-1.5 text-left text-[0.8125rem] leading-snug transition-colors',
                      'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      reason.includes(p) ? 'border-primary bg-primary/[0.06] text-foreground' : 'text-foreground/80 hover:bg-muted',
                    )}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
            <Textarea
              id={`${uid}-reason`}
              rows={4}
              maxLength={REASON_MAX}
              placeholder={copy.reasonPlaceholder}
              className="max-h-48 min-h-24 resize-y"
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
              yazılır. Kural ve düzeltme bilgisi yazın.
            </p>
          </div>
        )}

        {notice && (
          <div className="border-t px-4 py-3">
            <FormNotice notice={{ tone: 'error', message: notice }} />
          </div>
        )}

        <div className="space-y-2.5 border-t px-4 py-3.5">
          <Button
            type="submit"
            size="lg"
            disabled={!action || isSubmitting}
            className={cn('h-11 w-full', copy?.destructive && 'bg-destructive-solid text-white hover:bg-destructive-solid/90')}
          >
            {isSubmitting && copy ? copy.submitting : action ? SUBMIT_LABELS[action] : 'Bir karar seçin'}
          </Button>
          {listing.status === 'PENDING_REVIEW' && (
            <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-muted-foreground">
              <input
                type="checkbox"
                checked={autoNext}
                onChange={(e) => onAutoNextChange(e.target.checked)}
                className="size-4 accent-[var(--primary)]"
              />
              Karardan sonra sıradaki ilanı aç
            </label>
          )}
          {shortcuts && (
            <p className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:pointer-fine:flex">
              <Kbd>1</Kbd>
              <Kbd>2</Kbd>
              <Kbd>3</Kbd> seç · <Kbd>Ctrl</Kbd>+<Kbd>Enter</Kbd> gönder
            </p>
          )}
        </div>
      </fieldset>
    </form>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-b-2 bg-card px-1 font-sans text-[0.6875rem] font-semibold text-muted-foreground">
      {children}
    </kbd>
  )
}
