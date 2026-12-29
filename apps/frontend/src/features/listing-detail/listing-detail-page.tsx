import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ArrowRightIcon, HomeIcon, SearchIcon, SearchXIcon } from 'lucide-react'
import { isListingNumber, type ListingDetail } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { useDocumentTitle } from '@/lib/document-title'
import { LoadError } from '@/features/admin/page-parts'
import { ReauthHost } from '@/features/admin/reauth'
import { ListingTile } from '@/features/search/listing-tile'
import { categorySearchHref } from '@/features/search/search-params'
import { useListingDetail } from './queries'
import { jumpToSection } from './detail-format'
import { BuyBar } from './buy-bar'
import { DetailGallery } from './detail-gallery'
import {
  DetailSectionBlock,
  ListingSpecs,
  PaymentShipping,
  PurchaseLines,
  SectionBar,
  SellerSection,
  type DetailSection,
} from './detail-sections'
import { sellerHref } from '@/features/seller/queries'
import { QuestionSection } from '@/features/questions/question-section'
import { ReviewSection } from '@/features/reviews/review-section'
import { ListingActions, ListingBreadcrumb, ListingDescription, ListingSummary, SellerCard, ShareRow, TrustList } from './detail-parts'
import './listing-detail.css'

/**
 * İlan Detay (`/ilan/<ilan no>`, karar #53). Yalnız Yayında ve sahibi aktif ilan açılır (sunucu kuralı);
 * diğer her durumda "İlan bulunamadı".
 *
 * Düzen (karar #79; ilk sürüm #74): beyaz zemin, ince çizgiler, gradyan yok. Geniş ekranda solda ilk ekrana sığan
 * fotoğraf sahnesi ve küçük resimler, altında ürün bilgileri, açıklama ve güvenli alışveriş; sağda kayarken yerinde kalan
 * satın alma kutusu (beyaz, ince çizgili: durum · marka, başlık, fiyat, stok, şehir, eylemler, güven satırları), satıcı ve paylaş.
 * Telefonda sıra: kenardan kenara fotoğraf şeridi → satın alma alanı → satıcı → bilgiler → açıklama → ipuçları → benzer;
 * "Sepete ekle" yukarıda kalınca fiyatla birlikte altta durur (karar #130).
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

/**
 * Bölüm çubuğundaki sıra (karar #81; Soru ve cevap #82; Değerlendirmeler #87). Soru sayısı herkese açık (cevaplanmış) sorulardır.
 */
const sectionsFor = (l: ListingDetail): DetailSection[] => [
  { id: 'aciklama', label: 'Açıklama' },
  { id: 'ozellikler', label: 'Özellikler' },
  // Karar #87: sıfır üründe ürünün değerlendirmeleri Özellikler'in ardından; ikinci elde satıcınınkiler Satıcı bölümünde
  ...(l.condition === 'NEW'
    ? [{ id: 'degerlendirmeler', label: l.rating ? `Değerlendirmeler (${l.rating.count})` : 'Değerlendirmeler' }]
    : []),
  { id: 'taksit-ve-kargo', label: 'Taksit ve kargo' },
  { id: 'soru-ve-cevap', label: `Soru ve cevap (${l.questionCount})` },
  { id: 'satici', label: l.condition !== 'NEW' && l.seller.rating ? `Satıcı (${l.seller.rating.count})` : 'Satıcı' },
]

const GRID = 'grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-x-10 xl:grid-cols-[minmax(0,1fr)_26rem] xl:gap-x-14'

function DetailView({ listing: l }: { listing: ListingDetail }) {
  useDocumentTitle(l.title)
  // Seçilen adet kutuda ve sabit çubukta aynıdır; başka ilana geçince 1'den başlar
  const [picked, setPicked] = useState({ id: l.id, n: 1 })
  const quantity = { pick: picked.id === l.id ? picked.n : 1, setPick: (n: number) => setPicked({ id: l.id, n }) }
  const sections = useMemo(() => sectionsFor(l), [l])
  useJumpToHash(l.number)
  return (
    <div className="detail-page space-y-4 lg:space-y-5">
      {/* Moderatör soru ya da değerlendirme kaldırırken kodun süresi dolduysa sorulur (karar #110) */}
      <ReauthHost />
      {!l.isOwn && l.stock > 0 && <BuyBar key={l.id} listing={l} quantity={quantity} />}
      <ListingBreadcrumb listing={l} />

      <div className={GRID}>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          {/* Başka ilana geçilince galeri baştan kurulsun */}
          <DetailGallery key={l.id} photos={l.photos} title={l.title} />
        </div>

        <aside aria-label="İlan özeti" className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="lg:sticky lg:top-26">
            {/* Telefonda kutu yok: içerik fotoğrafın altında düz akar (kenardan kenara çerçeve yalnız çizgi kalabalığı olurdu) */}
            <div key={l.id} className="detail-rise space-y-5 lg:rounded-md lg:border lg:bg-card lg:p-6">
              <ListingSummary listing={l} />
              <PurchaseLines listing={l} />
              <ListingActions listing={l} quantity={quantity} />
              <TrustList sellerVerified={l.seller.emailVerified} />
            </div>
            <div className="mt-6 border-t pt-6">
              <SellerCard seller={l.seller} isOwn={l.isOwn} />
            </div>
            <div className="mt-5">
              <ShareRow listing={l} />
            </div>
          </div>
        </aside>

        <div className="min-w-0 pt-2 lg:col-start-1 lg:row-start-2 lg:pt-4">
          <SectionBar sections={sections} />
          <div className="space-y-8 pt-6">
            <DetailSectionBlock id="aciklama" title="Ürün açıklaması">
              <ListingDescription text={l.description} />
            </DetailSectionBlock>
            <DetailSectionBlock id="ozellikler" title="Ürün özellikleri">
              <ListingSpecs listing={l} />
            </DetailSectionBlock>
            {l.condition === 'NEW' && (
              <DetailSectionBlock id="degerlendirmeler" title="Değerlendirmeler">
                <ReviewSection key={l.number} scope={{ kind: 'listing', number: l.number }} headingId="degerlendirmeler-baslik" />
              </DetailSectionBlock>
            )}
            <DetailSectionBlock id="taksit-ve-kargo" title="Taksit ve kargo">
              <PaymentShipping listing={l} />
            </DetailSectionBlock>
            <DetailSectionBlock id="soru-ve-cevap" title="Soru ve cevap">
              <QuestionSection listing={l} />
            </DetailSectionBlock>
            <DetailSectionBlock id="satici" title="Satıcı">
              <SellerSection listing={l} />
            </DetailSectionBlock>
          </div>
        </div>
      </div>

      {l.sellerListings.length > 0 && (
        <section aria-labelledby="seller-shelf-heading" className="space-y-6 pt-12">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-3">
            <h2 id="seller-shelf-heading" className="text-xl font-semibold tracking-[-0.02em] sm:text-[1.35rem]">
              Satıcının diğer ilanları
            </h2>
            <Link to={sellerHref(l.seller.handle)} className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline">
              Tümü ({l.seller.listingCount})
              <ArrowRightIcon className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="grid grid-cols-2 gap-x-3.5 gap-y-7 sm:gap-x-4 md:grid-cols-4">
            {l.sellerListings.map((s) => (
              <li key={s.id} className="flex">
                <ListingTile listing={s} />
              </li>
            ))}
          </ul>
        </section>
      )}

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

/**
 * Karar #93 · yönetimde "Sitede nasıl görünecek": ilan sayfasının üst kısmı ve açıklama, özellikler, taksit ve kargo bölümleri, sitedeki
 * parçalarla. Veri getiren bölümler (değerlendirmeler, sorular) ve raflar yok; çağıran basılamaz (inert) gösterir.
 */
export function ListingSitePreview({ listing: l }: { listing: ListingDetail }) {
  return (
    <div className="detail-page space-y-4 p-4 sm:p-6">
      <ListingBreadcrumb listing={l} />
      <div className={GRID}>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <DetailGallery key={l.id} photos={l.photos} title={l.title} />
        </div>
        <aside aria-label="İlan özeti" className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="space-y-5 lg:rounded-md lg:border lg:bg-card lg:p-6">
            <ListingSummary listing={l} />
            <PurchaseLines listing={l} />
            <ListingActions listing={l} quantity={{ pick: 1, setPick: () => {} }} />
            <TrustList sellerVerified={l.seller.emailVerified} />
          </div>
          <div className="mt-6 border-t pt-6">
            <SellerCard seller={l.seller} isOwn={false} />
          </div>
        </aside>
        <div className="min-w-0 space-y-8 pt-2 lg:col-start-1 lg:row-start-2 lg:pt-4">
          <DetailSectionBlock id="aciklama" title="Ürün açıklaması">
            <ListingDescription text={l.description} />
          </DetailSectionBlock>
          <DetailSectionBlock id="ozellikler" title="Ürün özellikleri">
            <ListingSpecs listing={l} />
          </DetailSectionBlock>
          <DetailSectionBlock id="taksit-ve-kargo" title="Taksit ve kargo">
            <PaymentShipping listing={l} />
          </DetailSectionBlock>
        </div>
      </div>
    </div>
  )
}

/**
 * Bölüm bağlantısıyla gelinince (ör. İlanlarım'daki "2 soru cevap bekliyor" → `#soru-ve-cevap`) o bölüme kayılır. Sayfa veri
 * gelmeden çizilmediği için tarayıcının kendi kaydırması işe yaramaz; ilan açılınca bir kez yapılır.
 */
function useJumpToHash(number: number) {
  const { hash } = useLocation()
  useEffect(() => {
    let id: string
    try {
      id = decodeURIComponent(hash.slice(1))
    } catch {
      return // bozuk yüzde kodlaması ("#%E0"): sayfa çökmesin, kaydırılmaz
    }
    if (!id) return
    const frame = requestAnimationFrame(() => jumpToSection(id))
    return () => cancelAnimationFrame(frame)
    // Yalnız ilan değişince: bölüm çubuğuna basmak da adresi değiştirir, ikinci kez kaydırılmasın
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [number])
}

/** Yayında olmayan, kaldırılan, hiç olmayan ilan veya bozuk adres: hepsi aynı mesaj (ilanın varlığı ele verilmez) */
function ListingNotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center py-12 text-center sm:py-20">
      <span className="grid size-16 place-items-center rounded-2xl bg-card text-primary shadow-sm ring-1 ring-border">
        <SearchXIcon className="size-8" aria-hidden />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">İlan bulunamadı</h1>
      <p className="mt-3 text-muted-foreground">İlan yayından kaldırılmış, satılmış ya da bağlantı hatalı olabilir.</p>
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
        <div className="@container space-y-3 max-lg:-mx-4 sm:max-lg:-mx-6">
          <div className="aspect-[4/3] animate-pulse bg-muted lg:aspect-auto lg:h-[min(75cqw,calc(100svh-17.5rem))] lg:min-h-64 lg:rounded-md" />
          <div className="hidden gap-2 pl-15 lg:flex">
            {[0, 1, 2].map((n) => (
              <div key={n} className="size-16 animate-pulse rounded-[0.3rem] bg-muted/70" />
            ))}
          </div>
        </div>
        <div className="space-y-4 self-start lg:rounded-md lg:border lg:bg-card lg:p-6" aria-hidden>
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
