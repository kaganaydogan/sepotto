import { useEffect, useRef, useState } from 'react'
import { ImageIcon } from 'lucide-react'
import type { ListingPhotoView } from '@sepotto/shared'
import { PhotoViewer } from '@/components/listing-gallery'
import { cn } from '@/lib/utils'

const two = (n: number) => String(n).padStart(2, '0')

/**
 * İlan Detay fotoğrafları (karar #74). Fotoğraf kesilmez: her biri kendi oranında çizilir.
 * - Geniş ekranda (lg) fotoğraflar alt alta ve büyük; sağdaki satın alma sütunu kayarken yerinde kalır. Fare fotoğrafın
 *   üstünde gezdikçe o bölge büyür (yalnız ince işaretçide: fare / kalem). Altında küçük altyazı: "01 / 03 · Kapak".
 * - Telefonda kenardan kenara, parmakla kaydırılan şerit; altında hangi fotoğrafta olunduğunu gösteren noktalar.
 * Fotoğrafa tıklamak / dokunmak tam ekran görüntüleyiciyi açar (`PhotoViewer`). Stok 0 ise ilk fotoğrafta "Tükendi".
 * İki düzen de DOM'da durur, CSS ile biri gizlenir: aynı adresler tek kez iner, gizli düzendeki tembel resimler hiç inmez.
 */
export function DetailGallery({
  photos,
  title,
  caption,
  soldOut,
}: {
  photos: ListingPhotoView[]
  title: string
  /** Altyazının sağ yanı: "İzmir · 28 Kasım 2026" */
  caption: string
  soldOut: boolean
}) {
  const [viewer, setViewer] = useState<number | null>(null)
  const open = (n: number) => setViewer(n)

  if (photos.length === 0) {
    return (
      <div className="grid aspect-[4/3] place-items-center rounded-md bg-muted text-sm text-muted-foreground max-lg:-mx-4 max-lg:rounded-none sm:max-lg:-mx-6">
        <span className="flex flex-col items-center gap-2">
          <ImageIcon className="size-8" aria-hidden />
          Bu ilanda fotoğraf yok
        </span>
      </div>
    )
  }

  return (
    <>
      <PhotoStack photos={photos} title={title} caption={caption} soldOut={soldOut} onOpen={open} />
      <PhotoStrip photos={photos} title={title} soldOut={soldOut} onOpen={open} />
      <PhotoViewer
        photos={photos}
        title={title}
        index={viewer ?? 0}
        onIndexChange={setViewer}
        open={viewer !== null}
        onOpenChange={(o) => !o && setViewer(null)}
      />
    </>
  )
}

/** Fotoğrafın kendi oranı; çok uzun ya da çok basık fotoğraf makul aralığa sığar (kesilmez, kenarı zeminle dolar) */
const ratioOf = (p: ListingPhotoView) => Math.min(Math.max(p.width / p.height, 3 / 4), 16 / 9)

function SoldOutBadge() {
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center bg-background/55">
      <span className="rounded-full bg-foreground px-4 py-1.5 text-sm font-semibold text-background">Tükendi</span>
    </span>
  )
}

/** Geniş ekran: alt alta fotoğraflar + büyüteç + altyazı */
function PhotoStack({
  photos,
  title,
  caption,
  soldOut,
  onOpen,
}: {
  photos: ListingPhotoView[]
  title: string
  caption: string
  soldOut: boolean
  onOpen: (n: number) => void
}) {
  return (
    <ul className="hidden space-y-5 lg:block" aria-label="Fotoğraflar">
      {photos.map((p, n) => (
        <li key={p.id}>
          <figure className="m-0">
            <Magnifier photo={p} ratio={ratioOf(p)} onClick={() => onOpen(n)} label={`${n + 1}. fotoğrafı tam ekran aç`}>
              <img
                src={p.url}
                alt={`${title} — ${n + 1}. fotoğraf`}
                loading={n === 0 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
                className={cn('size-full object-contain', soldOut && n === 0 && 'grayscale-[.55]')}
              />
              {soldOut && n === 0 && <SoldOutBadge />}
            </Magnifier>
            <figcaption className="mt-1.5 flex justify-between gap-4 text-xs tracking-wide text-muted-foreground tabular-nums">
              <span>
                {two(n + 1)} / {two(photos.length)}
                {n === 0 && ' · Kapak'}
              </span>
              <span className="truncate">{caption}</span>
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  )
}

/**
 * Büyüteç: fare fotoğrafın üstünde gezdikçe resim 2 kat büyür ve imlecin olduğu bölgeyi gösterir. Yalnız ince işaretçide
 * (dokunmatikte büyüteç değil, dokunuş tam ekranı açar). Hareket transform ile (yeniden çizim yok).
 */
function Magnifier({
  photo,
  ratio,
  onClick,
  label,
  children,
}: {
  photo: ListingPhotoView
  ratio: number
  onClick: () => void
  label: string
  children: React.ReactNode
}) {
  const box = useRef<HTMLButtonElement>(null)
  const [origin, setOrigin] = useState<string | null>(null)
  const fine = useFinePointer()
  return (
    <button
      ref={box}
      type="button"
      onClick={onClick}
      aria-label={label}
      data-photo={photo.id}
      style={{ aspectRatio: String(ratio) }}
      onMouseMove={(e) => {
        if (!fine || !box.current) return
        const r = box.current.getBoundingClientRect()
        setOrigin(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`)
      }}
      onMouseLeave={() => setOrigin(null)}
      className="relative block w-full cursor-zoom-in overflow-hidden rounded-md bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span
        className="absolute inset-0 block transition-transform duration-300 ease-[cubic-bezier(.22,1,.36,1)]"
        style={origin ? { transform: 'scale(2.1)', transformOrigin: origin, transitionDuration: '200ms' } : undefined}
      >
        {children}
      </span>
    </button>
  )
}

function useFinePointer() {
  const [fine, setFine] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)')
    const update = () => setFine(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return fine
}

/** Telefon / tablet: kenardan kenara kaydırılan şerit, sayaç ve noktalar */
function PhotoStrip({
  photos,
  title,
  soldOut,
  onOpen,
}: {
  photos: ListingPhotoView[]
  title: string
  soldOut: boolean
  onOpen: (n: number) => void
}) {
  const strip = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const many = photos.length > 1
  const onScroll = () => {
    const el = strip.current
    if (!el) return
    setAt(Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))))
  }
  return (
    <div className="-mx-4 sm:-mx-6 lg:hidden">
      <div className="relative">
        <div
          ref={strip}
          onScroll={onScroll}
          className="flex aspect-[4/3] snap-x snap-mandatory overflow-x-auto bg-muted [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="Fotoğraflar, yana kaydırın"
          role="group"
        >
          {photos.map((p, n) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpen(n)}
              aria-label={`${n + 1}. fotoğrafı tam ekran aç`}
              className="relative h-full w-full shrink-0 snap-start focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
            >
              <img
                src={p.url}
                alt={`${title} — ${n + 1}. fotoğraf`}
                loading={n === 0 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
                className={cn('size-full object-contain', soldOut && 'grayscale-[.55]')}
              />
            </button>
          ))}
        </div>
        {soldOut && <SoldOutBadge />}
        {many && (
          <span className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-foreground/70 px-2.5 py-0.5 text-xs font-semibold text-background tabular-nums">
            {at + 1} / {photos.length}
          </span>
        )}
      </div>
      {many && (
        <div className="flex justify-center gap-1.5 pt-3" aria-hidden>
          {photos.map((p, n) => (
            <span
              key={p.id}
              className={cn(
                'h-1.5 rounded-full transition-all duration-300 ease-[cubic-bezier(.22,1,.36,1)]',
                n === at ? 'w-5 bg-foreground' : 'w-1.5 bg-border',
              )}
            />
          ))}
        </div>
      )}
    </div>
  )
}
