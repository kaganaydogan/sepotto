import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import {
  ArrowRightIcon,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  FileSearchIcon,
  HistoryIcon,
  InfoIcon,
  ListIcon,
  PencilIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  LISTING_STATUS_LABELS,
  MODERATION_ACTION_LABELS,
  USER_STATUS_LABELS,
  formatPrice,
  type AdminListingDetail,
  type AttributeValue,
  type ListingHistoryEntry,
  type ModerationAction,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { ListingStatusBadge } from '@/components/listing-status-badge'
import { Button } from '@/components/ui/button'
import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { formatDate, formatDateTime, formatRelative } from '@/features/admin-users/format'
import { DecisionDialog } from './decision-dialog'
import { DECISION_META, splitName } from './decision-meta'
import { ListingGallery } from '@/components/listing-gallery'
import { WaitBadge } from './parts'
import { fetchNextPending, useAdminListing } from './queries'
import type { ListingListState } from './listings-page'

/** Karar düğmelerinin altındaki kısa açıklama: moderatör her kararın sonucunu düğmeye basmadan bilsin. */
const ACTION_HINTS: Record<ModerationAction, string> = {
  APPROVE: 'Yayına alınır, bütün üyeler görür',
  REJECT: 'Sahibi gerekçeyi görür, düzeltip yeniden gönderir',
  REMOVE: 'Kesin karar: yasaklı içerik için',
}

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
        <div className="rounded-xl border bg-card">
          {isMissing(listing.error) ? (
            <EmptyState
              icon={FileSearchIcon}
              title="İlan bulunamadı"
              description="Bağlantı hatalı olabilir, ilan silinmiş olabilir veya henüz onaya gönderilmemiş bir taslaktır."
            >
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

function Review({ listing, listHref, listSearch }: { listing: AdminListingDetail; listHref: string; listSearch: string }) {
  const { data: me } = useMe()
  const [action, setAction] = useState<ModerationAction | null>(null)
  /** Karardan sonra: kuyrukta sıradaki ilan (yoksa null; henüz bakılmadıysa undefined) */
  const [next, setNext] = useState<string | null | undefined>(undefined)
  const navState: ListingListState = { listSearch }

  const onDone = () => {
    void fetchNextPending(listing.id, me?.id ?? '')
      .then(setNext)
      .catch(() => setNext(null))
  }

  const categoryPath = listing.category
    ? [listing.category.parentName, listing.category.name].filter(Boolean).join(' › ')
    : 'Kategori yok'
  return (
    <>
      {next !== undefined && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 sm:flex-row sm:items-center"
        >
          <p className="flex flex-1 items-center gap-2 text-sm font-medium text-emerald-900">
            <CircleCheckIcon className="size-4.5 shrink-0" aria-hidden />
            Karar kaydedildi. {next ? 'Kuyrukta sırada bekleyen ilan var.' : 'Kuyrukta bekleyen başka ilan yok.'}
          </p>
          {next ? (
            <Button asChild size="sm">
              <Link to={`/yonetim/ilanlar/${next}`} state={navState}>
                Sıradaki ilanı incele <ArrowRightIcon aria-hidden />
              </Link>
            </Button>
          ) : (
            <Button asChild size="sm" variant="outline">
              <Link to={listHref}>Listeye dön</Link>
            </Button>
          )}
        </div>
      )}

      {/* Masaüstü (ürün sayfası düzeni): solda galeri ve ayrıntılar; sağda başlık, fiyat, karar ve ilan sahibi.
          Sağ sütun yapışkan; kısa ekranda kendi içinde kayar. Telefon: galeri → başlık + karar → ayrıntılar → geçmiş */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_auto_1fr] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-label="Fotoğraflar" className="rounded-xl border bg-card p-3 shadow-xs sm:p-4 lg:col-start-1 lg:row-start-1">
          <ListingGallery photos={listing.photos} title={listing.title} />
        </section>

        <aside
          aria-label="İlan özeti ve karar"
          className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:max-h-[calc(100svh-6rem)] lg:overflow-y-auto lg:overscroll-contain lg:rounded-xl [scrollbar-width:thin]"
        >
          <DecisionCard
            listing={listing}
            categoryPath={categoryPath}
            isAdmin={me?.role === 'ADMIN'}
            onAction={setAction}
          />
        </aside>

        <Card title="İlan bilgileri" className="lg:col-start-1 lg:row-start-2">
          {/* İki sütun, ekrana değil kartın genişliğine göre: yan menü ve karar sütunu açıkken karta 275 px kalabilir */}
          <div className="@container">
            <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border text-sm @md:grid-cols-2 @md:[&>div:last-child:nth-child(odd)]:col-span-2">
              <Spec label="Kategori">
                {categoryPath}
                {listing.category && !listing.category.isActive && (
                  <span className="ml-1.5 rounded-full bg-muted px-1.5 py-px text-[11px] text-muted-foreground">pasif</span>
                )}
              </Spec>
              <Spec label="Fiyat">{formatPrice(listing.price, listing.currency)}</Spec>
              {listing.attributes.map((a) => (
                <Spec key={a.key} label={a.label}>
                  {formatValue(a.value)}
                </Spec>
              ))}
              <Spec label="Oluşturulma">{formatDateTime(listing.createdAt)}</Spec>
              <Spec label="Fotoğraf">{listing.photos.length} adet</Spec>
            </dl>
          </div>
          <h3 className="mt-5 mb-2 text-sm font-semibold">Açıklama</h3>
          <p className="text-sm leading-relaxed break-words whitespace-pre-line text-foreground/90">{listing.description}</p>
        </Card>

        <Card title="Durum geçmişi" icon={HistoryIcon} className="lg:col-start-1 lg:row-start-3">
          {listing.history.length === 0 ? (
            <p className="text-sm text-muted-foreground">Kayıt yok.</p>
          ) : (
            <HistoryTimeline entries={listing.history} />
          )}
        </Card>
      </div>

      {/* Telefon: karar düğmeleri ekranın altında sabit (uzun açıklamayı okurken de ulaşılır) */}
      {listing.allowedActions.length > 0 && (
        <>
          <div aria-hidden className="h-16 lg:hidden" />
          <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-3 py-2.5 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] backdrop-blur lg:hidden">
            <div className="mx-auto flex max-w-xl gap-2">
              {listing.allowedActions.map((a) => (
                <DecisionButton key={a} action={a} compact onClick={() => setAction(a)} />
              ))}
            </div>
          </div>
        </>
      )}

      <DecisionDialog listing={listing} action={action} onClose={() => setAction(null)} onDone={onDone} />
    </>
  )
}

/** Sağdaki karar kartı: kuyruk gezintisi + ilan sahibi + karar düğmeleri (veya neden karar verilemediği) + kurallar. */
function DecisionCard({
  listing,
  categoryPath,
  isAdmin,
  onAction,
}: {
  listing: AdminListingDetail
  categoryPath: string
  isAdmin: boolean
  onAction: (a: ModerationAction) => void
}) {
  const { owner } = listing
  const pending = listing.status === 'PENDING_REVIEW'
  const { firstName, lastName } = splitName(owner.name)
  const c = owner.listingCounts
  const history = [
    { label: 'yayında', value: c.PUBLISHED, tone: 'text-emerald-700' },
    { label: 'reddedildi', value: c.REJECTED, tone: 'text-red-700' },
    { label: 'kaldırıldı', value: c.REMOVED, tone: 'font-semibold text-red-800' },
  ].filter((h) => h.value > 0)
  const lastDecision = listing.history.find((h) => h.actor.role === 'STAFF')

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      {/* Özet: ne, ne kadar, hangi durumda */}
      <div className="space-y-2 px-5 pt-5 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <ListingStatusBadge status={listing.status} />
          {pending && <WaitBadge since={listing.updatedAt} />}
        </div>
        <h1 className="text-xl leading-snug font-semibold tracking-tight break-words">{listing.title}</h1>
        <p className="text-[1.65rem] leading-tight font-bold tracking-tight text-primary">
          {formatPrice(listing.price, listing.currency)}
        </p>
        <p className="text-sm text-muted-foreground">{categoryPath}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <CalendarIcon className="size-3.5" aria-hidden />
          <span className="tabular-nums">İlan no {listing.number}</span>
          <span aria-hidden>·</span>
          <span>
            {pending ? 'Gönderildi' : 'Son değişiklik'}{' '}
            <time dateTime={listing.updatedAt} title={formatDateTime(listing.updatedAt)}>
              {formatRelative(listing.updatedAt)}
            </time>
          </span>
        </p>
      </div>
      <Notices listing={listing} />

      {/* Karar */}
      <div className="space-y-2 border-t px-5 py-4">
        {listing.allowedActions.length > 0 ? (
          <>
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Karar</p>
            {listing.allowedActions.map((a) => (
              <DecisionButton key={a} action={a} onClick={() => onAction(a)} />
            ))}
          </>
        ) : (
          <FinalState listing={listing} lastDecision={lastDecision} />
        )}
      </div>

      {/* İlan sahibi */}
      <div className="space-y-2.5 border-t px-5 py-4">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">İlan sahibi</p>
        <div className="flex items-center gap-3">
          <UserAvatar firstName={firstName} lastName={lastName} />
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium">{owner.name}</p>
            <p className="truncate text-muted-foreground">{owner.email}</p>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
          <UserIcon className="size-3.5" aria-hidden />
          <span className={cn(owner.status === 'SUSPENDED' && 'font-semibold text-red-700')}>
            {USER_STATUS_LABELS[owner.status]}
          </span>
          · {formatDate(owner.memberSince)} tarihinden beri üye
        </p>
        <p className="text-xs text-muted-foreground">
          {history.length === 0 ? (
            'Daha önce yayımlanmış ilanı yok.'
          ) : (
            <>
              İlanları:{' '}
              {history.map((h, i) => (
                <span key={h.label}>
                  {i > 0 && ', '}
                  <span className={cn('tabular-nums', h.tone)}>
                    {h.value} {h.label}
                  </span>
                </span>
              ))}
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-sm">
          <Link
            to={`/yonetim/ilanlar?durum=tumu&ara=${encodeURIComponent(owner.email)}`}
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

      {/* Yasaklı ilanlar (karar #4): onay bekleyende açık gelir */}
      <details open={listing.status === 'PENDING_REVIEW'} className="group border-t bg-amber-50/50">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-medium text-amber-950 select-none [&::-webkit-details-marker]:hidden">
          <ShieldAlertIcon className="size-4" aria-hidden /> Yasaklı ilanlar
          <ChevronRightIcon className="ml-auto size-4 transition-transform group-open:rotate-90" aria-hidden />
        </summary>
        <div className="space-y-2 px-5 pb-4 text-sm text-amber-950/85">
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
            {['İlaç ve tıbbi malzeme', 'Silah', 'Kişisel ya da gizli bilgi', 'Yasaklı ürün'].map((r) => (
              <li key={r} className="flex items-center gap-1.5">
                <span className="size-1 rounded-full bg-amber-700" aria-hidden />
                {r}
              </li>
            ))}
          </ul>
          <p className="text-xs text-amber-900/80">
            Yasaklı içerik → <strong className="font-medium">Yayından Kaldır</strong> (kesin). Düzeltilebilir eksik →{' '}
            <strong className="font-medium">Reddet</strong>.
          </p>
        </div>
      </details>
    </div>
  )
}

/** Karar verilemeyen durumlarda kartta görünen açıklama: kendi ilanı veya son karar + gerekçe. */
function FinalState({
  listing,
  lastDecision,
}: {
  listing: AdminListingDetail
  lastDecision: ListingHistoryEntry | undefined
}) {
  if (listing.isOwnListing) {
    return (
      <p className="flex gap-2 rounded-lg bg-muted/60 px-3 py-2.5 text-sm text-muted-foreground">
        <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        Bu sizin ilanınız. Kendi ilanınız hakkında karar veremezsiniz; başka bir moderatör inceleyecek.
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
            · {lastDecision.actor.name}, {formatRelative(lastDecision.createdAt)}
          </span>
        )}
      </p>
      {listing.statusReason && (removed || rejected) && (
        <blockquote
          className={cn(
            'rounded-lg border px-3 py-2 text-sm break-words whitespace-pre-line',
            removed ? 'border-zinc-300 bg-zinc-50' : 'border-red-200 bg-red-50/60',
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

function DecisionButton({
  action,
  onClick,
  compact = false,
}: {
  action: ModerationAction
  onClick: () => void
  compact?: boolean
}) {
  const Icon = DECISION_META[action].icon
  const tone =
    action === 'APPROVE'
      ? 'border-transparent bg-emerald-600 text-white hover:bg-emerald-700'
      : action === 'REJECT'
        ? 'border-red-200 bg-card text-red-700 hover:bg-red-50'
        : 'border-zinc-300 bg-card text-zinc-800 hover:bg-zinc-100'
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors',
          'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
          tone,
        )}
      >
        <Icon className="size-4" aria-hidden />
        {action === 'REMOVE' ? 'Kaldır' : MODERATION_ACTION_LABELS[action]}
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors',
        'focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        tone,
      )}
    >
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{MODERATION_ACTION_LABELS[action]}</span>
        <span className={cn('block text-xs', action === 'APPROVE' ? 'text-white/85' : 'text-muted-foreground')}>
          {ACTION_HINTS[action]}
        </span>
      </span>
    </button>
  )
}

/** Başlık kartının altındaki dikkat notları (sahibin hesabı askıda, kategori sonradan pasife alındı). */
function Notices({ listing }: { listing: AdminListingDetail }) {
  const items: { key: string; icon: LucideIcon; tone: string; text: string }[] = []
  if (listing.owner.status === 'SUSPENDED') {
    items.push({
      key: 'suspended',
      icon: TriangleAlertIcon,
      tone: 'bg-amber-50 text-amber-900',
      text: 'İlan sahibinin hesabı askıda: ilanları, hesap yeniden etkinleşene kadar listelerde görünmez.',
    })
  }
  if (listing.category && !listing.category.isActive && listing.status === 'PENDING_REVIEW') {
    items.push({
      key: 'category',
      icon: InfoIcon,
      tone: 'bg-muted/50 text-muted-foreground',
      text: 'Kategori ilan gönderildikten sonra pasife alındı. Onaylanırsa ilan kategorisini korur (karar #32).',
    })
  }
  // Yayındaki ilan düzenlenip yeniden onaya düştüyse moderatör neye bakacağını bilsin (karar #49)
  const last = listing.history[0]
  if (listing.status === 'PENDING_REVIEW' && last && isPublishedEdit(last)) {
    items.push({
      key: 'edited',
      icon: PencilIcon,
      tone: 'bg-primary/[0.05] text-foreground',
      text: `Yayındaki ilan sahibi tarafından düzenlendi${last.reason ? `. Değişenler: ${last.reason}` : ''}. Onaylanana kadar listelerde görünmüyor.`,
    })
  }
  if (items.length === 0) return null
  return (
    <div className="divide-y border-t">
      {items.map(({ key, icon: Icon, tone, text }) => (
        <p key={key} className={cn('flex gap-2 px-5 py-2.5 text-sm', tone)}>
          <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {text}
        </p>
      ))}
    </div>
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
                <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                  {LISTING_STATUS_LABELS[e.toStatus]}
                </span>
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

function Card({
  title,
  icon: Icon,
  className,
  children,
}: {
  title: string
  icon?: LucideIcon
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={cn('rounded-xl border bg-card shadow-xs', className)}>
      <header className="flex items-center gap-2 border-b px-5 py-3.5">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        <h2 className="font-semibold">{title}</h2>
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

/** Özellik tablosu hücresi (e-ticaret ürün sayfalarındaki "Ürün özellikleri" gibi). Sığmayan değer alt satıra iner, bölünmez. */
function Spec({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 bg-card px-3 py-2.5">
      <dt className="min-w-0 break-words text-muted-foreground">{label}</dt>
      <dd className="ml-auto min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Yükleniyor">
      <div className="space-y-3 rounded-xl border bg-card p-6">
        <span className="block h-5 w-40 animate-pulse rounded-full bg-muted" />
        <span className="block h-7 w-96 max-w-full animate-pulse rounded bg-muted" />
        <span className="block h-7 w-32 animate-pulse rounded bg-muted/70" />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="aspect-[4/3] animate-pulse rounded-xl border bg-card" />
        <div className="h-96 animate-pulse rounded-xl border bg-card" />
      </div>
    </div>
  )
}

/** Bozuk kimlik (400) veya olmayan/görünmeyen ilan (404): ikisi de "bulunamadı". */
const isMissing = (e: Error) => e instanceof ApiRequestError && (e.status === 404 || e.status === 400)
