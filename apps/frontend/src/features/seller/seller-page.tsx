import { useEffect } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { HomeIcon, MailCheckIcon, SearchIcon, UserRoundXIcon } from 'lucide-react'
import { isSellerHandle } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { useDocumentTitle } from '@/lib/document-title'
import { LoadError } from '@/features/admin/page-parts'
import { ReauthHost } from '@/features/admin/reauth'
import { ListingTile, ListingTileSkeleton } from '@/features/search/listing-tile'
import { useSellerPage } from './queries'
import { ReviewSection } from '@/features/reviews/review-section'
import { SellerRatingBadge } from '@/features/reviews/rating-parts'

const monthYear = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })
const GRID = 'grid grid-cols-2 gap-x-3.5 gap-y-7 sm:gap-x-4 md:grid-cols-3 lg:grid-cols-4'

/**
 * Karar #81 · herkese açık satıcı sayfası (`/satici/<handle>`): ad + soyadın baş harfi, puanı, üyelik, yayındaki ilanlar ve
 * değerlendirmeler (#87). Telefon ve
 * e-posta yoktur (telefon, sahibi izin verdiyse ilan sayfasında üyelere). Askıdaki, doğrulama bekleyen ya da hiç olmayan satıcı,
 * bozuk adresle aynı "Satıcı bulunamadı" ekranını alır.
 */
export function SellerPage() {
  const { handle } = useParams()
  const query = useSellerPage(handle)
  const first = query.data?.pages[0]
  useDocumentTitle(first ? `${first.seller.displayName} · Satıcı` : null)
  useJumpToReviews(!!first)

  if (!isSellerHandle(handle)) return <SellerNotFound />
  if (query.isPending) return <SellerSkeleton />
  if (query.isError) {
    const e = query.error
    if (e instanceof ApiRequestError && (e.status === 404 || e.status === 400)) return <SellerNotFound />
    // Arka planda yenileme (ör. ilan pasife alınınca) geçici olarak başarısızsa yüklenmiş ilanlar silinmez: eldeki gösterilir
  }
  if (query.isError && !query.isRefetchError) {
    return (
      <div className="rounded-xl border bg-card">
        <LoadError message={query.error.message} onRetry={() => void query.refetch()} />
      </div>
    )
  }

  const { seller } = query.data.pages[0]
  // Sayfalar sırayla yüklenir; arada satıcı yeni ilan yayımlarsa bir ilan iki sayfada gelebilir: bir kez gösterilir
  const items = [...new Map(query.data.pages.flatMap((p) => p.listings.items).map((i) => [i.id, i])).values()]
  const total = query.data.pages.at(-1)?.listings.total ?? 0
  return (
    <div className="space-y-8">
      <nav aria-label="Konum" className="text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground hover:underline">
          Ana sayfa
        </Link>
        <span aria-hidden className="mx-2">
          ›
        </span>
        <span className="text-foreground">Satıcı</span>
      </nav>

      <header className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b pb-6">
        <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-md bg-muted text-xl font-bold text-primary">
          {seller.initials}
        </span>
        <div className="min-w-0 space-y-1.5">
          <h1 className="text-[1.6rem] leading-tight font-semibold tracking-[-0.025em] break-words">{seller.displayName}</h1>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {seller.rating && (
              <a href="#degerlendirmeler" className="rounded-sm hover:underline">
                <SellerRatingBadge rating={seller.rating} className="text-sm" />
              </a>
            )}
            <span>{monthYear.format(new Date(seller.memberSince))} tarihinden beri üye</span>
            <span>
              <b className="font-semibold text-foreground tabular-nums">{seller.listingCount}</b> ilan yayında
            </span>
            {seller.emailVerified && (
              <span className="min-w-0">
                <MailCheckIcon className="mr-1.5 -mt-0.5 inline size-4 text-success-strong" aria-hidden />
                E-postası doğrulanmış
              </span>
            )}
          </p>
        </div>
      </header>

      <section aria-labelledby="satici-ilanlari" className="space-y-5">
        <h2 id="satici-ilanlari" className="text-xl font-semibold tracking-[-0.015em]">
          Yayındaki ilanları
        </h2>
        {items.length === 0 ? (
          <p className="rounded-md bg-muted/70 px-4 py-6 text-center text-muted-foreground">Satıcının şu an yayında ilanı yok.</p>
        ) : (
          <>
            <ul className={GRID}>
              {items.map((l) => (
                <li key={l.id} className="flex">
                  <ListingTile listing={l} />
                </li>
              ))}
            </ul>
            <div className="flex flex-col items-center gap-3 pt-2 text-sm text-muted-foreground">
              <p className="tabular-nums">
                {total} ilanın {items.length} tanesi gösteriliyor
              </p>
              {query.hasNextPage && (
                <Button
                  variant="outline"
                  size="lg"
                  // Büyük yazıda dar ekrana sığmazsa iki satıra iner (yana taşmaz)
                  className="h-auto min-h-10 max-w-full px-6 py-2 whitespace-normal"
                  disabled={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? 'Yükleniyor…' : 'Daha fazla göster'}
                </Button>
              )}
            </div>
          </>
        )}
      </section>

      {/* Karar #87: satıcının bütün değerlendirmeleri, aldıkları ürünün adıyla */}
      <section id="degerlendirmeler" aria-labelledby="degerlendirmeler-baslik" className="scroll-mt-28 space-y-5 border-t pt-8">
        <h2 id="degerlendirmeler-baslik" className="text-xl font-semibold tracking-[-0.015em] break-words outline-none">
          Değerlendirmeler
        </h2>
        <ReviewSection key={seller.handle} scope={{ kind: 'seller', handle: seller.handle }} headingId="degerlendirmeler-baslik" />
      </section>
      {/* Moderatör soru ya da değerlendirme kaldırırken kodun süresi dolduysa sorulur (karar #110) */}
      <ReauthHost />
    </div>
  )
}

/** İkinci el ilandaki "Satıcının tüm değerlendirmeleri" bağlantısıyla gelinince bölüme kayılır (sayfa veri gelince çizilir) */
function useJumpToReviews(ready: boolean) {
  const { hash } = useLocation()
  useEffect(() => {
    if (!ready || hash !== '#degerlendirmeler') return
    const frame = requestAnimationFrame(() => document.getElementById('degerlendirmeler')?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [ready, hash])
}

function SellerNotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center py-12 text-center sm:py-20">
      <span className="grid size-16 place-items-center rounded-2xl bg-card text-primary shadow-sm ring-1 ring-border">
        <UserRoundXIcon className="size-8" aria-hidden />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">Satıcı bulunamadı</h1>
      <p className="mt-3 text-muted-foreground">Hesap kapanmış ya da bağlantı hatalı olabilir.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild size="lg" className="h-10 px-5">
          <Link to="/ilanlar">
            <SearchIcon aria-hidden />
            İlan Ara
          </Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="h-10 px-5">
          <Link to="/">
            <HomeIcon aria-hidden />
            Ana sayfa
          </Link>
        </Button>
      </div>
    </div>
  )
}

/** Yüklenirken aynı düzende iskelet: veri gelince sayfa zıplamaz */
function SellerSkeleton() {
  return (
    <div aria-busy="true" aria-label="Satıcı yükleniyor" className="space-y-8">
      <div className="h-4 w-40 animate-pulse rounded bg-muted/70" />
      <div className="flex items-center gap-5 border-b pb-6">
        <div className="size-16 animate-pulse rounded-md bg-muted" />
        <div className="space-y-2">
          <div className="h-7 w-48 animate-pulse rounded bg-muted" />
          <div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted/70" />
        </div>
      </div>
      <ul className={GRID}>
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i}>
            <ListingTileSkeleton />
          </li>
        ))}
      </ul>
    </div>
  )
}
