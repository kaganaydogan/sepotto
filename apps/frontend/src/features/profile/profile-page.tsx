import { Link } from 'react-router'
import { ArrowRightIcon, BadgeCheckIcon, CalendarIcon, CircleCheckBigIcon, HomeIcon, LockIcon, PlusIcon, StoreIcon, UserXIcon } from 'lucide-react'
import { ROLE_LABELS, type MyProfile } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { UserAvatar } from '@/components/user-avatar'
import { EmptyState, LoadError } from '@/features/admin/page-parts'
import { ApiRequestError } from '@/lib/api'
import { BRAND } from '@/lib/brand'
import { ContactSection } from './contact-section'
import { useMyProfile } from './queries'

const longDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })

/**
 * Profilim (karar #56): kişisel özet, ilan sayıları (İlanlarım'ın ilgili sekmesine bağlantı) ve
 * düzenlenebilen tek bölüm olan iletişim bilgileri. Ad, e-posta, rol yalnız okunur; değişikliği yönetim yapar.
 */
export function ProfilePage() {
  const profile = useMyProfile()

  return (
    <div className="mx-auto max-w-4xl space-y-5 sm:space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Profilim</h1>
        <p className="text-sm text-muted-foreground sm:text-base">
          Hesap bilgileriniz, ilanlarınızın özeti ve diğer üyelerle paylaştığınız iletişim bilgisi.
        </p>
      </header>

      {profile.isPending ? (
        <ProfileSkeleton />
      ) : profile.isError ? (
        <section className="rounded-xl bg-card ring-1 ring-border">
          {profile.error instanceof ApiRequestError && profile.error.status === 404 ? (
            <EmptyState
              icon={UserXIcon}
              title="Profil bulunamadı"
              description={`Hesabınıza ulaşılamadı. Sorun sürerse: ${BRAND.support}`}
            >
              <Button asChild variant="outline">
                <Link to="/">
                  <HomeIcon aria-hidden /> Ana sayfa
                </Link>
              </Button>
            </EmptyState>
          ) : (
            <LoadError message={profile.error.message} onRetry={() => void profile.refetch()} />
          )}
        </section>
      ) : (
        <ProfileContent profile={profile.data} />
      )}
    </div>
  )
}

function ProfileContent({ profile }: { profile: MyProfile }) {
  const fullName = `${profile.firstName} ${profile.lastName}`
  const memberSince = longDate.format(new Date(profile.memberSince))

  return (
    <>
      {/* Özet */}
      <section aria-label="Özet" className="flex items-center gap-4 rounded-xl bg-card p-4 ring-1 ring-border sm:p-6">
        <UserAvatar firstName={profile.firstName} lastName={profile.lastName} size="lg" />
        <div className="min-w-0 space-y-1">
          <p className="text-lg font-semibold break-words sm:text-xl">{fullName}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CalendarIcon className="size-4" aria-hidden />
              {memberSince} tarihinden beri üye
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BadgeCheckIcon className="size-4 text-success" aria-hidden />
              Yönetici onaylı hesap
            </span>
          </p>
        </div>
      </section>

      <ListingCounts counts={profile.listingCounts} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <ContactSection profile={profile} />
        <AccountSection profile={profile} memberSince={memberSince} />
      </div>
    </>
  )
}

/** Yayındaki ve tamamlanan ilan sayısı; her kart İlanlarım'ın o sekmesini açar (`?durum=`). */
function ListingCounts({ counts }: { counts: MyProfile['listingCounts'] }) {
  const items = [
    { label: 'Yayındaki ilanlar', value: counts.published, href: '/ilanlarim?durum=yayinda', icon: StoreIcon },
    { label: 'Tamamlanan ilanlar', value: counts.completed, href: '/ilanlarim?durum=tamamlanan', icon: CircleCheckBigIcon },
  ]
  const none = counts.published === 0 && counts.completed === 0

  return (
    <section aria-labelledby="counts-heading" className="space-y-3">
      <h2 id="counts-heading" className="text-base font-semibold">
        İlanlarım
      </h2>
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        {items.map(({ label, value, href, icon: Icon }) => (
          <li key={href}>
            <Link
              to={href}
              aria-label={`${label}: ${value}. İlanlarım'da göster`}
              className="group flex items-center gap-3 rounded-xl bg-card p-4 ring-1 ring-border transition-colors hover:bg-muted/50 hover:ring-primary/30 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-2xl leading-none font-bold tabular-nums" data-testid="count-value">
                  {value}
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">{label}</span>
              </span>
              <ArrowRightIcon
                className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
      {none && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          Henüz yayında ya da tamamlanmış ilanınız yok.
          <Link to="/ilan-ver" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <PlusIcon className="size-4" aria-hidden /> İlk ilanınızı verin
          </Link>
        </p>
      )}
    </section>
  )
}

/** Sistemin yönettiği bilgiler: yalnız okunur. Kimlik bilgisini yönetim değiştirir (karar #56). */
function AccountSection({ profile, memberSince }: { profile: MyProfile; memberSince: string }) {
  const rows = [
    ['Ad soyad', `${profile.firstName} ${profile.lastName}`],
    ['E-posta', profile.email],
    ['Rol', ROLE_LABELS[profile.role]],
    ['Üyelik tarihi', memberSince],
  ] as const

  return (
    <section aria-labelledby="account-heading" className="rounded-xl bg-card p-4 ring-1 ring-border sm:p-6">
      <h2 id="account-heading" className="flex items-center gap-2 text-base font-semibold">
        <LockIcon className="size-4 text-muted-foreground" aria-hidden />
        Hesap bilgileri
      </h2>
      <dl className="mt-4 space-y-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="grid grid-cols-1 gap-0.5 min-[420px]:grid-cols-[7rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 border-t pt-4 text-xs text-muted-foreground">
        Bu bilgiler yönetim tarafından onaylanır ve buradan değiştirilemez. Ad, e-posta veya rol için site
        İşlem birimine başvurun.
      </p>
    </section>
  )
}

function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Profil yükleniyor" className="space-y-5">
      <div className="h-24 animate-pulse rounded-xl bg-muted" />
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
      </div>
      <div className="h-56 animate-pulse rounded-xl bg-muted" />
    </div>
  )
}
