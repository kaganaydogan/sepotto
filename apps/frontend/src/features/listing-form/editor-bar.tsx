import { Link } from 'react-router'
import { ArrowRightIcon, ChevronUpIcon, Loader2Icon } from 'lucide-react'
import { formatPrice } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { Busy } from './editor-parts'
import type { CardContent } from './live-card'

/**
 * Formun alt çubuğu (yeni tasarım): her adımda ekranın altında durur. Üst kenarındaki ince çizgi form doldukça uzar.
 * Telefonda üstünde küçük bir ilan şeridi (kapak, fiyat, başlık, % hazır) vardır; dokununca canlı karta gidilir.
 */
export function EditorBar({
  step,
  status,
  progress,
  busy,
  canContinue,
  saveLabel,
  submitLabel,
  mini,
  saveStatus,
  readyPercent,
  onContinue,
  onPreview,
  onBack,
  onSave,
  onSubmit,
}: {
  step: 1 | 2 | 3
  /** Soldaki durum yazısı (geniş ekranda) */
  status: React.ReactNode
  /** 0–1: üst kenardaki çizgi */
  progress: number
  busy: Busy
  /** 1. adım: kategori seçildi mi */
  canContinue: boolean
  /** null: ara kayıt yok (yayındaki ilan); yerine "Vazgeç" */
  saveLabel: string | null
  submitLabel: string
  mini: CardContent
  /** Yalnız kayıt durumu ("Taslak kaydedildi · 14:30"): ekran okuyucuya bu okunur, her tuşta değişen sayaç okunmaz */
  saveStatus: string
  readyPercent: number
  onContinue: () => void
  onPreview: () => void
  onBack: () => void
  onSave: () => void
  onSubmit: () => void
}) {
  const save = saveLabel ? (
    <Button type="button" variant="outline" size="lg" className="h-11 rounded-full px-5" disabled={busy !== null} onClick={onSave}>
      {busy === 'save' && <Loader2Icon className="animate-spin" aria-hidden />}
      {busy === 'save' ? 'Kaydediliyor…' : saveLabel}
    </Button>
  ) : (
    <Button asChild variant="outline" size="lg" className="h-11 rounded-full px-5">
      <Link to="/ilanlarim">Vazgeç</Link>
    </Button>
  )
  return (
    <section
      aria-label="İlan işlemleri"
      data-editor-bar
      className="sticky bottom-0 z-30 mt-auto border-t bg-background/90 backdrop-blur-md backdrop-saturate-150"
    >
      <i
        aria-hidden
        className="absolute inset-x-0 -top-px block h-0.5 origin-left bg-linear-to-r from-primary via-primary to-cta transition-transform duration-800 ease-[cubic-bezier(.22,1,.36,1)]"
        style={{ transform: `scaleX(${Math.max(0, Math.min(1, progress))})` }}
      />
      {step !== 1 && (
        <button
          type="button"
          onClick={() => document.getElementById('canli-kart')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          className="flex w-full items-center gap-3 border-b border-border/70 px-4 py-2 text-left lg:hidden"
        >
          <span className="size-10 shrink-0 overflow-hidden rounded-md bg-muted">{mini.coverUrl && <img src={mini.coverUrl} alt="" className="size-full object-cover" />}</span>
          <span className="min-w-0 flex-1">
            <b className="block text-[0.9rem]">{mini.price !== null ? formatPrice(mini.price, 'TRY') : '— TL'}</b>
            <span className="block truncate text-[0.75rem] text-muted-foreground">{mini.title || 'İlan başlığı'}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[0.75rem] font-semibold text-primary">
            %{readyPercent} hazır
            <ChevronUpIcon className="size-4" aria-hidden />
          </span>
          <span className="sr-only">: ilan kartını göster</span>
        </button>
      )}
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:h-17 lg:py-0">
        <p className="min-w-0 truncate text-[0.85rem] text-muted-foreground max-lg:hidden">{status}</p>
        <span className="sr-only" aria-live="polite">
          {saveStatus}
        </span>
        <div className={cn('flex gap-2.5 max-lg:w-full [&>*]:max-lg:flex-1')}>
          {step === 1 && (
            <Button type="button" size="lg" className="h-11 rounded-full bg-foreground px-6 text-background hover:bg-foreground/90" disabled={!canContinue} onClick={onContinue}>
              Devam et
              <ArrowRightIcon aria-hidden />
            </Button>
          )}
          {step === 2 && (
            <>
              {save}
              <Button type="button" size="lg" className="h-11 rounded-full bg-foreground px-6 text-background hover:bg-foreground/90" disabled={busy !== null} onClick={onPreview}>
                Önizle
                <ArrowRightIcon aria-hidden />
              </Button>
            </>
          )}
          {step === 3 && (
            <>
              <Button type="button" variant="outline" size="lg" className="h-11 rounded-full px-5" disabled={busy !== null} onClick={onBack}>
                Düzenle
              </Button>
              <Button type="button" variant="cta" size="lg" className="h-11 rounded-full px-6" disabled={busy !== null} onClick={onSubmit}>
                {busy === 'submit' && <Loader2Icon className="animate-spin" aria-hidden />}
                {busy === 'submit' ? 'Gönderiliyor…' : submitLabel}
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
