import { useEffect, useState } from 'react'
import { useNavigationType } from 'react-router'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { WIDE } from '@/app/layouts/wide'
import { useMe } from '@/features/auth/use-me'
import { useCategoryOptions } from '@/features/catalog/queries'
import { useHomeShelves } from '@/features/search/queries'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { HeroCarousel } from './hero-carousel'
import { Budgets, CategoryCircles, CategoryShelf, Collections, LatestListings, Reveal, TrustNotes } from './home-sections'
import { SellStrip } from './sell-strip'
import './home.css'

/** Bu sayfa yüklemesinde ana sayfa açıldı mı? (Yenilemede ve ilk girişte de gezinme türü POP'tur) */
let opened = false

/**
 * Ana Sayfa (karar #36, #55, #67; #76). Herkese açık (karar #63).
 * Sıra: vitrin, kategoriler, yeni eklenenler, derlemeler, bütçeye göre, kategoride son ilanlar, satış şeridi, güven notları.
 * İlanı olmayan bölüm gösterilmez (GET /listings/home). Arama üst menüdedir.
 */
export function HomePage() {
  const { data: me, isPending, isError, isFetching, refetch } = useMe()
  if (isPending) return <div className="min-h-svh" aria-busy />
  // Sunucuya ulaşılamadı: oturumu açık üyeye misafir ekranı gösterme
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  // key: aynı sekmede kullanıcı değişirse satış alanına yazılan kalmaz (karar #55)
  return <Home key={me?.id ?? 'misafir'} />
}

function Home() {
  const categories = useCategoryOptions()
  const shelves = useHomeShelves()
  const navigation = useNavigationType()
  // Açılış hareketi: site açılınca ve ana sayfaya her gelişte; yalnız geri/ileri tuşunda oynamaz (kaldığı yere dönülür)
  const [opening] = useState(() => !opened || navigation !== 'POP')
  useEffect(() => {
    opened = true
  }, [])
  const list = categories.data ?? []
  const counts = shelves.data?.counts ?? {}

  return (
    <div className="home" data-opening={opening || undefined}>
      <h1 className="sr-only">
        {BRAND.name}: {BRAND.slogan}
      </h1>
      <HeroCarousel categories={list} counts={counts} opening={opening} />
      <div className={cn(WIDE, 'pb-16 sm:pb-18')}>
        <CategoryCircles query={categories} />
        <LatestListings />
        <Collections categories={list} counts={counts} />
        <Budgets show={Object.keys(counts).length > 0} />
        <CategoryShelf categories={list} shelves={shelves.data?.shelves ?? []} />
      </div>
      <SellStrip categories={list} />
      <Reveal className={WIDE}>
        <TrustNotes />
      </Reveal>
    </div>
  )
}
