import { Link } from 'react-router'
import {
  BanIcon,
  BellIcon,
  ChevronRightIcon,
  ImageIcon,
  MapPinIcon,
  MessageCircleQuestionIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  StarIcon,
  UserRoundIcon,
  type LucideIcon,
} from 'lucide-react'
import type { AccountOverview, OngoingWork } from '@sepotto/shared'
import { useLogout } from '@/features/auth/use-logout'
import { usePendingReviews } from '@/features/reviews/queries'
import { ItemReview } from '@/features/reviews/review-dialog'
import { formatRating } from '@/features/reviews/rating-format'
import { ApiRequestError } from '@/lib/api'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { AccountBand, LINK, LoadFailed, Skeleton } from './account-shell'
import { useAccountOverview } from './queries'
import { dateShort, phoneText } from './format'

/**
 * Karar #91 · Hesabım: vitrin bandında ad ve üç gerçek sayı; altında süren işler (işlem bekleyen satış önce), hesap bölümleri (her kartta
 * o bölümün gerçek bilgisi) ve değerlendirme bekleyen ürünler. Boş kalan bölüm çıkmaz.
 */
export function AccountHomePage() {
  useDocumentTitle('Hesabım')
  const overview = useAccountOverview()
  const logout = useLogout()
  const o = overview.data

  return (
    <>
      <AccountBand label="Hesabım">{o ? <Hero o={o} /> : <div className="h-[11.5rem] sm:h-[11rem]" />}</AccountBand>
      <div className="mx-auto w-full max-w-7xl px-4 pt-7 pb-16 sm:px-6 sm:pt-9">
        {overview.isPending ? (
          <Skeleton rows={3} height="h-36" />
        ) : overview.isError ? (
          <LoadFailed
            message={overview.error instanceof ApiRequestError ? overview.error.message : 'Hesabınız yüklenemedi.'}
            onRetry={() => void overview.refetch()}
          />
        ) : (
          <div className="account-rise grid gap-11">
            {o!.ongoing.length > 0 && <Ongoing items={o!.ongoing} />}
            <Sections o={o!} />
            <PendingReviews />
            <div>
              <button
                type="button"
                className={cn(LINK, 'font-medium text-muted-foreground')}
                disabled={logout.isPending}
                onClick={() => logout.mutate()}
              >
                {logout.isPending ? 'Çıkış yapılıyor…' : 'Çıkış Yap'}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function Hero({ o }: { o: AccountOverview }) {
  const initials = `${o.firstName[0] ?? ''}${o.lastName[0] ?? ''}`.toLocaleUpperCase('tr')
  return (
    <div className="flex flex-wrap items-center gap-x-7 gap-y-5 pt-7 pb-8 sm:pt-11 sm:pb-12">
      <span
        aria-hidden
        className="grid size-18 shrink-0 animate-[account-rise_0.6s_cubic-bezier(0.22,1,0.36,1)_both] place-items-center rounded-full bg-brand-deep text-2xl font-semibold text-white ring-6 ring-white/70 sm:size-24 sm:text-[2rem]"
      >
        {initials}
      </span>
      <div className="min-w-0">
        <h1 tabIndex={-1} className="text-[2rem] leading-[1.05] font-bold tracking-[-0.04em] break-words outline-none sm:text-[2.75rem]">
          {o.firstName} {o.lastName}
        </h1>
        <p className="mt-2 text-[0.97rem] text-foreground/80">
          {dateShort(o.memberSince, true)} tarihinden beri üye
          {o.emailVerified && ' · e-posta doğrulandı'}
        </p>
      </div>
      <ul className="account-rise flex w-full gap-7 sm:gap-9 lg:ml-auto lg:w-auto">
        <Fact to="/siparislerim?sekme=devam" value={String(o.counts.ordersInProgress)} label="Yoldaki sipariş" />
        <Fact to="/ilanlarim?durum=yayinda" value={String(o.counts.publishedListings)} label="Yayındaki ilan" />
        {o.sellerRating && (
          <Fact
            to={`/satici/${o.sellerHandle}`}
            value={formatRating(o.sellerRating.average)}
            star
            label={`Satıcı puanı · ${o.sellerRating.count}`}
          />
        )}
      </ul>
    </div>
  )
}

function Fact({ to, value, label, star }: { to: string; value: string; label: string; star?: boolean }) {
  return (
    <li>
      <Link to={to} className="group block rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="flex items-center gap-1 text-[1.6rem] leading-tight font-bold tracking-[-0.03em] tabular-nums sm:text-[1.75rem]">
          {value}
          {star && <StarIcon className="size-4 fill-rating text-rating" aria-hidden />}
        </span>
        <span className="block text-[0.875rem] text-foreground/80 group-hover:underline group-hover:underline-offset-3">{label}</span>
      </Link>
    </li>
  )
}

const STEP: Record<OngoingWork['status'], number> = {
  PLACED: 0.1,
  PREPARING: 0.36,
  SHIPPED: 0.68,
  NOT_DELIVERED: 0.68,
  RETURN_REQUESTED: 0.8,
  RETURN_APPROVED: 0.87,
  RETURN_SHIPPED: 0.94,
}

function Ongoing({ items }: { items: OngoingWork[] }) {
  return (
    <section aria-labelledby="ongoing-heading">
      <div className="mb-4 flex items-baseline gap-3">
        <h2 id="ongoing-heading" className="text-[1.35rem] font-semibold tracking-[-0.025em]">
          Süren işler
        </h2>
        <Link to="/siparislerim" className={cn(LINK, 'ml-auto')}>
          Siparişlerim
        </Link>
      </div>
      <ul className="account-rise grid grid-cols-1 gap-5 lg:grid-cols-3">
        {items.map((w) => (
          <li key={w.packageId}>
            <OngoingCard w={w} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Kartın başlığı ve notu; `red`: sıra kişide */
function ongoingText(w: OngoingWork): { title: string; note: string; red: boolean } {
  const seller = w.side === 'SELLER'
  switch (w.status) {
    case 'SHIPPED':
      return { title: 'Kargoda', note: w.shippedAt ? `${dateShort(w.shippedAt)} tarihinde kargoya verildi.` : 'Kargoya verildi.', red: false }
    case 'NOT_DELIVERED':
      return { title: 'Paket ulaşmadı', note: seller ? 'Alıcı paketi almadığını bildirdi.' : 'Paketiniz araştırılıyor.', red: seller }
    case 'RETURN_REQUESTED':
      return seller
        ? { title: 'İade talebi', note: 'Alıcı iade istedi; yanıtınızı bekliyor.', red: true }
        : { title: 'İade istendi', note: 'Satıcının yanıtı bekleniyor.', red: false }
    case 'RETURN_APPROVED':
      return seller
        ? { title: 'İade onaylandı', note: 'Alıcı ürünü kargoya verecek.', red: false }
        : { title: 'İade onaylandı', note: 'Ürünü kargoya vermeniz bekleniyor.', red: true }
    case 'RETURN_SHIPPED':
      return { title: 'İade kargoda', note: seller ? 'Ürün size geliyor.' : 'Satıcı teslim alınca tutar iade edilir.', red: false }
    default: {
      if (!seller)
        return {
          title: w.status === 'PREPARING' ? 'Hazırlanıyor' : 'Sipariş alındı',
          note: `Satıcı en geç ${dateShort(w.shipBy)} tarihinde kargoya verecek.`,
          red: false,
        }
      const late = new Date(`${w.shipBy}T23:59:59+03:00`) < new Date()
      return { title: 'Kargoya verin', note: `${late ? 'Son gün geçti' : 'Son gün'}: ${dateShort(w.shipBy)}`, red: true }
    }
  }
}

function OngoingCard({ w }: { w: OngoingWork }) {
  const seller = w.side === 'SELLER'
  const { title, note, red } = ongoingText(w)
  const href = seller ? '/satislarim' : `/siparislerim/${w.orderNumber}`
  return (
    <article className="flex h-full flex-col gap-3.5 rounded-2xl border bg-card p-5">
      <div className="flex items-center gap-3.5">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
          {w.thumbUrl ? (
            <img src={w.thumbUrl} alt="" loading="lazy" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-[0.84rem] text-muted-foreground">
            {seller ? 'Satışınız' : 'Siparişiniz'} · <span className="tabular-nums">{w.orderNumber}</span>
          </p>
          <p className="mt-0.5 line-clamp-2 text-[0.97rem] leading-snug font-semibold break-words">
            {w.title}
            {w.moreItems > 0 && <span className="font-normal text-muted-foreground"> ve {w.moreItems} ürün daha</span>}
          </p>
        </div>
      </div>
      <p className={cn('flex items-center gap-2 text-[0.97rem] font-semibold', red && 'text-destructive-strong')}>
        <span aria-hidden className={cn('size-2 rounded-full', red ? 'bg-destructive' : 'bg-primary')} />
        {title}
      </p>
      <p className="-mt-2 text-[0.9rem] text-foreground/80">{note}</p>
      <div className="h-[3px] overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className={cn('account-fill h-full rounded-full', red ? 'bg-destructive' : 'bg-primary')}
          style={{ width: `${STEP[w.status] * 100}%` }}
        />
      </div>
      <div className="mt-auto flex gap-5 pt-1">
        <Link to={href} className={cn(LINK, 'text-[0.9rem]')}>
          {seller ? 'Satışa git' : 'Ayrıntılar'}
        </Link>
      </div>
    </article>
  )
}

interface Section {
  to: string
  icon: LucideIcon
  title: string
  info: React.ReactNode
}

function Sections({ o }: { o: AccountOverview }) {
  const c = o.counts
  const account: Section[] = [
    {
      to: '/hesabim/bilgiler',
      icon: UserRoundIcon,
      title: 'Kişisel bilgiler',
      info: [`${o.firstName} ${o.lastName}`, phoneText(o.phone)].filter(Boolean).join(' · '),
    },
    {
      to: '/hesabim/guvenlik',
      icon: ShieldCheckIcon,
      title: 'Giriş ve güvenlik',
      info: [
        o.passwordChangedAt ? `Şifre ${dateShort(o.passwordChangedAt)} tarihinde değişti` : 'Şifre ve e-posta',
        `${c.sessions} cihaz`,
      ].join(' · '),
    },
    {
      to: '/hesabim/adresler',
      icon: MapPinIcon,
      title: 'Adreslerim',
      info: c.addresses ? (
        <>
          <b className="font-semibold text-primary">{c.addresses} adres</b>
          {o.defaultAddressTitle && ` · ${o.defaultAddressTitle} varsayılan`}
        </>
      ) : (
        'Kayıtlı adres yok'
      ),
    },
    {
      to: '/hesabim/bildirimler',
      icon: BellIcon,
      title: 'Bildirimler',
      info: c.emailTopicsOn ? `${c.emailTopicsOn} konuda e-posta açık` : 'E-postalar kapalı',
    },
    { to: '/hesabim/verilerim', icon: SlidersHorizontalIcon, title: 'Verilerim ve hesabım', info: 'İndir, dondur ya da sil' },
    {
      to: '/hesabim/engellenenler',
      icon: BanIcon,
      title: 'Engellediklerim',
      info: c.blocked ? <b className="font-semibold text-primary">{c.blocked} kişi</b> : 'Kimse yok',
    },
  ]
  const shopping: Section[] = [
    {
      to: '/hesabim/degerlendirmeler',
      icon: StarIcon,
      title: 'Değerlendirmelerim',
      info: c.pendingReviews ? (
        <>
          <b className="font-semibold text-primary">{c.pendingReviews} ürün</b> sizi bekliyor
        </>
      ) : (
        'Yazdığınız değerlendirmeler'
      ),
    },
    {
      to: '/hesabim/sorular',
      icon: MessageCircleQuestionIcon,
      title: 'Sorularım',
      info: c.questionsWaiting ? (
        <>
          <b className="font-semibold text-primary">{c.questionsWaiting} soru</b> cevap bekliyor
        </>
      ) : (
        'Satıcılara sorduklarınız'
      ),
    },
  ]
  return (
    <>
      <SectionGrid id="account-heading" title="Hesabınız" items={account} />
      <SectionGrid id="shopping-heading" title="Alışveriş" items={shopping} />
    </>
  )
}

function SectionGrid({ id, title, items }: { id: string; title: string; items: Section[] }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-4 text-[1.35rem] font-semibold tracking-[-0.025em]">
        {title}
      </h2>
      <ul className="account-rise grid grid-cols-1 overflow-hidden rounded-2xl border bg-card sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent lg:grid-cols-3">
        {items.map(({ to, icon: Icon, title: t, info }) => (
          <li key={to} className="border-b last:border-b-0 sm:border-0">
            <Link
              to={to}
              viewTransition
              className="account-card flex h-full items-center gap-4 px-4 py-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:rounded-2xl sm:border sm:bg-card sm:px-5.5 sm:py-5"
            >
              <Icon className="size-6 shrink-0 text-foreground/80" strokeWidth={1.5} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[1.02rem] font-semibold tracking-[-0.01em]">{t}</span>
                <span className="mt-0.5 block text-[0.9rem] break-words text-muted-foreground">{info}</span>
              </span>
              <ChevronRightIcon className="account-chevron size-4.5 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Değerlendirme bekleyenler: Siparişlerim'deki şeritle aynı veri ve pencere; yoksa bölüm çıkmaz */
function PendingReviews() {
  const query = usePendingReviews(true)
  const data = query.data
  if (!data || data.total === 0) return null
  return (
    <section aria-labelledby="pending-heading">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="pending-heading" className="text-[1.35rem] font-semibold tracking-[-0.025em]">
          Değerlendirmenizi bekleyenler
        </h2>
        <Link to="/hesabim/degerlendirmeler" className={cn(LINK, 'ml-auto')}>
          Değerlendirmelerim
        </Link>
      </div>
      <ul className="account-rise grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.items.slice(0, 3).map(({ item, sellerName, deliveredAt }) => (
          <li key={item.id} className="flex items-center gap-3.5 rounded-2xl border bg-card p-3.5">
            <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
              {item.coverThumbUrl ? (
                <img src={item.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />
              ) : (
                <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.95rem] font-semibold">{item.title}</p>
              <p className="text-[0.84rem] text-muted-foreground">{dateShort(deliveredAt)} tarihinde teslim edildi</p>
              <ItemReview item={item} sellerName={sellerName} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
