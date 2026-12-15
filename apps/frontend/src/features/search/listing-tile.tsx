import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { ImageIcon, UserRoundIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, formatPrice, type SearchListingItem } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { FavoriteButton } from '@/features/favorites/favorite-button'
import { listingHref } from './search-params'
import { StarIcon } from '@/features/reviews/stars'
import { formatRating, ratingLabel } from '@/features/reviews/rating-format'

/** Başlık telefonda (dar sütun) iki satırlık yer tutar: yan yana kartlar ve iskelet aynı boyda kalır */
const TITLE_ROOM = 'min-h-[2.7em]'

/** Parmakla yana kaydırma: en az bu kadar yatay yol ve dikey yolun 1,5 katı (sayfayı aşağı kaydırmak fotoğraf değiştirmez) */
const SWIPE_MIN = 40

/**
 * Herkese açık ilan kartı (karar #67, #71, #79): İlan Ara, Ana Sayfa ve benzer ilanlar. Çerçevesiz kare fotoğraf; üstünde
 * hiçbir şey yok (karar #79: rozet ve kalp fotoğrafı kapatmaz). Altında:
 * - nokta satırı: ikinci fotoğrafı olan ilanda iki nokta (tıklayınca ya da telefonda yana kaydırınca ikinci fotoğraf; ilana
 *   gitmez). Satırın yeri tek fotoğraflı ilanda da durur: bütün kartlar aynı boyda.
 * - fiyat ve sağında favori kalbi; kendi ilanında kalp yerine "Sizin ilanınız".
 * - başlık (iki satır yeri) ve "● İkinci el · İzmir" (alıcının ilk sorduğu iki şey). Durumu/şehri yazılmamış eski ilanda kategori.
 * Bütün kart tıklanır: başlık bağlantısı kartın tamamını kaplar (`after:absolute after:inset-0`); ekran okuyucuda tek bağlantı,
 * adı ilan başlığıdır. Noktalar ve kalp onun üstünde durur (`relative z-10`).
 * İkinci fotoğraf kendiliğinden değişmez ve kart açılınca İNMEZ: fare noktalara gelince (ya da dokunulunca) indirilir.
 */
export function ListingTile({ listing: l }: { listing: SearchListingItem }) {
  const meta = [l.condition && ITEM_CONDITION_LABELS[l.condition], l.city].filter(Boolean)
  const second = l.coverThumbUrl ? l.secondThumbUrl : null
  const [shown, setShown] = useState<0 | 1>(0)
  // İkinci resim istendi mi (img ancak o zaman kurulur ve iner) ve indi mi (inmeden kapak gizlenmez: boş kare görünmez)
  const [wanted, setWanted] = useState(false)
  const [ready, setReady] = useState(false)
  const secondOn = shown === 1 && ready
  const show = (i: 0 | 1) => {
    if (i === 1) setWanted(true)
    setShown(i)
  }

  const swipe = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)

  return (
    <article
      className={cn(
        // Kart çerçevesi yalnız ilana KLAVYEYLE gelinince (başlık bağlantısı); kalbe ve noktaya basınca kendi halkaları görünür
        'group/tile relative flex w-full min-w-0 flex-col rounded-lg has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-offset-4 has-[a:focus-visible]:ring-offset-background',
        // Yatay parmak hareketi fotoğraf değiştirsin diye tarayıcıya bırakılmaz; dikey kaydırma olduğu gibi çalışır
        second && 'touch-pan-y',
      )}
      onPointerDown={(e) => {
        // Kaydırmadan sonra tarayıcı her zaman tıklama üretmez: bayrak yeni dokunuşa taşınmasın
        swiped.current = false
        if (second && e.pointerType === 'touch') swipe.current = { x: e.clientX, y: e.clientY }
      }}
      onPointerUp={(e) => {
        const start = swipe.current
        swipe.current = null
        if (!start) return
        const dx = e.clientX - start.x
        const dy = e.clientY - start.y
        if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return
        swiped.current = true
        show(dx < 0 ? 1 : 0)
      }}
      onPointerCancel={() => (swipe.current = null)}
      // Kaydırmanın sonunda gelen dokunma "tıklaması" ilana götürmesin
      onClickCapture={(e) => {
        if (!swiped.current) return
        swiped.current = false
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div className="relative aspect-square overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/4 ring-inset">
        {l.coverThumbUrl ? (
          <>
            <img src={l.coverThumbUrl} alt="" loading="lazy" decoding="async" className={cn(PHOTO, secondOn && 'opacity-0')} />
            {second && wanted && (
              <img src={second} alt="" decoding="async" onLoad={() => setReady(true)} className={cn(PHOTO, !secondOn && 'opacity-0')} />
            )}
          </>
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden />
          </span>
        )}
      </div>

      {/* Nokta satırı: yüksekliği hep aynı */}
      <div className="flex h-5 items-center justify-center">
        {second && (
          <div
            role="group"
            aria-label={`Fotoğraflar (${l.photoCount})`}
            className="relative z-10 flex"
            onPointerEnter={() => setWanted(true)}
            onFocus={() => setWanted(true)}
          >
            {([0, 1] as const).map((i) => (
              <button
                key={i}
                type="button"
                aria-label={`${i + 1}. fotoğraf`}
                aria-pressed={shown === i}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  show(i)
                }}
                className="group/dot grid size-6 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 rounded-full bg-foreground/22 transition-[width,background-color] duration-200 group-hover/dot:bg-foreground/45 group-aria-pressed/dot:w-3.5 group-aria-pressed/dot:bg-foreground"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Satırın boyu kalp düğmesininki (telefonda 40 px): kalpli ve "Sizin ilanınız" yazan kart aynı boyda */}
      {/* Büyük yazıda dar sütuna sığmazsa favori düğmesi fiyatın altına iner (yana taşmaz) */}
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-2 max-md:min-h-10">
        <p className={cn('text-[1.06rem] leading-6 font-bold tracking-tight', l.price === 0 && 'text-success-strong')}>
          {formatPrice(l.price, l.currency)}
        </p>
        {l.isOwn ? (
          <span className="flex min-w-0 items-center gap-1 text-[0.6875rem] font-medium text-info-strong">
            <UserRoundIcon className="size-3 text-info" aria-hidden />
            Sizin ilanınız
          </span>
        ) : (
          <FavoriteButton number={l.number} title={l.title} />
        )}
      </div>
      <h3 className={cn('line-clamp-2 text-[0.94rem] leading-[1.35] break-words', TITLE_ROOM)}>
        <Link
          to={listingHref(l.number)}
          className="decoration-1 underline-offset-3 outline-none group-hover/tile:underline after:absolute after:inset-0 after:content-['']"
        >
          {l.title}
        </Link>
      </h3>
      {/* Yer darsa şehir kısalır, durum hep okunur */}
      <p className="mt-1 flex min-w-0 items-center gap-x-1.5 text-[0.8rem] leading-5 text-muted-foreground">
        {meta.length > 0 ? (
          <>
            {l.condition && (
              <span className="flex shrink-0 items-center gap-1.5 font-medium text-foreground/80">
                <span
                  aria-hidden
                  className={cn('size-1.5 rounded-full', l.condition === 'NEW' ? 'bg-primary' : 'bg-muted-foreground/50')}
                />
                {ITEM_CONDITION_LABELS[l.condition]}
              </span>
            )}
            {l.rating && (
              // Karar #87: sıfır ürünün puanı; satırın boyu değişmez (kartlar aynı boyda kalır)
              <span className="flex shrink-0 items-center gap-1 font-medium text-foreground/80">
                <span aria-hidden>·</span>
                <StarIcon className="size-3.5 text-rating" />
                <span className="tabular-nums">{formatRating(l.rating.average)}</span>
                <span className="text-muted-foreground tabular-nums">({l.rating.count})</span>
                <span className="sr-only">
                  , {ratingLabel(l.rating.average)}, {l.rating.count} değerlendirme
                </span>
              </span>
            )}
            {l.condition && l.city && <span aria-hidden>·</span>}
            {l.city && <span className="min-w-0 truncate">{l.city}</span>}
          </>
        ) : (
          l.categoryPath && <span className="min-w-0 truncate">{l.categoryPath.split(' › ').at(-1)}</span>
        )}
      </p>
    </article>
  )
}

/** İki fotoğraf üst üste durur, yalnız saydamlık değişir: geçişte kartın boyu ve yeri oynamaz */
const PHOTO =
  'absolute inset-0 size-full object-cover [transition:opacity_.2s_ease-out,transform_.9s_cubic-bezier(.22,1,.36,1)] group-hover/tile:scale-[1.045]'

/** Yüklenirken kart iskeleti (aynı ölçülerde: sonuç gelince sayfa zıplamaz) */
export function ListingTileSkeleton() {
  const bar = 'block animate-pulse rounded-sm bg-muted'
  return (
    <div aria-hidden>
      <div className="aspect-square animate-pulse rounded-lg bg-muted" />
      <div className="h-5" />
      <div className="flex min-h-9 items-center max-md:min-h-10">
        <span className={cn(bar, 'h-4 w-2/5')} />
      </div>
      <div className={cn('text-[0.94rem] leading-[1.35]', TITLE_ROOM)}>
        <span className={cn(bar, 'h-3.5 w-4/5')} />
      </div>
      <div className="mt-1 flex h-5 items-center">
        <span className={cn(bar, 'h-3 w-3/5')} />
      </div>
    </div>
  )
}
