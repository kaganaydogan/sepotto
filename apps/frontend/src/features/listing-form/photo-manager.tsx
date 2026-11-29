import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeftIcon, ArrowRightIcon, Loader2Icon, StarIcon, UploadIcon, XIcon } from 'lucide-react'
import type { ListingLimits, ListingPhotoView } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { usePhotoQuality } from './photo-quality'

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

  const quality = usePhotoQuality(photos)
  const warnings = photos.flatMap((p, i) => (quality[p.id] ? [{ id: p.id, text: `${i + 1}. fotoğraf: ${quality[p.id]}` }] : []))

  const footer = (
    <div className="space-y-2">
      {warnings.length > 0 && (
        <ul aria-label="Fotoğraf uyarıları" className="space-y-1 text-[0.8rem] text-warning-strong">
          {warnings.map((w) => (
            <li key={w.id} className="lf-in flex gap-2">
              <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-cta text-[0.65rem] font-extrabold text-cta-foreground">
                !
              </span>
              {w.text}
            </li>
          ))}
        </ul>
      )}
      {note}
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive-strong">
          {error}
        </p>
      )}
    </div>
  )

  /** Bırakma alanı: üzerine gelince ya da dosya sürüklenince kesik çerçeve yürür */
  const dropZone = (
    <label
      htmlFor={inputId}
      {...dropHandlers}
      data-over={fileOver}
      data-invalid={!!error}
      className={cn(
        'lf-drop group relative flex cursor-pointer items-center gap-4 rounded-md bg-linear-to-b from-muted/40 to-muted px-4 py-4 transition-[background-color,transform] duration-300 sm:gap-5 sm:px-5',
        'focus-within:ring-3 focus-within:ring-ring/50',
        fileOver && 'scale-[1.01] bg-primary/[0.06]',
        (locked || full) && 'pointer-events-none opacity-60',
      )}
    >
      <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
        <rect x="0.75" y="0.75" />
      </svg>
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-card text-primary ring-1 ring-border transition-transform duration-300 group-hover:-translate-y-0.5">
        <UploadIcon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block font-semibold">{full ? 'Fotoğraf sınırı doldu' : 'Fotoğrafları sürükleyin ya da seçin'}</span>
        <span className="mt-0.5 block text-[0.8rem] text-muted-foreground">
          {typeNames} · en fazla {limits.maxPhotoSizeMb} MB · konum bilgisi otomatik silinir
        </span>
      </span>
      {fileInput}
    </label>
  )

  if (photos.length === 0 && pending.length === 0) {
    return (
      <div className="space-y-3">
        {dropZone}
        <p className="text-[0.8rem] text-muted-foreground">Gün ışığında, sade bir zeminde çekin; kusur varsa yakından gösterin.</p>
        {footer}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {dropZone}
      <ul
        className={cn(
          'grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-2.5',
          error && 'rounded-lg p-1.5 ring-2 ring-destructive/40',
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
            warning={quality[p.id]}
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
          <li key={p.key} className="lf-pop relative aspect-square overflow-hidden rounded-md bg-muted ring-1 ring-border" aria-busy>
            <img src={p.preview} alt="" className="size-full object-cover opacity-40" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-xs font-medium text-primary">
              <Loader2Icon className="size-6 animate-spin" aria-hidden />
              Yükleniyor
            </span>
            <span className="sr-only">Yükleniyor: {p.name}</span>
          </li>
        ))}

      </ul>
      <p className="flex justify-between gap-4 text-[0.8rem] text-muted-foreground">
        <span>
          {photos.length > 1 ? (
            <>
              <span className="max-lg:hidden">Sırayı değiştirmek için sürükleyin. </span>İlk fotoğraf kapak olur.
            </>
          ) : (
            'İlk fotoğraf kapak olur; aramada ve ana sayfada o görünür.'
          )}
        </span>
        <span className="shrink-0 tabular-nums">
          {used} / {limits.maxPhotos}
        </span>
      </p>
      {footer}
    </div>
  )
}

function PhotoTile({
  photo,
  index,
  count,
  locked,
  warning,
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
  /** Kalite uyarısı (karanlık, düşük çözünürlük…): köşede "!" */
  warning?: string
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
    'size-7.5 rounded-full bg-white/95 text-foreground shadow-md transition-transform hover:scale-110 hover:bg-white disabled:opacity-35 disabled:hover:scale-100 [&_svg]:size-3.5'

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
        'lf-pop group relative aspect-square overflow-hidden rounded-md bg-muted ring-1 ring-border transition',
        !locked && 'lg:cursor-grab',
        dragging && 'opacity-35',
        over && 'outline-2 outline-offset-2 outline-primary outline-dashed',
      )}
    >
      <img
        src={photo.thumbUrl}
        alt={`${n}. fotoğraf${isCover ? ' (kapak)' : ''}${photo.isNew ? ' (yeni eklendi, henüz kaydedilmedi)' : ''}`}
        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
        loading="lazy"
        draggable={false}
      />

      {warning ? (
        <span title={warning} className="lf-pop absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-cta text-[0.75rem] font-extrabold text-cta-foreground shadow-md" aria-hidden>
          !
        </span>
      ) : (
        photo.isNew && (
          <span className="absolute top-2 right-2 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Yeni</span>
        )
      )}
      {isCover ? (
        <span className="absolute top-2 left-2 rounded-full bg-cta px-2 py-0.5 text-[0.7rem] font-bold text-cta-foreground shadow-sm">Kapak</span>
      ) : (
        <span className="absolute top-2 left-2 grid size-5.5 place-items-center rounded-full bg-black/55 text-[0.7rem] font-semibold text-white tabular-nums">
          {n}
        </span>
      )}

      {/* İşlemler: masaüstünde üzerine gelince, dokunmatik ekranda her zaman görünür */}
      <div
        className={cn(
          'absolute inset-x-0 bottom-0 flex items-end justify-between gap-1 bg-linear-to-t from-black/55 to-transparent p-1.5 pt-6 transition-[opacity,transform] duration-200',
          'lg:translate-y-1.5 lg:opacity-0 lg:group-focus-within:translate-y-0 lg:group-focus-within:opacity-100 lg:group-hover:translate-y-0 lg:group-hover:opacity-100',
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
            className={cn(iconBtn, 'text-destructive-strong hover:text-destructive-strong')}
            disabled={locked}
            onClick={onRemove}
            aria-label={`${n}. fotoğrafı kaldır`}
            title="Kaldır"
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      </div>
    </li>
  )
}
