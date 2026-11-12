import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeftIcon, ArrowRightIcon, ImagePlusIcon, Loader2Icon, StarIcon, Trash2Icon } from 'lucide-react'
import type { ListingLimits, MyListing } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { listingApi } from './queries'

interface Props {
  listing: MyListing | null
  limits: ListingLimits
  /** Fotoğraf eklemek için ilanın sunucuda var olması gerekir: yoksa taslağı kaydedip kimliğini döndürür. */
  ensureListingId: () => Promise<string | null>
  onChange: (listing: MyListing) => void
  error?: string | null
  disabled?: boolean
}

interface Pending {
  key: string
  name: string
  preview: string
}

const TYPE_NAMES: Record<string, string> = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WEBP' }

/**
 * Fotoğraflar: ekle (seç veya sürükle-bırak), kaldır, sırala, kapak seç.
 * Tarayıcıdaki tür/boyut kontrolü yalnız kolaylık içindir; asıl kontrolü sunucu dosyanın içeriğine bakarak yapar.
 * Dosyalar sırayla yüklenir: seçilen sıra korunur ve sunucu aynı anda tek dosyayla uğraşır.
 */
export function PhotoManager({ listing, limits, ensureListingId, onChange, error, disabled }: Props) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Pending[]>([])
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const photos = listing?.photos ?? []
  const used = photos.length + pending.length
  const full = used >= limits.maxPhotos
  const typeNames = limits.allowedPhotoTypes.map((t) => TYPE_NAMES[t] ?? t).join(', ')

  // Önizleme adresleri bellekte yer tutar: bileşen kapanınca serbest bırak
  const previews = useRef<string[]>([])
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), [])

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list)
    const room = limits.maxPhotos - used
    if (files.length > room) {
      toast.error(
        room > 0
          ? `En fazla ${limits.maxPhotos} fotoğraf eklenebilir; ilk ${room} tanesi eklenecek.`
          : `En fazla ${limits.maxPhotos} fotoğraf eklenebilir.`,
      )
    }
    const accepted = files.slice(0, Math.max(0, room)).filter((f) => {
      if (!limits.allowedPhotoTypes.includes(f.type)) {
        toast.error(`${f.name}: yalnız ${typeNames} fotoğraf yüklenebilir.`)
        return false
      }
      if (f.size > limits.maxPhotoSizeMb * 1024 * 1024) {
        toast.error(`${f.name}: fotoğraf en fazla ${limits.maxPhotoSizeMb} MB olabilir.`)
        return false
      }
      return true
    })
    if (accepted.length === 0) return

    const items = accepted.map((f) => {
      const preview = URL.createObjectURL(f)
      previews.current.push(preview)
      return { key: crypto.randomUUID(), name: f.name, preview, file: f }
    })
    setPending((p) => [...p, ...items])
    setBusy(true)
    try {
      const id = await ensureListingId()
      if (!id) return // taslak kaydedilemedi (formdaki hata gösterildi)
      for (const item of items) {
        try {
          onChange(await listingApi.addPhoto(id, item.file))
        } catch (e) {
          toast.error(`${item.name}: ${e instanceof Error ? e.message : 'yüklenemedi'}`)
        } finally {
          setPending((p) => p.filter((x) => x.key !== item.key))
        }
      }
    } finally {
      setPending((p) => p.filter((x) => !items.some((i) => i.key === x.key)))
      setBusy(false)
    }
  }

  async function run(action: () => Promise<MyListing>, success?: string) {
    setBusy(true)
    try {
      onChange(await action())
      if (success) toast.success(success)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'İşlem yapılamadı')
    } finally {
      setBusy(false)
    }
  }

  function move(index: number, delta: -1 | 1) {
    if (!listing) return
    const order = photos.map((p) => p.id)
    const [item] = order.splice(index, 1)
    order.splice(index + delta, 0, item)
    const coverId = photos.find((p) => p.isCover)?.id ?? order[0]
    void run(() => listingApi.reorderPhotos(listing.id, { order, coverId }))
  }

  function makeCover(photoId: string) {
    if (!listing) return
    void run(
      () => listingApi.reorderPhotos(listing.id, { order: photos.map((p) => p.id), coverId: photoId }),
      'Kapak fotoğrafı değişti',
    )
  }

  const locked = disabled || busy

  return (
    <div className="space-y-3">
      <ul
        className={cn(
          'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4',
          error && 'rounded-xl p-1 ring-3 ring-destructive/20',
        )}
        aria-label="Eklenen fotoğraflar"
      >
        {photos.map((p, i) => (
          <li key={p.id} className="overflow-hidden rounded-xl border bg-card">
            <div className="relative aspect-[4/3] bg-muted">
              <img src={p.thumbUrl} alt={`${i + 1}. fotoğraf`} className="size-full object-cover" loading="lazy" />
              <span className="absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white tabular-nums">
                {i + 1}
              </span>
              {p.isCover && (
                <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-cta px-1.5 py-0.5 text-xs font-semibold text-cta-foreground">
                  <StarIcon className="size-3 fill-current" aria-hidden />
                  Kapak
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-1 p-1.5">
              <div className="flex">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={locked || i === 0}
                  onClick={() => move(i, -1)}
                  aria-label={`${i + 1}. fotoğrafı öne al`}
                  title="Öne al"
                >
                  <ArrowLeftIcon aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={locked || i === photos.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`${i + 1}. fotoğrafı geriye al`}
                  title="Geriye al"
                >
                  <ArrowRightIcon aria-hidden />
                </Button>
              </div>
              <div className="flex">
                {!p.isCover && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={locked}
                    onClick={() => makeCover(p.id)}
                    aria-label={`${i + 1}. fotoğrafı kapak yap`}
                    title="Kapak yap"
                  >
                    <StarIcon aria-hidden />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={locked}
                  onClick={() => listing && void run(() => listingApi.removePhoto(listing.id, p.id), 'Fotoğraf kaldırıldı')}
                  aria-label={`${i + 1}. fotoğrafı kaldır`}
                  title="Kaldır"
                >
                  <Trash2Icon aria-hidden />
                </Button>
              </div>
            </div>
          </li>
        ))}

        {pending.map((p) => (
          <li key={p.key} className="overflow-hidden rounded-xl border bg-card" aria-busy>
            <div className="relative aspect-[4/3] bg-muted">
              <img src={p.preview} alt="" className="size-full object-cover opacity-50" />
              <span className="absolute inset-0 grid place-items-center">
                <Loader2Icon className="size-6 animate-spin text-primary" aria-hidden />
              </span>
            </div>
            <p className="truncate p-2.5 text-xs text-muted-foreground">Yükleniyor: {p.name}</p>
          </li>
        ))}

        {!full && (
          <li>
            <label
              htmlFor={inputId}
              onDragOver={(e) => {
                e.preventDefault()
                if (!locked) setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(false)
                if (!locked) void addFiles(e.dataTransfer.files)
              }}
              className={cn(
                'flex aspect-[4/3] h-full min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center transition-colors',
                'focus-within:ring-3 focus-within:ring-ring/50 hover:border-primary/50 hover:bg-primary/4',
                dragging ? 'border-primary bg-primary/8' : 'border-primary/25 bg-card',
                locked && 'pointer-events-none opacity-60',
              )}
            >
              <span className="grid size-10 place-items-center rounded-full bg-primary/8 text-primary">
                <ImagePlusIcon className="size-5" aria-hidden />
              </span>
              <span className="text-sm font-semibold text-primary">Fotoğraf ekle</span>
              <span className="text-xs text-muted-foreground">veya buraya sürükleyin</span>
              <input
                ref={inputRef}
                id={inputId}
                type="file"
                accept={limits.allowedPhotoTypes.join(',')}
                multiple
                disabled={locked}
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files) void addFiles(e.target.files)
                  e.target.value = '' // aynı dosya yeniden seçilebilsin
                }}
              />
            </label>
          </li>
        )}
      </ul>

      <p className="text-xs text-muted-foreground">
        {used}/{limits.maxPhotos} fotoğraf · {typeNames} · her biri en fazla {limits.maxPhotoSizeMb} MB. Kapak fotoğrafı
        aramada ve ana sayfada ilk görünendir. Fotoğraflardaki konum bilgisi otomatik silinir.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
