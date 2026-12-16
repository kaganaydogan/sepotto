import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRightIcon } from 'lucide-react'
import type { PublicReview, RatingSummary } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { sellerHref } from '@/features/seller/queries'
import { NO_FILTERS, useReviews } from './queries'
import { PhotoViewer } from './photo-viewer'
import { ReviewItem } from './review-item'
import { Stars } from './stars'
import { formatRating, ratingLabel } from './rating-format'

/**
 * Başlığın altındaki puan satırı (karar #87): "4,6 ★★★★★ 24 değerlendirme"; ikinci elde başında "Satıcı puanı". Basınca ilgili
 * bölüme iner. Değerlendirme yoksa satır hiç çizilmez (çağıran `rating` boşsa çağırmaz).
 */
export function RatingLine({
  rating,
  label,
  href,
  onJump,
  className,
}: {
  rating: RatingSummary
  label?: string
  href: string
  onJump?: (e: React.MouseEvent<HTMLAnchorElement>) => void
  className?: string
}) {
  return (
    <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm', className)}>
      {label && <span className="text-muted-foreground">{label}</span>}
      <b className="font-bold tabular-nums">{formatRating(rating.average)}</b>
      <Stars value={rating.average} size="size-[1.05rem]" />
      <span className="sr-only">{ratingLabel(rating.average)}.</span>
      <a
        href={href}
        onClick={onJump}
        className="font-semibold text-foreground/80 underline decoration-foreground/25 underline-offset-[3px] hover:text-primary hover:decoration-current"
      >
        {rating.count} değerlendirme
      </a>
    </p>
  )
}

/** Satıcı kartındaki kısa puan: "4,8 ★ · 212 değerlendirme" */
export function SellerRatingBadge({ rating, className }: { rating: RatingSummary; className?: string }) {
  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted-foreground', className)}>
      <b className="font-semibold text-foreground tabular-nums">{formatRating(rating.average)}</b>
      <Stars value={rating.average} size="size-3.5" />
      <span className="sr-only">{ratingLabel(rating.average)},</span>
      <span>{rating.count} değerlendirme</span>
    </span>
  )
}

/**
 * İkinci el ilanın Satıcı bölümü (karar #87): ürün tek parça olduğu için satıcının son değerlendirmeleri, aldıkları ürünün adıyla;
 * altında satıcı sayfasındaki bütün değerlendirmelere bağlantı.
 */
export function SellerReviewsPreview({ handle, count, limit }: { handle: string; count: number; limit: number }) {
  const query = useReviews({ kind: 'seller', handle }, NO_FILTERS)
  const [photo, setPhoto] = useState<{ review: PublicReview; index: number } | null>(null)
  const items = query.data?.pages[0]?.reviews.items.slice(0, limit) ?? []

  if (query.isPending) {
    return (
      <div aria-busy="true" aria-label="Değerlendirmeler yükleniyor" className="space-y-2.5 px-4.5 py-5 sm:px-5">
        <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted/70" />
      </div>
    )
  }
  return (
    <>
      {items.length > 0 && (
        <div className="divide-y border-t px-4.5 sm:px-5">
          {items.map((r) => (
            <ReviewItem key={r.id} review={r} onPhoto={(review, index) => setPhoto({ review, index })} onRemove={null} />
          ))}
        </div>
      )}
      <div className="border-t px-4.5 py-3.5 sm:px-5">
        <Link
          to={`${sellerHref(handle)}#degerlendirmeler`}
          className="inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
        >
          Satıcının tüm değerlendirmeleri ({count})
          <ArrowRightIcon className="size-4" aria-hidden />
        </Link>
      </div>
      <PhotoViewer
        photos={photo?.review.photos ?? []}
        start={photo ? photo.index : null}
        author={photo?.review.author ?? ''}
        onClose={() => setPhoto(null)}
      />
    </>
  )
}
