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
 * İlan formunun üst alanı (yeni tasarım): vitrinin dilinde fotoğraf (karar #99); sade şerit (logo, kurallar,
 * geri dönüş), kelime kelime yükselen başlık ve adım çizgisi. Sayfa site menüsüz "odak ekranı"dır (rota handle.focus).
 */

/** Başlık: her satır kelimelerden oluşur; sonu "*" ile biten kelime marka yeşiliyle vurgulanır ("tanıtın.*"). */
export type Heading = [string[], string[]]

/** Fotoğrafın üstünde de okunan açık cam kapsül */
const PILL =
  'inline-flex h-9 items-center rounded-full bg-card/80 font-semibold whitespace-nowrap backdrop-blur-md transition-colors outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/50'

export function EditorTopBar() {
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5 sm:min-h-17">
      <Link to="/" aria-label="Sepotto ana sayfa" className="rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <BrandLogo className="h-7 sm:h-8" />
      </Link>
      <div className="flex flex-wrap items-center gap-2 text-sm max-[22.4rem]:gap-1.5 max-[22.4rem]:text-xs">
        <RulesDialog />
        <Link
          to="/ilanlarim"
          className={cn(PILL, 'gap-1 pr-3.5 pl-2.5 max-[22.4rem]:pr-2.5 max-[22.4rem]:pl-1.5')}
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
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
        <EditorTopBar />
        {/* Sağdaki canlı kart bu alana taşar: geniş ekranda yazı ona yer bırakır */}
        <div className="pt-6 sm:pt-10 lg:max-w-[calc(100%-25rem)]">
          <p className="inline-flex items-center gap-2 text-[0.72rem] font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            <i className="lf-pulse size-[0.45rem] rounded-full bg-cta" aria-hidden />
            {eyebrow}
          </p>
          {/* key: adım değişince başlık yeniden yükselir */}
          <AnimatedHeading key={heading.flat().join(' ')} heading={heading} />
          <p key={intro} className="lf-in mt-3.5 max-w-[27rem] text-[0.95rem] text-muted-foreground [--lf-delay:350ms]">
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
            <span style={{ '--lf-n': offset + i, '--lf-delay': `${delayMs}ms` } as React.CSSProperties} className={cn(accent && 'text-primary')}>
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
    <ol aria-label="İlan adımları" className="mt-7 grid max-w-[32rem] grid-cols-3 gap-3 sm:mt-9 sm:gap-5">
      {steps.map((s, i) => {
        const n = i + 1
        const state = n === current ? 'on' : n < current ? 'past' : 'next'
        const label = (
          <span className="flex items-center gap-1.5">
            {state === 'past' && (
              <svg viewBox="0 0 24 24" aria-hidden className="lf-check size-3.5 shrink-0 fill-none stroke-primary stroke-3">
                <path d="m5 12 5 5 9-10" />
              </svg>
            )}
            <span className={cn(state !== 'on' && 'max-sm:sr-only')}>{s.label}</span>
            {state !== 'on' && <span className="sm:hidden">{n}</span>}
          </span>
        )
        return (
          <li
            key={s.label}
            aria-current={state === 'on' ? 'step' : undefined}
            className={cn('text-[0.8rem] font-semibold', state === 'next' && 'text-muted-foreground')}
          >
            {state === 'past' ? (
              <button type="button" onClick={() => onStep(n)} className="mb-2 rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                {label}
                <span className="sr-only"> (tamamlandı, geri dön)</span>
              </button>
            ) : (
              <div className="mb-2">{label}</div>
            )}
            <div className="h-0.5 overflow-hidden rounded-full bg-foreground/12" aria-hidden>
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
        <button type="button" className={cn(PILL, 'cursor-pointer px-3.5 max-[22.4rem]:px-2.5')}>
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
