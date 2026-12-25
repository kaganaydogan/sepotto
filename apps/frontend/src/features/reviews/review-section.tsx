import { useId, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { ImageIcon, Loader2Icon, XIcon } from 'lucide-react'
import {
  REASON_MAX,
  REVIEW_SORTS,
  REVIEW_SORT_LABELS,
  reasonRequiredSchema,
  type PublicReview,
  type ReviewSort,
  type ReviewStats,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { ReauthCancelled } from '@/features/admin/reauth-request'
import { useMe } from '@/features/auth/use-me'
import { NO_FILTERS, useRemoveReview, useReviews, type ReviewFilters, type ReviewScope } from './queries'
import { PhotoViewer } from './photo-viewer'
import { ReviewItem } from './review-item'
import { StarIcon, Stars } from './stars'
import { formatRating, ratingLabel } from './rating-format'

/*
 * Karar #87 · Değerlendirmeler bölümü: solda büyük ortalama, sağda 5'ten 1'e dağılım
 * (çubuğa basınca o puana süzer), altında "Tümü / Fotoğraflı" ve sıralama, liste ve "Daha fazla değerlendirme". İlan sayfası (sıfır
 * ürün) ve satıcı sayfası aynı bileşeni kullanır. Süzgeçler bölümün kendi durumudur (sayfanın adresi değişmez: ilan sayfasının
 * bölüm bağlantıları `#...` ile çalışır).
 */

export function ReviewSection({ scope, headingId }: { scope: ReviewScope; headingId: string }) {
  const [filters, setFilters] = useState<ReviewFilters>(NO_FILTERS)
  const query = useReviews(scope, filters)
  // Kodun 12 saati dolunca sunucu yetkiyi göstermez; düğme yine durur, basınca kod sorulur (karar #110)
  const mayRemove = useMe().data?.permissions.includes('review.remove')
  const [photo, setPhoto] = useState<{ review: PublicReview; index: number } | null>(null)
  const [removing, setRemoving] = useState<PublicReview | null>(null)
  const sortId = useId()

  const reviews = useMemo(() => {
    const seen = new Set<string>()
    return (query.data?.pages ?? []).flatMap((p) => p.reviews.items).filter((r) => !seen.has(r.id) && seen.add(r.id))
  }, [query.data])

  if (query.isPending) return <SectionSkeleton />
  if (!query.data) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border px-4 py-3.5 text-sm">
        <span className="min-w-0 flex-1">
          <b className="block font-semibold">Değerlendirmeler yüklenemedi</b>
          <span className="text-muted-foreground">{query.error?.message}</span>
        </span>
        <Button variant="outline" className="h-10 px-4" onClick={() => void query.refetch()}>
          Tekrar dene
        </Button>
      </div>
    )
  }

  const first = query.data.pages[0]!
  const stats = first.stats
  if (!stats) return <NoReviews />

  const total = query.data.pages.at(-1)!.reviews.total
  const filtered = filters.star !== null || filters.photos
  const set = (patch: Partial<ReviewFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const remaining = Math.max(0, total - reviews.length)

  return (
    <div className={cn('transition-opacity', query.isPlaceholderData && 'opacity-60')}>
      <Summary stats={stats} star={filters.star} onStar={(n) => set({ star: filters.star === n ? null : n })} />

      {stats.withContent > 0 && (
        <div role="group" aria-label="Değerlendirmeleri süz" className="flex flex-wrap items-center gap-2 border-b py-4">
          <Chip pressed={!filtered} onClick={() => set({ star: null, photos: false })}>
            Tümü
          </Chip>
          {stats.withPhotos > 0 && (
            <Chip pressed={filters.photos} onClick={() => set({ photos: !filters.photos })}>
              <ImageIcon className="size-4" aria-hidden />
              Fotoğraflı ({stats.withPhotos})
            </Chip>
          )}
          {filters.star !== null && (
            <Chip pressed onClick={() => set({ star: null })} label={`${filters.star} yıldız süzgecini kaldır`}>
              {filters.star}
              <StarIcon className="size-3.5 text-rating" />
              <XIcon className="size-3.5" aria-hidden />
            </Chip>
          )}
          <label
            htmlFor={sortId}
            className="ml-auto flex min-w-0 max-w-full items-center gap-2 text-sm text-muted-foreground max-[30rem]:ml-0 max-[30rem]:w-full"
          >
            Sırala
            <select
              id={sortId}
              value={filters.sort}
              onChange={(e) => set({ sort: e.target.value as ReviewSort })}
              className="h-10 min-w-0 rounded-md border bg-card px-3 text-sm font-semibold text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none max-[30rem]:flex-1"
            >
              {REVIEW_SORTS.map((s) => (
                <option key={s} value={s}>
                  {REVIEW_SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {filtered ? `${total} değerlendirme gösteriliyor` : ''}
      </p>

      {reviews.length > 0 ? (
        <div className="divide-y">
          {reviews.map((r) => (
            <ReviewItem
              key={r.id}
              review={r}
              onPhoto={(review, index) => setPhoto({ review, index })}
              onRemove={first.canModerate || mayRemove ? setRemoving : null}
            />
          ))}
        </div>
      ) : (
        stats.withContent > 0 && (
          <p className="py-6 text-sm text-muted-foreground">
            Bu süzgece uyan değerlendirme yok.{' '}
            <button
              type="button"
              onClick={() => setFilters((f) => ({ ...NO_FILTERS, sort: f.sort }))}
              className="font-semibold text-primary hover:underline"
            >
              Tümünü göster
            </button>
          </p>
        )
      )}

      {query.hasNextPage && (
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button variant="outline" className="h-11 px-5" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {query.isFetchingNextPage && <Loader2Icon className="animate-spin" aria-hidden />}
            Daha fazla değerlendirme ({remaining})
          </Button>
          {query.isFetchNextPageError && <span className="text-sm text-destructive-strong">Yüklenemedi, yeniden deneyin.</span>}
        </div>
      )}

      <PhotoViewer
        photos={photo?.review.photos ?? []}
        start={photo ? photo.index : null}
        author={photo?.review.author ?? ''}
        onClose={() => setPhoto(null)}
      />
      <RemoveDialog review={removing} onClose={() => setRemoving(null)} headingId={headingId} />
    </div>
  )
}

/** Ortalama ve dağılım. Dağılım çubukları süzgeçtir (aynı çubuğa yeniden basınca kalkar); hiç değerlendirmesi olmayan puan pasif. */
function Summary({ stats, star, onStar }: { stats: ReviewStats; star: number | null; onStar: (n: number) => void }) {
  return (
    <div className="grid grid-cols-1 items-center gap-x-10 gap-y-5 border-b pb-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 md:flex-col md:items-start">
        <p className="leading-none">
          <span className="text-[2.75rem] font-bold tracking-[-0.04em] tabular-nums md:text-5xl">{formatRating(stats.average)}</span>
          <span className="ml-1 text-lg font-semibold text-muted-foreground">/ 5</span>
          <span className="sr-only">, {ratingLabel(stats.average)}</span>
        </p>
        <div className="space-y-1.5">
          <Stars value={stats.average} size="size-5" />
          <p className="text-sm text-muted-foreground">
            <b className="font-semibold text-foreground tabular-nums">{stats.count}</b> değerlendirme
            {stats.withContent > 0 && (
              <>
                {' · '}
                <b className="font-semibold text-foreground tabular-nums">{stats.withContent}</b> yorum
              </>
            )}
          </p>
        </div>
      </div>
      <ul aria-label="Puan dağılımı" className="max-w-xl space-y-0.5">
        {[5, 4, 3, 2, 1].map((n) => {
          const count = stats.distribution[n - 1] ?? 0
          const pct = stats.count ? (count / stats.count) * 100 : 0
          return (
            <li key={n}>
              <button
                type="button"
                disabled={count === 0}
                aria-pressed={star === n}
                onClick={() => onStar(n)}
                aria-label={`${n} yıldız: ${count} değerlendirme${count ? (star === n ? ', süzgeci kaldır' : ', yalnız bunları göster') : ''}`}
                className={cn(
                  'grid w-full grid-cols-[3rem_minmax(0,1fr)_2.75rem] items-center gap-3 rounded-md px-2 py-1.5 text-sm transition-colors',
                  'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  'enabled:hover:bg-muted/70 disabled:cursor-default disabled:opacity-50',
                  star === n && 'bg-primary/8 font-semibold',
                )}
              >
                <span className="flex items-center gap-1 tabular-nums">
                  {n}
                  <StarIcon className="size-3.5 text-rating" />
                </span>
                <span className="h-2 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-rating transition-[width] duration-500" style={{ width: `${pct}%` }} />
                </span>
                <span className="text-right text-muted-foreground tabular-nums">{count}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Chip({ pressed, onClick, children, label }: { pressed: boolean; onClick: () => void; children: React.ReactNode; label?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={cn(
        'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors',
        'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        pressed
          ? 'border-primary bg-primary/8 text-primary'
          : 'border-border text-foreground/80 hover:border-foreground/40 hover:text-foreground',
      )}
    >
      {children}
    </button>
  )
}

function NoReviews() {
  return (
    // Dar ekranda büyük yazıyla yıldızlar ve yazı alt alta iner (sayfa yana taşmaz)
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-md border border-dashed px-5 py-5">
      <Stars value={0} size="size-5" />
      <p className="min-w-0 font-semibold text-foreground/80">Henüz değerlendirme yok</p>
    </div>
  )
}

function SectionSkeleton() {
  return (
    <div aria-busy="true" aria-label="Değerlendirmeler yükleniyor" className="space-y-5">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className="h-11 w-28 animate-pulse rounded bg-muted" />
          <div className="h-4 w-36 animate-pulse rounded bg-muted/70" />
        </div>
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-3 animate-pulse rounded bg-muted/70" />
          ))}
        </div>
      </div>
      <div className="h-4 w-3/4 animate-pulse rounded bg-muted/70" />
      <div className="h-4 w-1/2 animate-pulse rounded bg-muted/60" />
    </div>
  )
}

const REASON_FIELDS = ['reason'] as const

/** Moderatör / yönetici: gerekçeyle kaldırır; ortalamadan düşer, işlem geçmişine yazılır. Kaldırınca odak bölüm başlığına geçer. */
function RemoveDialog({ review, onClose, headingId }: { review: PublicReview | null; onClose: () => void; headingId: string }) {
  const remove = useRemoveReview()
  const busy = remove.isPending
  const [shown, setShown] = useState(review)
  if (review && review !== shown) setShown(review)
  return (
    <Dialog open={review !== null} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-md">
        {shown && <RemoveForm key={shown.id} review={shown} remove={remove} onClose={onClose} headingId={headingId} />}
      </DialogContent>
    </Dialog>
  )
}

function RemoveForm({
  review: r,
  remove,
  onClose,
  headingId,
}: {
  review: PublicReview
  remove: ReturnType<typeof useRemoveReview>
  onClose: () => void
  headingId: string
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const form = useForm({ resolver: zodResolver(reasonRequiredSchema), defaultValues: { reason: '' }, mode: 'onTouched' })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const length = useWatch({ control: form.control, name: 'reason' }).length

  const done = () => {
    onClose()
    requestAnimationFrame(() => {
      const heading = document.getElementById(headingId)
      if (!heading) return
      heading.tabIndex = -1
      heading.focus()
    })
  }

  const submit = form.handleSubmit(async ({ reason }) => {
    setNotice(null)
    try {
      await remove.mutateAsync({ id: r.id, reason })
      toast.success('Değerlendirme kaldırıldı.')
      done()
    } catch (e) {
      if (e instanceof ReauthCancelled) return
      if (e instanceof ApiRequestError && e.status === 404) {
        toast.error(e.message)
        done()
        return
      }
      setNotice(applyApiErrors(e, form.setError, REASON_FIELDS))
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
      <DialogHeader className="pr-0">
        <DialogTitle>Değerlendirmeyi kaldır</DialogTitle>
        <DialogDescription>Ortalamadan düşer ve yayından kalkar; gerekçeyi yalnız yönetim görür.</DialogDescription>
      </DialogHeader>
      <div className="rounded-md bg-muted/60 px-3.5 py-2.5 text-sm">
        <p className="flex items-center gap-2 font-semibold">
          <Stars value={r.rating} size="size-3.5" /> {r.author}
        </p>
        {r.comment && <p className="mt-1 line-clamp-4 whitespace-pre-line text-foreground/80 [overflow-wrap:anywhere]">{r.comment}</p>}
      </div>
      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}
      <FormField
        id="review-remove-reason"
        label="Gerekçe"
        required
        error={errors.reason}
        hint="Ör. hakaret, kişisel bilgi, ürünle ilgisiz içerik."
        aside={`${length}/${REASON_MAX}`}
      >
        {(field) => <Textarea {...field} {...register('reason')} autoFocus rows={3} maxLength={REASON_MAX} readOnly={isSubmitting} />}
      </FormField>
      <DialogFooter>
        <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button type="submit" variant="destructive" className="h-10 px-4" disabled={isSubmitting}>
          {isSubmitting && <Loader2Icon className="animate-spin" aria-hidden />}
          Kaldır
        </Button>
      </DialogFooter>
    </form>
  )
}
