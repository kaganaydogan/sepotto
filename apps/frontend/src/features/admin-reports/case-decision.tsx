import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Loader2Icon } from 'lucide-react'
import {
  REASON_MAX,
  REASON_MIN,
  REPORT_ACTION_LABELS,
  type ReportCaseDetail,
  type ReportDecision,
  type ReportTarget,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { ReauthCancelled } from '@/features/admin/reauth'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { useRefreshReportCase, useReportDecision } from './queries'

const ACTION_EFFECT: Record<ReportTarget, string> = {
  LISTING: 'İlan yayından kalkar; sahibi yeniden gönderemez.',
  REVIEW: 'Değerlendirme yayından kalkar, puandan düşer.',
  CONVERSATION: 'Hesap askıya alınır, açık oturumları kapanır.',
}
const ACTION_DONE: Record<ReportTarget, string> = {
  LISTING: 'İlan yayından kaldırıldı.',
  REVIEW: 'Değerlendirme kaldırıldı.',
  CONVERSATION: 'Hesap askıya alındı.',
}
const BLOCK_TEXT: Record<NonNullable<ReportCaseDetail['actionBlock']>, string> = {
  OWN: 'Bu vakayla ilginiz var.',
  ROLE: 'Hesabı yalnız Sistem Yöneticisi askıya alabilir.',
  STATE: 'İçerik zaten yayında değil ya da hesap askıda.',
}
const PRESETS: Record<ReportDecision, Record<ReportTarget, string[]>> = {
  CLOSE: {
    LISTING: ['İlan kurallara uygun.', 'Şikâyet ilanla ilgili değil.', 'Aynı konu daha önce incelendi.'],
    REVIEW: ['Değerlendirme kurallara uygun; olumsuz görüş tek başına ihlal değil.', 'Şikâyet değerlendirmeyle ilgili değil.'],
    CONVERSATION: ['Mesajlarda kural ihlali yok.', 'Taraflar arasındaki anlaşmazlık; ihlal yok.'],
  },
  ACTION: {
    LISTING: [
      'Dolandırıcılık şüphesi: kapora / site dışı ödeme istendi.',
      'Sahte / taklit ürün satılamaz.',
      'Yasaklı ürün satılamaz.',
      'İlan yanıltıcı: ürün açıklamayla uyuşmuyor.',
    ],
    REVIEW: ['Hakaret ve uygunsuz dil içeriyor.', 'Ürünle ilgisi yok.', 'Reklam / spam.'],
    CONVERSATION: ['Site dışında ödeme istedi (dolandırıcılık şüphesi).', 'Hakaret ve taciz.', 'Tekrarlayan spam mesajlar.'],
  },
}

/**
 * Karar (karar #89): "Gerekçeyle kapat" ya da işlem (hedefe göre). Gerekçe zorunlu (5–500). Karar ekranda görülen şikâyetlere
 * verilir (`upTo`); bu arada yeni şikâyet geldiyse ya da içerik değiştiyse sunucu 409 döner, ekran güncel hâli yükler.
 */
export function CaseDecision({ c, onDecided }: { c: ReportCaseDetail; onDecided?: () => void }) {
  const [decision, setDecision] = useState<ReportDecision | null>(null)
  const [reason, setReason] = useState('')
  const [shown, setShown] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const mutation = useReportDecision(c)
  const refresh = useRefreshReportCase(c.type, c.targetId, c.person.id)
  const uid = useId()
  const busy = mutation.isPending
  const trimmed = reason.trim()
  const reasonError = shown && decision && (trimmed.length < REASON_MIN ? `Gerekçe en az ${REASON_MIN} karakter olmalı` : null)

  const choose = (d: ReportDecision) => {
    if (d === decision) return
    setDecision(d)
    setReason('')
    setShown(false)
    setNotice(null)
  }
  const togglePreset = (p: string) => {
    const next = trimmed.includes(p)
      ? trimmed
          .replace(p, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      : trimmed
        ? `${trimmed} ${p}`
        : p
    setReason(next.slice(0, REASON_MAX))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setShown(true)
    if (!decision || trimmed.length < REASON_MIN) return
    setNotice(null)
    try {
      await mutation.mutateAsync({ decision, reason: trimmed })
      toast.success(decision === 'CLOSE' ? 'Şikâyetler kapatıldı.' : ACTION_DONE[c.type])
      setDecision(null)
      setReason('')
      setShown(false)
      onDecided?.()
    } catch (err) {
      if (err instanceof ReauthCancelled) return
      if (err instanceof ApiRequestError && [403, 404, 409].includes(err.status)) {
        setNotice(`${err.message}`)
        setDecision(null)
        void refresh()
        return
      }
      setNotice(err instanceof ApiRequestError ? err.message : 'Karar kaydedilemedi. Tekrar deneyin.')
    }
  }

  const options: { d: ReportDecision; label: string; effect: string; off: boolean }[] = [
    { d: 'CLOSE', label: 'Gerekçeyle kapat', effect: 'İçerik kalır; şikâyet edenlere "incelendi" gider.', off: false },
    {
      d: 'ACTION',
      label: REPORT_ACTION_LABELS[c.type],
      effect: c.actionBlock ? BLOCK_TEXT[c.actionBlock] : ACTION_EFFECT[c.type],
      off: c.actionBlock !== null,
    },
  ]
  const destructive = decision === 'ACTION'
  const ownerSees = decision === 'ACTION' && c.type === 'LISTING'

  return (
    <form onSubmit={(e) => void submit(e)} noValidate aria-label="Karar">
      <fieldset disabled={busy} className="min-w-0">
        <legend className="sr-only">Karar seçin</legend>
        <div className="divide-y" role="radiogroup" aria-label="Karar seçenekleri">
          {options.map((o) => {
            const on = decision === o.d
            return (
              <label
                key={o.d}
                className={cn(
                  'grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-start gap-3 px-4 py-3 transition-colors',
                  o.off ? 'cursor-not-allowed opacity-60' : 'hover:bg-muted/60',
                  on && (o.d === 'ACTION' ? 'bg-destructive/[0.06]' : 'bg-primary/[0.07]'),
                )}
              >
                <input
                  type="radio"
                  name={`${uid}-decision`}
                  value={o.d}
                  checked={on}
                  disabled={o.off}
                  onChange={() => choose(o.d)}
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{o.label}</span>
                  <span className="block text-[0.8125rem] text-muted-foreground">{o.effect}</span>
                </span>
              </label>
            )
          })}
        </div>

        {decision && (
          <div className="space-y-2.5 border-t px-4 py-3.5">
            <label htmlFor={`${uid}-reason`} className="block text-sm font-semibold">
              Gerekçe
              <span className="text-destructive" aria-hidden>
                {' '}
                *
              </span>
            </label>
            <div className="grid gap-1.5" role="group" aria-label="Hazır gerekçeler">
              {PRESETS[decision][c.type].map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={trimmed.includes(p)}
                  onClick={() => togglePreset(p)}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-left text-[0.8125rem] leading-snug transition-colors',
                    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    trimmed.includes(p) ? 'border-primary bg-primary/[0.06] text-foreground' : 'text-foreground/80 hover:bg-muted',
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
            <Textarea
              id={`${uid}-reason`}
              rows={3}
              value={reason}
              maxLength={REASON_MAX}
              onChange={(e) => setReason(e.target.value)}
              className="max-h-48 min-h-20 resize-y"
              aria-required
              aria-invalid={!!reasonError}
              aria-describedby={`${uid}-hint`}
            />
            <div className="flex items-start justify-between gap-3">
              {reasonError ? (
                <p role="alert" className="text-sm font-medium text-destructive-strong">
                  {reasonError}
                </p>
              ) : (
                <span />
              )}
              <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {reason.length}/{REASON_MAX}
              </p>
            </div>
            <p id={`${uid}-hint`} className="text-xs text-muted-foreground">
              {ownerSees ? (
                <>
                  Gerekçe <strong className="font-medium text-foreground">ilan sahibine gösterilir</strong>; şikâyet edene gösterilmez.
                </>
              ) : (
                'Gerekçe işlem geçmişine yazılır; şikâyet edene gösterilmez.'
              )}
            </p>
          </div>
        )}

        {notice && (
          <div className="border-t px-4 py-3">
            <FormNotice notice={{ tone: 'error', message: `${notice} Ekran güncel hâliyle yenilendi.` }} />
          </div>
        )}

        <div className="border-t px-4 py-3.5">
          <Button
            type="submit"
            size="lg"
            disabled={!decision || busy}
            className={cn('h-11 w-full', destructive && 'bg-destructive-solid text-white hover:bg-destructive-solid/90')}
          >
            {busy && <Loader2Icon className="animate-spin" aria-hidden />}
            {busy
              ? 'Kaydediliyor…'
              : decision === 'CLOSE'
                ? 'Kapat'
                : decision === 'ACTION'
                  ? REPORT_ACTION_LABELS[c.type]
                  : 'Bir karar seçin'}
          </Button>
          {c.open.length > 1 && (
            <p className="mt-2 text-center text-xs text-muted-foreground">{c.open.length} şikâyet birlikte karara bağlanır</p>
          )}
        </div>
      </fieldset>
    </form>
  )
}
