import { useState, type FormEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import {
  ChevronRightIcon,
  ClipboardListIcon,
  FilterXIcon,
  ImageIcon,
  LayersIcon,
  SearchIcon,
  SearchXIcon,
  XIcon,
} from 'lucide-react'
import { formatPrice, type AdminListingListItem, type ModerationStatus } from '@sepotto/shared'
import { ListingStatusBadge } from '@/components/listing-status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'
import { useMe } from '@/features/auth/use-me'
import { useCategoryOptions } from '@/features/catalog/queries'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { splitName } from './decision-meta'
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
  const page = toPage(params.get('sayfa'))

  const listings = useAdminListings({ q, status: tab.status, categoryId, page })
  const counts = listings.data?.counts
  const filtered = !!q || !!categoryId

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
          description="Onay bekleyen ilanları sırayla inceleyin; yayındaki ilanları gerekirse gerekçeyle kaldırın."
        >
          <QueueSummary />
        </PageHeader>
      </div>

      <section aria-label="İlan listesi" className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {/* Telefonda sekmeler yana kayar (sağdaki solma devamı olduğunu gösterir); tablet ve üstünde sığmayan alta iner */}
        <nav
          aria-label="İlan durumu"
          className="overflow-x-auto border-b [scrollbar-width:none] max-md:[mask-image:linear-gradient(to_right,black_80%,transparent)]"
        >
          <ul className="flex w-max min-w-full gap-x-1 px-2 sm:px-4 md:w-auto md:flex-wrap">
            {TABS.map((t) => {
              const count = counts
                ? t.status
                  ? counts[t.status]
                  : Object.values(counts).reduce((a, b) => a + b, 0)
                : undefined
              const active = t === tab
              return (
                <li key={t.slug}>
                  <Link
                    to={hrefWith({ durum: t === DEFAULT_TAB ? null : t.slug })}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex h-12 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap transition-colors',
                      'focus-visible:bg-muted focus-visible:outline-none',
                      'after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full',
                      active
                        ? 'text-primary after:bg-primary'
                        : 'text-muted-foreground after:bg-transparent hover:text-foreground',
                    )}
                  >
                    {t.label}
                    {count !== undefined && (
                      <span
                        className={cn(
                          'min-w-6 rounded-full px-1.5 py-px text-center text-xs tabular-nums',
                          active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                          t.status === 'PENDING_REVIEW' && !active && count > 0 && 'bg-amber-100 text-amber-800',
                        )}
                      >
                        {count}
                      </span>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        {/* Arama + kategori filtresi */}
        <div className="flex flex-col gap-2.5 border-b bg-muted/30 p-3 sm:p-4 md:flex-row">
          <SearchBox key={q} initial={q} onSearch={(value) => setParams(hrefWith({ ara: value || null }))} />
          <CategoryFilter value={categoryId ?? ''} onChange={(id) => setParams(hrefWith({ kategori: id || null }))} />
          {filtered && (
            <Button asChild variant="ghost" size="lg" className="h-10 shrink-0 px-3 text-muted-foreground">
              <Link to={hrefWith({ ara: null, kategori: null })}>
                <FilterXIcon aria-hidden /> Temizle
              </Link>
            </Button>
          )}
        </div>

        {listings.isPending ? (
          <ListSkeleton />
        ) : listings.isError ? (
          <LoadError message={listings.error.message} onRetry={() => void listings.refetch()} />
        ) : listings.data.items.length === 0 ? (
          page > 1 ? (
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
                <Link to={hrefWith({ ara: null, kategori: null })}>Filtreleri temizle</Link>
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icon={ClipboardListIcon}
              title={tab.status === 'PENDING_REVIEW' ? 'Kuyruk boş, tebrikler!' : `"${tab.label}" durumunda ilan yok`}
              description={
                tab.status === 'PENDING_REVIEW'
                  ? 'Onay bekleyen ilan yok. Üyeler ilan gönderdiğinde burada, ilk gelen en üstte listelenir.'
                  : undefined
              }
            />
          )
        ) : (
          <div className={cn('transition-opacity', listings.isPlaceholderData && 'opacity-60')}>
            <ListingList items={listings.data.items} listSearch={location.search} pendingTab={tab.status === 'PENDING_REVIEW'} />
            <Pager
              page={page}
              pageSize={listings.data.pageSize}
              total={listings.data.total}
              hrefFor={hrefForPage}
              className="border-t px-4 py-3"
            />
          </div>
        )}
      </section>
    </div>
  )
}

/** Başlığın sağında kuyruk özeti: kaç ilan bekliyor, en eskisi ne zamandır bekliyor. */
function QueueSummary() {
  const summary = useListingSummary().data
  if (!summary) return null
  if (summary.pending === 0) {
    return (
      <p className="flex h-10 items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground">
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden /> Kuyruk boş
      </p>
    )
  }
  const oldest = summary.oldestPendingAt ? waitInfo(summary.oldestPendingAt) : null
  return (
    <p className="flex h-10 items-center gap-2 rounded-lg border bg-card px-3 text-sm">
      <span
        className={cn(
          'size-2 rounded-full',
          oldest?.level === 'overdue' ? 'bg-red-500' : oldest?.level === 'late' ? 'bg-amber-500' : 'bg-emerald-500',
        )}
        aria-hidden
      />
      <span>
        <span className="font-semibold tabular-nums">{summary.pending}</span> bekleyen
      </span>
      {oldest && (
        <span className="text-muted-foreground">
          · en eskisi <span className="tabular-nums">{oldest.label}</span>
        </span>
      )}
    </p>
  )
}

function SearchBox({ initial, onSearch }: { initial: string; onSearch: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onSearch(value.trim())
  }
  return (
    <form role="search" onSubmit={submit} className="flex flex-1 gap-2">
      <div className="relative flex-1">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          type="text"
          enterKeyHint="search"
          aria-label="Başlık, ilan numarası veya ilan sahibi ile ara"
          placeholder="Başlık, ilan no veya ilan sahibi"
          value={value}
          maxLength={100}
          onChange={(e) => setValue(e.target.value)}
          className="h-10 bg-card pr-9 pl-9"
        />
        {value && (
          <button
            type="button"
            onClick={() => {
              setValue('')
              onSearch('')
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <XIcon className="size-4" aria-hidden />
            <span className="sr-only">Aramayı temizle</span>
          </button>
        )}
      </div>
      <Button type="submit" size="lg" className="h-10 px-4">
        Ara
      </Button>
    </form>
  )
}

/** Kategori seçimi: ana kategori (altındakiler dahil) veya tek alt kategori. Değişince hemen uygulanır. */
function CategoryFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const options = useCategoryOptions(true).data ?? []
  return (
    <div className="relative md:w-60">
      <LayersIcon
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <select
        aria-label="Kategoriye göre filtrele"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'h-10 w-full appearance-none rounded-md border border-input bg-card pr-9 pl-9 text-sm shadow-xs outline-none',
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
 * Geniş liste sütunları: İlan | İlan sahibi | Durum | Tarih. Ekrana değil listenin kendi genişliğine bakılır
 * (`@4xl`, 56rem): yan menü açıkken 1024 px ekranda listeye 700 px kalır, dört sütun sığmaz → kart düzeni.
 */
const COLUMNS = '@4xl:grid @4xl:grid-cols-[minmax(0,1fr)_12rem_9rem_7.5rem] @4xl:items-center @4xl:gap-4'

function ListingList({
  items,
  listSearch,
  pendingTab,
}: {
  items: AdminListingListItem[]
  listSearch: string
  pendingTab: boolean
}) {
  const state: ListingListState = { listSearch }
  const meId = useMe().data?.id
  return (
    <div className="@container">
      <div
        aria-hidden
        className="hidden items-center gap-3 border-b bg-muted/20 px-4 py-2.5 text-xs font-medium tracking-wide text-muted-foreground uppercase @4xl:flex"
      >
        <div className={cn('flex-1', COLUMNS)}>
          <span>İlan</span>
          <span>İlan sahibi</span>
          <span>Durum</span>
          <span>{pendingTab ? 'Gönderildi' : 'Son değişiklik'}</span>
        </div>
        <span className="size-4" />
      </div>
      <ul className="divide-y">
        {items.map((l) => {
          const own = l.owner.id === meId
          const { firstName, lastName } = splitName(l.owner.name)
          return (
            <li key={l.id}>
              <Link
                to={`/yonetim/ilanlar/${l.id}`}
                state={state}
                className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none"
              >
                <div className={cn('min-w-0 flex-1', COLUMNS)}>
                  {/* İlan: kapak + başlık + kategori + fiyat */}
                  <div className="flex min-w-0 items-center gap-3.5">
                    <span className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted ring-1 ring-border sm:size-[4.5rem]">
                      {l.coverThumbUrl ? (
                        <img
                          src={l.coverThumbUrl}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
                      )}
                      {l.photoCount > 1 && (
                        <span className="absolute right-1 bottom-1 flex items-center gap-0.5 rounded bg-black/65 px-1 text-[10px] leading-4 font-medium text-white tabular-nums">
                          <ImageIcon className="size-2.5" aria-hidden />
                          {l.photoCount}
                        </span>
                      )}
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      {/* Başlık iki satıra kadar; uzunsa "Sizin ilanınız" alta iner, başlığın yerini yemez */}
                      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="line-clamp-2 min-w-0 font-medium break-words group-hover:text-primary">
                          {l.title || 'Başlıksız ilan'}
                        </span>
                        {own && (
                          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-px text-[11px] font-medium text-primary">
                            Sizin ilanınız
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        <span className="tabular-nums">No {l.number}</span>
                        {l.categoryPath && <> · {l.categoryPath}</>}
                      </p>
                      <p className="text-[15px] font-bold text-primary">{formatPrice(l.price, l.currency)}</p>
                    </div>
                  </div>

                  {/* İlan sahibi (geniş liste) */}
                  <div className="hidden min-w-0 items-center gap-2.5 @4xl:flex">
                    <UserAvatar firstName={firstName} lastName={lastName} size="sm" />
                    <div className="min-w-0 text-sm">
                      <p className="truncate font-medium">{l.owner.name}</p>
                      {l.owner.status === 'SUSPENDED' ? (
                        <p className="text-xs font-medium text-red-700">Hesabı askıda</p>
                      ) : (
                        <p className="truncate text-xs text-muted-foreground">{l.owner.email}</p>
                      )}
                    </div>
                  </div>

                  {/* Durum (+ bekleme süresi) — kart düzeninde başlığın altında, sahibiyle tek satır */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pl-[4.875rem] sm:pl-[5.375rem] @4xl:mt-0 @4xl:flex-col @4xl:items-start @4xl:pl-0">
                    {l.status === 'PENDING_REVIEW' ? (
                      <WaitBadge since={l.updatedAt} />
                    ) : (
                      <ListingStatusBadge status={l.status} />
                    )}
                    <span className="min-w-0 text-xs break-words text-muted-foreground @4xl:hidden">
                      {l.owner.name}
                      {l.owner.status === 'SUSPENDED' && (
                        <span className="font-medium text-destructive-strong"> · Hesabı askıda</span>
                      )}
                      {l.status !== 'PENDING_REVIEW' && <> · {formatRelative(l.updatedAt)}</>}
                    </span>
                  </div>

                  {/* Bekleyende süre rozette yazılı; burada kesin tarih. Diğerlerinde "3 saat önce" gibi. */}
                  <time
                    dateTime={l.updatedAt}
                    title={formatDateTime(l.updatedAt)}
                    className="hidden text-sm text-muted-foreground tabular-nums @4xl:block"
                  >
                    {l.status === 'PENDING_REVIEW' ? formatDateTime(l.updatedAt) : formatRelative(l.updatedAt)}
                  </time>
                </div>
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden
                />
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-center gap-3.5 px-4 py-3">
          <span className="size-[4.5rem] animate-pulse rounded-lg bg-muted" />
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
