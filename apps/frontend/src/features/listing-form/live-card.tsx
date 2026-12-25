import { useEffect, useRef, useState } from 'react'
import { CameraIcon } from 'lucide-react'
import { formatPrice } from '@sepotto/shared'
import { categoryPhoto } from '@/features/home/home-images'
import { cn } from '@/lib/utils'

/**
 * Canlı ilan kartı (yeni tasarım): kullanıcı yazdıkça ilanın aramada nasıl görüneceğini gösterir. Düzeni ilan kartıyla
 * (`features/search/listing-tile.tsx`) aynıdır: fotoğraf, fiyat, başlık, alt satır. Ek olarak doluluk halkası.
 * Geniş ekranda hafif eğik durur ve fareyi takip eder; telefonda düz.
 */
export interface CardContent {
  coverUrl: string | null
  /** Fotoğraf yokken soluk yer tutucu olarak gösterilecek kategori (seçildiyse) */
  rootName: string | null
  categoryName: string | null
  /** Sayı ve geçerliyse fiyat; değilse iskelet */
  price: number | null
  title: string
  conditionLabel: string | null
  meta: string
}

export function LiveCard({ card, done, total, tilt = true }: { card: CardContent; done: number; total: number; tilt?: boolean }) {
  const ref = useTilt(tilt)
  const ratio = total ? done / total : 0
  return (
    <div className="[perspective:1400px]">
      <div ref={ref} className={cn(tilt && 'lf-tilt')}>
        <ListingCardFace card={card}>
          <div className="mt-3.5 flex items-center justify-between gap-4 border-t pt-3.5">
            <ReadyRing ratio={ratio} label={`${done} / ${total} zorunlu bilgi tamam`} />
            <span className="truncate text-[0.7rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{card.categoryName}</span>
          </div>
        </ListingCardFace>
      </div>
    </div>
  )
}

/** Kartın yüzü: canlı kartta, bitiş sahnesinde ve durum ekranında aynı. */
export function ListingCardFace({
  card,
  badge,
  children,
  label = 'Aramada böyle görünür',
}: {
  card: CardContent
  /** Sağ üst köşedeki rozet (ör. "Onay bekliyor") */
  badge?: string
  children?: React.ReactNode
  label?: string | null
}) {
  const placeholder = !card.coverUrl && card.rootName ? categoryPhoto(card.rootName) : undefined
  return (
    <div className="overflow-hidden rounded-xl bg-card text-card-foreground lf-card ring-1 ring-foreground/5">
      <div className={cn('relative aspect-[4/3] overflow-hidden bg-muted', !card.coverUrl && !placeholder && 'lf-shimmer')}>
        {card.coverUrl ? (
          <img key={card.coverUrl} src={card.coverUrl} alt="" className="lf-photo-in absolute inset-0 size-full object-cover" />
        ) : (
          <>
            {placeholder && <img key={placeholder} src={placeholder} alt="" className="lf-photo-in absolute inset-0 size-full object-cover opacity-30 grayscale-[.25]" />}
            <span className={cn('absolute flex items-center gap-1.5 text-[0.78rem] font-semibold text-muted-foreground', placeholder ? 'inset-x-3.5 bottom-3' : 'inset-0 justify-center')}>
              <CameraIcon className="size-4" aria-hidden />
              {placeholder ? 'Fotoğrafınız burada görünecek' : 'Kapak fotoğrafı'}
            </span>
          </>
        )}
        {card.conditionLabel && (
          <span key={card.conditionLabel} className="lf-pop absolute top-2.5 left-2.5 rounded-full bg-white/92 px-2.5 py-0.5 text-[0.72rem] font-semibold text-foreground backdrop-blur">
            {card.conditionLabel}
          </span>
        )}
        {badge && <span className="absolute top-2.5 right-2.5 rounded-full bg-cta px-2.5 py-0.5 text-[0.72rem] font-bold text-cta-foreground">{badge}</span>}
      </div>
      <div className="p-4 pt-3.5">
        {label && <p className="mb-1.5 text-[0.68rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{label}</p>}
        {card.price !== null ? (
          <CountUpPrice value={card.price} />
        ) : (
          <span role="img" className="lf-shimmer block h-6 w-2/5 rounded" aria-label="Fiyat yazılmadı" />
        )}
        {card.title ? (
          <p className="mt-0.5 line-clamp-2 min-h-[2.7em] text-[0.92rem] leading-[1.35] break-words">{card.title}</p>
        ) : (
          <span role="img" className="mt-2 block min-h-[2.2em] space-y-1.5" aria-label="Başlık yazılmadı">
            <span className="lf-shimmer block h-2.5 rounded" />
            <span className="lf-shimmer block h-2.5 w-3/5 rounded" />
          </span>
        )}
        <p className="mt-1.5 min-h-[1.2em] truncate text-[0.8rem] text-muted-foreground">{card.meta}</p>
        {children}
      </div>
    </div>
  )
}

/** Fiyat değişince eski değerden yenisine sayarak gelir (0,6 sn). Ekran okuyucu son değeri okur. */
function CountUpPrice({ value }: { value: number }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = from.current
    if (start === value) return
    const t0 = performance.now()
    let raf = 0
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 600)
      const eased = 1 - (1 - p) ** 3
      setShown(Math.round(start + (value - start) * eased))
      if (p < 1) raf = requestAnimationFrame(step)
      else from.current = value
    }
    raf = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(raf)
      from.current = value
    }
  }, [value])
  return (
    <p className="text-[1.45rem] leading-tight font-bold tracking-[-0.02em] tabular-nums">
      <span aria-hidden>{formatPrice(shown, 'TRY')}</span>
      <span className="sr-only">{formatPrice(value, 'TRY')}</span>
    </p>
  )
}

/** Doluluk halkası: tamamlanınca sarıya döner. */
function ReadyRing({ ratio, label }: { ratio: number; label: string }) {
  const full = ratio >= 1
  return (
    <div className="flex items-center gap-2.5 text-[0.78rem] text-muted-foreground">
      <svg viewBox="0 0 36 36" className="size-9 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="16" className="fill-none stroke-muted stroke-[3.5]" />
        <circle
          cx="18"
          cy="18"
          r="16"
          strokeDasharray={100.5}
          strokeDashoffset={100.5 * (1 - ratio)}
          strokeLinecap="round"
          className={cn('fill-none stroke-[3.5] transition-[stroke-dashoffset,stroke] duration-900 ease-[cubic-bezier(.22,1,.36,1)]', full ? 'stroke-cta' : 'stroke-primary')}
        />
      </svg>
      <span>
        <b className="block text-[0.95rem] text-foreground tabular-nums">%{Math.round(ratio * 100)}</b>
        hazır
      </span>
      <span className="sr-only">{label}</span>
    </div>
  )
}

/** Geniş ekranda kart fareyi hafifçe takip eder (kare başına bir hesap). Dokunmatik ekranda ve dar ekranda kapalı. */
function useTilt(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!enabled || !window.matchMedia('(pointer: fine) and (min-width: 64rem)').matches) return
    let raf = 0
    const onMove = (e: PointerEvent) => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const x = e.clientX / window.innerWidth - 0.5
        const y = e.clientY / window.innerHeight - 0.5
        ref.current?.style.setProperty('--lf-ry', `${-9 + x * 8}deg`)
        ref.current?.style.setProperty('--lf-rx', `${5 - y * 6}deg`)
      })
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(raf)
    }
  }, [enabled])
  return ref
}
