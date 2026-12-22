import { useRef } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { ChevronRightIcon, FilterXIcon, FlagIcon, SearchXIcon, ShapesIcon } from 'lucide-react'
import { REPORT_STATUS_LABELS, REPORT_TARGET_LABELS, type ReportCaseItem, type ReportStatus, type ReportTarget } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { readDayRange } from '@/features/admin/days'
import { DayFilterRow, ListSearch, StatusTabs } from '@/features/admin/list-parts'
import { useRowKeys } from '@/features/admin/use-row-keys'
import { formatDateTime } from '@/features/admin-users/format'
import { CaseThumb, PriorityMark, ReasonChip } from './parts'
import { caseHref, useReportCases } from './queries'
import { Ago } from '@/features/admin/ui'

type TabStatus = ReportStatus | 'ALL'
const TABS: { slug: string; status: TabStatus }[] = [
  { slug: 'acik', status: 'OPEN' },
  { slug: 'kapatilan', status: 'CLOSED' },
  { slug: 'islem-yapilan', status: 'ACTIONED' },
  { slug: 'tumu', status: 'ALL' },
]
const tabLabel = (status: TabStatus) => (status === 'ALL' ? 'Tümü' : REPORT_STATUS_LABELS[status])
const EMPTY_TITLE: Record<TabStatus, string> = {
  OPEN: 'Açık şikâyet yok',
  CLOSED: `${REPORT_STATUS_LABELS.CLOSED} şikâyet yok`,
  ACTIONED: `${REPORT_STATUS_LABELS.ACTIONED} şikâyet yok`,
  ALL: 'Şikâyet yok',
}
const TIME_LABEL: Record<TabStatus, string> = { OPEN: 'İlk şikâyet', CLOSED: 'Karar', ACTIONED: 'Karar', ALL: 'Durum' }
const TYPES: { slug: string; type: ReportTarget }[] = [
  { slug: 'ilan', type: 'LISTING' },
  { slug: 'degerlendirme', type: 'REVIEW' },
  { slug: 'mesaj', type: 'CONVERSATION' },
]

/** Detaydan "Şikâyetler"e dönülünce aynı sekme / arama / sayfa açılsın diye listenin adresi taşınır */
export interface CaseListState {
  listSearch: string
}

/**
 * Karar #89 · Yönetim › Şikâyetler: şikâyetler hedef hedef ("vaka"). Açık sekmede çok kişinin şikâyet ettiği vaka önce gelir,
 * sonra en eski. Kapanan sekmelerde her satır bir karardır (en yeni önce).
 */
export function AdminReportsPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? TABS[0]
  const type = TYPES.find((t) => t.slug === params.get('tur'))?.type
  const q = params.get('ara')?.trim() ?? ''
  const days = readDayRange(params)
  const page = toPage(params.get('sayfa'))
  const cases = useReportCases({ status: tab.status, type, q, from: days.from, to: days.to, page })
  const counts = cases.data?.counts
  const filtered = !!q || !!type || !!days.label

  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('sayfa' in changes)) next.delete('sayfa')
    return `?${next}`
  }
  const hrefForPage = (p: number) => hrefWith({ sayfa: p > 1 ? String(p) : null })
  const priority = tab.status === 'OPEN' ? (cases.data?.items.filter((i) => i.priority).length ?? 0) : 0

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Şikâyetler' }]} />
        <PageHeader title="Şikâyetler">
          {counts && (
            <p className="text-sm">
              {counts.OPEN === 0 ? (
                <span className="text-muted-foreground">Açık şikâyet yok</span>
              ) : (
                <>
                  <span className="font-semibold tabular-nums">{counts.OPEN}</span> açık vaka
                  {priority > 0 && <span className="font-medium text-destructive-strong"> · {priority} öncelikli</span>}
                </>
              )}
            </p>
          )}
        </PageHeader>
      </div>

      <section aria-label="Şikâyet listesi" className="overflow-hidden admin-box">
        <div className="px-3 pt-3">
          <StatusTabs
            label="Şikâyet durumu"
            tabs={TABS.map((t) => ({
              key: t.slug,
              label: tabLabel(t.status),
              href: hrefWith({ durum: t === TABS[0] ? null : t.slug }),
              active: t === tab,
              count: counts && (t.status === 'ALL' ? counts.OPEN + counts.CLOSED + counts.ACTIONED : counts[t.status]),
              attention: t.status === 'OPEN',
            }))}
          />
        </div>

        <div className="flex flex-col gap-2 border-b px-3 py-3 md:flex-row">
          <ListSearch
            key={q}
            initial={q}
            onSearch={(value) => setParams(hrefWith({ ara: value || null }))}
            label="İlan başlığı, ilan numarası veya şikâyet edilen kişi ile ara"
            placeholder="İlan, ilan no veya kişi"
          />
          <TypeFilter
            value={TYPES.find((t) => t.type === type)?.slug ?? ''}
            onChange={(slug) => setParams(hrefWith({ tur: slug || null }))}
          />
          {filtered && (
            <Button asChild variant="ghost" className="h-9 shrink-0 px-3 text-muted-foreground">
              <Link to={hrefWith({ ara: null, tur: null, bas: null, bit: null })}>
                <FilterXIcon aria-hidden /> Temizle
              </Link>
            </Button>
          )}
        </div>

        <DayFilterRow label="Şikâyet" days={days.label} clearHref={hrefWith({ bas: null, bit: null })} />

        {cases.isPending ? (
          <ListSkeleton />
        ) : cases.isError ? (
          <LoadError message={cases.error.message} onRetry={() => void cases.refetch()} />
        ) : cases.data.items.length === 0 ? (
          <div>
            {page > 1 ? (
              <EmptyState icon={FlagIcon} title="Bu sayfada kayıt yok">
                <Button asChild variant="outline" size="sm">
                  <Link to={hrefForPage(1)}>İlk sayfaya dön</Link>
                </Button>
              </EmptyState>
            ) : filtered ? (
              <EmptyState icon={SearchXIcon} title="Sonuç bulunamadı">
                <Button asChild variant="outline" size="sm">
                  <Link to={hrefWith({ ara: null, tur: null, bas: null, bit: null })}>Filtreleri temizle</Link>
                </Button>
              </EmptyState>
            ) : (
              <EmptyState icon={FlagIcon} title={EMPTY_TITLE[tab.status]} />
            )}
          </div>
        ) : (
          <div className={cn('transition-opacity', cases.isPlaceholderData && 'opacity-60')}>
            <CaseList items={cases.data.items} tab={tab.status} listSearch={location.search} />
            <Pager
              page={page}
              pageSize={cases.data.pageSize}
              total={cases.data.total}
              hrefFor={hrefForPage}
              className="border-t px-4 py-2.5"
            />
          </div>
        )}
      </section>
    </div>
  )
}

function TypeFilter({ value, onChange }: { value: string; onChange: (slug: string) => void }) {
  return (
    <div className="relative md:w-52">
      <ShapesIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <select
        aria-label="Türe göre filtrele"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'h-9 w-full appearance-none rounded-md border border-input bg-card pr-9 pl-9 text-sm shadow-xs outline-none',
          'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
          !value && 'text-muted-foreground',
        )}
      >
        <option value="">Bütün türler</option>
        {TYPES.map((t) => (
          <option key={t.slug} value={t.slug}>
            {REPORT_TARGET_LABELS[t.type]}
          </option>
        ))}
      </select>
      <ChevronRightIcon
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 rotate-90 text-muted-foreground"
        aria-hidden
      />
    </div>
  )
}

/** Sütunlar: Konu | Neden | Şikâyet eden | Şikâyet edilen | Zaman / karar. Listenin kendi genişliğine bakılır (`@5xl`). */
const COLUMNS = '@5xl:grid @5xl:grid-cols-[minmax(0,1fr)_minmax(9rem,13rem)_7rem_10.5rem_9.5rem] @5xl:items-center @5xl:gap-4'

function subjectLine(c: ReportCaseItem): string {
  if (c.type === 'REVIEW') return `Değerlendirme · No ${c.subject.listingNumber}`
  if (c.type === 'CONVERSATION') return `Mesaj · ${c.subject.title}`
  return `İlan · No ${c.subject.listingNumber}`
}

function CaseList({ items, tab, listSearch }: { items: ReportCaseItem[]; tab: TabStatus; listSearch: string }) {
  const state: CaseListState = { listSearch }
  const list = useRef<HTMLUListElement>(null)
  useRowKeys(list)
  return (
    <div className="@container">
      <div>
        <div
          aria-hidden
          className="hidden items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground @5xl:flex"
        >
          <div className={cn('flex-1', COLUMNS)}>
            <span>Konu</span>
            <span>Neden</span>
            <span>Şikâyet eden</span>
            <span>Şikâyet edilen</span>
            <span>{TIME_LABEL[tab]}</span>
          </div>
          <span className="size-4" />
        </div>
        <ul ref={list} className="divide-y">
          {items.map((c) => {
            const open = c.status === 'OPEN'
            const title = c.type === 'CONVERSATION' ? c.subject.person.name : c.subject.title
            return (
              <li key={`${c.type}:${c.targetId}:${c.subject.person.id}:${c.resolvedAt ?? ''}`}>
                <Link
                  to={caseHref(c.type, c.targetId, c.subject.person.id)}
                  state={state}
                  data-row
                  className={cn(
                    'admin-row group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50',
                    'focus-visible:bg-muted/70 focus-visible:shadow-[inset_2px_0_0_var(--primary)] focus-visible:outline-none',
                    c.priority && 'shadow-[inset_3px_0_0_var(--destructive)]',
                  )}
                >
                  <div className={cn('min-w-0 flex-1', COLUMNS)}>
                    <div className="flex min-w-0 items-center gap-3.5">
                      <CaseThumb type={c.type} url={c.subject.thumbUrl} />
                      <div className="min-w-0">
                        <p className="flex min-w-0 flex-wrap items-center gap-x-2">
                          <span className="line-clamp-1 min-w-0 font-medium break-words">{title}</span>
                          {c.priority && <PriorityMark />}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{subjectLine(c)}</p>
                        {c.subject.excerpt && <p className="truncate text-xs text-foreground/70 italic">“{c.subject.excerpt}”</p>}
                        {/* Dar listede neden ve kişiler başlığın altında */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 @5xl:hidden">
                          {c.reasons.slice(0, 2).map((r) => (
                            <ReasonChip key={r.reason} reason={r.reason} count={r.count} />
                          ))}
                          <span className="text-xs text-muted-foreground">
                            {c.reporters} kişi · {c.subject.person.name}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="hidden flex-wrap gap-1.5 @5xl:flex">
                      {c.reasons.slice(0, 2).map((r) => (
                        <ReasonChip key={r.reason} reason={r.reason} count={r.count} />
                      ))}
                      {c.reasons.length > 2 && <span className="self-center text-xs text-muted-foreground">+{c.reasons.length - 2}</span>}
                    </div>
                    <p className="hidden text-sm @5xl:block">
                      <span className="font-semibold tabular-nums">{c.reporters}</span> kişi
                      {c.reports > c.reporters && <span className="block text-xs text-muted-foreground">{c.reports} şikâyet</span>}
                    </p>
                    <div className="hidden min-w-0 text-sm @5xl:block">
                      <p className="truncate">{c.subject.person.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {c.subject.person.status === 'SUSPENDED' ? (
                          <span className="font-medium text-destructive-strong">Hesabı askıda</span>
                        ) : (
                          c.subject.person.email
                        )}
                      </p>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 pl-[3.875rem] @5xl:mt-0 @5xl:block @5xl:pl-0">
                      {open ? (
                        <>
                          {tab === 'ALL' && <span className="text-sm font-medium text-warning-strong">{REPORT_STATUS_LABELS.OPEN}</span>}
                          <time
                            dateTime={c.firstAt}
                            title={formatDateTime(c.firstAt)}
                            className={tab === 'ALL' ? 'block truncate text-xs text-muted-foreground' : 'text-sm tabular-nums'}
                          >
                            <Ago iso={c.firstAt} />
                          </time>
                          {tab !== 'ALL' && c.reports > 1 && (
                            <span className="block text-xs text-muted-foreground">
                              son{' '}
                              <time dateTime={c.lastAt}>
                                <Ago iso={c.lastAt} />
                              </time>
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span
                            className={cn(
                              'text-sm font-medium',
                              c.status === 'ACTIONED' ? 'text-destructive-strong' : 'text-foreground/85',
                            )}
                          >
                            {c.status === 'ACTIONED' ? 'İşlem yapıldı' : 'Kapatıldı'}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {c.resolvedBy ?? 'Kendiliğinden'} ·{' '}
                            <time dateTime={c.resolvedAt!}>
                              <Ago iso={c.resolvedAt!} />
                            </time>
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/70 group-hover:text-foreground" aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 5 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <span className="size-12 animate-pulse rounded-sm bg-muted" />
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-56 animate-pulse rounded bg-muted" />
            <span className="block h-3 w-36 animate-pulse rounded bg-muted/70" />
          </span>
        </li>
      ))}
    </ul>
  )
}

function toPage(value: string | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 ? n : 1
}
