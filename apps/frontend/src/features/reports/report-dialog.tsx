import { useId, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  BanIcon,
  CheckIcon,
  CircleAlertIcon,
  CopyIcon,
  EllipsisIcon,
  EyeOffIcon,
  FlagIcon,
  ImageIcon,
  Loader2Icon,
  MegaphoneIcon,
  MessageSquareWarningIcon,
  ShieldAlertIcon,
  TagIcon,
  WalletIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  REPORT_DESCRIPTION_MAX,
  REPORT_OTHER_MIN,
  REPORT_REASON_OPTIONS,
  type CreateReportInput,
  type ReportReason,
  type ReportTarget,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { FormNotice } from '@/components/form-notice'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useMe } from '@/features/auth/use-me'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { useCreateReport, useReported } from './queries'

const REASON_ICONS: Record<ReportReason, LucideIcon> = {
  FRAUD: ShieldAlertIcon,
  COUNTERFEIT: TagIcon,
  PROHIBITED_ITEM: BanIcon,
  MISLEADING: CircleAlertIcon,
  INAPPROPRIATE: EyeOffIcon,
  DUPLICATE: CopyIcon,
  OFF_PLATFORM: WalletIcon,
  HARASSMENT: MessageSquareWarningIcon,
  SPAM: MegaphoneIcon,
  OTHER: EllipsisIcon,
}

const TITLES: Record<ReportTarget, string> = {
  LISTING: 'İlanı şikâyet et',
  REVIEW: 'Değerlendirmeyi şikâyet et',
  QUESTION: 'Soruyu şikâyet et',
  CONVERSATION: 'Kişiyi şikâyet et',
}

/** Şikâyet edilen şey: hedef ve pencerenin üstündeki küçük özet */
export type ReportSubject = (
  | { type: 'LISTING'; listingNo: number }
  | { type: 'REVIEW'; reviewId: string }
  | { type: 'QUESTION'; questionId: string }
  | { type: 'CONVERSATION'; conversationId: string }
) & { title: string; caption?: string; thumbUrl?: string | null }

/**
 * Karar #89 · şikâyet penceresi (ilan, değerlendirme, soru, konuşma). Nedenler hedefe göre; "Diğer"de kısa açıklama zorunlu.
 * Konuşmada "Bu kişiyi engelle" de seçilebilir. Gönderince pencere teşekkür hâline geçer; aynı şikâyet zaten açıksa
 * yeni kayıt açılmaz, aynı teşekkür görünür.
 */
export function ReportDialog({
  subject,
  open,
  onOpenChange,
  onDone,
}: {
  subject: ReportSubject
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Gönderildi (engel de seçildiyse `blocked`) */
  onDone?: (result: { blocked: boolean }) => void
}) {
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [text, setText] = useState('')
  const [block, setBlock] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState<'created' | 'exists' | null>(null)
  const create = useCreateReport()
  const uid = useId()

  const options = REPORT_REASON_OPTIONS[subject.type]
  const needsText = reason === 'OTHER'
  const trimmed = text.trim()
  const textError = shown && needsText && trimmed.length < REPORT_OTHER_MIN ? `Kısaca anlatın (en az ${REPORT_OTHER_MIN} karakter)` : null
  const busy = create.isPending

  const reset = () => {
    setReason(null)
    setText('')
    setBlock(false)
    setError(null)
    setShown(false)
    setDone(null)
  }
  const change = (next: boolean) => {
    if (busy) return
    onOpenChange(next)
    // Kapanma hareketi bitince temizlenir (içerik kapanırken boşalmasın)
    if (!next) window.setTimeout(reset, 200)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setShown(true)
    setError(null)
    if (!reason) {
      setError('Bir neden seçin.')
      return
    }
    if (needsText && trimmed.length < REPORT_OTHER_MIN) return
    const base = { reason, description: trimmed || undefined }
    const body: CreateReportInput =
      subject.type === 'LISTING'
        ? { type: 'LISTING', listingNo: subject.listingNo, ...base }
        : subject.type === 'REVIEW'
          ? { type: 'REVIEW', reviewId: subject.reviewId, ...base }
          : subject.type === 'QUESTION'
            ? { type: 'QUESTION', questionId: subject.questionId, ...base }
            : { type: 'CONVERSATION', conversationId: subject.conversationId, block, ...base }
    try {
      const r = await create.mutateAsync(body)
      setDone(r.created ? 'created' : 'exists')
      onDone?.({ blocked: subject.type === 'CONVERSATION' && block })
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Şikâyet gönderilemedi. Bağlantınızı kontrol edip tekrar deneyin.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-[30rem]">
        {done ? (
          <div className="flex flex-col items-center px-6 pt-10 pb-7 text-center">
            <span className="grid size-14 animate-in duration-300 zoom-in-50 fade-in-0 place-items-center rounded-full bg-success-soft text-success ring-8 ring-success-soft/50">
              <CheckIcon className="size-7" strokeWidth={2.5} aria-hidden />
            </span>
            <DialogTitle className="mt-5 text-[1.2rem] tracking-[-0.02em]">
              {done === 'created' ? 'Şikâyetiniz alındı' : 'Bu şikâyetiniz zaten bizde'}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {subject.type === 'CONVERSATION' && block ? 'Bu kişiyi engellediniz.' : 'Şikâyet gönderildi.'}
            </DialogDescription>
            <Button size="lg" className="mt-6 h-11 w-full max-w-60" onClick={() => change(false)} autoFocus>
              Tamam
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} noValidate>
            <DialogHeader className="px-6 pt-6 pb-1 text-left">
              <DialogTitle className="flex items-center gap-2 text-[1.2rem] tracking-[-0.02em]">
                <FlagIcon className="size-[1.1rem] text-destructive-strong" aria-hidden />
                {TITLES[subject.type]}
              </DialogTitle>
              <DialogDescription className="sr-only">Bir neden seçin; isterseniz kısaca anlatın.</DialogDescription>
            </DialogHeader>

            <div className="space-y-5 px-6 pt-3 pb-5">
              <div className="flex items-center gap-3 rounded-md bg-muted/60 px-3 py-2.5">
                {subject.thumbUrl !== undefined && (
                  <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted ring-1 ring-border">
                    {subject.thumbUrl ? (
                      <img src={subject.thumbUrl} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                    )}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm leading-snug font-semibold break-words">{subject.title}</p>
                  {subject.caption && <p className="truncate text-[0.8125rem] text-muted-foreground">{subject.caption}</p>}
                </div>
              </div>

              <fieldset disabled={busy}>
                <legend className="mb-2 text-sm font-semibold">
                  Neden
                  <span className="text-destructive-strong" aria-hidden>
                    {' '}
                    *
                  </span>
                </legend>
                <div role="radiogroup" aria-required className="grid gap-1.5">
                  {options.map((o) => {
                    const Icon = REASON_ICONS[o.reason]
                    const on = reason === o.reason
                    return (
                      <label
                        key={o.reason}
                        className={cn(
                          'group flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 transition-[border-color,background-color,box-shadow]',
                          'has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                          on
                            ? 'border-primary bg-primary/[0.05] shadow-[inset_0_0_0_1px_var(--primary)]'
                            : 'hover:border-foreground/25 hover:bg-muted/50',
                        )}
                      >
                        <input
                          type="radio"
                          name={`${uid}-reason`}
                          value={o.reason}
                          checked={on}
                          onChange={() => {
                            setReason(o.reason)
                            setError(null)
                          }}
                          className="sr-only"
                        />
                        <span
                          className={cn(
                            'grid size-8 shrink-0 place-items-center rounded-full transition-colors',
                            on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground group-hover:text-foreground',
                          )}
                        >
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <span className="flex-1 text-[0.9375rem] font-medium">{o.label}</span>
                        <span
                          aria-hidden
                          className={cn(
                            'grid size-[1.125rem] shrink-0 place-items-center rounded-full border-2 transition-colors',
                            on ? 'border-primary bg-primary' : 'border-muted-foreground/40',
                          )}
                        >
                          {on && <span className="size-1.5 rounded-full bg-primary-foreground" />}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>

              <div>
                <div className="mb-1.5 flex items-baseline justify-between gap-3">
                  <label htmlFor={`${uid}-text`} className="text-sm font-semibold">
                    Açıklama{' '}
                    {needsText ? (
                      <span className="text-destructive-strong" aria-hidden>
                        *
                      </span>
                    ) : (
                      <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
                    )}
                  </label>
                  <span className="text-xs text-muted-foreground tabular-nums" aria-hidden>
                    {text.length}/{REPORT_DESCRIPTION_MAX}
                  </span>
                </div>
                <Textarea
                  id={`${uid}-text`}
                  rows={3}
                  value={text}
                  maxLength={REPORT_DESCRIPTION_MAX}
                  disabled={busy}
                  onChange={(e) => setText(e.target.value)}
                  aria-required={needsText}
                  aria-invalid={!!textError}
                  aria-describedby={textError ? `${uid}-text-error` : undefined}
                  placeholder={subject.type === 'CONVERSATION' ? 'Ne oldu?' : 'Neyi fark ettiniz?'}
                  className="min-h-20 resize-y bg-card text-[0.95rem] md:text-[0.95rem]"
                />
                {textError && (
                  <p id={`${uid}-text-error`} role="alert" className="mt-1 text-sm font-medium text-destructive-strong">
                    {textError}
                  </p>
                )}
              </div>

              {subject.type === 'CONVERSATION' && (
                <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={block}
                    disabled={busy}
                    onChange={(e) => setBlock(e.target.checked)}
                    className="size-4 accent-[var(--primary)]"
                  />
                  Bu kişiyi de engelle
                </label>
              )}

              {error && <FormNotice notice={{ tone: 'error', message: error }} />}
            </div>

            {/* Telefonda pencere kayar: düğmeler altta sabit kalır */}
            <DialogFooter className="sticky bottom-0 flex-row gap-2 border-t bg-card px-6 py-4 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-11 flex-1 sm:flex-none"
                disabled={busy}
                onClick={() => change(false)}
              >
                Vazgeç
              </Button>
              <Button type="submit" size="lg" className="h-11 flex-[2] sm:min-w-32 sm:flex-none" disabled={busy}>
                {busy && <Loader2Icon className="animate-spin" aria-hidden />}
                {busy ? 'Gönderiliyor…' : 'Gönder'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Sayfadaki "Şikâyet et" bağlantısı: misafiri girişe götürür (dönüşte aynı sayfa), şikâyet açıksa "Şikâyet ettiniz" olur.
 * Kendi içeriğinde çağrılmaz (çağıran gizler).
 */
export function ReportLink({ subject, className }: { subject: ReportSubject; className?: string }) {
  const me = useMe()
  const navigate = useNavigate()
  const location = useLocation()
  const reported = useReported(subject)
  const [open, setOpen] = useState(false)

  if (reported && !open) {
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-sm text-muted-foreground', className)}>
        <CheckIcon className="size-4 text-success" aria-hidden />
        Şikâyet ettiniz
      </span>
    )
  }
  const onClick = () => {
    if (me.isPending) return
    if (!me.data) {
      const state: LoginRedirectState = { from: location.pathname + location.search + location.hash }
      void navigate('/giris', { state })
      return
    }
    setOpen(true)
  }
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="dialog"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-destructive-strong',
          'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          className,
        )}
      >
        <FlagIcon className="size-4" aria-hidden />
        Şikâyet et
      </button>
      <ReportDialog subject={subject} open={open} onOpenChange={setOpen} />
    </>
  )
}
