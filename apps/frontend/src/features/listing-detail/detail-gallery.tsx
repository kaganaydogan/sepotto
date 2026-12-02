import { useEffect, useId, useRef, useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, ImageIcon } from 'lucide-react'
import type { ListingPhotoView } from '@sepotto/shared'
import { PhotoViewer } from '@/components/listing-gallery'
import { cn } from '@/lib/utils'

/**
 * İlan Detay fotoğrafları (karar #79; ilk sürüm #74). Fotoğraf kesilmez (`object-contain`), üstüne hiçbir şey yazılmaz.
 * - Geniş ekranda (lg) tek sahne: boyu ilk ekrana sığacak kadar (genişliğin 3/4'ü ile ekranın kalanından küçük olanı),
 *   sabit olduğu için fotoğraf değişince sayfa kaymaz. Altında küçük resim şeridi ve "3 / 8" sayacı. ← → fotoğraf değiştirir,
 *   Enter ya da tıklama tam ekranı açar. Önceki / sonraki okları yalnız fare üstündeyken ya da odak içerideyken belirir.
 * - Telefonda kenardan kenara, parmakla kaydırılan şerit; altında noktalar ve sayaç.
 * Tam ekran görüntüleyici (`PhotoViewer`) aynı sırayı paylaşır: orada geçilen fotoğraf kapanınca sahnede kalır.
 * İki düzen de DOM'da durur, CSS ile biri gizlenir: aynı adresler tek kez iner, gizli düzendeki tembel resimler hiç inmez.
 */
export function DetailGallery({ photos, title }: { photos: ListingPhotoView[]; title: string }) {
  const [at, setAt] = useState(0)
  const [viewerOpen, setViewerOpen] = useState(false)
  const open = (n: number) => {
    setAt(n)
    setViewerOpen(true)
  }

  if (photos.length === 0) {
    return (
      <div className="grid aspect-[4/3] place-items-center rounded-md bg-muted text-sm text-muted-foreground max-lg:-mx-4 max-lg:rounded-none sm:max-lg:-mx-6 lg:aspect-auto lg:h-[min(28rem,calc(100svh-17.5rem))] lg:min-h-64">
        <span className="flex flex-col items-center gap-2">
          <ImageIcon className="size-8" aria-hidden />
          Bu ilanda fotoğraf yok
        </span>
      </div>
    )
  }

  // İlan açıkken daha az fotoğrafla yenilenebilir (satıcı fotoğraf çıkardı): seçili sıra listenin içinde tutulur, sahne,
  // sayaç, şerit ve tam ekran aynı geçerli fotoğrafı gösterir
  const current = Math.min(at, photos.length - 1)

  return (
    <>
      <PhotoStage photos={photos} title={title} at={current} onAt={setAt} onOpen={open} />
      <PhotoStrip photos={photos} title={title} onOpen={open} at={current} viewerOpen={viewerOpen} />
      <PhotoViewer photos={photos} title={title} index={current} onIndexChange={setAt} open={viewerOpen} onOpenChange={setViewerOpen} />
    </>
  )
}

/** Tarayıcının önbelleğine indirir (sonraki fotoğrafa geçişte boş kare görünmesin) */
const preload = (url: string) => {
  new Image().src = url
}

/** Geniş ekran: sahne + küçük resim şeridi */
function PhotoStage({
  photos,
  title,
  at,
  onAt,
  onOpen,
}: {
  photos: ListingPhotoView[]
  title: string
  at: number
  onAt: (n: number) => void
  onOpen: (n: number) => void
}) {
  const hintId = useId()
  const thumbs = useRef<HTMLUListElement>(null)
  const many = photos.length > 1
  const count = photos.length
  // Sahnedeki fotoğraf seçilen fotoğraf inince değişir: araya boş kare girmez, eski fotoğraf o ana kadar kalır
  const shown = useLoadedIndex(photos, at)

  const go = (step: number) => {
    const next = (at + step + count) % count
    onAt(next)
    // Odak küçük resimdeyse seçilenle birlikte yürür
    const list = thumbs.current
    if (list?.contains(document.activeElement)) list.querySelectorAll('button')[next]?.focus()
  }

  // Seçilen küçük resim şeridin görünen yerine kaydırılır (yalnız şerit kayar, sayfa kaymaz)
  useEffect(() => {
    const list = thumbs.current
    const item = list?.children[at] as HTMLElement | undefined
    if (!list || !item) return
    const left = item.offsetLeft - list.offsetLeft
    if (left < list.scrollLeft) list.scrollLeft = left
    else if (left + item.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left + item.offsetWidth - list.clientWidth
  }, [at])

  const warmNeighbours = () => {
    if (!many) return
    preload(photos[(at + 1) % count].url)
    preload(photos[(at - 1 + count) % count].url)
  }

  return (
    <section
      aria-label="Fotoğraflar"
      aria-describedby={many ? hintId : undefined}
      className="@container hidden lg:block"
      onKeyDown={(e) => {
        if (!many || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
        e.preventDefault()
        go(e.key === 'ArrowLeft' ? -1 : 1)
      }}
      onPointerEnter={warmNeighbours}
      onFocus={warmNeighbours}
    >
      {many && (
        <p id={hintId} className="sr-only">
          Sol ve sağ ok tuşlarıyla fotoğraflar arasında geçin, Enter ile tam ekran açın.
        </p>
      )}
      <div className="group relative h-[min(75cqw,calc(100svh-17.5rem))] min-h-64 overflow-hidden rounded-md bg-muted outline-offset-2 outline-ring has-[[data-stage]:focus-visible]:outline-3 has-[[data-stage]:focus-visible]:outline-solid">
        {/* Odak çizgisi sahnenin DIŞINDA, beyaz zeminde (`has-[[data-stage]…]` yukarıda): fotoğrafın üstünde rengine göre
            kaybolurdu */}
        <button
          type="button"
          data-stage
          onClick={() => onOpen(at)}
          aria-label={`${at + 1}. fotoğrafı tam ekran aç`}
          className="absolute inset-0 block size-full cursor-zoom-in rounded-md outline-none"
        >
          <img
            key={photos[shown].id}
            src={photos[shown].url}
            alt={`${title} — ${shown + 1}. fotoğraf`}
            fetchPriority={shown === 0 ? 'high' : undefined}
            decoding="async"
            draggable={false}
            className={cn('size-full object-contain transition-opacity duration-150', shown !== at && 'opacity-60')}
          />
        </button>
        {many && (
          <>
            <StageArrow side="left" onClick={() => go(-1)} />
            <StageArrow side="right" onClick={() => go(1)} />
          </>
        )}
      </div>

      {many && (
        <div className="mt-3 flex items-center gap-3">
          <p className="w-12 shrink-0 text-[0.8125rem] text-muted-foreground tabular-nums" aria-live="polite" aria-atomic>
            <span className="sr-only">Fotoğraf </span>
            {at + 1} / {count}
          </p>
          <ul ref={thumbs} aria-label="Fotoğraf seçimi" className="flex min-w-0 gap-2 overflow-x-auto p-0.5 [scrollbar-width:thin]">
            {photos.map((p, n) => (
              <li key={p.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onAt(n)}
                  onPointerEnter={() => preload(p.url)}
                  aria-label={`${n + 1}. fotoğrafı göster`}
                  aria-current={n === at ? 'true' : undefined}
                  className={cn(
                    'block size-16 overflow-hidden rounded-[0.3rem] bg-muted outline-none transition-opacity duration-150',
                    'focus-visible:ring-3 focus-visible:ring-ring/60',
                    n === at ? 'ring-2 ring-primary' : 'opacity-60 ring-1 ring-border hover:opacity-100',
                  )}
                >
                  <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

/**
 * `at` fotoğrafı inip çözülünce onun sırasını döndürür; o zamana kadar ekrandakini. Hızlı art arda geçişte yalnız son
 * istenen gösterilir (eski yükleme sonradan bitse de sahneyi geri almaz).
 */
function useLoadedIndex(photos: ListingPhotoView[], at: number) {
  const [shown, setShown] = useState(at)
  useEffect(() => {
    let live = true
    const img = new Image()
    img.src = photos[at].url
    // Çözülemese de geçilir (bozuk dosyada tarayıcı kendi boş kutusunu gösterir, sahne takılı kalmaz)
    img
      .decode()
      .catch(() => {})
      .finally(() => {
        if (live) setShown(at)
      })
    return () => {
      live = false
    }
  }, [photos, at])
  return Math.min(shown, photos.length - 1)
}

/** Sahnenin kenarındaki ok: fare üstündeyken ya da odak içerideyken görünür; dokunmatik ekranda hep görünür */
function StageArrow({ side, onClick }: { side: 'left' | 'right'; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeftIcon : ChevronRightIcon
  return (
    <button
      type="button"
      // Klavyede ← → ve küçük resimler aynı işi görür; sekme sırasını uzatmasın
      tabIndex={-1}
      onClick={onClick}
      aria-label={side === 'left' ? 'Önceki fotoğraf' : 'Sonraki fotoğraf'}
      className={cn(
        'absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-md bg-card/95 text-foreground shadow-[0_0_0_1px_var(--border)] transition-opacity duration-150',
        'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-card pointer-coarse:opacity-100',
        side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  )
}

/**
 * Telefon / tablet: kenardan kenara kaydırılan şerit; altında noktalar ve sayaç. Tam ekranda geçilen fotoğraf, görüntüleyici
 * kapanınca şeritte de görünür (geniş ekrandaki sahne gibi).
 */
function PhotoStrip({
  photos,
  title,
  onOpen,
  at: viewerAt,
  viewerOpen,
}: {
  photos: ListingPhotoView[]
  title: string
  onOpen: (n: number) => void
  at: number
  viewerOpen: boolean
}) {
  const strip = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    const el = strip.current
    if (viewerOpen || !el) return
    el.scrollTo({ left: viewerAt * el.clientWidth, behavior: 'instant' })
  }, [viewerOpen, viewerAt])
  const many = photos.length > 1
  const onScroll = () => {
    const el = strip.current
    if (!el) return
    setAt(Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))))
  }
  return (
    <div className="-mx-4 sm:-mx-6 lg:hidden">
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
            className="relative h-full w-full shrink-0 snap-start outline-none focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring focus-visible:outline-solid"
          >
            <img
              src={p.url}
              alt={`${title} — ${n + 1}. fotoğraf`}
              loading={n === 0 ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              className="size-full object-contain"
            />
          </button>
        ))}
      </div>
      {many && (
        <div className="flex items-center justify-center gap-3 px-4 pt-3 sm:px-6">
          <span className="flex gap-1.5" aria-hidden>
            {photos.map((p, n) => (
              <span
                key={p.id}
                className={cn(
                  'h-1.5 rounded-full transition-all duration-300 ease-[cubic-bezier(.22,1,.36,1)]',
                  n === at ? 'w-5 bg-foreground' : 'w-1.5 bg-border',
                )}
              />
            ))}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            <span className="sr-only">Fotoğraf </span>
            {at + 1} / {photos.length}
          </span>
        </div>
      )}
    </div>
  )
}
