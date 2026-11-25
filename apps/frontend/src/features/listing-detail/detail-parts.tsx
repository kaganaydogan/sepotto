import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import {
  CalendarDaysIcon,
  CheckIcon,
  ChevronRightIcon,
  FlagIcon,
  HeartIcon,
  LightbulbIcon,
  LinkIcon,
  ListIcon,
  MessageCircleIcon,
  PencilIcon,
  PhoneIcon,
  ShieldCheckIcon,
  UserRoundIcon,
} from 'lucide-react'
import { formatPrice, type AttributeValue, type ListingDetail, type ListingSeller } from '@sepotto/shared'
import type { LoginRedirectState } from '@/features/auth/redirect'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatDate, formatDateTime, formatRelative } from '@/features/admin-users/format'
import { categorySearchHref, listingHref } from '@/features/search/search-params'
import { copyText } from './copy-link'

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
    ...(c?.parent ? [{ label: c.parent.name, to: c.searchable ? categorySearchHref(c.parent.id) : undefined }] : []),
    ...(c ? [{ label: c.name, to: c.searchable ? categorySearchHref(c.id) : undefined }] : []),
  ]
  return (
    <nav aria-label="Sayfa konumu">
      <ol className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground">
        {items.map((item, n) => (
          <Fragment key={item.label + n}>
            {n > 0 && (
              <li aria-hidden>
                <ChevronRightIcon className="size-3.5 opacity-60" />
              </li>
            )}
            <li className="min-w-0">
              {item.to ? (
                <Link to={item.to} className="rounded-sm transition-colors hover:text-primary hover:underline">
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
 * Satın alma kutusunun üstü: onay rozeti ve ilan no, başlık, fiyat, yayın zamanı. Bütün yayındaki ilanlar
 * moderatör onayından geçmiştir (karar #5): rozet bunu söyler, güven verir.
 */
export function ListingSummary({ listing: l }: { listing: ListingDetail }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 font-medium text-success-strong ring-1 ring-success/20">
          <ShieldCheckIcon className="size-3.5 text-success" aria-hidden />
          Moderatör onaylı
        </span>
        <span className="text-muted-foreground tabular-nums">İlan no {l.number}</span>
      </div>
      <h1 className="text-xl leading-snug font-bold tracking-tight break-words text-balance sm:text-2xl">{l.title}</h1>
      <p
        className={cn(
          'text-3xl leading-none font-extrabold tracking-tight',
          l.price === 0 ? 'text-success-strong' : 'text-primary',
        )}
      >
        {formatPrice(l.price, l.currency)}
      </p>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <CalendarDaysIcon className="size-3.5" aria-hidden />
        <span>
          Yayınlandı{' '}
          <time dateTime={l.publishedAt} title={formatDateTime(l.publishedAt)}>
            {formatRelative(l.publishedAt)}
          </time>
        </span>
      </p>
    </div>
  )
}

/**
 * Eylemler. Başkasının ilanında ana eylem Mesaj Gönder; Favori ve paylaşma yanında, Şikâyet Et
 * en altta sade bağlantı (e-ticaret alışkanlığı: göz önünde değil ama bulunur). Mesaj, favori ve şikâyet o görevlere
 * kadar pasif ve nedeni yazılı. Kendi ilanında bunlar yoktur (kendine mesaj/şikâyet olmaz): Düzenle ve İlanlarım.
 */
export function ListingActions({ listing: l }: { listing: ListingDetail }) {
  const soonId = useId()
  if (l.isOwn) {
    return (
      <div className="space-y-2.5">
        <p className="flex items-center gap-2 rounded-lg bg-info-soft px-3 py-2 text-sm font-medium text-info-strong ring-1 ring-info/20">
          <UserRoundIcon className="size-4 shrink-0 text-info" aria-hidden />
          Bu sizin ilanınız
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button asChild size="lg" className="h-11">
            <Link to={`/ilanlarim/${l.id}/duzenle`}>
              <PencilIcon aria-hidden />
              Düzenle
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="h-11">
            <Link to="/ilanlarim?durum=yayinda">
              <ListIcon aria-hidden />
              İlanlarım
            </Link>
          </Button>
        </div>
        <CopyLinkButton number={l.number} />
      </div>
    )
  }
  return (
    <div className="space-y-2.5">
      <Button size="lg" className="h-12 w-full text-[15px]" disabled aria-describedby={soonId}>
        <MessageCircleIcon aria-hidden />
        Mesaj Gönder
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="lg" className="h-11" disabled aria-describedby={soonId}>
          <HeartIcon aria-hidden />
          Favorilere ekle
        </Button>
        <CopyLinkButton number={l.number} compact />
      </div>
      <p id={soonId} className="text-center text-xs text-muted-foreground">
        Mesajlaşma, favoriler ve şikâyet çok yakında açılacak.
      </p>
      <div className="border-t pt-3 text-center">
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled aria-describedby={soonId}>
          <FlagIcon aria-hidden />
          Şikâyet Et
        </Button>
      </div>
    </div>
  )
}

/**
 * Bağlantıyı kopyala: ilanın kısa adresi (`/ilan/<no>`; adresteki ek parametreler atılır). Sonuç düğmede kalıcı
 * görünür ("Bağlantı kopyalandı", 3 sn) ve ekran okuyucuya duyurulur; kopyalanamazsa adres seçilebilir kutuda çıkar.
 * `compact`: dar sütunda kısa yazı ("Paylaş"); erişilebilir adı "Paylaş: bağlantıyı kopyala".
 */
function CopyLinkButton({ number, compact = false }: { number: number; compact?: boolean }) {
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
  const name = copied ? 'Bağlantı kopyalandı' : 'Bağlantıyı kopyala'
  // Görünen yazı erişilebilir adın içinde kalır (sesli komutla "Paylaş" denince bulunur)
  const compactName = copied ? 'Bağlantı kopyalandı' : 'Paylaş: bağlantıyı kopyala'

  return (
    <div className={cn('space-y-2', compact ? 'contents' : '')}>
      <Button
        variant="outline"
        size="lg"
        aria-label={compact ? compactName : undefined}
        className={cn('h-11', !compact && 'w-full', copied && 'border-success/40 bg-success-soft text-success-strong hover:bg-success-soft')}
        onClick={() => void copy()}
      >
        {copied ? <CheckIcon className="text-success" aria-hidden /> : <LinkIcon aria-hidden />}
        {compact ? (copied ? 'Kopyalandı' : 'Paylaş') : name}
      </Button>
      <p aria-live="polite" className="sr-only">
        {copied ? 'İlanın bağlantısı panoya kopyalandı' : ''}
      </p>
      {state === 'failed' && (
        <div className="col-span-2 space-y-1">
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

/**
 * Satıcı özeti (karar #12): ad + soyadın baş harfi, üyelik tarihi; telefon yalnız satıcı izin verdiyse ve yalnız giriş
 * yapmış kullanıcıya (karar #63; misafire sunucu numarayı hiç göndermez).
 * Kendi ilanında başlık "Satıcı özetiniz" olur ve hangi bilginin paylaşıldığı yazar.
 */
export function SellerCard({ seller, isOwn }: { seller: ListingSeller; isOwn: boolean }) {
  const { pathname } = useLocation()
  return (
    <section aria-labelledby="seller-heading" className="space-y-3.5">
      <h2 id="seller-heading" className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {isOwn ? 'Satıcı özetiniz' : 'Satıcı'}
      </h2>
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-base font-semibold text-primary-foreground"
        >
          {seller.initials}
        </span>
        <div className="min-w-0">
          <p className="truncate text-base font-semibold">{seller.displayName}</p>
          <p className="text-xs text-muted-foreground">Üyelik tarihi: {monthYear.format(new Date(seller.memberSince))}</p>
        </div>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheckIcon className="size-3.5 text-success" aria-hidden />
        Doğrulanmış üye
      </p>
      {seller.phone && (
        <Button asChild variant="outline" size="lg" className="h-10 w-full">
          <a href={`tel:${seller.phone.replace(/[^\d+]/g, '')}`}>
            <PhoneIcon aria-hidden />
            {seller.phone}
          </a>
        </Button>
      )}
      {seller.phoneForMembers && (
        <Button asChild variant="outline" size="lg" className="h-10 w-full">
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

/** Güvenli alışveriş ipuçları: ilan platformlarının alışılmış kutusu */
export function SafetyTips() {
  return (
    <section aria-labelledby="safety-heading" className="rounded-xl bg-info-soft p-4 ring-1 ring-info/20">
      <h2 id="safety-heading" className="flex items-center gap-2 text-sm font-semibold text-info-strong">
        <LightbulbIcon className="size-4 text-info" aria-hidden />
        Güvenli alışveriş için
      </h2>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-info-strong/90 marker:text-info">
        <li>Ürünü görmeden ödeme yapmayın, kapora göndermeyin.</li>
        <li>Elden teslimatı kalabalık ve aydınlık bir yerde yapın.</li>
        <li>Kurallara aykırı bir ilan görürseniz şikâyet edin.</li>
      </ul>
    </section>
  )
}

/** İlan bilgileri: ilan no, yayın tarihi, kategori ve kategoriye özel alanlar; geniş ekranda iki sütun */
export function ListingFacts({ listing: l }: { listing: ListingDetail }) {
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: 'İlan no', value: <span className="tabular-nums">{l.number}</span> },
    { label: 'Yayın tarihi', value: <time dateTime={l.publishedAt}>{formatDate(l.publishedAt)}</time> },
    ...(l.category ? [{ label: 'Kategori', value: l.category.name }] : []),
    ...l.attributes.map((a) => ({ label: a.label, value: formatValue(a.value) })),
  ]
  return (
    <section aria-labelledby="facts-heading" className="space-y-3">
      <h2 id="facts-heading" className="text-lg font-semibold">
        İlan bilgileri
      </h2>
      <dl className="grid grid-cols-1 gap-x-8 rounded-xl border bg-card px-4 sm:grid-cols-2 sm:px-5">
        {rows.map((r) => (
          <div
            key={r.label}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-3 border-b py-3 text-sm last:border-b-0 sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
          >
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="text-right font-medium break-words">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function formatValue(v: AttributeValue): string {
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır'
  if (typeof v === 'number') return v.toLocaleString('tr-TR')
  return v
}

export function ListingDescription({ text }: { text: string }) {
  return (
    <section aria-labelledby="description-heading" className="space-y-3">
      <h2 id="description-heading" className="text-lg font-semibold">
        Açıklama
      </h2>
      <div className="rounded-xl border bg-card p-4 sm:p-5">
        <p className="text-[15px] leading-relaxed break-words whitespace-pre-line text-foreground/90">{text}</p>
      </div>
    </section>
  )
}
