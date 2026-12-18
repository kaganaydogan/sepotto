import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  FileSearchIcon,
  HistoryIcon,
  ImageIcon,
  InfoIcon,
  ListIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
  UserIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  LISTING_STATUS_LABELS,
  USER_STATUS_LABELS,
  cityByName,
  WARRANTY_LABELS,
  findContactInfo,
  formatPrice,
  formatShipping,
  invoiceLabel,
  type AdminListingDetail,
  type AttributeValue,
  type ListingHistoryEntry,
  type ModerationAction,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { PhotoViewer } from '@/components/listing-gallery'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { formatDate, formatDateTime } from '@/features/admin-users/format'
import { DecisionPanel } from './decision-panel'
import { DECISION_META } from './decision-meta'
import { WaitBadge } from './parts'
import { fetchNextPending, useAdminListing, useListingSitePreview } from './queries'
import { Ago, Card as AdminCard, CondTag, Pill, SiteFrame, SiteLink, type Tone } from '@/features/admin/ui'
import { ListingSitePreview } from '@/features/listing-detail/listing-detail-page'
import type { ListingListState } from './listings-page'

/** İlan İnceleme: fotoğraflar, metin, kategori, sahip, durum geçmişi ve karar. */
export function AdminListingReviewPage() {
  const { id = '' } = useParams()
  const listSearch = (useLocation().state as ListingListState | null)?.listSearch
  // Yalnız "?durum=..." biçimindeki değer kabul edilir; başka bir şey gelirse düz listeye dönülür
  const safeSearch = typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''
  const listHref = `/yonetim/ilanlar${safeSearch}`
  const listing = useAdminListing(id)

  const crumbs = [
    { label: 'Yönetim', to: '/yonetim' },
    { label: 'İlanlar', to: listHref },
    { label: listing.data ? `İlan no ${listing.data.number}` : 'İlan' },
  ]

  const queue = listing.data?.queue
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumb items={crumbs} />
        {queue && <QueueNav queue={queue} state={{ listSearch: safeSearch }} />}
      </div>
      {listing.isPending ? (
        <DetailSkeleton />
      ) : listing.isError ? (
        <div className="admin-box">
          {isMissing(listing.error) ? (
            <EmptyState icon={FileSearchIcon} title="İlan bulunamadı">
              <Button asChild variant="outline" size="sm">
                <Link to={listHref}>İlan listesine dön</Link>
              </Button>
            </EmptyState>
          ) : (
            <LoadError message={listing.error.message} onRetry={() => void listing.refetch()} />
          )}
        </div>
      ) : (
        // Başka bir ilana geçince sayfanın iç durumu (açık pencere, seçili fotoğraf) sıfırlansın
        <Review key={listing.data.id} listing={listing.data} listHref={listHref} listSearch={safeSearch} />
      )}
    </div>
  )
}

/**
 * İnceleme düzeni (kurumsal görünüm, karar #75). Geniş ekranda solda başlık, bütün fotoğraflar (ızgara),
 * otomatik denetim, ilan bilgileri ve durum geçmişi; sağda kayarken yerinde kalan karar paneli, satıcı ve kurallar.
 * Telefonda sıra aynı; karar alttaki çubuktan açılan panelde ("Karar ver"), "Atla" kuyrukta sonrakine geçer.
 */
function Review({ listing, listHref, listSearch }: { listing: AdminListingDetail; listHref: string; listSearch: string }) {
  const { data: me } = useMe()
  const navigate = useNavigate()
  const navState: ListingListState = { listSearch }
  // Karardan sonra sıradakini aç (varsayılan açık: kuyruk hızlı ilerlesin). Sekme içinde, sayfalar arasında korunur.
  const [autoNext, setAutoNext] = useState(() => readAutoNext())
  const [sheetOpen, setSheetOpen] = useState(false)
  /**
   * Karardan sonra (sıradakine geçilmediyse) kuyruğa bakışın sonucu: `id` bulundu, `null` kuyruk boş; `error` bakılamadı (karar yine
   * kaydedildi); `checking` bakılıyor. Bakılmadıysa undefined. "Kuyruk boş" ile "bakılamadı" karıştırılmaz: moderatör işi bitti sanmasın.
   */
  const [next, setNext] = useState<{ id: string | null } | 'error' | 'checking' | undefined>(undefined)

  const changeAutoNext = (v: boolean) => {
    setAutoNext(v)
    try {
      sessionStorage.setItem(AUTO_NEXT_KEY, v ? '1' : '0')
    } catch {
      // Tarayıcı depolamayı kapatmışsa tercih yalnız bu sayfada kalır
    }
  }

  // Karar onay kuyruğundaki ilana verildiyse sıradakine geçilir (yayındaki ilanı kaldırmak kuyruk işi değildir: kalınır)
  const fromQueue = listing.status === 'PENDING_REVIEW'
  // Yanıt geldiğinde moderatör hâlâ bu ilanda mı? Bu arada başka yere geçtiyse (Listeye dön, yan menü, başka ilan) geç gelen
  // yanıt onu geri çekmez
  const shownId = useRef(listing.id)
  useEffect(() => {
    shownId.current = listing.id
    return () => {
      shownId.current = ''
    }
  }, [listing.id])

  // Yalnız kuyruğa bakar: "Yeniden dene" kararı tekrar göndermez
  const findNext = () => {
    const from = listing.id
    setNext('checking')
    fetchNextPending(from).then(
      (id) => {
        if (shownId.current !== from) return
        if (autoNext && id) navigate(`/yonetim/ilanlar/${id}`, { state: navState })
        else setNext({ id })
      },
      () => shownId.current === from && setNext('error'),
    )
  }
  const onDecided = (_action: ModerationAction) => {
    setSheetOpen(false)
    if (fromQueue) findNext()
  }

  const categoryPath = listing.category ? [listing.category.parentName, listing.category.name].filter(Boolean).join(' › ') : 'Kategori yok'
  const pending = listing.status === 'PENDING_REVIEW'
  const product = [listing.brand, listing.city].filter(Boolean)
  const canDecide = listing.allowedActions.length > 0

  const panel = (shortcuts: boolean) => (
    <DecisionPanel listing={listing} autoNext={autoNext} onAutoNextChange={changeAutoNext} onDecided={onDecided} shortcuts={shortcuts} />
  )

  return (
    <>
      {next === 'error' ? (
        // Karar kaydedildi ama sıradaki ilana bakılamadı: "kuyruk boş" DENMEZ; yeniden deneme yalnız kuyruğa bakar
        <div
          role="status"
          className="flex flex-col gap-3 rounded-md border border-warning/25 bg-warning-soft px-4 py-3 sm:flex-row sm:items-center"
        >
          <p className="flex flex-1 items-center gap-2 text-sm font-medium text-warning-strong">
            <TriangleAlertIcon className="size-4.5 shrink-0 text-warning" aria-hidden />
            Karar kaydedildi; sıradaki ilan kontrol edilemedi.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={findNext}>
              Yeniden dene
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to={listHref}>Listeye dön</Link>
            </Button>
          </div>
        </div>
      ) : (
        next !== undefined && (
          <div
            role="status"
            aria-busy={next === 'checking' || undefined}
            className="flex flex-col gap-3 rounded-md border border-success/25 bg-success-soft px-4 py-3 sm:flex-row sm:items-center"
          >
            <p className="flex flex-1 items-center gap-2 text-sm font-medium text-success-strong">
              <CircleCheckIcon className="size-4.5 shrink-0 text-success" aria-hidden />
              Karar kaydedildi.{' '}
              {next === 'checking'
                ? 'Sıradaki ilana bakılıyor…'
                : next.id
                  ? 'Kuyrukta sırada bekleyen ilan var.'
                  : 'Kuyrukta bekleyen başka ilan yok.'}
            </p>
            {next !== 'checking' &&
              (next.id ? (
                <Button asChild size="sm">
                  <Link to={`/yonetim/ilanlar/${next.id}`} state={navState}>
                    Sıradaki ilanı incele <ArrowRightIcon aria-hidden />
                  </Link>
                </Button>
              ) : (
                <Button asChild size="sm" variant="outline">
                  <Link to={listHref}>Listeye dön</Link>
                </Button>
              ))}
          </div>
        )
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-5">
          {/* Başlık: durum, bekleme, ad, fiyat ve ürün bilgisi */}
          <header className="space-y-1.5">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <StatusText status={listing.status} />
              {pending && <WaitBadge since={listing.updatedAt} />}
            </p>
            <h1 className="text-[1.75rem] leading-[1.1] font-bold tracking-[-0.035em] break-words text-brand-deep dark:text-foreground">
              <Highlighted text={listing.title} />
            </h1>
            <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="text-lg font-semibold text-foreground tabular-nums">{formatPrice(listing.price, listing.currency)}</span>
              <CondTag condition={listing.condition} />
              {product.length > 0 && <span>{product.join(' · ')}</span>}
              <span className="tabular-nums">İlan no {listing.number}</span>
              <span>
                {pending ? 'Gönderildi' : 'Son değişiklik'}{' '}
                <time dateTime={listing.updatedAt} title={formatDateTime(listing.updatedAt)}>
                  <Ago iso={listing.updatedAt} />
                </time>
              </span>
            </p>
          </header>

          <ListingCard listing={listing} />
          <AutoChecks listing={listing} categoryPath={categoryPath} />
          <InfoCard listing={listing} categoryPath={categoryPath} />
          <Card title="Durum geçmişi" icon={HistoryIcon}>
            <div className="p-4">
              {listing.history.length === 0 ? (
                <p className="text-sm text-muted-foreground">Kayıt yok.</p>
              ) : (
                <HistoryTimeline entries={listing.history} />
              )}
            </div>
          </Card>
        </div>

        <aside
          aria-label="Karar ve satıcı"
          className="min-w-0 space-y-4 lg:sticky lg:top-19 lg:-m-1 lg:max-h-[calc(100svh-5.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-1 [scrollbar-width:thin]"
        >
          {/* Geniş ekranda sütun kendi içinde kayar; kaydırma alanı kutuların dışa çizilen 1 px kenarını kırpmasın diye 4 px iç
              boşluk, aynı kadar dışa taşma (yerleşim değişmez). */}
          {/* Karar paneli geniş ekranda burada, telefonda alttaki "Karar ver" çubuğundan açılır. Karar verilemiyorsa
              (kendi ilanı, sonuçlanmış ilan) son karar her ekranda burada görünür. */}
          {canDecide ? (
            <Card title="Karar" className="max-lg:hidden">
              {panel(true)}
            </Card>
          ) : (
            <Card title="Son karar">
              <div className="p-4">
                <FinalState listing={listing} lastDecision={listing.history.find((h) => h.actor.role === 'STAFF')} />
              </div>
            </Card>
          )}
          <OwnerCard listing={listing} isAdmin={me?.role === 'ADMIN'} />
          <RulesCard open={pending} />
        </aside>
      </div>

      {/* Telefon: karar alttaki çubuktan açılır (uzun açıklamayı okurken de ulaşılır) */}
      {canDecide && (
        <>
          <div aria-hidden className="h-16 lg:hidden" />
          <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden">
            <div className="mx-auto flex max-w-xl gap-2">
              {listing.queue?.nextId && (
                <Button asChild variant="outline" size="lg" className="h-11 flex-1">
                  <Link to={`/yonetim/ilanlar/${listing.queue.nextId}`} state={navState}>
                    Atla
                  </Link>
                </Button>
              )}
              <Button size="lg" className="h-11 flex-[2]" onClick={() => setSheetOpen(true)}>
                Karar ver
              </Button>
            </div>
          </div>
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="bottom" className="max-h-[90svh] overflow-y-auto bg-background p-0 lg:hidden">
              <SheetTitle className="border-b px-4 py-3.5 text-base">Karar ver</SheetTitle>
              <SheetDescription className="sr-only">{listing.title} için karar seçin; ret ve kaldırmada gerekçe yazın.</SheetDescription>
              {panel(false)}
            </SheetContent>
          </Sheet>
        </>
      )}
    </>
  )
}

const AUTO_NEXT_KEY = 'yonetim-ilan-sonraki'
function readAutoNext(): boolean {
  try {
    return sessionStorage.getItem(AUTO_NEXT_KEY) !== '0'
  } catch {
    return true
  }
}

/** Durum: renkli nokta + düz yazı (renk yalnız anlam taşıyınca) */
function StatusText({ status }: { status: AdminListingDetail['status'] }) {
  const tone: Tone =
    status === 'PUBLISHED'
      ? 'success'
      : status === 'PENDING_REVIEW'
        ? 'warning'
        : status === 'REJECTED' || status === 'REMOVED'
          ? 'danger'
          : status === 'COMPLETED'
            ? 'info'
            : 'muted'
  return <Pill tone={tone}>{LISTING_STATUS_LABELS[status]}</Pill>
}

/**
 * Karar #93 · ilan kartı: "Bilgiler" (fotoğraflar) ya da "Sitede nasıl görünecek" (sitenin ilan sayfası parçalarıyla, onaylanırsa
 * alıcıların göreceği hâl; basılamaz).
 */
function ListingCard({ listing }: { listing: AdminListingDetail }) {
  const [site, setSite] = useState(false)
  const preview = useListingSitePreview(listing.id, site)
  const published = listing.status === 'PUBLISHED'
  return (
    <AdminCard
      title="İlan"
      aside={
        <div role="tablist" aria-label="Görünüm" className="flex rounded-full bg-muted p-0.75">
          {[
            { on: !site, label: 'Bilgiler', set: false },
            { on: site, label: published ? 'Sitedeki hâli' : 'Sitede nasıl görünecek', set: true },
          ].map((t) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={t.on}
              onClick={() => setSite(t.set)}
              className={cn(
                'h-7 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-all',
                t.on ? 'bg-card text-foreground shadow-[var(--admin-pill-shadow)]' : 'text-foreground/65 hover:text-foreground',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      }
    >
      {!site ? (
        <div className="admin-rise p-3">
          <PhotoGrid listing={listing} />
        </div>
      ) : preview.isPending ? (
        <div className="h-96 animate-pulse bg-muted/60" aria-busy="true" aria-label="Yükleniyor" />
      ) : preview.isError ? (
        <LoadError message={preview.error.message} onRetry={() => void preview.refetch()} />
      ) : (
        <SiteFrame
          caption={published ? 'Alıcılar ilanı sitede böyle görüyor' : 'Onaylanırsa alıcılar ilanı sitede böyle görecek'}
          address={`${location.host}/ilan/${listing.number}`}
          width={1180}
        >
          <ListingSitePreview listing={preview.data} />
        </SiteFrame>
      )}
    </AdminCard>
  )
}

/**
 * Bütün fotoğraflar tek bakışta (ızgara; ilki kapak, büyük). Fotoğraf kesilmez (moderatör her köşeyi görmeli:
 * yasaklı içerik, ürünün üstündeki etiket). Tıklayınca tam ekran, ok tuşlarıyla geçilir.
 */
function PhotoGrid({ listing }: { listing: AdminListingDetail }) {
  const [viewer, setViewer] = useState<number | null>(null)
  const photos = listing.photos
  if (photos.length === 0) {
    return (
      <section
        aria-label="Fotoğraflar"
        className="grid aspect-[3/1] place-items-center rounded-md border bg-muted/40 text-sm text-muted-foreground"
      >
        <span className="flex items-center gap-2">
          <ImageIcon className="size-4" aria-hidden /> Bu ilanda fotoğraf yok
        </span>
      </section>
    )
  }
  return (
    <section aria-label="Fotoğraflar">
      {/* 1 fotoğraf tek, 2 fotoğraf yan yana eşit; 3 ve üstünde kapak büyük (2×2), diğerleri yanında */}
      <ul
        className={cn(
          'grid gap-2',
          photos.length === 1 ? 'grid-cols-1' : photos.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3',
        )}
      >
        {photos.map((p, n) => (
          <li key={p.id} className={cn(n === 0 && photos.length > 2 && 'col-span-2 row-span-2')}>
            <button
              type="button"
              onClick={() => setViewer(n)}
              aria-label={`${n + 1}. fotoğrafı tam ekran aç`}
              className="group relative block aspect-[4/3] w-full cursor-zoom-in overflow-hidden rounded-md border bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
            >
              <img
                src={n === 0 || photos.length < 3 ? p.url : p.thumbUrl}
                alt={`${listing.title} — ${n + 1}. fotoğraf`}
                loading={n < 3 ? 'eager' : 'lazy'}
                decoding="async"
                className="size-full object-contain"
              />
              <span className="absolute bottom-1.5 left-1.5 rounded-sm bg-foreground/75 px-1.5 text-[0.6875rem] leading-5 font-semibold text-background tabular-nums">
                {n + 1}
                {n === 0 && ' · Kapak'}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <PhotoViewer
        photos={photos}
        title={listing.title}
        index={viewer ?? 0}
        onIndexChange={setViewer}
        open={viewer !== null}
        onOpenChange={(o) => !o && setViewer(null)}
      />
    </section>
  )
}

type Check = { tone: 'ok' | 'warn' | 'bad'; title: string; detail: string }

/**
 * Otomatik denetim: kuralları moderatörün önüne koyar, KARAR VERMEZ (yanlış pozitif olabilir). İletişim bilgisi
 * `findContactInfo` (shared) ile her serbest yazı alanında AYRI aranır (`contactFields`) ve bulunduğu yerde işaretlenir; kapalı
 * kategori ve askıdaki hesap sunucudan gelir; satıcının geçmişi `owner.past` (durum geçmişinden: düzeltilip yeniden gönderilen
 * ya da silinen ilanın eski reddi de sayılır). Yayındaki ilan düzenlenip yeniden onaya düştüyse değişenler de burada.
 */
function AutoChecks({ listing, categoryPath }: { listing: AdminListingDetail; categoryPath: string }) {
  const contacts = contactFields(listing).flatMap((f) =>
    findContactInfo(f.text).map((m) => `${f.label}: ${m.kind === 'phone' ? 'telefon' : 'e-posta'}`),
  )
  const c = listing.owner.past
  const last = listing.history[0]
  const checks: Check[] = []
  const pending = listing.status === 'PENDING_REVIEW'

  if (pending && last && isPublishedEdit(last)) {
    checks.push({
      tone: 'warn',
      title: 'Yayındaki ilan düzenlendi',
      detail: `${last.reason ? `Değişenler: ${last.reason}. ` : ''}Onaylanana kadar listelerde görünmüyor.`,
    })
  }
  checks.push(
    listing.photos.length > 0
      ? { tone: 'ok', title: `Fotoğraf: ${listing.photos.length} adet`, detail: 'Ürünün kendisi mi, ilanla uyuşuyor mu bakın.' }
      : { tone: 'bad', title: 'Fotoğraf yok', detail: 'İlanda ürünün fotoğrafı olmalı.' },
  )
  checks.push(
    contacts.length > 0
      ? {
          tone: 'warn',
          title: 'İlan metninde iletişim bilgisi olabilir',
          detail: `${[...new Set(contacts)].join(', ')} biçiminde metin işaretlendi. Kurala aykırıysa reddedin.`,
        }
      : { tone: 'ok', title: 'İletişim bilgisi yok', detail: 'Telefon ve e-posta biçiminde metin bulunmadı.' },
  )
  if (listing.category && !listing.category.isActive) {
    checks.push({
      tone: pending ? 'bad' : 'warn',
      title: 'Kategori kapalı',
      detail: pending
        ? `${categoryPath} şu an kapalı; ilan onaylanamaz. Reddedin, sahibi yeni kategori seçip yeniden göndersin.`
        : `${categoryPath} şu an kapalı; ilan kimseye görünmüyor.`,
    })
  } else if (listing.category) {
    checks.push({ tone: 'ok', title: 'Kategori açık', detail: `${categoryPath}: onaylanırsa ilan görünür.` })
  }
  // Satış koşulu (karar #69): sunucu bu ilanda "Onayla"yı sunmaz; nedeni burada yazar
  if (pending && (listing.currency !== 'TRY' || !listing.city || !cityByName(listing.city))) {
    checks.push({
      tone: 'bad',
      title: 'Satış koşulu eksik',
      detail: 'Fiyat TL ve şehir listeden olmalı; ilan onaylanamaz. Reddedin, sahibi düzeltip yeniden göndersin.',
    })
  }
  if (listing.owner.status === 'SUSPENDED') {
    checks.push({
      tone: 'warn',
      title: 'Satıcının hesabı askıda',
      detail: 'İlanları, hesap yeniden etkinleşene kadar listelerde görünmez.',
    })
  }
  checks.push(
    c.removed > 0
      ? {
          tone: 'warn',
          title: `Satıcının ${c.removed} ilanı kaldırılmış`,
          detail: 'Tekrarlayan ihlal olabilir; satıcının ilanlarına bakın.',
        }
      : c.rejected > 0
        ? { tone: 'ok', title: `Satıcının ${c.rejected} ilanı reddedilmiş`, detail: 'Kaldırılmış ilanı yok.' }
        : { tone: 'ok', title: 'Satıcının geçmişinde ret veya kaldırma yok', detail: 'Önceki kararlarda sorun görünmüyor.' },
  )

  const ICON: Record<Check['tone'], { icon: LucideIcon; className: string }> = {
    ok: { icon: CheckIcon, className: 'text-success' },
    warn: { icon: TriangleAlertIcon, className: 'text-warning' },
    bad: { icon: XIcon, className: 'text-destructive' },
  }
  return (
    <Card title="Otomatik denetim">
      <ul className="divide-y">
        {checks.map((ch) => {
          const { icon: Icon, className } = ICON[ch.tone]
          return (
            <li key={ch.title} className="flex gap-3 px-4 py-2.5">
              <Icon className={cn('mt-0.5 size-4 shrink-0', className)} aria-hidden />
              <p className="min-w-0 text-sm">
                <span className="sr-only">{ch.tone === 'ok' ? 'Sorun yok: ' : ch.tone === 'warn' ? 'Dikkat: ' : 'Engel: '}</span>
                <span className="font-medium">{ch.title}</span>
                <span className="block text-[0.8125rem] break-words text-muted-foreground">{ch.detail}</span>
              </p>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** İletişim bilgisi aranan serbest yazı alanları; her biri ayrı taranır (bir alanın sonu ötekinin başıyla birleşmesin) */
function contactFields(l: AdminListingDetail): { label: string; text: string }[] {
  return [
    { label: 'Başlık', text: l.title },
    { label: 'Marka', text: l.brand ?? '' },
    ...l.attributes.flatMap((a) => (typeof a.value === 'string' ? [{ label: a.label, text: a.value }] : [])),
    { label: 'Açıklama', text: l.description },
  ]
}

/** Metinde iletişim bilgisi gibi görünen parçaları işaretler (sarı zemin; ekran okuyucuya "işaretli" diye okunur) */
function Highlighted({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let at = 0
  for (const m of findContactInfo(text)) {
    if (m.start > at) parts.push(text.slice(at, m.start))
    parts.push(
      <mark key={m.start} className="rounded-sm bg-warning-soft px-0.5 text-warning-strong ring-1 ring-warning/30">
        {m.value}
      </mark>,
    )
    at = m.end
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

/** İlan bilgileri: kategori, ürün bilgisi, fiyat, stok, fotoğraf, tarih ve kategoriye özel alanlar; altında açıklama */
function InfoCard({ listing, categoryPath }: { listing: AdminListingDetail; categoryPath: string }) {
  const rows: { label: string; value: React.ReactNode }[] = [
    {
      label: 'Kategori',
      value: (
        <>
          {categoryPath}
          {listing.category && !listing.category.isActive && <span className="text-muted-foreground"> (kapalı)</span>}
        </>
      ),
    },
    { label: 'Durum', value: listing.condition ? ITEM_CONDITION_LABELS[listing.condition] : '—' },
    { label: 'Marka', value: listing.brand ? <Highlighted text={listing.brand} /> : '—' },
    { label: 'Şehir', value: listing.city ?? '—' },
    { label: 'Fiyat', value: formatPrice(listing.price, listing.currency) },
    // Kargo fiyatla birlikte değerlendirilir (karar #81): düşük fiyat + yüksek kargo
    { label: 'Kargo', value: formatShipping(listing.shippingPayer, listing.shippingFee) },
    { label: 'Fatura', value: listing.hasInvoice === null ? 'Belirtilmemiş' : invoiceLabel(listing.hasInvoice) },
    { label: 'Garanti', value: listing.warranty ? WARRANTY_LABELS[listing.warranty] : 'Belirtilmemiş' },
    { label: 'Stok', value: `${listing.stock} adet` },
    ...listing.attributes.map((a) => ({
      label: a.label,
      value: typeof a.value === 'string' ? <Highlighted text={a.value} /> : formatValue(a.value),
    })),
    { label: 'Fotoğraf', value: `${listing.photos.length} adet` },
    { label: 'Oluşturulma', value: formatDateTime(listing.createdAt) },
  ]
  return (
    <Card title="İlan bilgileri">
      {/* İki sütun, ekrana değil kartın genişliğine göre (yan menü ve karar sütunu açıkken kart daralabilir) */}
      <div className="@container">
        <dl className="grid grid-cols-1 @md:grid-cols-2">
          {rows.map((r) => (
            // Etiket solda, değer sağda; sığmazsa değer alt satıra iner (dar sütunda harf harf bölünmez)
            <div
              key={r.label}
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b px-4 py-2 text-sm @md:odd:border-r"
            >
              <dt className="min-w-0 break-words text-muted-foreground">{r.label}</dt>
              <dd className="ml-auto min-w-0 text-right font-medium break-words">{r.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <h3 className="px-4 pt-3 text-sm font-semibold">Açıklama</h3>
      <p className="px-4 pt-1 pb-4 text-sm leading-relaxed break-words whitespace-pre-line text-foreground/90">
        <Highlighted text={listing.description} />
      </p>
    </Card>
  )
}

/** Satıcı: ad, e-posta, hesap durumu, üyelik ve ilan sayıları (tekrarlayan ihlal bir bakışta) */
function OwnerCard({ listing, isAdmin }: { listing: AdminListingDetail; isAdmin: boolean }) {
  const { owner } = listing
  const c = owner.listingCounts
  const initials = owner.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]?.toLocaleUpperCase('tr'))
    .slice(0, 2)
    .join('')
  const stats = [
    { label: 'Yayında', value: c.PUBLISHED, bad: false },
    { label: 'Bekleyen', value: c.PENDING_REVIEW, bad: false },
    { label: 'Reddedilen', value: c.REJECTED, bad: c.REJECTED > 0 },
    { label: 'Kaldırılan', value: c.REMOVED, bad: c.REMOVED > 0 },
  ]
  return (
    <Card title="Satıcı">
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-xs font-semibold">
            {initials}
          </span>
          <div className="min-w-0 text-sm">
            <p className="truncate font-semibold">
              <SiteLink to={`/satici/${owner.handle}`} title="Satıcı sayfasını sitede aç">
                {owner.name}
              </SiteLink>
            </p>
            <p className="truncate text-muted-foreground">{owner.email}</p>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <UserIcon className="size-3.5" aria-hidden />
          <span className={cn(owner.status === 'SUSPENDED' && 'font-semibold text-destructive-strong')}>
            {USER_STATUS_LABELS[owner.status]}
          </span>
          · {formatDate(owner.memberSince)} tarihinden beri üye
        </p>
        <dl className="grid grid-cols-4 divide-x rounded-md border text-center">
          {stats.map((s) => (
            <div key={s.label} className="px-1 py-1.5">
              <dt className="text-[0.6875rem] text-muted-foreground">{s.label}</dt>
              <dd className={cn('text-sm font-semibold tabular-nums', s.bad && 'text-destructive-strong')}>{s.value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link
            to={`/yonetim/ilanlar?durum=tumu&sahip=${owner.id}`}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <ListIcon className="size-3.5" aria-hidden /> Tüm ilanları
          </Link>
          {/* Kullanıcı kaydı yalnız Sistem Yöneticisine açık (karar #19) */}
          {isAdmin && (
            <Link
              to={`/yonetim/kullanicilar/${owner.id}`}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <UserIcon className="size-3.5" aria-hidden /> Kullanıcı kaydı
            </Link>
          )}
        </div>
      </div>
    </Card>
  )
}

/** Yasaklı ilanlar (karar #4): onay bekleyende açık gelir */
function RulesCard({ open }: { open: boolean }) {
  return (
    <details open={open} className="group admin-box">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
        <ShieldAlertIcon className="size-4 text-muted-foreground" aria-hidden /> Yasaklı ilanlar
        <ChevronRightIcon className="ml-auto size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
      </summary>
      <div className="space-y-2 border-t px-4 py-3 text-sm">
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-foreground/85">
          {['İlaç ve tıbbi malzeme', 'Silah', 'Kişisel / gizli bilgi', 'Başkasına ait ürün'].map((r) => (
            <li key={r} className="flex items-center gap-1.5">
              <span className="size-1 rounded-full bg-muted-foreground" aria-hidden />
              {r}
            </li>
          ))}
        </ul>
      </div>
    </details>
  )
}

/** Karar verilemeyen durumlarda kartta görünen açıklama: kendi ilanı veya son karar + gerekçe. */
function FinalState({ listing, lastDecision }: { listing: AdminListingDetail; lastDecision: ListingHistoryEntry | undefined }) {
  if (listing.isOwnListing) {
    return (
      <p className="flex gap-2 rounded-lg bg-muted/60 px-3 py-2.5 text-sm text-muted-foreground">
        <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        Kendi ilanınız hakkında karar veremezsiniz.
      </p>
    )
  }
  const removed = listing.status === 'REMOVED'
  const rejected = listing.status === 'REJECTED'
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Son karar</p>
      <p className="text-sm">
        <span className="font-medium">{LISTING_STATUS_LABELS[listing.status]}</span>
        {lastDecision && (
          <span className="text-muted-foreground">
            {' '}
            · {lastDecision.actor.name}, <Ago iso={lastDecision.createdAt} />
          </span>
        )}
      </p>
      {listing.statusReason && (removed || rejected) && (
        <blockquote
          className={cn(
            'rounded-lg px-3 py-2 text-sm break-words whitespace-pre-line ring-1',
            // Renk değişkenleri (karar #36): kaldırma nötr, ret hata tonunda
            removed ? 'bg-muted ring-border' : 'bg-destructive-soft ring-destructive/20',
          )}
        >
          <span className="mb-0.5 block text-xs font-medium text-muted-foreground">Gerekçe</span>
          {listing.statusReason}
        </blockquote>
      )}
      <p className="text-xs text-muted-foreground">
        {rejected
          ? 'Sahibi ilanı düzeltip yeniden gönderdiğinde onay kuyruğuna döner.'
          : removed
            ? 'Kaldırma kesindir; ilan yeniden onaya gönderilemez.'
            : 'Bu durumda yapılabilecek bir yönetim işlemi yok.'}
      </p>
    </div>
  )
}

/** Kuyrukta sırayla ilerleme: "Kuyrukta 2 / 5 · Önceki ilan · Sonraki ilan" (yalnız onay bekleyen ilanda). */
function QueueNav({ queue, state }: { queue: NonNullable<AdminListingDetail['queue']>; state: ListingListState }) {
  return (
    <nav aria-label="Onay kuyruğu" className="flex items-center gap-2">
      <span className="text-sm text-muted-foreground tabular-nums">
        Kuyrukta <span className="font-semibold text-foreground">{queue.position}</span> / {queue.total}
      </span>
      <span aria-hidden className="hidden h-1 w-24 overflow-hidden rounded-full bg-border sm:block">
        <span
          className="block h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${(queue.position / Math.max(1, queue.total)) * 100}%` }}
        />
      </span>
      <QueueLink id={queue.prevId} state={state} side="prev" />
      <QueueLink id={queue.nextId} state={state} side="next" />
    </nav>
  )
}

function QueueLink({ id, state, side }: { id: string | null; state: ListingListState; side: 'prev' | 'next' }) {
  const content =
    side === 'prev' ? (
      <>
        <ChevronLeftIcon aria-hidden />
        <span className="max-sm:sr-only">Önceki</span>
      </>
    ) : (
      <>
        <span className="max-sm:sr-only">Sonraki</span>
        <ChevronRightIcon aria-hidden />
      </>
    )
  const label = side === 'prev' ? 'Kuyrukta önceki ilan' : 'Kuyrukta sonraki ilan'
  if (!id) {
    return (
      <Button variant="outline" size="sm" disabled aria-label={label}>
        {content}
      </Button>
    )
  }
  return (
    <Button asChild variant="outline" size="sm">
      <Link to={`/yonetim/ilanlar/${id}`} state={state} aria-label={label}>
        {content}
      </Link>
    </Button>
  )
}

/** Durum geçmişi: en yeni üstte. Kim (sahip / yönetim), ne yaptı, eski → yeni durum, gerekçe, zaman. */
function HistoryTimeline({ entries }: { entries: ListingHistoryEntry[] }) {
  return (
    <ol>
      {entries.map((e, i) => {
        const meta = decisionOf(e)
        const Icon = meta?.icon ?? HistoryIcon
        const last = i === entries.length - 1
        return (
          <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
            {!last && <span aria-hidden className="absolute top-9 bottom-1 left-[15px] w-px bg-border" />}
            <span
              aria-hidden
              className={cn(
                'relative flex size-8 shrink-0 items-center justify-center rounded-full ring-1',
                meta?.tone ?? 'bg-muted text-muted-foreground ring-border',
              )}
            >
              <Icon className="size-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5 pt-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-sm leading-snug">
                  <span className="font-medium">{e.actor.name}</span>{' '}
                  <span
                    className={cn(
                      'rounded px-1 py-px text-[11px] font-medium',
                      e.actor.role === 'OWNER' ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary',
                    )}
                  >
                    {e.actor.role === 'OWNER' ? 'İlan sahibi' : 'Yönetim'}
                  </span>{' '}
                  <span className="text-muted-foreground">{historyVerb(e)}</span>
                </p>
                <time
                  dateTime={e.createdAt}
                  title={formatDateTime(e.createdAt)}
                  className="text-xs whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {formatDateTime(e.createdAt)}
                </time>
              </div>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {e.fromStatus && (
                  <>
                    <span className="rounded bg-muted px-1.5 py-0.5">{LISTING_STATUS_LABELS[e.fromStatus]}</span>
                    <ArrowRightIcon className="size-3" aria-label="durumundan" />
                  </>
                )}
                <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">{LISTING_STATUS_LABELS[e.toStatus]}</span>
              </p>
              {e.reason && (
                <blockquote className="rounded-lg border bg-muted/40 px-3 py-2 text-sm break-words whitespace-pre-line">
                  <span className="mb-0.5 block text-xs font-medium text-muted-foreground">
                    {isPublishedEdit(e) ? 'Değişenler' : 'Gerekçe'}
                  </span>
                  {e.reason}
                </blockquote>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Geçmiş satırının simgesi: yönetim kararları kendi renginde, sahibin işlemleri nötr. */
function decisionOf(e: ListingHistoryEntry) {
  if (e.actor.role !== 'STAFF') return undefined
  if (e.toStatus === 'PUBLISHED') return DECISION_META.APPROVE
  if (e.toStatus === 'REJECTED') return DECISION_META.REJECT
  if (e.toStatus === 'REMOVED') return DECISION_META.REMOVE
  return undefined
}

/** Sahibin yayındaki ilanı düzenlemesi: bu satırda gerekçe yerine "neler değişti" yazılır. */
function isPublishedEdit(e: ListingHistoryEntry): boolean {
  return e.actor.role === 'OWNER' && e.fromStatus === 'PUBLISHED' && e.toStatus === 'PENDING_REVIEW'
}

function historyVerb(e: ListingHistoryEntry): string {
  switch (e.toStatus) {
    case 'DRAFT':
      return 'taslağı oluşturdu'
    case 'PENDING_REVIEW':
      if (e.fromStatus === 'PUBLISHED') return 'yayındaki ilanı düzenledi, yeniden onaya düştü'
      return e.fromStatus === 'DRAFT' ? 'onaya gönderdi' : 'yeniden onaya gönderdi'
    case 'PUBLISHED':
      return 'onayladı'
    case 'REJECTED':
      return 'reddetti'
    case 'REMOVED':
      return 'yayından kaldırdı'
    case 'INACTIVE':
      return 'pasife aldı'
    case 'COMPLETED':
      return 'tamamlandı olarak işaretledi'
    case 'DELETED':
      return 'sildi'
  }
}

function formatValue(v: AttributeValue): string {
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır'
  if (typeof v === 'number') return v.toLocaleString('tr-TR')
  return v
}

/** Çerçeveli bölüm: başlık satırı (+ sağda kısa not) ve içerik; gölge ve büyük köşe yok (kurumsal görünüm) */
function Card({
  title,
  icon: Icon,
  aside,
  className,
  children,
}: {
  title: string
  icon?: LucideIcon
  aside?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section aria-label={title} className={cn('overflow-hidden admin-box', className)}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b bg-muted/30 px-4 py-2.5">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
        {aside && <span className="ml-auto text-xs text-muted-foreground">{aside}</span>}
      </header>
      {children}
    </section>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Yükleniyor">
      <div className="space-y-3 admin-box p-6">
        <span className="block h-5 w-40 animate-pulse rounded-full bg-muted" />
        <span className="block h-7 w-96 max-w-full animate-pulse rounded bg-muted" />
        <span className="block h-7 w-32 animate-pulse rounded bg-muted/70" />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="aspect-[4/3] animate-pulse admin-box" />
        <div className="h-96 animate-pulse admin-box" />
      </div>
    </div>
  )
}

/** Bozuk kimlik (400) veya olmayan/görünmeyen ilan (404): ikisi de "bulunamadı". */
const isMissing = (e: Error) => e instanceof ApiRequestError && (e.status === 404 || e.status === 400)
