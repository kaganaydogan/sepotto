import { Link } from 'react-router'
import { ChevronLeftIcon } from 'lucide-react'
import { BrandLogo } from '@/components/brand-logo'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import './editor.css'

/*
 * İlan formunun üst alanı (yeni tasarım): koyu yeşil zemin, kayan ışık (ızgara #79'da kalktı); sade şerit (logo, kurallar,
 * geri dönüş), kelime kelime yükselen başlık ve adım çizgisi. Sayfa site menüsüz "odak ekranı"dır (rota handle.focus).
 */

/** Başlık: her satır kelimelerden oluşur; sonu "*" ile biten kelime sarı vurgulanır ("tanıtın.*"). */
export type Heading = [string[], string[]]

export function EditorTopBar() {
  return (
    <div className="flex h-16 items-center justify-between gap-4 border-b border-white/10 sm:h-17">
      <Link to="/" aria-label="Sepotto ana sayfa" className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-white/40">
        <BrandLogo tone="inverse" className="h-7 sm:h-8" />
      </Link>
      <div className="flex items-center gap-4 text-sm sm:gap-5">
        <RulesDialog />
        <Link
          to="/ilanlarim"
          className="inline-flex h-9 items-center gap-1 rounded-full border border-white/25 pr-3.5 pl-2.5 font-semibold transition-colors outline-none hover:border-white/50 hover:bg-white/8 focus-visible:ring-3 focus-visible:ring-white/40"
        >
          <ChevronLeftIcon className="size-4" aria-hidden />
          <span>
            İlanlarım<span className="max-sm:hidden">a dön</span>
          </span>
        </Link>
      </div>
    </div>
  )
}

export function EditorBand({
  eyebrow,
  heading,
  intro,
  steps,
  current,
  onStep,
}: {
  eyebrow: string
  heading: Heading
  intro: string
  steps: { label: string; done: boolean }[]
  current: number
  /** Biten adıma geri dönülebilir */
  onStep: (step: number) => void
}) {
  return (
    <section className="lf-band pb-[5.5rem] sm:pb-[6.5rem]">
      <div className="lf-glow" aria-hidden />
      <div className="lf-glow lf-glow-b" aria-hidden />
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
        <EditorTopBar />
        {/* Sağdaki canlı kart bu alana taşar: geniş ekranda yazı ona yer bırakır */}
        <div className="pt-6 sm:pt-10 lg:max-w-[calc(100%-25rem)]">
          <p className="inline-flex items-center gap-2 text-[0.72rem] font-semibold tracking-[0.14em] text-white/70 uppercase">
            <i className="lf-pulse size-[0.45rem] rounded-full bg-cta" aria-hidden />
            {eyebrow}
          </p>
          {/* key: adım değişince başlık yeniden yükselir */}
          <AnimatedHeading key={heading.flat().join(' ')} heading={heading} />
          <p key={intro} className="lf-in mt-3.5 max-w-[36rem] text-[0.95rem] text-white/70 [--lf-delay:350ms]">
            {intro}
          </p>
          <StepRail steps={steps} current={current} onStep={onStep} />
        </div>
      </div>
    </section>
  )
}

export function AnimatedHeading({ heading, delayMs = 0 }: { heading: Heading; delayMs?: number }) {
  const line = (words: string[], offset: number) =>
    words.map((w, i) => {
      const accent = w.endsWith('*')
      return (
        <span key={i}>
          {i > 0 && ' '}
          <span className="lf-word">
            <span style={{ '--lf-n': offset + i, '--lf-delay': `${delayMs}ms` } as React.CSSProperties} className={cn(accent && 'text-cta')}>
              {accent ? w.slice(0, -1) : w}
            </span>
          </span>
        </span>
      )
    })
  return (
    <h1 className="mt-3 text-[2rem] leading-[1.04] font-semibold tracking-[-0.04em] sm:mt-4 sm:text-[2.75rem] lg:min-h-[2.1em] lg:text-[3.4rem]">
      {line(heading[0], 0)}
      {/* Satır sonundan önce boşluk: metin ve ekran okuyucu iki satırı ayrı kelime okusun ("Yayına hazır") */}{' '}
      <br />
      {line(heading[1], heading[0].length)}
    </h1>
  )
}

/** Adım çizgisi: bulunulan adımın çizgisi yarıya, bitenlerinki sonuna kadar dolar. Biten adıma tıklanır. */
function StepRail({
  steps,
  current,
  onStep,
}: {
  steps: { label: string; done: boolean }[]
  current: number
  onStep: (step: number) => void
}) {
  return (
    <ol aria-label="İlan adımları" className="mt-7 grid max-w-[38rem] grid-cols-3 gap-3 sm:mt-9 sm:gap-5">
      {steps.map((s, i) => {
        const n = i + 1
        const state = n === current ? 'on' : n < current ? 'past' : 'next'
        const label = (
          <span className="flex items-center gap-1.5">
            {state === 'past' && (
              <svg viewBox="0 0 24 24" aria-hidden className="lf-check size-3.5 shrink-0 fill-none stroke-cta stroke-3">
                <path d="m5 12 5 5 9-10" />
              </svg>
            )}
            <span className={cn(state !== 'on' && 'max-sm:sr-only')}>{s.label}</span>
            {state !== 'on' && <span className="text-white/60 sm:hidden">{n}</span>}
          </span>
        )
        return (
          <li
            key={s.label}
            aria-current={state === 'on' ? 'step' : undefined}
            className={cn('text-[0.8rem] font-semibold', state === 'next' ? 'text-white/50' : 'text-white')}
          >
            {state === 'past' ? (
              <button type="button" onClick={() => onStep(n)} className="mb-2 rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-white/50">
                {label}
                <span className="sr-only"> (tamamlandı, geri dön)</span>
              </button>
            ) : (
              <div className="mb-2">{label}</div>
            )}
            <div className="h-0.5 overflow-hidden rounded-full bg-white/15" aria-hidden>
              <i
                className={cn(
                  'block h-full origin-left bg-linear-to-r from-primary to-cta transition-transform duration-900 ease-[cubic-bezier(.22,1,.36,1)]',
                  state === 'past' ? 'scale-x-100' : state === 'on' ? 'scale-x-50' : 'scale-x-0',
                )}
              />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/**
 * İlan kuralları (tasarım kararı 2026-11-29): formun her adımında üst şeritten açılır. Ayrıntısı Kullanım Koşulları'nda.
 * Kural değişirse moderatörün inceleme ölçütleri ve Kullanım Koşulları da birlikte güncellenir.
 */
function RulesDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="rounded-sm font-medium text-white/80 outline-none hover:text-white hover:underline focus-visible:ring-2 focus-visible:ring-white/50">
          İlan kuralları
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>İlan kuralları</DialogTitle>
          <DialogDescription>Kurallara uymayan ilan moderatör tarafından düzeltme için geri gönderilir.</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground marker:font-semibold marker:text-foreground">
          {LISTING_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ol>
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <p className="text-sm text-muted-foreground">
            Ayrıntılar:{' '}
            <Link to="/kullanim-kosullari#ilan-kurallari" target="_blank" className="font-semibold text-foreground underline underline-offset-[.28em] hover:text-primary">
              Kullanım Koşulları
            </Link>
          </p>
          <DialogClose asChild>
            <Button size="lg">Anladım</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const LISTING_RULES = [
  'Her ilan moderatör onayından sonra yayımlanır; inceleme genellikle 1 gün içinde biter.',
  'Yalnız size ait, elinizde bulunan ürünler satılabilir. Fotoğraflar satılan ürünün kendisi olmalıdır.',
  'İlaç, tıbbi malzeme, silah ve yasal olmayan ürünler kabul edilmez. Vasıta ve emlak ilanı verilemez.',
  'Başlık, açıklama ve fotoğraflarda telefon numarası, e-posta ya da adres yazılmaz.',
  'Ürün durumu doğru seçilmeli; ikinci el üründe kusurlar açıklamada belirtilmelidir.',
] as const
