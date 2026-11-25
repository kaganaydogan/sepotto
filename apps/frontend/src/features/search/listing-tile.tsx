import { Link } from 'react-router'
import { ImageIcon, UserRoundIcon } from 'lucide-react'
import { formatPrice, type SearchListingItem } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { listingHref } from './search-params'

/** Başlık telefonda (dar sütun) iki satırlık yer tutar: yan yana kartlar ve iskelet aynı boyda kalır */
const TITLE_ROOM = 'min-h-[2.7em] lg:min-h-[1.35em]'

/**
 * Herkese açık ilan kartı (karar #67): İlan Ara, Ana Sayfa ve benzer ilanlar. Çerçevesiz kare fotoğraf, altında fiyat,
 * başlık, kategori ve yayın tarihi. Bütün kart tıklanır: başlık bağlantısı kartın tamamını kaplar
 * (`after:absolute after:inset-0`); ekran okuyucuda tek bağlantı, adı ilan başlığı olur.
 */
export function ListingTile({ listing: l }: { listing: SearchListingItem }) {
  return (
    <article className="group/tile relative flex w-full min-w-0 flex-col rounded-lg focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-4 focus-within:ring-offset-background">
      <div className="relative aspect-square overflow-hidden rounded-lg bg-muted ring-1 ring-foreground/4 ring-inset">
        {l.coverThumbUrl ? (
          <img
            src={l.coverThumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-700 ease-out group-hover/tile:scale-[1.03]"
          />
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden />
          </span>
        )}
        {l.isOwn && (
          <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-info-soft px-2 text-[11px] leading-5 font-medium text-info-strong ring-1 ring-info/20">
            <UserRoundIcon className="size-3 text-info" aria-hidden />
            Sizin ilanınız
          </span>
        )}
      </div>

      <div className="flex flex-col pt-3">
        <p className={cn('text-[1.06rem] leading-6 font-bold tracking-tight', l.price === 0 && 'text-success-strong')}>
          {formatPrice(l.price, l.currency)}
        </p>
        <h3 className={cn('mt-0.5 line-clamp-2 text-[0.94rem] leading-[1.35] break-words', TITLE_ROOM)}>
          <Link
            to={listingHref(l.number)}
            className="decoration-1 underline-offset-3 outline-none group-hover/tile:underline after:absolute after:inset-0 after:content-['']"
          >
            {l.title}
          </Link>
        </h3>
        {/* Yer darsa kategori kısalır, tarih hep okunur */}
        <p className="mt-1 flex gap-x-1 text-[0.8rem] leading-5 text-muted-foreground">
          {l.categoryPath && (
            <>
              <span className="min-w-0 truncate">{l.categoryPath.split(' › ').at(-1)}</span>
              <span aria-hidden>·</span>
            </>
          )}
          <time dateTime={l.publishedAt} title={formatDateTime(l.publishedAt)} className="shrink-0">
            {formatRelative(l.publishedAt)}
          </time>
        </p>
      </div>
    </article>
  )
}

/** Yüklenirken kart iskeleti (aynı ölçülerde: sonuç gelince sayfa zıplamaz) */
export function ListingTileSkeleton() {
  const bar = 'block animate-pulse rounded-sm bg-muted'
  return (
    <div aria-hidden>
      <div className="aspect-square animate-pulse rounded-lg bg-muted" />
      <div className="pt-3">
        <div className="flex h-6 items-center">
          <span className={cn(bar, 'h-4 w-2/5')} />
        </div>
        <div className={cn('mt-0.5 text-[0.94rem] leading-[1.35]', TITLE_ROOM)}>
          <span className={cn(bar, 'h-3.5 w-4/5')} />
        </div>
        <div className="mt-1 flex h-5 items-center">
          <span className={cn(bar, 'h-3 w-3/5')} />
        </div>
      </div>
    </div>
  )
}
