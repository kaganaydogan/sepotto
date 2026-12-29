import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRightIcon, CalendarDaysIcon, CreditCardIcon, MailCheckIcon, PackageIcon, TruckIcon, Undo2Icon } from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  SHIP_WITHIN_BUSINESS_DAYS,
  WARRANTY_LABELS,
  brandKeyOf,
  formatPrice,
  fromCity,
  MAX_INSTALLMENTS,
  SELLER_REVIEW_PREVIEW,
  installmentOffer,
  interestFreeRow,
  invoiceLabel,
  shippingSchedule,
  type AttributeValue,
  type InstallmentOffer,
  type InstallmentPlan,
  type InstallmentRow,
  type ListingDetail,
} from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { formatDate } from '@/features/admin-users/format'
import { categorySearchHref } from '@/features/search/search-params'
import { sellerHref } from '@/features/seller/queries'
import { SellerRatingBadge, SellerReviewsPreview } from '@/features/reviews/rating-parts'
import { cityHref, formatDayRange, formatShipDay, jumpToSection, searchWith } from './detail-format'

/*
 * Karar #81 · İlan Detay alt bölümü: sayfanın üstüne yapışan
 * bölüm çubuğu, ürün açıklaması, özellik kutuları, taksit ve kargo. Hiçbir bilgi sekmenin arkasına saklanmaz: çubuk yalnız
 * kaydırır. Soru ve cevap bölümü `features/questions/`'ta (#82); değerlendirmeler sonra eklenir.
 */

export interface DetailSection {
  id: string
  label: string
}

/** Fiyat (TL) — taksit tablosunda kuruşlu */
const tl = (n: number) => formatPrice(n, 'TRY')
const tlKurus = (n: number) => `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`

/**
 * Taksit yalnız TL fiyatlı ilanda (karar #69 öncesinin dolar / euro ilanı listelerde yoktur ama sayfası açılır; kur çevrimi yapılmaz,
 * tutar TL diye yazılmaz).
 */
const offerOf = (l: ListingDetail): InstallmentOffer | null =>
  l.price === null || l.currency !== 'TRY'
    ? null
    : installmentOffer({ price: l.price, condition: l.condition, maxInstallments: l.maxInstallments })

/** Son taksit artan kuruşlarla farklıysa ("son taksit 4.966,68 TL"): taksitlerin toplamı ilan edilen tutara eşit kalır */
function LastInstallment({ plan, className }: { plan: InstallmentPlan; className?: string }) {
  if (plan.count < 2 || plan.last === plan.monthly) return null
  return <span className={cn('text-muted-foreground', className)}>son taksit {tlKurus(plan.last)}</span>
}

/** Kargo takvimi sayfa açılışındaki güne göre bir kez hesaplanır (her çizimde saat okunmaz); tükenen ilanda yok */
function useShippingSchedule(inStock: boolean) {
  const [schedule] = useState(() => shippingSchedule(new Date()))
  return inStock ? schedule : null
}

/**
 * Bölüm çubuğu: üst menünün altına yapışır (üst menü gizlenince en üste çıkar; konumu listing-detail.css). Bulunulan bölüm
 * vurgulanır; basınca o bölüme kayar ve odak bölüm başlığına geçer (klavye ve ekran okuyucu oradan devam eder).
 */
export function SectionBar({ sections }: { sections: DetailSection[] }) {
  const navRef = useRef<HTMLElement>(null)
  const [current, setCurrent] = useState<string | undefined>(sections[0]?.id)

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const bar = navRef.current?.getBoundingClientRect()
      if (!bar) return
      let active: string | undefined = sections[0]?.id
      for (const s of sections) {
        const el = document.getElementById(s.id)
        if (el && el.getBoundingClientRect().top <= bar.bottom + 24) active = s.id
      }
      // Sayfanın dibine gelindiyse son bölüm (kısa son bölüm çubuğa hiç değmeyebilir)
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) active = sections.at(-1)?.id
      setCurrent(active)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [sections])

  // Etkin kutu dar ekranda görünür kalsın: YALNIZ çubuk yana kayar. scrollIntoView sayfayı da dikeyde çubuğa kaydırırdı
  // (açılışta telefon sayfası fotoğrafın altına atlıyordu).
  useEffect(() => {
    const list = navRef.current?.querySelector('ul')
    const link = list?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!list || !link) return
    const l = link.parentElement as HTMLElement
    if (l.offsetLeft < list.scrollLeft) list.scrollTo({ left: l.offsetLeft - 16, behavior: 'smooth' })
    else if (l.offsetLeft + l.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollTo({ left: l.offsetLeft + l.offsetWidth - list.clientWidth + 16, behavior: 'smooth' })
  }, [current])

  const jump = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    if (!jumpToSection(id)) return
    e.preventDefault()
    setCurrent(id)
  }

  return (
    <nav ref={navRef} aria-label="Bu sayfada" className="detail-jump sticky z-30 -mx-4 border-b bg-background px-4 py-2.5 sm:mx-0 sm:px-0">
      <ul className="relative flex gap-2 overflow-x-auto [scrollbar-width:none]">
        {sections.map((s) => {
          const on = s.id === current
          return (
            <li key={s.id} className="shrink-0">
              <a
                href={`#${s.id}`}
                aria-current={on || undefined}
                onClick={(e) => jump(e, s.id)}
                className={cn(
                  'flex h-10 items-center rounded-md border px-4 text-[0.9rem] font-semibold whitespace-nowrap transition-colors',
                  'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  on
                    ? 'border-primary bg-primary/8 text-primary shadow-[inset_0_0_0_1px_var(--color-primary)]'
                    : 'border-border text-foreground/75 hover:border-foreground/30 hover:text-foreground',
                )}
              >
                {s.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** Bölüm: başlık + içerik; aralarında ince çizgi */
export function DetailSectionBlock({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-baslik`} className="border-t pt-8 first-of-type:border-t-0">
      <h2 id={`${id}-baslik`} className="mb-4 text-xl font-semibold tracking-[-0.015em] break-words outline-none">
        {title}
      </h2>
      {children}
    </section>
  )
}

/**
 * Fiyatın altındaki iki satır: kargo (ücret ve en geç kargoya veriliş günü) ve taksit (kural tek yerde, `installmentOffer`).
 * Bağlantılar "Taksit ve kargo" bölümüne götürür. Tükenen ilanda kargo günü yazılmaz (sipariş verilemez).
 */
export function PurchaseLines({ listing: l }: { listing: ListingDetail }) {
  const offer = offerOf(l)
  const ship = useShippingSchedule(l.stock > 0)
  const more = (text: string) => (
    <a
      href="#taksit-ve-kargo"
      onClick={(e) => jumpToSection('taksit-ve-kargo') && e.preventDefault()}
      className="font-semibold text-primary hover:underline"
    >
      {text}
    </a>
  )
  return (
    <ul className="space-y-2 border-t pt-3.5 text-sm text-foreground/85">
      <li className="flex gap-2.5">
        <TruckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span>
          {l.shippingPayer === 'SELLER' ? (
            <b className="font-semibold text-success-strong">Ücretsiz kargo</b>
          ) : (
            <>
              Kargo <b className="font-semibold tabular-nums">{l.shippingFee === null ? 'alıcıya ait' : tl(l.shippingFee)}</b>
            </>
          )}
          {ship && <span className="text-muted-foreground"> · En geç {formatShipDay(ship.shipBy)} kargoda</span>}
        </span>
      </li>
      {offer && (
        <li className="flex gap-2.5">
          <CreditCardIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>
            {offer.kind === 'none' && (
              <>
                <span className="text-muted-foreground">Bu üründe taksit yapılamaz</span> {more('Neden?')}
              </>
            )}
            {offer.kind === 'campaign' && (
              <>
                Peşin fiyatına {offer.count} taksit <span className="text-muted-foreground">· Sepotto kampanyası</span> {more('Ayrıntı')}
              </>
            )}
            {offer.kind === 'table' && <TableSummary rows={offer.rows} more={more('Taksit seçenekleri')} />}
          </span>
        </li>
      )}
    </ul>
  )
}

/**
 * Ürün özellikleri: küçük kutular (geniş ekranda 3, telefonda 2 sütun). Ortak bilgiler önce, kategoriye özel alanlar, sonra
 * fatura ve garanti (boşsa yok), şehir, stok, ilan no ve yayın tarihi. Marka, kategori ve şehir aramaya bağlanır.
 */
export function ListingSpecs({ listing: l }: { listing: ListingDetail }) {
  const city = l.city ? cityHref(l.city) : null
  const link = (to: string, text: string) => (
    <Link to={to} className="text-primary hover:underline">
      {text}
    </Link>
  )
  const specs: { label: string; value: React.ReactNode }[] = [
    ...(l.condition ? [{ label: 'Durum', value: ITEM_CONDITION_LABELS[l.condition] }] : []),
    ...(l.brand ? [{ label: 'Marka', value: link(searchWith({ marka: [brandKeyOf(l.brand)] }), l.brand) }] : []),
    ...(l.category ? [{ label: 'Kategori', value: link(categorySearchHref(l.category.id), l.category.name) }] : []),
    ...l.attributes.map((a) => ({ label: a.label, value: formatValue(a.value) })),
    ...(l.hasInvoice !== null ? [{ label: 'Fatura', value: invoiceLabel(l.hasInvoice) }] : []),
    ...(l.warranty ? [{ label: 'Garanti', value: WARRANTY_LABELS[l.warranty] }] : []),
    ...(l.city ? [{ label: 'Şehir', value: city ? link(city, l.city) : l.city }] : []),
    { label: 'Stok', value: l.stock > 0 ? `${l.stock} adet` : 'Tükendi' },
    { label: 'İlan no', value: <span className="tabular-nums">{l.number}</span> },
    { label: 'Yayın tarihi', value: <time dateTime={l.publishedAt}>{formatDate(l.publishedAt)}</time> },
  ]
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {specs.map((s) => (
        <div key={s.label} className="min-w-0 rounded-md bg-muted/70 px-3.5 py-2.5">
          <dt className="text-[0.78rem] text-muted-foreground">{s.label}</dt>
          <dd className="mt-0.5 text-[0.92rem] font-semibold break-words">{s.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function formatValue(v: AttributeValue): string {
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır'
  if (typeof v === 'number') return v.toLocaleString('tr-TR')
  return v
}

/** Taksit ve kargo: iki kart (geniş ekranda yan yana) */
export function PaymentShipping({ listing: l }: { listing: ListingDetail }) {
  const offer = offerOf(l)
  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {offer && <InstallmentCard offer={offer} max={l.maxInstallments} />}
      <ShippingCard listing={l} />
    </div>
  )
}

const CARD = 'min-w-0 rounded-md border p-4.5 sm:p-5'

/** "Peşin fiyatına 3 taksit, 9 taksite varan seçenek": kategori sınırına göre (sınır 3 ise yalnız ilk yarısı) */
function TableSummary({ rows, more }: { rows: InstallmentRow[]; more: React.ReactNode }) {
  const free = interestFreeRow(rows)
  const most = rows.at(-1)?.count ?? 1
  return (
    <>
      {free ? `Peşin fiyatına ${free.count} taksit` : 'Tek çekim'}
      {most > (free?.count ?? 1) && `, ${most} taksite varan seçenek`} {more}
    </>
  )
}

function InstallmentCard({ offer, max }: { offer: InstallmentOffer; max: number }) {
  const [all, setAll] = useState(false)
  if (offer.kind === 'none') {
    return (
      <section aria-labelledby="taksit-baslik" className={CARD}>
        <h3 id="taksit-baslik" className="mb-3 font-semibold">
          Taksit
        </h3>
        <p className="text-sm leading-relaxed text-foreground/85">
          <b className="mb-1 block font-semibold text-foreground">Bu üründe taksit yapılamaz</b>
          Bu kategoride kredi kartıyla taksit, yasal düzenleme (BDDK) gereği yapılamaz (ör. cep telefonu). Ödeme tek çekimdir.
        </p>
      </section>
    )
  }
  if (offer.kind === 'campaign') {
    return (
      <section aria-labelledby="taksit-baslik" className={CARD}>
        <h3 id="taksit-baslik" className="mb-3 font-semibold">
          Taksit
        </h3>
        <p className="inline-block rounded-sm bg-primary/10 px-2 py-0.5 text-xs font-bold tracking-[0.02em] text-primary">Sepotto kampanyası</p>
        <p className="mt-2 text-[1.35rem] font-bold tracking-[-0.02em]">Peşin fiyatına {offer.count} taksit</p>
        <p className="mt-1 text-sm text-foreground/85">
          Aylık <b className="font-semibold tabular-nums">{tlKurus(offer.monthly)}</b>
          {offer.last !== offer.monthly && <span className="tabular-nums"> (son taksit {tlKurus(offer.last)})</span>}, vade farkı yok.
        </p>
        <p className="mt-3 text-[0.8rem] leading-relaxed text-muted-foreground">
          Taksit farkını Sepotto karşılar. İkinci el ürünlerde başka taksit seçeneği yoktur; tek çekim de yapılabilir.
        </p>
      </section>
    )
  }
  const visible = all ? offer.rows : offer.rows.slice(0, 4)
  const free = interestFreeRow(offer.rows)
  return (
    <section aria-labelledby="taksit-baslik" className={CARD}>
      <h3 id="taksit-baslik" className="mb-3 font-semibold">
        Taksit seçenekleri
      </h3>
      {free && (
        <p className="mb-3 text-sm text-foreground/85">
          <b className="font-semibold text-success-strong">Peşin fiyatına {free.count} taksit</b>: aylık{' '}
          <span className="tabular-nums">{tlKurus(free.monthly)}</span>
        </p>
      )}
      {/* Dar ekranda büyük yazıyla tablo sığmazsa yalnız tablo yana kayar, sayfa kaymaz (veri tablosu; klavyeyle de kaydırılır) */}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Taksit tablosu">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-[0.78rem] text-muted-foreground">
              <th scope="col" className="pb-2 text-left font-medium">
                Taksit
              </th>
              <th scope="col" className="pb-2 text-right font-medium">
                Aylık
              </th>
              <th scope="col" className="pb-2 text-right font-medium">
                Toplam
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.count} className="border-t">
                <th scope="row" className="py-2.5 text-left font-semibold">
                  {r.count === 1 ? 'Tek çekim' : `${r.count} taksit`}
                </th>
                <td className="py-2.5 text-right">
                  {r.count === 1 ? '–' : tlKurus(r.monthly)}
                  <LastInstallment plan={r} className="block text-[0.75rem]" />
                </td>
                <td className="py-2.5 text-right">{tlKurus(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {offer.rows.length > 4 && (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="mt-2 text-sm font-semibold text-primary hover:underline">
          {all ? 'Daha az göster' : 'Tüm taksitleri göster'}
        </button>
      )}
      <p className="mt-3 text-[0.8rem] leading-relaxed text-muted-foreground">
        {max < MAX_INSTALLMENTS && `Yasal sınır (BDDK) nedeniyle bu kategoride en çok ${offer.rows.at(-1)?.count} taksit. `}
        Taksit sayısı kartınıza göre ödeme adımında kesinleşir.
      </p>
    </section>
  )
}

/**
 * Kargo ve iade. Süreler Satış ve İade Koşulları'yla aynı (karar #77, #86): satıcı 3 iş günü içinde kargoya verir; sıfır üründe
 * 14 gün cayma, ikinci el üründe kusur, açıklamaya uymama ya da yanlış ürün için 3 gün içinde iade (satıcı ayrımı yok, karar #86).
 */
function ShippingCard({ listing: l }: { listing: ListingDetail }) {
  const ship = useShippingSchedule(l.stock > 0)
  const free = l.shippingPayer === 'SELLER'
  const rows: { icon: typeof TruckIcon; title: React.ReactNode; text: React.ReactNode }[] = [
    {
      icon: TruckIcon,
      title: free ? 'Kargo ücretsiz' : `Kargo ücreti ${l.shippingFee === null ? 'alıcıya ait' : tl(l.shippingFee)}`,
      text: free ? 'Kargo ücretini satıcı öder.' : 'Bu satıcıdan birlikte aldığınız ürünler için bir kez ödenir.',
    },
  ]
  if (ship) {
    rows.push(
      {
        icon: PackageIcon,
        title: `En geç ${formatShipDay(ship.shipBy)} kargoda`,
        text: `Satıcı ${SHIP_WITHIN_BUSINESS_DAYS} iş günü içinde kargoya verir.${l.city ? ` ${fromCity(l.city)} gönderilir.` : ''}`,
      },
      {
        icon: CalendarDaysIcon,
        title: `Tahmini teslim ${formatDayRange(ship.deliveryFrom, ship.deliveryTo)}`,
        text: 'Kargo firmasına göre değişebilir; takip numarası siparişinizde görünür.',
      },
    )
  }
  const terms = (
    <Link to="/satis-ve-iade" className="font-semibold text-primary hover:underline">
      Satış ve İade Koşulları
    </Link>
  )
  rows.push(
    l.condition === 'NEW'
      ? {
          icon: Undo2Icon,
          title: '14 gün içinde cayma hakkı',
          text: <>Teslimden itibaren 14 gün içinde gerekçe göstermeden cayabilirsiniz. İstisnalar ve ayrıntılar: {terms}</>,
        }
      : {
          icon: Undo2Icon,
          title: '3 gün içinde iade',
          text: (
            <>
              Ürün kusurlu, ilandaki tanıma aykırı ya da yanlış gelirse teslimden itibaren 3 gün içinde iade isteyebilirsiniz. Ayrıntılar:{' '}
              {terms}
            </>
          ),
        },
  )
  return (
    <section aria-labelledby="kargo-baslik" className={CARD}>
      <h3 id="kargo-baslik" className="mb-3 font-semibold">
        Kargo ve iade
      </h3>
      <dl>
        {rows.map((r, i) => (
          <div key={i} className={cn('py-2.5 text-sm', i > 0 && 'border-t', i === 0 && 'pt-0')}>
            <dt className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-2.5 font-semibold">
              <r.icon className="mt-0.5 size-4 text-foreground/70" aria-hidden />
              {r.title}
            </dt>
            <dd className="mt-0.5 pl-7.5 leading-relaxed text-muted-foreground">{r.text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const monthYear = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' })

/**
 * Satıcı bölümü (karar #81, #87): kim sattığı, puanı, ne zamandır üye, kaç ilanı yayında; satıcı sayfasına götürür. Telefon burada yok: sahibi izin verdiyse sağdaki satıcı kartında, yalnız üyelere (karar #63).
 */
export function SellerSection({ listing: l }: { listing: ListingDetail }) {
  const s = l.seller
  // Karar #87: ikinci elde (ürün tek parça) satıcının son değerlendirmeleri burada
  const showReviews = l.condition !== 'NEW' && s.rating !== null
  return (
    <div className="rounded-md border">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4 p-4.5 sm:p-5">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-md bg-muted text-lg font-bold text-primary">
          {s.initials}
        </span>
        {/* En az 10rem: büyük yazıda dar ekranda baş harf kutusunun yanına sıkışmaz, altına iner */}
        <div className="min-w-[min(100%,10rem)] flex-1 space-y-1">
          <p className="text-[1.05rem] font-semibold">
            {s.displayName}
            {l.isOwn && <span className="font-normal text-muted-foreground"> (siz)</span>}
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {s.rating && <SellerRatingBadge rating={s.rating} className="text-sm" />}
            <span>{monthYear.format(new Date(s.memberSince))} tarihinden beri üye</span>
            <span>
              <b className="font-semibold text-foreground tabular-nums">{s.listingCount}</b> ilan yayında
            </span>
            {s.emailVerified && (
              // Satır içi: büyük yazıda dar ekranda sığmazsa alt satıra geçer (esnek kutu taşıyordu)
              <span className="min-w-0">
                <MailCheckIcon className="mr-1.5 -mt-0.5 inline size-4 text-success-strong" aria-hidden />
                E-postası doğrulanmış
              </span>
            )}
          </p>
        </div>
        <Link
          to={sellerHref(s.handle)}
          // Telefonda kendi satırında (ad ve bilgiler sıkışmasın), geniş ekranda sağda
          className="flex basis-full items-center gap-1.5 border-t pt-3.5 text-sm font-semibold text-primary hover:underline sm:basis-auto sm:border-t-0 sm:pt-0"
        >
          Satıcının sayfasına git
          <ArrowRightIcon className="size-4" aria-hidden />
        </Link>
      </div>
      {showReviews && (
        <>
          <p className="-mt-1 px-4.5 pb-3.5 text-[0.8125rem] text-muted-foreground sm:px-5">
            İkinci el ürün tek parça olduğu için satıcının değerlendirmeleri gösterilir.
          </p>
          <SellerReviewsPreview handle={s.handle} count={s.rating?.count ?? 0} limit={SELLER_REVIEW_PREVIEW} />
        </>
      )}
    </div>
  )
}
