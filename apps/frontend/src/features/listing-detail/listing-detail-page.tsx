import { useEffect, useId } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowRightIcon, HomeIcon, SearchIcon, SearchXIcon } from 'lucide-react'
import { isListingNumber, type ListingDetail } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { BRAND } from '@/lib/brand'
import { LoadError } from '@/features/admin/page-parts'
import { ListingTile } from '@/features/search/listing-tile'
import { categorySearchHref } from '@/features/search/search-params'
import { useListingDetail } from './queries'
import { DetailGallery } from './detail-gallery'
import {
  ListingActions,
  ListingBreadcrumb,
  ListingDescription,
  ListingFacts,
  ListingSummary,
  SafetyTips,
  SellerCard,
  ShareRow,
  TrustList,
} from './detail-parts'
import { longDate } from './detail-format'
import './listing-detail.css'

/**
 * İlan Detay (`/ilan/<ilan no>`, karar #53). Yalnız Yayında ve sahibi aktif ilan açılır (sunucu kuralı);
 * diğer her durumda "İlan bulunamadı".
 *
 * Düzen (karar #74; vitrin dili karar #71): beyaz zemin, ince çizgiler. Geniş ekranda solda fotoğraflar alt
 * alta (büyüteçli), altında ürün bilgileri, açıklama ve güvenli alışveriş; sağda kayarken yerinde kalan satın alma
 * sütunu (nane → krem zemin: durum · marka, başlık, fiyat, stok, şehir, eylem, güven satırları), satıcı ve paylaş.
 * Telefonda sıra: kenardan kenara fotoğraf şeridi → satın alma alanı → satıcı → bilgiler → açıklama → ipuçları → benzer.
 * Stok 0 ise sayfa açılır ("Tükendi"): paylaşılmış bağlantı ölmesin (karar #69).
 */
export function ListingDetailPage() {
  const { no } = useParams()
  const query = useListingDetail(no)

  if (!isListingNumber(no)) return <ListingNotFound />
  if (query.isPending) return <DetailSkeleton />
  if (query.isError) {
    const e = query.error
    if (e instanceof ApiRequestError && (e.status === 404 || e.status === 400)) return <ListingNotFound />
    return (
      <div className="rounded-xl border bg-card">
        <LoadError message={e.message} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  return <DetailView listing={query.data} />
}

/** Sekme başlığı ilanın adı olur (geçmiş, yer imi, sekmeler arasında bulma); sayfadan çıkınca eskisine döner */
function useDocumentTitle(title: string) {
  useEffect(() => {
    const previous = document.title
    document.title = `${title} · ${BRAND.name}`
    return () => {
      document.title = previous
    }
  }, [title])
}

const GRID = 'grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-x-10 xl:grid-cols-[minmax(0,1fr)_26rem] xl:gap-x-14'
/** Telefonda satın alma alanı kenardan kenara (kapsayıcının yan boşluğu kadar taşar) */
const BLEED = 'max-lg:-mx-4 max-lg:rounded-none max-lg:px-4 sm:max-lg:-mx-6 sm:max-lg:px-6'

function DetailView({ listing: l }: { listing: ListingDetail }) {
  useDocumentTitle(l.title)
  const soonId = useId()
  return (
    <div className="space-y-4 lg:space-y-5">
      <ListingBreadcrumb listing={l} />

      <div className={GRID}>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          {/* Başka ilana geçilince galeri baştan kurulsun */}
          <DetailGallery
            key={l.id}
            photos={l.photos}
            title={l.title}
            caption={[l.city, longDate(l.publishedAt)].filter(Boolean).join(' · ')}
            soldOut={l.stock <= 0}
          />
        </div>

        <aside aria-label="İlan özeti" className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="lg:sticky lg:top-26">
            <div key={l.id} className={`detail-buybox detail-rise space-y-5 rounded-md p-5 lg:p-6 ${BLEED}`}>
              <ListingSummary listing={l} />
              <ListingActions listing={l} soonId={soonId} />
              <TrustList />
            </div>
            <div className="mt-6 border-t pt-6">
              <SellerCard seller={l.seller} isOwn={l.isOwn} />
            </div>
            <div className="mt-5">
              <ShareRow listing={l} soonId={soonId} />
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-11 pt-4 lg:col-start-1 lg:row-start-2 lg:pt-6">
          <ListingFacts listing={l} />
          <ListingDescription text={l.description} />
          {!l.isOwn && <SafetyTips />}
        </div>
      </div>

      {l.similar.length > 0 && l.category && (
        <section aria-labelledby="similar-heading" className="scroll-mt-28 space-y-6 pt-12">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-3">
            <h2 id="similar-heading" className="scroll-mt-28 text-xl font-semibold tracking-[-0.02em] sm:text-[1.35rem]">
              Benzer ilanlar
            </h2>
            <Link
              to={categorySearchHref(l.category.id)}
              className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
            >
              {l.category.name} ilanlarının tümü
              <ArrowRightIcon className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-x-3.5 gap-y-7 sm:gap-x-4 md:grid-cols-4">
            {l.similar.map((s) => (
              <li key={s.id} className="flex">
                <ListingTile listing={s} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** Yayında olmayan, kaldırılan, hiç olmayan ilan veya bozuk adres: hepsi aynı mesaj (ilanın varlığı ele verilmez) */
function ListingNotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center py-12 text-center sm:py-20">
      <span className="grid size-16 place-items-center rounded-2xl bg-card text-primary shadow-sm ring-1 ring-border">
        <SearchXIcon className="size-8" aria-hidden />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">İlan bulunamadı</h1>
      <p className="mt-3 text-muted-foreground">
        İlan yayından kaldırılmış, satılmış ya da bağlantı hatalı olabilir. Benzer ilanları aramada bulabilirsiniz.
      </p>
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
function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="İlan yükleniyor" className="space-y-5">
      <div className="h-4 w-64 max-w-full animate-pulse rounded bg-muted/70" />
      <div className={GRID}>
        <div className="space-y-3">
          <div className="aspect-[4/3] animate-pulse rounded-xl bg-muted lg:aspect-[16/10]" />
          <div className="flex gap-2">
            {[0, 1, 2].map((n) => (
              <div key={n} className="size-[4.5rem] animate-pulse rounded-lg bg-muted/70" />
            ))}
          </div>
        </div>
        <div className="space-y-4 self-start rounded-2xl border bg-card p-5" aria-hidden>
          <div className="h-5 w-32 animate-pulse rounded-full bg-muted/70" />
          <div className="h-7 w-4/5 animate-pulse rounded bg-muted" />
          <div className="h-9 w-1/2 animate-pulse rounded bg-muted" />
          <div className="h-12 w-full animate-pulse rounded-md bg-muted/70" />
          <div className="grid grid-cols-2 gap-2">
            <div className="h-11 animate-pulse rounded-md bg-muted/60" />
            <div className="h-11 animate-pulse rounded-md bg-muted/60" />
          </div>
        </div>
      </div>
    </div>
  )
}
