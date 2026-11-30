import { useRef } from 'react'
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from 'lucide-react'
import type { ListingPhotoView } from '@sepotto/shared'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/**
 * Tam ekran fotoğraf görüntüleyici: ok tuşları ve parmakla kaydırma, altta küçük resimler, Esc / Kapat. Moderatör incelemesinin
 * fotoğraf ızgarası ve İlan Detay'ın fotoğraf sütunu aynı görüntüleyiciyi kullanır.
 */
export function PhotoViewer({
  photos,
  title,
  index,
  onIndexChange,
  open,
  onOpenChange,
}: {
  photos: ListingPhotoView[]
  title: string
  index: number
  onIndexChange: (index: number) => void
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const swipeStart = useRef<number | null>(null)
  if (photos.length === 0) return null
  const i = Math.min(Math.max(index, 0), photos.length - 1)
  const current = photos[i]
  const many = photos.length > 1
  const go = (step: number) => onIndexChange((i + step + photos.length) % photos.length)
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!many) return
    if (e.key === 'ArrowLeft') go(-1)
    else if (e.key === 'ArrowRight') go(1)
    else return
    e.preventDefault()
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        onKeyDown={onKeyDown}
        className="h-[calc(100svh-2rem)] max-h-none w-[calc(100vw-2rem)] max-w-none gap-0 overflow-hidden border-0 bg-zinc-950 p-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">{title} — fotoğraflar</DialogTitle>
        <DialogDescription className="sr-only">Ok tuşlarıyla fotoğraflar arasında geçin, Esc ile kapatın.</DialogDescription>
        <div
          className="relative min-h-0 flex-1 touch-pan-y"
          onPointerDown={(e) => {
            swipeStart.current = e.pointerType === 'touch' ? e.clientX : null
          }}
          onPointerUp={(e) => {
            const start = swipeStart.current
            swipeStart.current = null
            if (!many || start === null) return
            const dx = e.clientX - start
            if (Math.abs(dx) >= 40) go(dx < 0 ? 1 : -1)
          }}
          onPointerCancel={() => {
            swipeStart.current = null
          }}
        >
          <img
            src={current.url}
            alt={`${title} — ${i + 1}. fotoğraf`}
            draggable={false}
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
                  onClick={() => onIndexChange(n)}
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
