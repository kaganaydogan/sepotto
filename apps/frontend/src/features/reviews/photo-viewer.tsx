import { useEffect, useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from 'lucide-react'
import type { ReviewPhotoView } from '@sepotto/shared'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/**
 * Değerlendirme fotoğrafını büyük gösterir (karar #87). Birden çok fotoğrafta önceki / sonraki düğmeleri ve klavye okları; "2 / 3".
 * Pencere kapanınca odak açan küçük resme döner (dialog bileşeni).
 */
export function PhotoViewer({
  photos,
  start,
  author,
  onClose,
}: {
  photos: ReviewPhotoView[]
  start: number | null
  author: string
  onClose: () => void
}) {
  const [index, setIndex] = useState(start ?? 0)
  const [opened, setOpened] = useState(start)
  // Başka bir küçük resimle açılınca o fotoğraftan başlar
  if (start !== opened) {
    setOpened(start)
    if (start !== null) setIndex(start)
  }
  const many = photos.length > 1
  const go = (step: number) => setIndex((i) => (i + step + photos.length) % photos.length)

  useEffect(() => {
    if (start === null || !many) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, many])

  const photo = photos[index]
  return (
    <Dialog open={start !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="max-w-[min(64rem,calc(100vw-1.5rem))] gap-0 overflow-hidden border-0 bg-transparent p-0 shadow-none sm:max-w-[min(64rem,calc(100vw-3rem))]"
      >
        <DialogTitle className="sr-only">
          {author} adlı alıcının fotoğrafı{many ? `, ${index + 1} / ${photos.length}` : ''}
        </DialogTitle>
        <div className="relative grid place-items-center">
          {photo && (
            <img
              key={photo.id}
              src={photo.url}
              alt=""
              className="max-h-[min(80svh,52rem)] w-auto max-w-full rounded-md bg-black/20 object-contain animate-in fade-in-0 duration-200"
            />
          )}
          <DialogClose
            className="absolute top-3 right-3 grid size-11 place-items-center rounded-full bg-background/95 text-foreground shadow-md transition-colors hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
            aria-label="Kapat"
          >
            <XIcon className="size-5" aria-hidden />
          </DialogClose>
          {many && (
            <>
              <NavButton side="left" label="Önceki fotoğraf" onClick={() => go(-1)} />
              <NavButton side="right" label="Sonraki fotoğraf" onClick={() => go(1)} />
              <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white tabular-nums">
                {index + 1} / {photos.length}
              </span>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function NavButton({ side, label, onClick }: { side: 'left' | 'right'; label: string; onClick: () => void }) {
  const Icon = side === 'left' ? ChevronLeftIcon : ChevronRightIcon
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        'absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-background/95 text-foreground shadow-md transition-colors hover:bg-background',
        'focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none',
        side === 'left' ? 'left-3' : 'right-3',
      )}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  )
}
