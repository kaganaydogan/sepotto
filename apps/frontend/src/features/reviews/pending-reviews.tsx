import { ImageIcon } from 'lucide-react'
import { usePendingReviews } from './queries'
import { ItemReview } from './review-dialog'
import { StarIcon } from './stars'

/**
 * Karar #87 · Siparişlerim'in üstünde, teslim alınıp henüz değerlendirilmemiş ürünler: tek satırda yana kayan küçük kartlar, her birinde
 * "Değerlendir" (Siparişlerim'deki pencerenin aynısı). Değerlendirilen ürün şeritten düşer; hiç kalmayınca şerit kalkar. Şerit ikincil
 * bilgidir: yüklenemezse sessizce gösterilmez (sipariş listesi etkilenmez).
 */
export function PendingReviewsStrip() {
  const query = usePendingReviews(true)
  const data = query.data
  if (!data || data.total === 0) return null
  return (
    <section aria-labelledby="pending-reviews-heading" className="min-w-0 rounded-[0.625rem] border bg-card px-5 pt-4 pb-4.5 max-md:px-3.5">
      <h2 id="pending-reviews-heading" className="flex items-center gap-2 text-[1.02rem] font-semibold tracking-[-0.01em]">
        <StarIcon className="size-[1.15rem] text-rating" />
        Değerlendirmenizi bekleyen ürünler
        <span className="font-normal text-muted-foreground tabular-nums">({data.total})</span>
      </h2>
      <ul className="relative -mx-1 mt-3 flex snap-x gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {data.items.map(({ item, sellerName }) => (
          <li
            key={item.id}
            className="grid w-[17.5rem] max-w-[85%] shrink-0 snap-start grid-cols-[3.5rem_minmax(0,1fr)] gap-3 rounded-md border bg-background p-3"
          >
            <span className="grid size-14 place-items-center overflow-hidden rounded-md bg-muted">
              {item.coverThumbUrl ? (
                <img src={item.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
              )}
            </span>
            <div className="min-w-0">
              <p className="line-clamp-2 text-[0.875rem] leading-snug font-medium break-words">{item.title}</p>
              <p className="mt-0.5 truncate text-[0.78rem] text-muted-foreground">Satıcı: {sellerName}</p>
              <ItemReview item={item} sellerName={sellerName} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
