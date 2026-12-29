import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { BadgeCheckIcon, Loader2Icon, StoreIcon } from 'lucide-react'
import { REVIEW_REPLY_MAX, replyReviewSchema, type PublicReview } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { ApiRequestError } from '@/lib/api'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { formatDate } from '@/features/admin-users/format'
import { ReportLink } from '@/features/reports/report-dialog'
import { useReplyReview } from './queries'
import { Stars } from './stars'
import { ratingLabel } from './rating-format'

const TEXT = 'whitespace-pre-line [overflow-wrap:anywhere]'
/** Bundan uzun yorum ilk açılışta 6 satırda kesilir, "Devamını oku" açar */
const LONG_COMMENT = 360

/**
 * Tek değerlendirme (karar #87): yıldız, yazar, tarih, (satıcı sayfasında) alınan ürün, yorum, fotoğraflar, satıcının yanıtı.
 * Satıcıya "Yanıtla" (bir kez), yetkiliye "Kaldır", öteki üyelere "Şikâyet et" (karar #89) çıkar; yetkiler sunucuda da denetlenir.
 */
export function ReviewItem({
  review: r,
  onPhoto,
  onRemove,
}: {
  review: PublicReview
  onPhoto: (review: PublicReview, index: number) => void
  onRemove: ((review: PublicReview) => void) | null
}) {
  const [replying, setReplying] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const replyButton = useRef<HTMLButtonElement>(null)
  const long = (r.comment?.length ?? 0) > LONG_COMMENT

  // Form kapanınca (vazgeç) odak "Yanıtla"ya döner; yanıt gönderilince düğme kalkar, odak yanıta geçer
  const wasReplying = useRef(false)
  useEffect(() => {
    if (wasReplying.current && !replying) replyButton.current?.focus()
    wasReplying.current = replying
  }, [replying])

  return (
    <article aria-label={`${r.author}, ${ratingLabel(r.rating)}`} className="py-5 first:pt-1">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.rating} size="size-[0.95rem]" />
        <span className="sr-only">{ratingLabel(r.rating)}.</span>
        <span className="font-semibold">{r.author}</span>
        <span className="flex items-center gap-1 text-[0.8125rem] font-medium text-success-strong">
          <BadgeCheckIcon className="size-3.5 text-success" aria-hidden />
          Satın aldı
        </span>
        <span className="text-[0.8125rem] text-muted-foreground">
          <time dateTime={r.createdAt}>{formatDate(r.createdAt)}</time>
          {r.editedAt && <span> · düzenlendi</span>}
        </span>
        {/* Karar #89: kendi değerlendirmesinde yok; yetkili "Kaldır"ı kullanır */}
        {!r.isMine && !onRemove && (
          <ReportLink
            className="ml-auto text-[0.8125rem]"
            subject={{
              type: 'REVIEW',
              reviewId: r.id,
              title: `${r.author} · ${ratingLabel(r.rating)}`,
              caption: r.comment ?? r.item?.title ?? undefined,
            }}
          />
        )}
      </header>

      {r.item && (
        <p className="mt-1.5 text-[0.8125rem] text-muted-foreground">
          Aldığı ürün:{' '}
          {r.item.listingNo !== null ? (
            <Link to={`/ilan/${r.item.listingNo}`} className="font-semibold text-foreground/85 hover:text-primary hover:underline">
              {r.item.title}
            </Link>
          ) : (
            <span className="font-semibold text-foreground/85">{r.item.title}</span>
          )}
        </p>
      )}

      {r.comment && (
        <div className="mt-2.5 max-w-[68ch]">
          <p className={cn('leading-relaxed text-foreground/90', TEXT, long && !expanded && 'line-clamp-6')}>{r.comment}</p>
          {long && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 text-sm font-semibold text-primary hover:underline"
            >
              {expanded ? 'Daha az göster' : 'Devamını oku'}
            </button>
          )}
        </div>
      )}

      {r.photos.length > 0 && (
        <ul className="mt-3.5 flex flex-wrap gap-2" aria-label="Alıcının fotoğrafları">
          {r.photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onPhoto(r, i)}
                aria-label={`Fotoğrafı büyüt (${i + 1} / ${r.photos.length})`}
                className="group block overflow-hidden rounded-md ring-1 ring-border focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none"
              >
                <img
                  src={p.thumbUrl}
                  alt=""
                  loading="lazy"
                  className="size-20 object-cover transition-transform duration-300 group-hover:scale-[1.06] motion-reduce:transition-none sm:size-[5.5rem]"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      {r.reply && (
        <div className="mt-4 max-w-[68ch] rounded-r-md border-l-[3px] border-primary bg-muted/60 px-4 py-3">
          <p className="flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted-foreground">
            <StoreIcon className="size-3.5 text-primary" aria-hidden />
            <b className="font-semibold text-foreground">Satıcının yanıtı</b>
            <time dateTime={r.reply.at}>{formatDate(r.reply.at)}</time>
            {r.reply.stale && <span>· değerlendirme düzenlenmeden önce</span>}
          </p>
          <p className={cn('mt-1 text-[0.94rem] leading-relaxed text-foreground/90', TEXT)}>{r.reply.text}</p>
        </div>
      )}

      {(r.canReply || onRemove) && !replying && (
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {r.canReply && (
            <button
              ref={replyButton}
              type="button"
              onClick={() => setReplying(true)}
              className="font-semibold text-primary hover:underline"
            >
              {r.reply ? 'Yanıtı yenile' : 'Yanıtla'}
            </button>
          )}
          {onRemove && (
            <button type="button" onClick={() => onRemove(r)} className="font-semibold text-destructive-strong hover:underline">
              Kaldır
            </button>
          )}
        </div>
      )}

      {replying && <ReplyForm reviewId={r.id} onDone={() => setReplying(false)} />}
    </article>
  )
}

const REPLY_FIELDS = ['text'] as const

/** Satıcının yanıtı: bir kez yazılır, herkese açık. Telefon ve e-posta yazılamaz (aynı şema tarayıcıda da). */
function ReplyForm({ reviewId, onDone }: { reviewId: string; onDone: () => void }) {
  const reply = useReplyReview()
  const [notice, setNotice] = useState<string | null>(null)
  const form = useForm({ resolver: zodResolver(replyReviewSchema), defaultValues: { text: '' }, mode: 'onTouched' })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const length = useWatch({ control: form.control, name: 'text' }).length

  const submit = form.handleSubmit(async ({ text }) => {
    setNotice(null)
    try {
      await reply.mutateAsync({ id: reviewId, text })
      toast.success('Yanıtınız yayında.')
      onDone()
    } catch (e) {
      if (e instanceof ApiRequestError && (e.status === 404 || e.status === 409)) {
        toast.error(e.message)
        onDone()
        return
      }
      setNotice(applyApiErrors(e, form.setError, REPLY_FIELDS))
    }
  })

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="mt-4 max-w-[68ch] space-y-3">
      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}
      <FormField
        id={`reply-${reviewId}`}
        label="Yanıtınız"
        error={errors.text}
        hint="Herkese açık görünür; bir kez yazılır."
        aside={
          <>
            <span aria-hidden>
              {length}/{REVIEW_REPLY_MAX}
            </span>
            <span className="sr-only">
              {REVIEW_REPLY_MAX} karakterden {length} karakter yazıldı
            </span>
          </>
        }
      >
        {(field) => (
          <Textarea
            {...field}
            {...register('text')}
            autoFocus
            rows={3}
            maxLength={REVIEW_REPLY_MAX}
            readOnly={isSubmitting}
            className="min-h-24 bg-card text-[0.94rem] md:text-[0.94rem]"
          />
        )}
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-10 px-4" disabled={isSubmitting}>
          {isSubmitting && <Loader2Icon className="animate-spin" aria-hidden />}
          Yanıtı gönder
        </Button>
        <Button type="button" variant="ghost" className="h-10 px-3" onClick={onDone} disabled={isSubmitting}>
          Vazgeç
        </Button>
      </div>
    </form>
  )
}
