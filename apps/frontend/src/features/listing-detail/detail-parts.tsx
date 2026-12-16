import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import {
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  FlagIcon,
  LinkIcon,
  MapPinIcon,
  MessageCircleIcon,
  PackageIcon,
  PencilIcon,
  PhoneIcon,
  SearchIcon,
  ShieldCheckIcon,
  UserRoundCheckIcon,
} from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  brandKeyOf,
  formatPrice,
  type ListingDetail,
  type ListingSeller,
} from '@sepotto/shared'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { categorySearchHref, listingHref } from '@/features/search/search-params'
import { FavoriteButton } from '@/features/favorites/favorite-button'
import { AddToCart } from '@/features/cart/add-to-cart'
import { copyText } from './copy-link'
import { sellerHref } from '@/features/seller/queries'
import { cityHref, conditionHref, jumpToSection, searchWith, stockStatus } from './detail-format'
import { RatingLine, SellerRatingBadge } from '@/features/reviews/rating-parts'

const monthYear = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })


/**
 * Konum çubuğu: Ana sayfa › İlanlar › Ana kategori › Alt kategori. Kategoriler aramaya bağlanır; pasife alınmış
 * kategoride (ilan yayında kalır, karar #32) bağlantı verilmez, yalnız adı yazılır.
 */
export function ListingBreadcrumb({ listing: l }: { listing: ListingDetail }) {
  const c = l.category
  const items: { label: string; to?: string }[] = [
    { label: 'Ana sayfa', to: '/' },
    { label: 'İlanlar', to: '/ilanlar' },
    ...(c?.parent ? [{ label: c.parent.name, to: categorySearchHref(c.parent.id) }] : []),
    ...(c ? [{ label: c.name, to: categorySearchHref(c.id) }] : []),
  ]
  return (
    <nav aria-label="Sayfa konumu">
      <ol className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.8125rem] text-muted-foreground">
        {items.map((item, n) => (
          <Fragment key={item.label + n}>
            {n > 0 && (
              <li aria-hidden>
                <ChevronRightIcon className="size-3.5 opacity-60" />
              </li>
            )}
            <li className="min-w-0">
              {item.to ? (
                <Link to={item.to} className="rounded-sm transition-colors hover:text-foreground hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span>{item.label}</span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  )
}

/**
 * Satın alma alanının üstü: "● İkinci el · Marka", başlık, fiyat, stok, şehir ve yayın zamanı. Marka, şehir ve durum
 * aramaya bağlanır (aynı markanın / şehrin diğer ilanları).
 */
/**
 * Başlığın altındaki puan (karar #87): sıfır üründe ürünün puanı → Değerlendirmeler bölümü; ikinci elde (ürün tek parça) satıcının
 * puanı → Satıcı bölümü. Değerlendirme yoksa satır çıkmaz.
 */
function ListingRating({ listing: l }: { listing: ListingDetail }) {
  const own = l.condition === 'NEW'
  const rating = own ? l.rating : l.seller.rating
  if (!rating) return null
  const target = own ? 'degerlendirmeler' : 'satici'
  return (
    <RatingLine
      rating={rating}
      label={own ? undefined : 'Satıcı puanı'}
      href={`#${target}`}
      onJump={(e) => jumpToSection(target) && e.preventDefault()}
      className="-mt-1"
    />
  )
}

export function ListingSummary({ listing: l }: { listing: ListingDetail }) {
  const stock = stockStatus(l.stock)
  const city = l.city ? cityHref(l.city) : null
  return (
    <div className="space-y-3.5">
      {(l.condition || l.brand) && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {l.condition && (
            <Link
              to={conditionHref(l.condition)}
              className="flex items-center gap-1.5 font-semibold text-foreground/85 hover:underline"
            >
              <span aria-hidden className={cn('size-2 rounded-full', l.condition === 'NEW' ? 'bg-primary' : 'bg-muted-foreground/50')} />
              {ITEM_CONDITION_LABELS[l.condition]}
            </Link>
          )}
          {l.condition && l.brand && (
            <span aria-hidden className="text-muted-foreground/60">
              ·
            </span>
          )}
          {l.brand && (
            <Link to={searchWith({ marka: [brandKeyOf(l.brand)] })} className="min-w-0 font-semibold break-words text-primary hover:underline">
              {l.brand}
            </Link>
          )}
        </p>
      )}
      <h1 className="text-[1.6rem] leading-[1.15] font-semibold tracking-[-0.028em] break-words text-balance lg:text-[1.85rem]">
        {l.title}
      </h1>
      <ListingRating listing={l} />
      <p
        className={cn(
          'text-[2rem] leading-none font-bold tracking-[-0.03em] tabular-nums',
          stock.tone === 'out' && 'text-muted-foreground',
        )}
      >
        {formatPrice(l.price, l.currency)}
      </p>
      <StockLine stock={l.stock} />
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {l.city &&
          (city ? (
            <Link to={city} className="flex items-center gap-1.5 hover:text-foreground hover:underline">
              <MapPinIcon className="size-4" aria-hidden />
              {l.city}
            </Link>
          ) : (
            <span className="flex items-center gap-1.5">
              <MapPinIcon className="size-4" aria-hidden />
              {l.city}
            </span>
          ))}
        <span className="flex items-center gap-1.5">
          <ClockIcon className="size-4" aria-hidden />
          <span>
            <time dateTime={l.publishedAt} title={formatDateTime(l.publishedAt)}>
              {formatRelative(l.publishedAt)}
            </time>{' '}
            yayınlandı
          </span>
        </span>
      </p>
    </div>
  )
}

/** Stok satırı: yeşil "Stokta", uyarı tonunda nabız atan "Son N adet", koyu "Tükendi" */
function StockLine({ stock }: { stock: number }) {
  const s = stockStatus(stock)
  return (
    <p
      className={cn(
        'flex items-center gap-2 text-[0.94rem] font-semibold',
        s.tone === 'ok' && 'text-success-strong',
        s.tone === 'low' && 'text-warning-strong',
        s.tone === 'out' && 'text-foreground',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'relative size-2 shrink-0 rounded-full bg-current',
          s.tone === 'low' && 'after:absolute after:inset-0 after:animate-[detail-pulse_2.2s_ease-out_infinite] after:rounded-full after:bg-current',
        )}
      />
      {s.label}
    </p>
  )
}

/**
 * Eylemler. Başkasının ilanında ana eylem "Sepete ekle" (karar #83: stok 2+ ise adet; `features/cart/add-to-cart.tsx`), yanında favori
 * düğmesi, altında "Satıcıya yaz" (karar #88; tükenen ilanda da). Şikâyet sonra açılır, tek satırda
 * söylenir (pasif düğme yığını sayfayı yarım gösterir). Tükenen ilanda ana eylem "Benzer ilanları gör": alıcı sayfadan boş dönmez; favori yine eklenebilir
 * (satıcı stok eklerse ilan geri gelir).
 * Kendi ilanında: Düzenle ve stok (İlanlarım'da değişir, yeniden onaya düşmez, karar #69); favori düğmesi yok.
 */
export function ListingActions({ listing: l, soonId }: { listing: ListingDetail; soonId: string }) {
  const out = l.stock <= 0
  if (l.isOwn) {
    return (
      <div className="space-y-2.5">
        {out ? (
          <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm text-warning-strong ring-1 ring-warning/25">
            <b className="block font-semibold">Stoğunuz bitti</b>
            İlan şu an görünmüyor; stok ekleyince geri gelir.
          </p>
        ) : (
          <p className="rounded-md bg-info-soft px-3.5 py-2.5 text-sm text-info-strong ring-1 ring-info/20">
            <b className="block font-semibold">Bu sizin ilanınız</b>
            Alıcılar sayfayı böyle görür.
          </p>
        )}
        <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
          <Button asChild size="lg" className="h-12">
            <Link to={`/ilanlarim/${l.id}/duzenle`}>
              <PencilIcon aria-hidden />
              Düzenle
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="h-12 bg-card">
            <Link to="/ilanlarim?durum=yayinda">
              <PackageIcon aria-hidden />
              {out ? 'Stok ekle' : 'Stoğu değiştir'}
            </Link>
          </Button>
        </div>
      </div>
    )
  }
  if (!out) {
    return (
      <div className="space-y-2.5">
        <AddToCart listing={l}>
          <FavoriteButton number={l.number} title={l.title} variant="labeled" className={l.stock > 1 ? 'w-12 px-0 [&>span]:sr-only' : undefined} />
        </AddToCart>
        <MessageSellerButton number={l.number} />
        <p id={soonId} className="text-[0.8125rem] text-muted-foreground">
          Şikâyet çok yakında açılıyor.
        </p>
      </div>
    )
  }
  return (
    <div className="space-y-2.5">
      <div className="flex gap-2">
        {out ? (
          <Button asChild size="lg" className="h-12 min-w-0 flex-1 text-[0.94rem]">
            {/* Benzer ilan varsa sayfanın altına, yoksa aynı kategorinin aramasına */}
            {l.similar.length > 0 ? (
              <a href="#similar-heading">
                <SearchIcon aria-hidden />
                Benzer ilanları gör
              </a>
            ) : (
              <Link to={l.category ? categorySearchHref(l.category.id) : '/ilanlar'}>
                <SearchIcon aria-hidden />
                Benzer ilanları gör
              </Link>
            )}
          </Button>
        ) : null}
        <FavoriteButton number={l.number} title={l.title} variant="labeled" />
      </div>
      <MessageSellerButton number={l.number} />
      <p id={soonId} className="text-[0.8125rem] text-muted-foreground">
        Şikâyet çok yakında açılıyor.
      </p>
    </div>
  )
}

/** "Satıcıya yaz" (karar #88): bu ilan için konuşma varsa onu, yoksa ilk mesaj ekranını açar; misafir önce girişe */
function MessageSellerButton({ number }: { number: number }) {
  return (
    <Button asChild variant="outline" size="lg" className="h-12 w-full bg-card text-[0.94rem]">
      <Link to={`/mesajlar/ilan/${number}`}>
        <MessageCircleIcon aria-hidden />
        Satıcıya yaz
      </Link>
    </Button>
  )
}

/** Güven satırları: bütün yayındaki ilanlar moderatör onayından geçer (karar #5), satıcının e-postası doğrulanmıştır (karar #62) */
/**
 * Güven satırları. "Doğrulanmış satıcı" yalnız e-postası gerçekten doğrulanmış satıcıda (karar #81): yönetici doğrulama bekleyen
 * hesabı da onaylayabildiği için aktif hesap her zaman doğrulanmış değildir.
 */
export function TrustList({ sellerVerified }: { sellerVerified: boolean }) {
  return (
    <ul className="divide-y border-t text-sm">
      <li className={cn('flex gap-3', sellerVerified ? 'py-3' : 'pt-3')}>
        <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span className="text-muted-foreground">
          <b className="block font-semibold text-foreground">Moderatör onaylı</b>
          Her ilan yayına çıkmadan önce kurallara göre incelenir.
        </span>
      </li>
      {sellerVerified && (
        <li className="flex gap-3 pt-3">
          <UserRoundCheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span className="text-muted-foreground">
            <b className="block font-semibold text-foreground">Doğrulanmış satıcı</b>
            E-posta adresi doğrulanmış üye.
          </span>
        </li>
      )}
    </ul>
  )
}

/**
 * Bağlantıyı kopyala: ilanın kısa adresi (`/ilan/<no>`; adresteki ek parametreler atılır). Sonuç düğmede kalıcı
 * görünür ("Bağlantı kopyalandı", 3 sn) ve ekran okuyucuya duyurulur; kopyalanamazsa adres seçilebilir kutuda çıkar.
 */
function CopyLinkButton({ number }: { number: number }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)
  const url = `${window.location.origin}${listingHref(number)}`
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    const ok = await copyText(url)
    setState(ok ? 'copied' : 'failed')
    window.clearTimeout(timer.current)
    if (ok) timer.current = window.setTimeout(() => setState('idle'), 3000)
  }
  const copied = state === 'copied'
  return (
    <div className="min-w-0 space-y-2">
      <button
        type="button"
        onClick={() => void copy()}
        className={cn(
          'flex items-center gap-1.5 rounded-sm text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          copied && 'text-success-strong',
        )}
      >
        {copied ? <CheckIcon className="size-4 text-success" aria-hidden /> : <LinkIcon className="size-4" aria-hidden />}
        {copied ? 'Bağlantı kopyalandı' : 'Bağlantıyı kopyala'}
      </button>
      <p aria-live="polite" className="sr-only">
        {copied ? 'İlanın bağlantısı panoya kopyalandı' : ''}
      </p>
      {state === 'failed' && (
        <div className="space-y-1">
          <p role="alert" className="text-xs text-muted-foreground">
            Otomatik kopyalanamadı. Bağlantıyı seçip kopyalayın:
          </p>
          <input
            readOnly
            value={url}
            aria-label="İlanın bağlantısı"
            onFocus={(e) => e.currentTarget.select()}
            className="h-9 w-full rounded-md border border-input bg-muted/40 px-2.5 text-sm"
          />
        </div>
      )}
    </div>
  )
}

/** Paylaş ve şikâyet satırı (şikâyet sonra açılır; kendi ilanında yok) */
export function ShareRow({ listing: l, soonId }: { listing: ListingDetail; soonId: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <CopyLinkButton number={l.number} />
      {!l.isOwn && (
        <button
          type="button"
          disabled
          aria-describedby={soonId}
          className="flex items-center gap-1.5 text-sm text-muted-foreground disabled:cursor-not-allowed"
        >
          <FlagIcon className="size-4" aria-hidden />
          Şikâyet et
        </button>
      )}
    </div>
  )
}

/**
 * Satıcı özeti (karar #12): ad + soyadın baş harfi, üyelik tarihi; telefon yalnız satıcı izin verdiyse ve yalnız giriş
 * yapmış kullanıcıya (karar #63; misafire sunucu numarayı hiç göndermez).
 * Kendi ilanında başlık "Satıcı özetiniz" olur ve hangi bilginin paylaşıldığı yazar.
 */
export function SellerCard({ seller, isOwn }: { seller: ListingSeller; isOwn: boolean }) {
  const { pathname } = useLocation()
  return (
    <section aria-labelledby="seller-heading" className="space-y-3.5">
      <h2 id="seller-heading" className="sr-only">
        {/* Sayfanın "Satıcı" bölümüyle karışmasın (karar #81) */}
        {isOwn ? 'Satıcı özetiniz' : 'Satıcı özeti'}
      </h2>
      <div className="flex items-center gap-3.5">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-md bg-muted text-base font-bold text-primary">
          {seller.initials}
        </span>
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">
            <Link to={sellerHref(seller.handle)} className="hover:text-primary hover:underline">
              {seller.displayName}
            </Link>
            {isOwn && <span className="font-normal text-muted-foreground"> (siz)</span>}
          </p>
          {seller.rating && <SellerRatingBadge rating={seller.rating} className="mt-0.5" />}
          <p className="text-[0.8125rem] text-muted-foreground">Üyelik tarihi: {monthYear.format(new Date(seller.memberSince))}</p>
        </div>
      </div>
      {seller.phone && (
        <Button asChild variant="outline" size="lg" className="h-11 w-full">
          <a href={`tel:${seller.phone.replace(/[^\d+]/g, '')}`}>
            <PhoneIcon aria-hidden />
            {seller.phone}
          </a>
        </Button>
      )}
      {seller.phoneForMembers && (
        <Button asChild variant="outline" size="lg" className="h-11 w-full">
          <Link to="/giris" state={{ from: pathname } satisfies LoginRedirectState}>
            <PhoneIcon aria-hidden />
            Numarayı görmek için giriş yap
          </Link>
        </Button>
      )}
      {isOwn && (
        <p className="text-xs text-muted-foreground">
          Herkes yalnız bu bilgileri görür (telefonu yalnız giriş yapmış üyeler); e-posta adresiniz gösterilmez. Telefonunuzu{' '}
          <Link to="/profilim" className="font-medium text-primary hover:underline">
            Profilim
          </Link>
          'den paylaşabilir veya gizleyebilirsiniz.
        </p>
      )}
    </section>
  )
}

/** Ürün açıklaması (başlığı bölümde, karar #81): satıcının yazdığı gibi, satır sonları korunur */
export function ListingDescription({ text }: { text: string }) {
  return <p className="max-w-[65ch] text-base leading-relaxed break-words whitespace-pre-line text-foreground/90">{text}</p>
}
