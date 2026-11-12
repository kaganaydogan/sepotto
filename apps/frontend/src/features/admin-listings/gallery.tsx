import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, ImageIcon, Maximize2Icon, XIcon } from 'lucide-react'
import type { ListingPhotoView } from '@sepotto/shared'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/**
 * İnceleme galerisi: büyük fotoğraf (kesilmeden, tamamı görünür) + küçük resimler + tam ekran görüntüleyici.
 * Moderatör fotoğrafın her köşesini görebilmeli (yasaklı içerik, ürünün üstündeki etiket, gizli bilgi...).
 * Klavye: ← → fotoğraf değiştirir, Esc tam ekranı kapatır. İlk fotoğraf kapaktır (karar #39).
 */
export function ListingGallery({ photos, title }: { photos: ListingPhotoView[]; title: string }) {
  const [index, setIndex] = useState(0)
  const [zoom, setZoom] = useState(false)

  if (photos.length === 0) {
    return (
      <div className="grid aspect-[4/3] place-items-center rounded-xl border bg-muted text-sm text-muted-foreground">
        <span className="flex flex-col items-center gap-2">
          <ImageIcon className="size-8" aria-hidden />
          Bu ilanda fotoğraf yok
        </span>
      </div>
    )
  }

  const i = Math.min(index, photos.length - 1)
  const current = photos[i]
  const many = photos.length > 1
  const go = (step: number) => setIndex((i + step + photos.length) % photos.length)
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!many) return
    if (e.key === 'ArrowLeft') go(-1)
    else if (e.key === 'ArrowRight') go(1)
    else return
    e.preventDefault()
  }

  return (
    <div className="space-y-3">
      {/* Büyük fotoğraf: tıklayınca tam ekran */}
      <div
        className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-zinc-950 ring-1 ring-border"
        onKeyDown={onKeyDown}
      >
        <button
          type="button"
          onClick={() => setZoom(true)}
          className="absolute inset-0 cursor-zoom-in focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
          aria-label={`${i + 1}. fotoğrafı tam ekran aç`}
        >
          <img
            src={current.url}
            alt={`${title} — ${i + 1}. fotoğraf`}
            className="absolute inset-0 size-full object-contain"
          />
        </button>
        <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-black/60 px-2 py-1 text-xs font-medium text-white tabular-nums backdrop-blur-sm">
          {i + 1} / {photos.length}
          {i === 0 && <span className="ml-1.5 rounded bg-white/20 px-1">Kapak</span>}
        </span>
        <span className="pointer-events-none absolute top-3 right-3 flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-xs font-medium text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
          <Maximize2Icon className="size-3.5" aria-hidden /> Büyütmek için tıklayın
        </span>
        {many && (
          <>
            <Arrow side="left" onClick={() => go(-1)} />
            <Arrow side="right" onClick={() => go(1)} />
          </>
        )}
      </div>

      {many && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Fotoğraflar">
          {photos.map((p, n) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setIndex(n)}
                aria-label={`${n + 1}. fotoğrafı göster`}
                aria-current={n === i ? 'true' : undefined}
                className={cn(
                  'relative block size-[4.5rem] shrink-0 overflow-hidden rounded-lg ring-2 transition focus-visible:outline-none',
                  n === i ? 'ring-primary' : 'opacity-65 ring-transparent hover:opacity-100 focus-visible:ring-ring',
                )}
              >
                <img src={p.thumbUrl} alt="" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Tam ekran görüntüleyici */}
      <Dialog open={zoom} onOpenChange={setZoom}>
        <DialogContent
          showCloseButton={false}
          onKeyDown={onKeyDown}
          className="h-[calc(100svh-2rem)] max-h-none w-[calc(100vw-2rem)] max-w-none gap-0 overflow-hidden border-0 bg-zinc-950 p-0 sm:max-w-none"
        >
          <DialogTitle className="sr-only">{title} — fotoğraflar</DialogTitle>
          <DialogDescription className="sr-only">Ok tuşlarıyla fotoğraflar arasında geçin, Esc ile kapatın.</DialogDescription>
          <div className="relative min-h-0 flex-1">
            <img
              src={current.url}
              alt={`${title} — ${i + 1}. fotoğraf`}
              className="absolute inset-0 size-full object-contain"
            />
            <span className="absolute top-3 left-3 rounded-md bg-white/15 px-2.5 py-1 text-sm font-medium text-white tabular-nums">
              {i + 1} / {photos.length}
            </span>
            <DialogClose
              className="absolute top-3 right-3 grid size-10 place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              aria-label="Kapat"
            >
              <XIcon className="size-5" aria-hidden />
            </DialogClose>
            {many && (
              <>
                <Arrow side="left" onClick={() => go(-1)} large />
                <Arrow side="right" onClick={() => go(1)} large />
              </>
            )}
          </div>
          {many && (
            <ul className="flex shrink-0 justify-center gap-2 overflow-x-auto bg-black/40 p-3">
              {photos.map((p, n) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setIndex(n)}
                    aria-label={`${n + 1}. fotoğrafı göster`}
                    aria-current={n === i ? 'true' : undefined}
                    className={cn(
                      'block size-14 overflow-hidden rounded-md ring-2 transition focus-visible:outline-none',
                      n === i ? 'ring-white' : 'opacity-50 ring-transparent hover:opacity-100 focus-visible:ring-white/70',
                    )}
                  >
                    <img src={p.thumbUrl} alt="" className="size-full object-cover" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Arrow({ side, onClick, large = false }: { side: 'left' | 'right'; onClick: () => void; large?: boolean }) {
  const Icon = side === 'left' ? ChevronLeftIcon : ChevronRightIcon
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={side === 'left' ? 'Önceki fotoğraf' : 'Sonraki fotoğraf'}
      className={cn(
        'absolute top-1/2 z-10 grid -translate-y-1/2 place-items-center rounded-full bg-white/90 text-zinc-900 shadow-md transition hover:scale-105 hover:bg-white',
        'focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none',
        large ? 'size-12' : 'size-10',
        side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      <Icon className={large ? 'size-6' : 'size-5'} aria-hidden />
    </button>
  )
}
