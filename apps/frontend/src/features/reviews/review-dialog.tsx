import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ImageIcon, ImagePlusIcon, Loader2Icon, PencilIcon, XIcon } from 'lucide-react'
import {
  REVIEW_COMMENT_MAX,
  REVIEW_COMMENT_MIN,
  REVIEW_MAX_PHOTOS,
  createReviewSchema,
  type MyReview,
  type PackageItemView,
  type ReviewPhotoView,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FormNotice } from '@/components/form-notice'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useMe } from '@/features/auth/use-me'
import { useDeleteReview, useSaveReview } from './queries'
import { StarIcon, StarPicker, Stars } from './stars'
import { ratingLabel } from './rating-format'

/*
 * Karar #87 · Siparişlerim'de ürün başına değerlendirme. Teslim alınmış pakette her ürünün altında "Değerlendir"; verilince puan
 * ve "Düzenle". Pencere: ürün, yıldız (zorunlu), yorum ve en çok 3 fotoğraf (isteğe bağlı), adın nasıl görüneceği. Kural tarayıcıda da
 * sunucudaki şemayla denetlenir; asıl denetim sunucudadır.
 */

const ACCEPT = 'image/jpeg,image/png,image/webp'
const commentSchema = createReviewSchema.shape.comment

/** Paketteki ürünün altındaki değerlendirme satırı (yalnız teslim alınmış pakette çizilir) */
export function ItemReview({ item, sellerName }: { item: PackageItemView; sellerName: string }) {
  const [open, setOpen] = useState(false)
  const r = item.review
  if (r?.removed) {
    return <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">Değerlendirmeniz yayından kaldırıldı.</p>
  }
  return (
    <>
      {r ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.8125rem] text-muted-foreground">
          <Stars value={r.rating} size="size-3.5" />
          <span className="sr-only">{ratingLabel(r.rating)}.</span>
          <span>Değerlendirdiniz</span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
          >
            <PencilIcon className="size-3.5" aria-hidden />
            Düzenle<span className="sr-only">: {item.title}</span>
          </button>
        </p>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={cn(
            'mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/35 bg-primary/6 px-3.5 text-[0.8125rem] font-semibold text-primary transition-colors',
            'hover:border-primary hover:bg-primary/10 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
          )}
        >
          <StarIcon className="size-4 text-rating" />
          Değerlendir<span className="sr-only">: {item.title}</span>
        </button>
      )}
      <ReviewDialog open={open} onClose={() => setOpen(false)} item={item} sellerName={sellerName} />
    </>
  )
}

function ReviewDialog({
  open,
  onClose,
  item,
  sellerName,
}: {
  open: boolean
  onClose: () => void
  item: PackageItemView
  sellerName: string
}) {
  const [busy, setBusy] = useState(false)
  // Her açılışta form baştan kurulur (vazgeçilen taslak sonraki açılışa kalmaz)
  const [session, setSession] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setSession((n) => n + 1)
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-[34rem]">
        <ReviewForm key={session} item={item} sellerName={sellerName} review={item.review} onBusy={setBusy} onDone={onClose} />
      </DialogContent>
    </Dialog>
  )
}

interface NewFile {
  key: string
  file: File
  url: string
}

function ReviewForm({
  item,
  sellerName,
  review,
  onBusy,
  onDone,
}: {
  item: PackageItemView
  sellerName: string
  review: MyReview | null
  onBusy: (busy: boolean) => void
  onDone: () => void
}) {
  const save = useSaveReview()
  const del = useDeleteReview()
  const me = useMe().data
  const [rating, setRating] = useState(review?.rating ?? 0)
  const [comment, setComment] = useState(review?.comment ?? '')
  const [kept, setKept] = useState<ReviewPhotoView[]>(review?.photos ?? [])
  const [files, setFiles] = useState<NewFile[]>([])
  const [errors, setErrors] = useState<{ rating?: string; comment?: string; photos?: string }>({})
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const ids = { rating: useId(), ratingErr: useId(), comment: useId(), commentErr: useId(), commentHint: useId(), photos: useId() }
  const busy = save.isPending || del.isPending
  useEffect(() => onBusy(busy), [busy, onBusy])

  // Seçilen dosyaların önizleme adresleri pencere kapanınca bırakılır
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])

  const count = kept.length + files.length
  const name = useMemo(() => (me ? `${me.firstName.trim()} ${me.lastName.trim().charAt(0).toLocaleUpperCase('tr')}.` : null), [me])

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const room = REVIEW_MAX_PHOTOS - count
    const picked = [...list].filter((f) => ACCEPT.split(',').includes(f.type))
    if (picked.length < list.length) setErrors((e) => ({ ...e, photos: 'Yalnız JPEG, PNG veya WEBP fotoğraf eklenebilir.' }))
    else if (picked.length > room) setErrors((e) => ({ ...e, photos: `En çok ${REVIEW_MAX_PHOTOS} fotoğraf ekleyebilirsiniz.` }))
    else setErrors((e) => ({ ...e, photos: undefined }))
    const added = picked.slice(0, Math.max(0, room)).map((file) => {
      const url = URL.createObjectURL(file)
      urls.current.push(url)
      return { key: url, file, url }
    })
    setFiles((f) => [...f, ...added])
  }

  const validate = () => {
    const next: typeof errors = {}
    if (!rating) next.rating = 'Bir puan seçin'
    const c = commentSchema.safeParse(comment)
    if (!c.success) next.comment = c.error.issues[0]?.message
    setErrors(next)
    return next
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    const found = validate()
    if (found.rating) {
      document.querySelector<HTMLInputElement>(`[aria-labelledby="${ids.rating}"] input`)?.focus()
      return
    }
    if (found.comment) {
      document.getElementById(ids.comment)?.focus()
      return
    }
    try {
      await save.mutateAsync({
        orderItemId: item.id,
        reviewId: review?.id ?? null,
        draft: { rating, comment, keepPhotoIds: kept.map((p) => p.id), files: files.map((f) => f.file) },
      })
      toast.success(review ? 'Değerlendirmeniz güncellendi.' : 'Teşekkürler, değerlendirmeniz yayında.')
      onDone()
    } catch (err) {
      if (err instanceof ApiRequestError) {
        const fe = err.fieldErrors
        if (fe?.rating || fe?.comment) {
          setErrors({ rating: fe.rating?.[0], comment: fe.comment?.[0] })
          return
        }
        if (['REVIEW_EXISTS', 'REVIEW_REMOVED', 'REVIEW_NOT_FOUND', 'ORDER_ITEM_NOT_FOUND'].includes(err.code)) {
          toast.error(err.message)
          onDone()
          return
        }
      }
      setNotice(err instanceof Error ? err.message : 'Kaydedilemedi, yeniden deneyin.')
    }
  }

  const remove = async () => {
    if (!review) return
    setNotice(null)
    try {
      await del.mutateAsync(review.id)
      toast.success('Değerlendirmeniz silindi.')
      onDone()
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Silinemedi, yeniden deneyin.')
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex min-h-0 flex-col">
      <DialogHeader className="px-6 pt-6 pb-1 text-left">
        <DialogTitle className="text-[1.2rem] tracking-[-0.02em]">{review ? 'Değerlendirmenizi düzenle' : 'Ürünü değerlendir'}</DialogTitle>
        <DialogDescription className="sr-only">Puan zorunlu; yorum ve fotoğraf isteğe bağlı.</DialogDescription>
      </DialogHeader>

      <div className="space-y-5 px-6 pt-3 pb-5">
        <div className="flex items-center gap-3.5 border-b pb-4">
          <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-md bg-muted">
            {item.coverThumbUrl ? (
              <img src={item.coverThumbUrl} alt="" className="size-full object-cover" />
            ) : (
              <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
            )}
          </span>
          <div className="min-w-0">
            <p className="line-clamp-2 leading-snug font-semibold break-words">{item.title}</p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">Satıcı: {sellerName}</p>
          </div>
        </div>

        {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}

        <div>
          <p id={ids.rating} className="mb-1 text-sm font-semibold">
            Puanınız{' '}
            <span className="text-destructive-strong" aria-hidden>
              *
            </span>
          </p>
          <StarPicker
            value={rating}
            onChange={(n) => {
              setRating(n)
              setErrors((e) => ({ ...e, rating: undefined }))
            }}
            labelledBy={ids.rating}
            invalid={!!errors.rating}
            describedBy={errors.rating ? ids.ratingErr : undefined}
            disabled={busy}
          />
          {errors.rating && (
            <p id={ids.ratingErr} role="alert" className="mt-1 text-sm font-medium text-destructive-strong">
              {errors.rating}
            </p>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <label htmlFor={ids.comment} className="text-sm font-semibold">
              Yorumunuz <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
            </label>
            <span className="text-xs text-muted-foreground tabular-nums" aria-hidden>
              {comment.length}/{REVIEW_COMMENT_MAX}
            </span>
          </div>
          <Textarea
            id={ids.comment}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            onBlur={() => comment && validate()}
            rows={4}
            maxLength={REVIEW_COMMENT_MAX}
            readOnly={busy}
            placeholder="Ürünü nasıl buldunuz? Kullanacaklara ne söylemek istersiniz?"
            aria-invalid={!!errors.comment}
            aria-describedby={errors.comment ? ids.commentErr : ids.commentHint}
            className="min-h-28 bg-card text-[0.95rem] md:text-[0.95rem]"
          />
          {errors.comment ? (
            <p id={ids.commentErr} role="alert" className="mt-1 text-sm font-medium text-destructive-strong">
              {errors.comment}
            </p>
          ) : (
            <p id={ids.commentHint} className="mt-1 text-xs text-muted-foreground">
              Yazarsanız en az {REVIEW_COMMENT_MIN} karakter. Telefon ve e-posta yazılamaz.
            </p>
          )}
        </div>

        <div>
          <p id={ids.photos} className="mb-1.5 text-sm font-semibold">
            Fotoğraf <span className="font-normal text-muted-foreground">(isteğe bağlı, en çok {REVIEW_MAX_PHOTOS})</span>
          </p>
          <ul aria-labelledby={ids.photos} className="flex flex-wrap gap-2.5">
            {kept.map((p) => (
              <Thumb key={p.id} src={p.thumbUrl} disabled={busy} onRemove={() => setKept((k) => k.filter((x) => x.id !== p.id))} />
            ))}
            {files.map((f) => (
              <Thumb key={f.key} src={f.url} disabled={busy} onRemove={() => setFiles((list) => list.filter((x) => x.key !== f.key))} />
            ))}
            {count < REVIEW_MAX_PHOTOS && (
              <li>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                  className={cn(
                    'grid size-20 place-items-center rounded-md border border-dashed border-input bg-muted/50 text-foreground/75 transition-colors',
                    'hover:border-primary hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  )}
                >
                  <span className="flex flex-col items-center gap-1 text-xs font-semibold">
                    <ImagePlusIcon className="size-5" aria-hidden />
                    Ekle
                  </span>
                </button>
              </li>
            )}
          </ul>
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          {errors.photos && (
            <p role="alert" className="mt-1.5 text-sm font-medium text-destructive-strong">
              {errors.photos}
            </p>
          )}
        </div>

        {name && (
          <p className="text-[0.8125rem] text-muted-foreground">
            Değerlendirmeniz herkese açık olarak <b className="font-semibold text-foreground">{name}</b> adıyla görünür.
          </p>
        )}
      </div>

      <DialogFooter className="sticky bottom-0 gap-2 border-t bg-background px-6 py-4 max-sm:flex-col-reverse sm:items-center">
        {review &&
          (confirmDelete ? (
            <span className="flex flex-wrap items-center gap-2 text-sm sm:mr-auto">
              <span className="font-semibold">Silinsin mi?</span>
              <Button type="button" variant="destructive" className="h-9 px-3" disabled={busy} onClick={() => void remove()}>
                {del.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
                Evet, sil
              </Button>
              <Button type="button" variant="ghost" className="h-9 px-3" disabled={busy} onClick={() => setConfirmDelete(false)}>
                Hayır
              </Button>
            </span>
          ) : (
            <Button
              type="button"
              variant="ghost"
              className="h-10 px-3 text-destructive-strong hover:text-destructive-strong sm:mr-auto"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Sil
            </Button>
          ))}
        <Button type="button" variant="outline" className="h-10 px-4" disabled={busy} onClick={onDone}>
          Vazgeç
        </Button>
        <Button type="submit" className="h-10 px-5" disabled={busy}>
          {save.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
          {review ? 'Kaydet' : 'Gönder'}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Thumb({ src, onRemove, disabled }: { src: string; onRemove: () => void; disabled: boolean }) {
  return (
    <li className="relative size-20 overflow-hidden rounded-md ring-1 ring-border">
      <img src={src} alt="" className="size-full object-cover" />
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        aria-label="Fotoğrafı kaldır"
        className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-black/70 text-white transition-colors hover:bg-black/85 focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
      >
        <XIcon className="size-4" aria-hidden />
      </button>
    </li>
  )
}
