import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GripIcon,
  ImagePlusIcon,
  Loader2Icon,
  StarIcon,
  Trash2Icon,
  UploadCloudIcon,
} from 'lucide-react'
import type { ListingLimits, ListingPhotoView } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Ekrandaki fotoğraf. `isNew`: yayındaki ilanın düzenlemesinde eklendi, kaydedilince ilana geçer. */
export type PhotoItem = ListingPhotoView & { isNew?: boolean }

/**
 * Fotoğraf işlemlerini kim yapar? Taslak/reddedilen/pasif ilanda her işlem hemen sunucuya yazılır; yayındaki ilanın
 * düzenlemesinde ise yalnız ekranda tutulur ve "Kaydet ve onaya gönder" ile birlikte uygulanır (listing-editor.tsx).
 * Hata olursa fırlatırlar; mesajı burada gösterilir.
 */
export interface PhotoActions {
  /** Fotoğraf eklemek için ilanın sunucuda var olması gerekir: yoksa taslağı kaydedip kimliğini döndürür. */
  ensureListingId: () => Promise<string | null>
  upload: (listingId: string, file: File) => Promise<void>
  remove: (photoId: string) => Promise<void>
  /** Yeni sıra; ilk sıradaki kapak olur */
  reorder: (order: string[]) => Promise<void>
}

interface Props {
  photos: PhotoItem[]
  limits: ListingLimits
  actions: PhotoActions
  error?: string | null
  disabled?: boolean
  /** Fotoğrafların altındaki bilgi (ör. "değişiklikler kaydedince uygulanır") */
  note?: React.ReactNode
}

interface Pending {
  key: string
  name: string
  preview: string
}

const TYPE_NAMES: Record<string, string> = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WEBP' }

/**
 * Fotoğraflar: ekle (seç veya sürükle-bırak), kaldır, sırala, kapak seç.
 *
 * Kural (karar #39): **kapak her zaman ilk fotoğraftır**. "Kapak yap" fotoğrafı başa alır; başa taşınan fotoğraf
 * kapak olur. Böylece aramada görünen fotoğraf ile listedeki ilk fotoğraf hep aynıdır.
 * Sıralama: masaüstünde sürükle-bırak, her yerde ok düğmeleri (klavye ve dokunmatik ekran için).
 * Tarayıcıdaki tür/boyut kontrolü yalnız kolaylıktır; asıl kontrolü sunucu dosyanın içeriğine bakarak yapar.
 */
export function PhotoManager({ photos, limits, actions, error, disabled, note }: Props) {
  const inputId = useId()
  const [pending, setPending] = useState<Pending[]>([])
  const [busy, setBusy] = useState(false)
  const [fileOver, setFileOver] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const used = photos.length + pending.length
  const full = used >= limits.maxPhotos
  const typeNames = limits.allowedPhotoTypes.map((t) => TYPE_NAMES[t] ?? t).join(', ')
  const locked = disabled || busy

  // Önizleme adresleri (yüklenirken gösterilen yerel kopya) bellekte yer tutar: yükleme bitince hemen,
  // bileşen kapanırsa kalanların hepsi serbest bırakılır
  const previews = useRef(new Set<string>())
  useEffect(() => {
    const open = previews.current
    return () => open.forEach((u) => URL.revokeObjectURL(u))
  }, [])
  const releasePreview = (url: string) => {
    URL.revokeObjectURL(url)
    previews.current.delete(url)
  }

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list)
    if (files.length === 0) return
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
      previews.current.add(preview)
      return { key: crypto.randomUUID(), name: f.name, preview, file: f }
    })
    setPending((p) => [...p, ...items])
    setBusy(true)
    try {
      const id = await actions.ensureListingId()
      if (!id) return // taslak kaydedilemedi (formdaki hata gösterildi)
      let added = 0
      for (const item of items) {
        try {
          await actions.upload(id, item.file)
          added++
        } catch (e) {
          toast.error(`${item.name}: ${e instanceof Error ? e.message : 'yüklenemedi'}`)
        } finally {
          setPending((p) => p.filter((x) => x.key !== item.key))
          releasePreview(item.preview)
        }
      }
      if (added > 0) toast.success(added === 1 ? 'Fotoğraf eklendi' : `${added} fotoğraf eklendi`)
    } finally {
      // Taslak kaydedilemediyse hiç yüklenmeyenler de temizlenir
      setPending((p) => p.filter((x) => !items.some((i) => i.key === x.key)))
      items.forEach((i) => releasePreview(i.preview))
      setBusy(false)
    }
  }

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true)
    try {
      await action()
      if (success) toast.success(success)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'İşlem yapılamadı')
    } finally {
      setBusy(false)
    }
  }

  /** Fotoğrafı `from` sırasından `to` sırasına taşır. İlk sıradaki her zaman kapak olur. */
  function moveTo(from: number, to: number, success?: string) {
    if (from === to) return
    const order = photos.map((p) => p.id)
    const [item] = order.splice(from, 1)
    order.splice(to, 0, item)
    void run(() => actions.reorder(order), success)
  }

  function onTileDrop(e: React.DragEvent, index: number) {
    e.preventDefault()
    setOverIndex(null)
    if (dragIndex !== null) {
      moveTo(dragIndex, index, index === 0 ? 'Kapak fotoğrafı değişti' : undefined)
    } else if (e.dataTransfer.files.length > 0 && !locked) {
      void addFiles(e.dataTransfer.files)
    }
    setDragIndex(null)
  }

  const fileInput = (
    <input
      id={inputId}
      type="file"
      accept={limits.allowedPhotoTypes.join(',')}
      multiple
      disabled={locked || full}
      className="sr-only"
      onChange={(e) => {
        if (e.target.files) void addFiles(e.target.files)
        e.target.value = '' // aynı dosya yeniden seçilebilsin
      }}
    />
  )

  const dropHandlers = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      if (!locked && dragIndex === null) setFileOver(true)
    },
    onDragLeave: () => setFileOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setFileOver(false)
      if (!locked && dragIndex === null) void addFiles(e.dataTransfer.files)
    },
  }

  const footer = (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground tabular-nums">
          {used}/{limits.maxPhotos}
        </span>{' '}
        fotoğraf · {typeNames} · her biri en fazla {limits.maxPhotoSizeMb} MB · konum bilgisi otomatik silinir
      </p>
      {note}
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  )

  // ── Hiç fotoğraf yok: geniş bırakma alanı ──
  if (photos.length === 0 && pending.length === 0) {
    return (
      <div className="space-y-3">
        <label
          htmlFor={inputId}
          {...dropHandlers}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-3 rounded-md border border-dashed border-input px-6 py-12 text-center transition-colors',
            'focus-within:ring-3 focus-within:ring-ring/50 hover:border-foreground hover:bg-card',
            fileOver ? 'border-foreground bg-card' : 'bg-muted/50',
            error && 'border-destructive/60 bg-destructive/[0.03]',
            locked && 'pointer-events-none opacity-60',
          )}
        >
          <UploadCloudIcon className="size-7 text-muted-foreground" aria-hidden />
          <span>
            <span className="block font-semibold">Fotoğrafları buraya sürükleyip bırakın</span>
            <span className="mt-1 block text-sm text-muted-foreground">
              ya da <span className="font-semibold text-foreground underline decoration-1 underline-offset-[.28em]">bilgisayarınızdan seçin</span>{' '}
              · birden fazla seçebilirsiniz
            </span>
          </span>
          {fileInput}
        </label>
        <Tip />
        {footer}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <ul
        className={cn(
          'grid grid-cols-2 gap-3 sm:grid-cols-4',
          error && 'rounded-2xl p-1.5 ring-2 ring-destructive/40',
        )}
        aria-label="Eklenen fotoğraflar. İlk fotoğraf kapaktır."
      >
        {photos.map((p, i) => (
          <PhotoTile
            key={p.id}
            photo={p}
            index={i}
            count={photos.length}
            locked={locked}
            dragging={dragIndex === i}
            over={overIndex === i && dragIndex !== null && dragIndex !== i}
            onDragStart={() => setDragIndex(i)}
            onDragEnd={() => {
              setDragIndex(null)
              setOverIndex(null)
            }}
            onDragOver={(e) => {
              e.preventDefault()
              if (dragIndex !== null) setOverIndex(i)
            }}
            onDrop={(e) => onTileDrop(e, i)}
            onMove={(delta) => moveTo(i, i + delta, i + delta === 0 ? 'Kapak fotoğrafı değişti' : undefined)}
            onMakeCover={() => moveTo(i, 0, 'Kapak fotoğrafı değişti')}
            onRemove={() => void run(() => actions.remove(p.id), 'Fotoğraf kaldırıldı')}
          />
        ))}

        {pending.map((p) => (
          <li key={p.key} className="relative aspect-[4/3] overflow-hidden rounded-xl bg-muted ring-1 ring-border" aria-busy>
            <img src={p.preview} alt="" className="size-full object-cover opacity-40" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-primary">
              <Loader2Icon className="size-6 animate-spin" aria-hidden />
              Yükleniyor
            </span>
            <span className="sr-only">Yükleniyor: {p.name}</span>
          </li>
        ))}

        {!full && (
          <li className="aspect-[4/3]">
            <label
              htmlFor={inputId}
              {...dropHandlers}
              className={cn(
                'flex size-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed p-3 text-center transition-colors',
                'focus-within:ring-3 focus-within:ring-ring/50 hover:border-primary/50 hover:bg-primary/[0.03]',
                fileOver ? 'border-primary bg-primary/8' : 'border-primary/25',
                locked && 'pointer-events-none opacity-60',
              )}
            >
              <ImagePlusIcon className="size-6 text-primary" aria-hidden />
              <span className="text-sm font-semibold text-primary">Fotoğraf ekle</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {limits.maxPhotos - used} yer kaldı
              </span>
              {fileInput}
            </label>
          </li>
        )}
      </ul>
      {photos.length > 1 && (
        <p className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:flex">
          <GripIcon className="size-3.5" aria-hidden />
          Sırayı değiştirmek için fotoğrafları sürükleyin. İlk sıradaki fotoğraf kapak olur.
        </p>
      )}
      {footer}
    </div>
  )
}

function PhotoTile({
  photo,
  index,
  count,
  locked,
  dragging,
  over,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onMove,
  onMakeCover,
  onRemove,
}: {
  photo: PhotoItem
  index: number
  count: number
  locked: boolean
  dragging: boolean
  over: boolean
  onDragStart: () => void
  onDragEnd: () => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  onMove: (delta: -1 | 1) => void
  onMakeCover: () => void
  onRemove: () => void
}) {
  const n = index + 1
  const isCover = index === 0
  const iconBtn =
    'size-8 rounded-lg bg-white/95 text-foreground shadow-sm hover:bg-white disabled:opacity-40 [&_svg]:size-4'

  return (
    <li
      draggable={!locked}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={cn(
        'group relative overflow-hidden rounded-xl bg-muted ring-1 ring-border transition',
        isCover ? 'col-span-2 row-span-2' : 'aspect-[4/3]',
        !locked && 'lg:cursor-grab',
        dragging && 'opacity-40',
        over && 'ring-3 ring-primary',
      )}
    >
      <img
        src={isCover ? photo.url : photo.thumbUrl}
        alt={`${n}. fotoğraf${isCover ? ' (kapak)' : ''}${photo.isNew ? ' (yeni eklendi, henüz kaydedilmedi)' : ''}`}
        className="size-full object-cover"
        loading="lazy"
        draggable={false}
      />

      {photo.isNew && (
        <span className="absolute top-2 right-2 rounded-sm bg-primary px-1.5 py-0.5 text-[11px] font-semibold text-primary-foreground">
          Yeni
        </span>
      )}
      {isCover ? (
        <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-md bg-cta px-2 py-1 text-xs font-semibold text-cta-foreground shadow-sm">
          <StarIcon className="size-3.5 fill-current" aria-hidden />
          Kapak
        </span>
      ) : (
        <span className="absolute top-2 left-2 grid size-6 place-items-center rounded-md bg-black/55 text-xs font-semibold text-white tabular-nums">
          {n}
        </span>
      )}

      {/* İşlemler: masaüstünde üzerine gelince, dokunmatik ekranda her zaman görünür */}
      <div
        className={cn(
          'absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 bg-gradient-to-t from-black/60 to-transparent p-2 pt-8 transition-opacity',
          'lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100',
        )}
      >
        <div className="flex gap-1">
          <Button
            type="button"
            variant="ghost"
            className={iconBtn}
            disabled={locked || index === 0}
            onClick={() => onMove(-1)}
            aria-label={`${n}. fotoğrafı öne al`}
            title="Öne al"
          >
            <ArrowLeftIcon aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            className={iconBtn}
            disabled={locked || index === count - 1}
            onClick={() => onMove(1)}
            aria-label={`${n}. fotoğrafı geriye al`}
            title="Geriye al"
          >
            <ArrowRightIcon aria-hidden />
          </Button>
        </div>
        <div className="flex gap-1">
          {!isCover && (
            <Button
              type="button"
              variant="ghost"
              className={iconBtn}
              disabled={locked}
              onClick={onMakeCover}
              aria-label={`${n}. fotoğrafı kapak yap`}
              title="Kapak yap"
            >
              <StarIcon aria-hidden />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className={cn(iconBtn, 'text-destructive hover:text-destructive')}
            disabled={locked}
            onClick={onRemove}
            aria-label={`${n}. fotoğrafı kaldır`}
            title="Kaldır"
          >
            <Trash2Icon aria-hidden />
          </Button>
        </div>
      </div>
    </li>
  )
}

/** Fotoğraf ipuçları: ana sayfadaki "güven notları" gibi simgesiz, düz üç kısa madde (karar #67) */
function Tip() {
  const tips = [
    ['Gün ışığı', 'Pencere önünde, flaşsız çekin; renk gerçeğe yakın görünür.'],
    ['Sade zemin', 'Ürün tek başına ve kadrajı doldursun.'],
    ['Kusurlar da', 'Çizik ya da lekeyi yakından gösterin; güven kazandırır.'],
  ]
  return (
    <ul aria-label="Fotoğraf ipuçları" className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3 sm:gap-6">
      {tips.map(([title, text]) => (
        <li key={title}>
          <b className="block text-sm font-semibold">{title}</b>
          <span className="mt-0.5 block text-sm text-muted-foreground">{text}</span>
        </li>
      ))}
    </ul>
  )
}
