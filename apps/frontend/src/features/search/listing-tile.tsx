import { Link } from 'react-router'
import { ImageIcon, UserRoundIcon } from 'lucide-react'
import { formatPrice, type SearchListingItem } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { listingHref } from './search-params'

/**
 * Herkese açık ilan kartı: İlan Ara; Ana Sayfa'nın "Son eklenenler" bölümü de kullanır.
 * Kapak, kategori, başlık, fiyat ve yayın tarihi. Bütün kart tıklanır: başlık bağlantısı kartın tamamını kaplar
 * (`after:absolute after:inset-0`); ekran okuyucuda tek bağlantı, adı ilan başlığı olur.
 */
export function ListingTile({ listing: l }: { listing: SearchListingItem }) {
  return (
    <article className="group/tile relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-shadow focus-within:ring-2 focus-within:ring-ring hover:shadow-md">
      <div className="relative aspect-[4/3] bg-muted">
        {l.coverThumbUrl ? (
          <img
            src={l.coverThumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover transition-transform duration-300 group-hover/tile:scale-[1.03]"
          />
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden />
          </span>
        )}
        {l.photoCount > 1 && (
          <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-black/65 px-1.5 text-[11px] leading-5 font-medium text-white tabular-nums">
            <ImageIcon className="size-3" aria-hidden />
            {l.photoCount}
            <span className="sr-only">fotoğraf</span>
          </span>
        )}
        {l.isOwn && (
          <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-info-soft px-2 text-[11px] leading-5 font-medium text-info-strong ring-1 ring-info/20">
            <UserRoundIcon className="size-3 text-info" aria-hidden />
            Sizin ilanınız
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-3 sm:p-3.5">
        {l.categoryPath && <p className="truncate text-xs text-muted-foreground">{l.categoryPath}</p>}
        <h3 className="line-clamp-2 text-sm leading-snug font-semibold break-words sm:text-[15px]">
          <Link
            to={listingHref(l.number)}
            className="outline-none after:absolute after:inset-0 after:content-[''] group-hover/tile:text-primary"
          >
            {l.title}
          </Link>
        </h3>
        <p
          className={cn(
            'mt-auto pt-1 font-bold tracking-tight',
            l.price === 0 ? 'text-base text-success-strong' : 'text-base text-primary sm:text-lg',
          )}
        >
          {formatPrice(l.price, l.currency)}
        </p>
        <p className="text-xs text-muted-foreground">
          <time dateTime={l.publishedAt} title={formatDateTime(l.publishedAt)}>
            {formatRelative(l.publishedAt)}
          </time>
        </p>
      </div>
    </article>
  )
}

/** Yüklenirken kart iskeleti (aynı ölçülerde: sonuç gelince sayfa zıplamaz) */
export function ListingTileSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border bg-card" aria-hidden>
      <div className="aspect-[4/3] animate-pulse bg-muted" />
      <div className="space-y-2 p-3 sm:p-3.5">
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted/70" />
        <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
        <div className="h-5 w-1/3 animate-pulse rounded bg-muted" />
      </div>
    </div>
  )
}
