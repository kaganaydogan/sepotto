import { LockKeyholeIcon, ShieldCheckIcon, UserCheckIcon } from 'lucide-react'
import type { SessionUser } from '@sepotto/shared'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { useMe } from '@/features/auth/use-me'
import { useCategoryOptions } from '@/features/catalog/queries'
import {
  CategoryGrid,
  Feature,
  Hero,
  HeroHeading,
  HeroSearch,
  HowItWorks,
  LatestListings,
  PopularLinks,
  SectionHeading,
  SellCard,
} from './home-sections'

/**
 * Ana Sayfa (karar #36, #55).
 * Herkese açık (karar #63): vitrin + arama, kategoriler, son eklenen ilanlar, nasıl çalışır. Misafirde ayrıca güven
 * bölümü vardır; İlan Ver girişe yönlendirir.
 */
export function HomePage() {
  const { data: me, isPending, isError, isFetching, refetch } = useMe()
  if (isPending) return <div className="min-h-[60svh]" aria-busy />
  // Sunucuya ulaşılamadı: oturumu açık üyeye misafir ekranı gösterme
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  // key: aynı sekmede kullanıcı değişirse yazılmış arama kalmaz (karar #55)
  return <Home key={me?.id ?? 'misafir'} me={me ?? null} />
}

function Home({ me }: { me: SessionUser | null }) {
  const categories = useCategoryOptions()

  return (
    <>
      <Hero>
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <HeroHeading>
              {me ? `Merhaba ${me.firstName}, kullanmadığın` : 'Kullanmadığın'} eşyaları değerlendir ya da aradığını hemen bul.
            </HeroHeading>
            <HeroSearch categories={categories.data ?? []} />
            {categories.data && categories.data.length > 0 && <PopularLinks categories={categories.data} />}
          </div>
          <SellCard />
        </div>
      </Hero>

      <div className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:space-y-12 sm:px-6 sm:py-10">
        <section aria-labelledby="kategoriler" className="space-y-4">
          <SectionHeading id="kategoriler" title="Kategoriler" />
          <CategoryGrid query={categories} />
        </section>

        <section aria-labelledby="son-eklenenler" className="space-y-4">
          <SectionHeading
            id="son-eklenenler"
            title="Son eklenen ilanlar"
            action={{ to: '/ilanlar', label: 'Tümünü gör' }}
          />
          <LatestListings />
        </section>

        {!me && <WhyUs />}
        <HowItWorks />
      </div>
    </>
  )
}

/** Misafire neden güvenebileceğini anlatır */
function WhyUs() {
  return (
    <section aria-labelledby="neden" className="space-y-5">
      <SectionHeading id="neden" title="Neden bu platform?" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Feature
          icon={UserCheckIcon}
          title="Doğrulanmış üyeler"
          text="Her üyenin e-posta adresi doğrulanır. Doğrulanmamış hesap ilan veremez, giriş yapamaz."
        />
        <Feature
          icon={ShieldCheckIcon}
          title="Moderatör onaylı ilanlar"
          text="Her ilan yayına girmeden önce incelenir. Kurallara aykırı ilanlar yayımlanmaz."
        />
        <Feature
          icon={LockKeyholeIcon}
          title="Bilgilerin sende kalır"
          text="Soyadın ve e-postan kimseye gösterilmez; telefonunu yalnız sen istersen üyeler görür."
        />
      </div>
    </section>
  )
}
