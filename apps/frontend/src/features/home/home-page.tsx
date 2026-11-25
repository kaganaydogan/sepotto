import { Link } from 'react-router'
import { ArrowRightIcon, MessagesSquareIcon, ShieldCheckIcon, UserCheckIcon } from 'lucide-react'
import type { SessionUser } from '@sepotto/shared'
import { ServerUnavailable } from '@/app/guards/server-unavailable'
import { useMe } from '@/features/auth/use-me'
import { useCategoryOptions } from '@/features/catalog/queries'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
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
 * Giriş yapmış üye: vitrin + arama, kategoriler, son eklenen ilanlar, nasıl çalışır.
 * Misafir: platformun tanıtımı + Giriş Yap / Kayıt Ol. İlanlar yalnız üyelere açık; misafirde hiç istenmez.
 */
export function HomePage() {
  const { data: me, isPending, isError, isFetching, refetch } = useMe()
  if (isPending) return <div className="min-h-[60svh]" aria-busy />
  // Sunucuya ulaşılamadı: oturumu açık üyeye misafir ekranı gösterme
  if (isError && me === undefined) return <ServerUnavailable onRetry={() => void refetch()} retrying={isFetching} />
  // key: aynı sekmede kullanıcı değişirse yazılmış arama kalmaz (karar #55)
  return me ? <MemberHome key={me.id} me={me} /> : <GuestHome />
}

// ───────────────────────── Giriş yapmış üye ─────────────────────────

function MemberHome({ me }: { me: SessionUser }) {
  const categories = useCategoryOptions(true)

  return (
    <>
      <Hero>
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
          <div className="min-w-0 space-y-6">
            <HeroHeading>
              Merhaba {me.firstName}, kullanmadığın eşyaları değerlendir ya da aradığını diğer üyelerden bul.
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

        <HowItWorks />
      </div>
    </>
  )
}

// ───────────────────────── Misafir ─────────────────────────

function GuestHome() {
  return (
    <>
      <Hero>
        <div className="max-w-2xl space-y-6">
          <HeroHeading>
            Üyelere özel ilan platformu. E-posta adresinle başvur, yönetici onayından
            sonra ilan vermeye ve mesajlaşmaya başla.
          </HeroHeading>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="cta" size="lg" className="h-12 px-6 text-[0.95rem]">
              <Link to="/giris">Giriş Yap</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="h-12 border-white/25 bg-white/5 px-6 text-[0.95rem] text-white hover:bg-white/12 hover:text-white"
            >
              <Link to="/kayit">
                Kayıt Ol
                <ArrowRightIcon aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </Hero>

      <div className="mx-auto max-w-7xl space-y-14 px-4 py-10 sm:px-6 sm:py-14">
        <section aria-labelledby="neden" className="space-y-5">
          <SectionHeading id="neden" title="Neden bu platform?" />
          <div className="grid gap-4 md:grid-cols-3">
            <Feature
              icon={UserCheckIcon}
              title="Yalnız üyeler"
              text="Kayıt e-posta ile yapılır ve her hesap yönetici onayından geçer. Karşındaki kişi onaylı bir üye."
            />
            <Feature
              icon={ShieldCheckIcon}
              title="Moderatör onaylı ilanlar"
              text="Her ilan yayına girmeden önce incelenir. Kurallara aykırı ilanlar yayımlanmaz, şikâyetler değerlendirilir."
            />
            <Feature
              icon={MessagesSquareIcon}
              title="Platform içinden iletişim"
              text="Satıcıyla platform içinden mesajlaşırsın; telefon numaranı paylaşmak zorunda kalmazsın."
            />
          </div>
        </section>
        <HowItWorks />
      </div>
    </>
  )
}
