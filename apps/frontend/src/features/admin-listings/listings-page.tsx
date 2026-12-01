import { useRef } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { ChevronRightIcon, ClipboardListIcon, FilterXIcon, ImageIcon, LayersIcon, SearchXIcon, XIcon } from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  LISTING_STATUS_LABELS,
  formatPrice,
  type AdminListingListItem,
  type ListingStatus,
  type ModerationStatus,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useMe } from '@/features/auth/use-me'
import { useCategoryOptions } from '@/features/catalog/queries'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { ListSearch, RowKeysHint, StatusTabs, StatusText } from '@/features/admin/list-parts'
import { useRowKeys } from '@/features/admin/use-row-keys'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { WaitBadge } from './parts'
import { useAdminListings, useListingSummary } from './queries'
import { waitInfo } from './wait'

/** URL'deki sekme adı ↔ ilan durumu. "tumu" → taslak ve silinmiş dışındaki hepsi. */
const TABS: { slug: string; status: ModerationStatus | undefined; label: string }[] = [
  { slug: 'bekleyen', status: 'PENDING_REVIEW', label: 'Onay bekleyen' },
  { slug: 'yayinda', status: 'PUBLISHED', label: 'Yayında' },
  { slug: 'reddedilen', status: 'REJECTED', label: 'Reddedilen' },
  { slug: 'kaldirilan', status: 'REMOVED', label: 'Kaldırılan' },
  { slug: 'pasif', status: 'INACTIVE', label: 'Pasif' },
  { slug: 'tamamlanan', status: 'COMPLETED', label: 'Tamamlanan' },
  { slug: 'tumu', status: undefined, label: 'Tümü' },
]
const DEFAULT_TAB = TABS[0]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Detaydan "İlanlar"a dönülünce aynı sekme/arama/sayfa açılsın diye listenin adresi taşınır. */
export interface ListingListState {
  listSearch: string
}

/** Yönetim › İlanlar: onay kuyruğu ve bütün ilanlarda durum/kategori filtresi (moderatör, yönetici). */
export function AdminListingsPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? DEFAULT_TAB
  const q = params.get('ara')?.trim() ?? ''
  const rawCategory = params.get('kategori') ?? ''
  // Bozuk kimlik sunucuya gönderilmez (400 yerine filtresiz liste)
  const categoryId = UUID.test(rawCategory) ? rawCategory : undefined
  // Kullanıcı detayındaki "İlanları": yalnız o hesabın ilanları (?sahip=<hesap kimliği>)
  const rawOwner = params.get('sahip') ?? ''
  const ownerId = UUID.test(rawOwner) ? rawOwner : undefined
  const page = toPage(params.get('sayfa'))

  const listings = useAdminListings({ q, status: tab.status, categoryId, ownerId, page })
  const counts = listings.data?.counts
  const ownerName = ownerId ? listings.data?.items.find((l) => l.owner.id === ownerId)?.owner.name : undefined
  const filtered = !!q || !!categoryId || !!ownerId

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

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'İlanlar' }]} />
        <PageHeader
          title="İlanlar"
          description="Onay bekleyenler en eski gönderilen en üstte. Hedef: her ilan 1 iş günü içinde karara bağlanır."
        >
          <QueueSummary />
        </PageHeader>
      </div>

      <section aria-label="İlan listesi">
        <StatusTabs
          label="İlan durumu"
          tabs={TABS.map((t) => ({
            key: t.slug,
            label: t.label,
            href: hrefWith({ durum: t === DEFAULT_TAB ? null : t.slug }),
            active: t === tab,
            count: counts ? (t.status ? counts[t.status] : Object.values(counts).reduce((a, b) => a + b, 0)) : undefined,
            attention: t.status === 'PENDING_REVIEW',
          }))}
        />

        {/* Arama + kategori filtresi */}
        <div className="flex flex-col gap-2.5 py-3.5 md:flex-row">
          <ListSearch
            key={q}
            initial={q}
            onSearch={(value) => setParams(hrefWith({ ara: value || null }))}
            label="Başlık, ilan numarası veya ilan sahibi ile ara"
            placeholder="Başlık, ilan no veya ilan sahibi"
          />
          <CategoryFilter value={categoryId ?? ''} onChange={(id) => setParams(hrefWith({ kategori: id || null }))} />
          {ownerId && (
            <Link
              to={hrefWith({ sahip: null })}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-accent pr-2 pl-3 text-sm font-medium text-accent-foreground hover:bg-accent/80"
            >
              Yalnız: {ownerName ?? 'seçili hesap'}
              <XIcon className="size-3.5" aria-hidden />
              <span className="sr-only">Hesap süzgecini kaldır</span>
            </Link>
          )}
          {filtered && (
            <Button asChild variant="ghost" className="h-9 shrink-0 px-3 text-muted-foreground">
              <Link to={hrefWith({ ara: null, kategori: null, sahip: null })}>
                <FilterXIcon aria-hidden /> Temizle
              </Link>
            </Button>
          )}
        </div>

        {listings.isPending ? (
          <ListSkeleton />
        ) : listings.isError ? (
          <div className="rounded-md border">
            <LoadError message={listings.error.message} onRetry={() => void listings.refetch()} />
          </div>
        ) : listings.data.items.length === 0 ? (
          <div className="rounded-md border">
            {page > 1 ? (
              <EmptyState icon={ClipboardListIcon} title="Bu sayfada kayıt yok">
                <Button asChild variant="outline" size="sm">
                  <Link to={hrefForPage(1)}>İlk sayfaya dön</Link>
                </Button>
              </EmptyState>
            ) : filtered ? (
              <EmptyState
                icon={SearchXIcon}
                title="Sonuç bulunamadı"
                description="Aramanıza veya kategori filtrenize uyan ilan yok. Başlıktan bir kelime, ilan numarası veya ilan sahibinin adını deneyin."
              >
                <Button asChild variant="outline" size="sm">
                  <Link to={hrefWith({ ara: null, kategori: null, sahip: null })}>Filtreleri temizle</Link>
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                icon={ClipboardListIcon}
                title={tab.status === 'PENDING_REVIEW' ? 'Onay bekleyen ilan yok' : `"${tab.label}" durumunda ilan yok`}
                description={
                  tab.status === 'PENDING_REVIEW' ? 'Üyeler ilan gönderdiğinde burada, ilk gelen en üstte listelenir.' : undefined
                }
              />
            )}
          </div>
        ) : (
          <div className={cn('transition-opacity', listings.isPlaceholderData && 'opacity-60')}>
            <ListingList items={listings.data.items} listSearch={location.search} pendingTab={tab.status === 'PENDING_REVIEW'} />
            <Pager page={page} pageSize={listings.data.pageSize} total={listings.data.total} hrefFor={hrefForPage} className="pt-3" />
          </div>
        )}
      </section>
    </div>
  )
}

/** Başlığın sağında kuyruk özeti: kaç ilan bekliyor, en eskisi ne zamandır bekliyor (düz yazı; renk yalnız gecikmede). */
function QueueSummary() {
  const summary = useListingSummary().data
  if (!summary) return null
  if (summary.pending === 0) return <p className="text-sm text-muted-foreground">Onay bekleyen ilan yok</p>
  const oldest = summary.oldestPendingAt ? waitInfo(summary.oldestPendingAt) : null
  return (
    <p className="text-sm">
      <span className="font-semibold tabular-nums">{summary.pending}</span> ilan bekliyor
      {oldest && (
        <span
          className={cn(
            'text-muted-foreground',
            oldest.level === 'overdue' && 'font-medium text-destructive-strong',
            oldest.level === 'late' && 'font-medium text-warning-strong',
          )}
        >
          {' '}
          · en eskisi <span className="tabular-nums">{oldest.label}</span>
        </span>
      )}
    </p>
  )
}

/** Kategori seçimi: ana kategori (altındakiler dahil) veya tek alt kategori. Değişince hemen uygulanır. */
function CategoryFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const options = useCategoryOptions().data ?? []
  return (
    <div className="relative md:w-60">
      <LayersIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <select
        aria-label="Kategoriye göre filtrele"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'h-9 w-full appearance-none rounded-md border border-input bg-card pr-9 pl-9 text-sm shadow-xs outline-none',
          'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
          !value && 'text-muted-foreground',
        )}
      >
        <option value="">Tüm kategoriler</option>
        {options.map((root) => (
          <optgroup key={root.id} label={root.name}>
            <option value={root.id}>{root.name} (tümü)</option>
            {root.children.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <ChevronRightIcon
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 rotate-90 text-muted-foreground"
        aria-hidden
      />
    </div>
  )
}

/**
 * Geniş liste sütunları (kurumsal tablo, karar #75): İlan | Ürün | Fiyat | Satıcı | Durum / bekleme (altında tarih).
 * Ekrana değil listenin kendi genişliğine bakılır (`@5xl`, 64rem): yan menü açıkken dar kalırsa satırlar kart düzenine döner.
 */
const COLUMNS = '@5xl:grid @5xl:grid-cols-[minmax(0,1fr)_minmax(8rem,12rem)_6.5rem_10.5rem_9.5rem] @5xl:items-center @5xl:gap-4'

/** Durum: renkli nokta + düz yazı (rozet yok; renk yalnız anlam taşıyınca) */
const STATUS_DOT: Partial<Record<ListingStatus, string>> = {
  PUBLISHED: 'bg-success',
  PENDING_REVIEW: 'bg-warning',
  REJECTED: 'bg-destructive',
  REMOVED: 'bg-destructive',
}
function ListingStatusText({ status }: { status: ListingStatus }) {
  return <StatusText dot={STATUS_DOT[status] ?? 'bg-muted-foreground/60'} label={LISTING_STATUS_LABELS[status]} />
}

/** Satıcının altındaki tek satır: askıdaki hesap, kaldırılmış / reddedilmiş ilan geçmişi ya da e-posta */
function OwnerNote({ owner }: { owner: AdminListingListItem['owner'] }) {
  if (owner.status === 'SUSPENDED') return <span className="font-medium text-destructive-strong">Hesabı askıda</span>
  if (owner.past.removed > 0) return <span className="font-medium text-destructive-strong">{owner.past.removed} ilanı kaldırılmış</span>
  if (owner.past.rejected > 0) return <span className="font-medium text-warning-strong">{owner.past.rejected} ilanı reddedilmiş</span>
  return <span className="truncate">{owner.email}</span>
}

const productLine = (l: AdminListingListItem) =>
  [l.condition && ITEM_CONDITION_LABELS[l.condition], l.brand, l.city].filter(Boolean).join(' · ')

function ListingList({ items, listSearch, pendingTab }: { items: AdminListingListItem[]; listSearch: string; pendingTab: boolean }) {
  const state: ListingListState = { listSearch }
  const meId = useMe().data?.id
  const list = useRef<HTMLUListElement>(null)
  useRowKeys(list)
  return (
    <div className="@container">
      <div className="overflow-hidden rounded-md border">
        <div
          aria-hidden
          className="hidden items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground @5xl:flex"
        >
          <div className={cn('flex-1', COLUMNS)}>
            <span>İlan</span>
            <span>Ürün</span>
            <span className="text-right">Fiyat</span>
            <span className="pl-7">Satıcı</span>
            <span>{pendingTab ? 'Bekliyor' : 'Durum'}</span>
          </div>
          <span className="size-4" />
        </div>
        <ul ref={list} className="divide-y">
          {items.map((l) => {
            const own = l.owner.id === meId
            const product = productLine(l)
            return (
              <li key={l.id}>
                <Link
                  to={`/yonetim/ilanlar/${l.id}`}
                  state={state}
                  data-row
                  className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/70 focus-visible:shadow-[inset_2px_0_0_var(--primary)] focus-visible:outline-none"
                >
                  <div className={cn('min-w-0 flex-1', COLUMNS)}>
                    {/* İlan: kapak + başlık + no · kategori · fotoğraf sayısı */}
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted ring-1 ring-border">
                        {l.coverThumbUrl ? (
                          <img src={l.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />
                        ) : (
                          <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="flex min-w-0 flex-wrap items-center gap-x-2">
                          <span className="line-clamp-2 min-w-0 font-medium break-words">{l.title || 'Başlıksız ilan'}</span>
                          {own && <span className="shrink-0 text-xs font-medium text-info-strong">Sizin ilanınız</span>}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          <span className="tabular-nums">No {l.number}</span>
                          {l.categoryPath && <> · {l.categoryPath}</>}
                          {l.photoCount > 0 && ` · ${l.photoCount} fotoğraf`}
                        </p>
                        {/* Dar listede (kart düzeni) ürün, fiyat ve satıcı başlığın altında */}
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground @5xl:hidden">
                          <span className="font-semibold text-foreground tabular-nums">{formatPrice(l.price, l.currency)}</span>
                          {product && <span>{product}</span>}
                        </p>
                        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground @5xl:hidden">
                          <span className="text-foreground/80">{l.owner.name}</span>
                          {(l.owner.status === 'SUSPENDED' || l.owner.past.removed > 0 || l.owner.past.rejected > 0) && (
                            <OwnerNote owner={l.owner} />
                          )}
                        </p>
                      </div>
                    </div>

                    <p className="hidden truncate text-sm text-foreground/85 @5xl:block">{product || '—'}</p>
                    <p className="hidden text-right text-sm font-semibold tabular-nums @5xl:block">{formatPrice(l.price, l.currency)}</p>
                    <div className="hidden min-w-0 pl-7 text-sm @5xl:block">
                      <p className="truncate">{l.owner.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        <OwnerNote owner={l.owner} />
                      </p>
                    </div>

                    {/* Bekleyende süre (renk yalnız 1 / 2 günü geçince), diğerlerinde durum; altında tarih */}
                    <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 pl-15 @5xl:mt-0 @5xl:block @5xl:pl-0">
                      {l.status === 'PENDING_REVIEW' ? <WaitBadge since={l.updatedAt} /> : <ListingStatusText status={l.status} />}
                      <time
                        dateTime={l.updatedAt}
                        title={formatDateTime(l.updatedAt)}
                        className="block text-xs text-muted-foreground tabular-nums"
                      >
                        {l.status === 'PENDING_REVIEW' ? formatDateTime(l.updatedAt) : formatRelative(l.updatedAt)}
                      </time>
                    </div>
                  </div>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/70 group-hover:text-foreground" aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
      <RowKeysHint opens="ilanı açar" />
    </div>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y rounded-md border" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-2.5">
          <span className="size-12 animate-pulse rounded-sm bg-muted" />
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-56 animate-pulse rounded bg-muted" />
            <span className="block h-3 w-36 animate-pulse rounded bg-muted/70" />
            <span className="block h-3.5 w-20 animate-pulse rounded bg-muted" />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** "?sayfa=abc" veya "-3" gibi bozuk değerler 1. sayfa sayılır. */
function toPage(value: string | null): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 1 ? n : 1
}
