import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import {
  ExternalLinkIcon,
  FileSearchIcon,
  FlagIcon,
  HistoryIcon,
  ListIcon,
  MessagesSquareIcon,
  ShieldCheckIcon,
  StoreIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  LISTING_STATUS_LABELS,
  REPORT_TARGET_LABELS,
  REPORT_TARGET_SLUGS,
  USER_STATUS_LABELS,
  formatPrice,
  type ReportCaseDetail,
  type ReportEntry,
  type ReportTarget,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useCan } from '@/features/admin/can'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { formatDate, formatDateTime, formatTime } from '@/features/admin-users/format'
import { Stars } from '@/features/reviews/stars'
import { CaseDecision } from './case-decision'
import { Ago, SiteLink } from '@/features/admin/ui'
import { listingHref } from '@/features/search/search-params'
import { CaseThumb, PriorityMark, ReasonChip } from './parts'
import { useReportCase } from './queries'
import type { CaseListState } from './reports-page'

const TYPE_BY_SLUG = Object.fromEntries(Object.entries(REPORT_TARGET_SLUGS).map(([t, s]) => [s, t])) as Record<string, ReportTarget>

/** Karar #89 · şikâyet vakası: şikâyetler, şikâyet edilen içerik, kişi, geçmiş kararlar ve karar. */
export function AdminReportCasePage() {
  const { type: slug = '', id = '' } = useParams()
  const type = TYPE_BY_SLUG[slug]
  // Konuşma vakası kişi kişidir: adresteki ?kisi= (karar #89)
  const person = new URLSearchParams(useLocation().search).get('kisi') ?? undefined
  const listSearch = (useLocation().state as CaseListState | null)?.listSearch
  const safeSearch = typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''
  const listHref = `/yonetim/sikayetler${safeSearch}`

  return (
    <div className="space-y-5">
      <Breadcrumb
        items={[
          { label: 'Yönetim', to: '/yonetim' },
          { label: 'Şikâyetler', to: listHref },
          { label: type ? `${REPORT_TARGET_LABELS[type]} şikâyeti` : 'Şikâyet' },
        ]}
      />
      {type ? <CaseLoader type={type} id={id} person={person} listHref={listHref} /> : <Missing listHref={listHref} />}
    </div>
  )
}

function CaseLoader({ type, id, person, listHref }: { type: ReportTarget; id: string; person?: string; listHref: string }) {
  const c = useReportCase(type, id, person)
  if (c.isPending) return <DetailSkeleton />
  if (c.isError) {
    return c.error instanceof ApiRequestError && (c.error.status === 404 || c.error.status === 400) ? (
      <Missing listHref={listHref} />
    ) : (
      <div className="admin-box">
        <LoadError message={c.error.message} onRetry={() => void c.refetch()} />
      </div>
    )
  }
  return <Case key={`${type}:${id}`} c={c.data} />
}

function Missing({ listHref }: { listHref: string }) {
  return (
    <div className="admin-box">
      <EmptyState icon={FileSearchIcon} title="Şikâyet bulunamadı">
        <Button asChild variant="outline" size="sm">
          <Link to={listHref}>Şikâyetlere dön</Link>
        </Button>
      </EmptyState>
    </div>
  )
}

function caseTitle(c: ReportCaseDetail): string {
  if (c.type === 'REVIEW') return c.review?.itemTitle ?? c.listing.title
  if (c.type === 'CONVERSATION') return c.person.name
  return c.listing.title
}

function Case({ c }: { c: ReportCaseDetail }) {
  const may = useCan()
  const [sheetOpen, setSheetOpen] = useState(false)
  // Aynı kişinin aynı hedefe tek açık şikâyeti olur: açık şikâyet sayısı = kişi sayısı
  const reporters = c.open.length
  const canDecide = c.upTo !== null && c.canDecide
  const first = c.open[0]

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-5">
          <header className="flex items-start gap-4">
            <CaseThumb type={c.type} url={c.listing.photos[0]?.thumbUrl ?? null} className="size-16" />
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-medium text-muted-foreground">{REPORT_TARGET_LABELS[c.type]} şikâyeti</span>
                {c.upTo ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-warning-strong">
                    <span className="size-2 rounded-full bg-warning" aria-hidden />
                    Açık · {c.open.length} şikâyet
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-medium text-success-strong">
                    <span className="size-2 rounded-full bg-success" aria-hidden />
                    Karara bağlandı
                  </span>
                )}
                {reporters >= 3 && <PriorityMark />}
              </p>
              <h1 className="text-[1.75rem] leading-[1.1] font-bold tracking-[-0.04em] text-brand-deep dark:text-foreground break-words">
                {caseTitle(c)}
              </h1>
              {first && (
                <p className="text-sm text-muted-foreground">
                  İlk şikâyet{' '}
                  <time dateTime={first.createdAt} title={formatDateTime(first.createdAt)}>
                    <Ago iso={first.createdAt} />
                  </time>
                </p>
              )}
            </div>
          </header>

          {c.open.length > 0 && (
            <Card title="Şikâyetler" icon={FlagIcon} aside={`${reporters} kişi`}>
              <ReportList entries={c.open} />
            </Card>
          )}

          {c.type === 'CONVERSATION' && c.conversation ? (
            <ConversationCard c={c} />
          ) : c.type === 'REVIEW' && c.review ? (
            <ReviewCard c={c} />
          ) : null}
          <ListingCard c={c} compact={c.type !== 'LISTING'} />

          {c.history.length > 0 && (
            <Card title="Geçmiş kararlar" icon={HistoryIcon}>
              <ol className="divide-y">
                {c.history.map((h) => (
                  <li key={h.resolvedAt} className="space-y-2 px-4 py-3.5">
                    <p className="flex flex-wrap items-center gap-x-2 text-sm">
                      <span className={cn('font-semibold', h.status === 'ACTIONED' ? 'text-destructive-strong' : 'text-foreground')}>
                        {h.status === 'ACTIONED' ? 'İşlem yapıldı' : 'Kapatıldı'}
                      </span>
                      <span className="text-muted-foreground">
                        · {h.resolvedBy ?? 'Kendiliğinden'} · <time dateTime={h.resolvedAt}>{formatDateTime(h.resolvedAt)}</time>
                      </span>
                    </p>
                    {h.resolution && <p className="text-sm text-foreground/85">{h.resolution}</p>}
                    <details className="group text-sm">
                      <summary className="cursor-pointer text-xs font-medium text-primary select-none hover:underline">
                        {h.reports.length} şikâyet
                      </summary>
                      <div className="mt-2 rounded-md border">
                        <ReportList entries={h.reports} />
                      </div>
                    </details>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>

        <aside
          aria-label="Karar ve kişi"
          className="min-w-0 space-y-4 lg:sticky lg:top-19 lg:-m-1 lg:max-h-[calc(100svh-5.5rem)] lg:overflow-y-auto lg:overscroll-contain lg:p-1 [scrollbar-width:thin]"
        >
          {canDecide ? (
            <Card title="Karar" className="max-lg:hidden">
              <CaseDecision c={c} />
            </Card>
          ) : c.upTo && !c.canDecide ? (
            <Card title="Karar">
              <p className="flex gap-2 p-4 text-sm text-muted-foreground">
                <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                Bu vakayla ilginiz var; başka bir yetkili karar verir.
              </p>
            </Card>
          ) : null}
          <PersonCard c={c} canOpenUser={may('user.view')} canOpenListings={may('listing.view')} />
        </aside>
      </div>

      {canDecide && (
        <>
          <div aria-hidden className="h-16 lg:hidden" />
          <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 px-4 py-2.5 backdrop-blur lg:hidden">
            <div className="mx-auto max-w-xl">
              <Button size="lg" className="h-11 w-full" onClick={() => setSheetOpen(true)}>
                Karar ver
              </Button>
            </div>
          </div>
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="bottom" className="max-h-[90svh] overflow-y-auto bg-background p-0 lg:hidden">
              <SheetTitle className="border-b px-4 py-3.5 text-base">Karar ver</SheetTitle>
              <SheetDescription className="sr-only">Şikâyetleri kapatın ya da işlem yapın; gerekçe zorunlu.</SheetDescription>
              <CaseDecision c={c} onDecided={() => setSheetOpen(false)} />
            </SheetContent>
          </Sheet>
        </>
      )}
    </>
  )
}

function ReportList({ entries }: { entries: ReportEntry[] }) {
  return (
    <ul className="divide-y">
      {entries.map((r) => (
        <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 px-4 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ReasonChip reason={r.reason} />
            {r.reporter ? (
              <>
                <span className="truncate text-sm font-medium">{r.reporter.name}</span>
                <span className="truncate text-xs text-muted-foreground">{r.reporter.email}</span>
              </>
            ) : (
              <span className="text-sm text-muted-foreground">Şikâyet eden gizli</span>
            )}
          </div>
          <time dateTime={r.createdAt} title={formatDateTime(r.createdAt)} className="text-xs text-muted-foreground tabular-nums">
            <Ago iso={r.createdAt} />
          </time>
          {r.description && (
            <p className="col-span-2 rounded-md bg-muted/50 px-3 py-2 text-sm whitespace-pre-line text-foreground/90 [overflow-wrap:anywhere]">
              {r.description}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

function ListingCard({ c, compact }: { c: ReportCaseDetail; compact: boolean }) {
  const l = c.listing
  const [more, setMore] = useState(false)
  const long = l.description.length > 420
  return (
    <Card title={compact ? 'İlan' : 'Şikâyet edilen ilan'} icon={StoreIcon} aside={`No ${l.number} · ${LISTING_STATUS_LABELS[l.status]}`}>
      <div className="space-y-3.5 p-4">
        {!compact && l.photos.length > 0 && (
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6" aria-label="Fotoğraflar">
            {l.photos.map((p, i) => (
              <li key={p.id}>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Fotoğraf ${i + 1}, yeni sekmede`}
                  className="block aspect-square overflow-hidden rounded-sm bg-muted ring-1 ring-border hover:ring-primary"
                >
                  <img src={p.thumbUrl} alt="" loading="lazy" className="size-full object-cover" />
                </a>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 font-semibold break-words">
            {l.status === 'PUBLISHED' ? (
              <SiteLink to={listingHref(l.number)} title="İlanı sitede aç">
                {l.title}
              </SiteLink>
            ) : (
              l.title
            )}
          </p>
          <p className="font-semibold tabular-nums">{formatPrice(l.price, 'TRY')}</p>
        </div>
        <p className="text-xs text-muted-foreground">{[l.categoryPath, l.city, `Satıcı: ${l.seller.name}`].filter(Boolean).join(' · ')}</p>
        {!compact && l.description && (
          <div>
            <p
              className={cn(
                'text-sm leading-relaxed whitespace-pre-line text-foreground/90 [overflow-wrap:anywhere]',
                long && !more && 'line-clamp-6',
              )}
            >
              {l.description}
            </p>
            {long && (
              <button type="button" onClick={() => setMore((v) => !v)} className="mt-1 text-sm font-semibold text-primary hover:underline">
                {more ? 'Daha az göster' : 'Devamını oku'}
              </button>
            )}
          </div>
        )}
        <Link to={`/yonetim/ilanlar/${l.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
          İlan incelemesinde aç <ExternalLinkIcon className="size-3.5" aria-hidden />
        </Link>
      </div>
    </Card>
  )
}

function ReviewCard({ c }: { c: ReportCaseDetail }) {
  const r = c.review!
  return (
    <Card title="Şikâyet edilen değerlendirme" aside={r.status === 'REMOVED' ? 'Kaldırıldı' : undefined}>
      <div className="space-y-3 p-4">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <Stars value={r.rating} size="size-4" />
          <span className="font-semibold">{c.person.name}</span>
          <span className="text-muted-foreground">
            <time dateTime={r.createdAt}>{formatDate(r.createdAt)}</time>
            {r.editedAt && ' · düzenlendi'}
          </span>
        </p>
        {r.comment ? (
          <p className="text-[0.9375rem] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{r.comment}</p>
        ) : (
          <p className="text-sm text-muted-foreground">Yorum yok.</p>
        )}
        {r.photos.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Değerlendirme fotoğrafları">
            {r.photos.map((p, i) => (
              <li key={p.id}>
                <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Fotoğraf ${i + 1}, yeni sekmede`}>
                  <img src={p.thumbUrl} alt="" loading="lazy" className="size-20 rounded-md object-cover ring-1 ring-border" />
                </a>
              </li>
            ))}
          </ul>
        )}
        {r.reply && (
          <div className="rounded-r-md border-l-[3px] border-primary bg-muted/60 px-3.5 py-2.5 text-sm">
            <b className="font-semibold">Satıcının yanıtı: </b>
            {r.reply}
          </div>
        )}
      </div>
    </Card>
  )
}

/** Şikâyet anına kadarki yazışma: şikâyet edilen kişinin mesajları solda ve vurgulu */
function ConversationCard({ c }: { c: ReportCaseDetail }) {
  const conv = c.conversation!
  const reportedSide: 'buyer' | 'seller' = conv.buyer.id === c.person.id ? 'buyer' : 'seller'
  const nameOf = (side: 'buyer' | 'seller') => (side === 'buyer' ? conv.buyer.name : conv.seller.name)
  return (
    <Card title="Yazışma" icon={MessagesSquareIcon} aside="Şikâyet anına kadar">
      <div className="space-y-2.5 bg-muted/25 p-4">
        {conv.truncated && <p className="text-center text-xs text-muted-foreground">Daha eski mesajlar gösterilmiyor</p>}
        {conv.messages.map((m, i) => {
          const reported = m.from === reportedSide
          const showName = i === 0 || conv.messages[i - 1]!.from !== m.from
          return (
            <div key={m.id} className={cn('flex flex-col', reported ? 'items-start' : 'items-end')}>
              {showName && (
                <span className="mb-1 px-1 text-xs font-medium text-muted-foreground">
                  {nameOf(m.from)} {reported && <span className="text-destructive-strong">· şikâyet edilen</span>}
                </span>
              )}
              <p
                className={cn(
                  'max-w-[85%] rounded-xl px-3.5 py-2 text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]',
                  reported ? 'rounded-tl-sm bg-card ring-1 ring-destructive/25' : 'rounded-tr-sm bg-primary/[0.08] ring-1 ring-border',
                )}
              >
                {m.body}
                <time
                  dateTime={m.createdAt}
                  title={formatDateTime(m.createdAt)}
                  className="ml-2 text-[0.6875rem] text-muted-foreground tabular-nums"
                >
                  {formatTime(m.createdAt)}
                </time>
              </p>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function PersonCard({ c, canOpenUser, canOpenListings }: { c: ReportCaseDetail; canOpenUser: boolean; canOpenListings: boolean }) {
  const p = c.person
  const initials = p.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]?.toLocaleUpperCase('tr'))
    .slice(0, 2)
    .join('')
  return (
    <Card title="Şikâyet edilen">
      <div className="space-y-3 p-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-xs font-semibold">
            {initials}
          </span>
          <div className="min-w-0 text-sm">
            <p className="truncate font-semibold">{p.name}</p>
            <p className="truncate text-muted-foreground">{p.email}</p>
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <UserIcon className="size-3.5" aria-hidden />
          <span className={cn(p.status === 'SUSPENDED' && 'font-semibold text-destructive-strong')}>{USER_STATUS_LABELS[p.status]}</span>
          <span>· {formatDate(p.memberSince)} tarihinden beri üye</span>
        </p>
        <dl className="grid grid-cols-2 divide-x rounded-md border text-center">
          <div className="px-1 py-1.5">
            <dt className="text-[0.6875rem] text-muted-foreground">Şikâyet</dt>
            <dd className="text-sm font-semibold tabular-nums">{p.past.cases}</dd>
          </div>
          <div className="px-1 py-1.5">
            <dt className="text-[0.6875rem] text-muted-foreground">İşlem yapılan</dt>
            <dd className={cn('text-sm font-semibold tabular-nums', p.past.actioned > 0 && 'text-destructive-strong')}>
              {p.past.actioned}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {canOpenListings && (
            <PersonLink to={`/yonetim/ilanlar?durum=tumu&sahip=${p.id}`} icon={ListIcon}>
              İlanları
            </PersonLink>
          )}
          {canOpenUser && (
            <PersonLink to={`/yonetim/kullanicilar/${p.id}`} icon={UserIcon}>
              Kullanıcı kaydı
            </PersonLink>
          )}
        </div>
      </div>
    </Card>
  )
}

function PersonLink({ to, icon: Icon, children }: { to: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
      <Icon className="size-3.5" aria-hidden /> {children}
    </Link>
  )
}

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
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]" aria-busy="true" aria-label="Yükleniyor">
      <div className="space-y-5">
        <div className="h-20 animate-pulse admin-box" />
        <div className="h-48 animate-pulse admin-box" />
        <div className="h-64 animate-pulse admin-box" />
      </div>
      <div className="h-80 animate-pulse admin-box" />
    </div>
  )
}
