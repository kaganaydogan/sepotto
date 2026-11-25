import { useState, type FormEvent } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { ChevronRightIcon, HistoryIcon, SearchIcon, SearchXIcon, UsersIcon, XIcon } from 'lucide-react'
import {
  ACCOUNT_REQUEST_LABELS,
  ROLE_LABELS,
  type AdminUserListItem,
  type UserStatus,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useAdminUsers } from './queries'
import { formatDate } from './format'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { UserStatusBadge } from './parts'
import { UserAvatar } from '@/components/user-avatar'

/** URL'deki sekme adı ↔ hesap durumu. "tumu" → filtre yok. */
const TABS: { slug: string; status: UserStatus | undefined; label: string }[] = [
  { slug: 'bekleyen', status: 'PENDING', label: 'Doğrulama bekleyen' },
  { slug: 'aktif', status: 'ACTIVE', label: 'Aktif' },
  { slug: 'askida', status: 'SUSPENDED', label: 'Askıda' },
  { slug: 'reddedilen', status: 'REJECTED', label: 'Reddedilen' },
  { slug: 'tumu', status: undefined, label: 'Tümü' },
]
const DEFAULT_TAB = TABS[0]

/** Detaydan "Kullanıcılar"a dönülünce aynı sekme/arama/sayfa açılsın diye listenin adresi taşınır. */
export interface UserListState {
  listSearch: string
}

/** Yönetim › Kullanıcılar (yalnız Sistem Yöneticisi) */
export function AdminUsersPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? DEFAULT_TAB
  const q = params.get('ara')?.trim() ?? ''
  const openRequest = params.get('talep') === '1'
  const page = toPage(params.get('sayfa'))

  const users = useAdminUsers({ q, status: tab.status, openRequest, page })
  const counts = users.data?.counts

  /** Mevcut adresten yeni adres üretir. Sekme/arama/filtre değişince ilk sayfaya dönülür. */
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
        <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kullanıcılar' }]} />
        <PageHeader title="Kullanıcılar" description="Üyeleri ve hesap durumlarını yönetin.">
          <Button asChild variant="outline" size="lg">
            <Link to="/yonetim/kullanicilar/islem-gecmisi">
              <HistoryIcon aria-hidden /> İşlem geçmişi
            </Link>
          </Button>
        </PageHeader>
      </div>

      <section aria-label="Kullanıcı listesi" className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {/* Durum sekmeleri: gerçek bağlantılar (yeni sekmede açılabilir, URL paylaşılabilir) */}
        {/* Dar ekranda sekmeler yana kayar; sağ kenardaki solma devamı olduğunu gösterir */}
        <nav
          aria-label="Hesap durumu"
          className="overflow-x-auto border-b [scrollbar-width:none] max-md:[mask-image:linear-gradient(to_right,black_80%,transparent)]"
        >
          <ul className="flex w-max min-w-full gap-1 px-2 sm:px-4">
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
                        : 'text-muted-foreground hover:text-foreground after:bg-transparent',
                    )}
                  >
                    {t.label}
                    {count !== undefined && (
                      <span
                        className={cn(
                          'min-w-6 rounded-full px-1.5 py-px text-center text-xs tabular-nums',
                          active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                          t.status === 'PENDING' && !active && count > 0 && 'bg-amber-100 text-amber-800',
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

        {/* Arama ve filtre */}
        <div className="flex flex-col gap-3 border-b bg-muted/30 p-3 sm:p-4 lg:flex-row lg:items-center">
          <SearchBox key={q} initial={q} onSearch={(value) => setParams(hrefWith({ ara: value || null }))} />
          <div className="flex items-center gap-2 lg:ml-2">
            <Checkbox
              id="only-requests"
              checked={openRequest}
              onCheckedChange={(v) => setParams(hrefWith({ talep: v === true ? '1' : null }))}
            />
            <Label htmlFor="only-requests" className="font-normal whitespace-nowrap">
              Yalnız açık hesap talebi olanlar
            </Label>
          </div>
        </div>

        {users.isPending ? (
          <ListSkeleton />
        ) : users.isError ? (
          <LoadError message={users.error.message} onRetry={() => void users.refetch()} />
        ) : users.data.items.length === 0 ? (
          page > 1 ? (
            <EmptyState icon={UsersIcon} title="Bu sayfada kayıt yok">
              <Button asChild variant="outline" size="sm">
                <Link to={hrefForPage(1)}>İlk sayfaya dön</Link>
              </Button>
            </EmptyState>
          ) : q || openRequest ? (
            <EmptyState
              icon={SearchXIcon}
              title="Sonuç bulunamadı"
              description="Aramanıza veya filtrenize uyan hesap yok. Farklı bir kelime deneyin ya da filtreyi kaldırın."
            >
              <Button asChild variant="outline" size="sm">
                <Link to={hrefWith({ ara: null, talep: null })}>Aramayı temizle</Link>
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icon={UsersIcon}
              title={tab.status === 'PENDING' ? 'Doğrulama bekleyen kayıt yok' : `"${tab.label}" durumunda hesap yok`}
              description={tab.status === 'PENDING' ? 'E-postasını henüz doğrulamamış kayıtlar burada listelenir.' : undefined}
            />
          )
        ) : (
          <div className={cn('transition-opacity', users.isPlaceholderData && 'opacity-60')}>
            <UserList items={users.data.items} listSearch={location.search} />
            <Pager
              page={page}
              pageSize={users.data.pageSize}
              total={users.data.total}
              hrefFor={hrefForPage}
              className="border-t px-4 py-3"
            />
          </div>
        )}
      </section>
    </div>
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
          aria-label="Ad, soyad veya e-posta ile ara"
          placeholder="Ad, soyad veya e-posta"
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

/** Masaüstü sütunları: Kullanıcı | Rol | Durum | Kayıt tarihi. Başlık ve satırlar aynı ızgarayı kullanır. */
const COLUMNS = 'md:grid md:grid-cols-[minmax(0,1fr)_9.5rem_9rem_7.5rem] md:items-center md:gap-4'

function UserList({ items, listSearch }: { items: AdminUserListItem[]; listSearch: string }) {
  const state: UserListState = { listSearch }
  return (
    <>
      <div
        aria-hidden
        className="hidden items-center gap-3 border-b px-4 py-2.5 text-xs font-medium tracking-wide text-muted-foreground uppercase md:flex"
      >
        <div className={cn('flex-1', COLUMNS)}>
          <span>Kullanıcı</span>
          <span>Rol</span>
          <span>Durum</span>
          <span>Kayıt tarihi</span>
        </div>
        <span className="size-4" />
      </div>
      <ul className="divide-y">
        {items.map((u) => (
          <li key={u.id}>
            <Link
              to={`/yonetim/kullanicilar/${u.id}`}
              state={state}
              className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none"
            >
              <div className={cn('min-w-0 flex-1', COLUMNS)}>
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar firstName={u.firstName} lastName={u.lastName} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate font-medium">
                        {u.firstName} {u.lastName}
                      </span>
                      {u.openRequest && (
                        <span className="rounded-full bg-amber-100 px-2 py-px text-[11px] font-medium text-amber-800">
                          {ACCOUNT_REQUEST_LABELS[u.openRequest]}
                        </span>
                      )}
                    </p>
                    <p className="truncate text-sm text-muted-foreground">{u.email}</p>
                  </div>
                </div>
                <span className={cn('hidden text-sm md:block', u.role !== 'MEMBER' && 'font-medium text-primary')}>
                  {ROLE_LABELS[u.role]}
                </span>
                {/* Mobilde rozet, rol ve tarih tek satırda; masaüstünde ayrı sütunlar */}
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-13 md:contents">
                  <UserStatusBadge status={u.status} />
                  {u.role !== 'MEMBER' && (
                    <span className="text-xs font-medium text-primary md:hidden">{ROLE_LABELS[u.role]}</span>
                  )}
                  <span className="text-xs text-muted-foreground md:text-sm">
                    <span className="md:hidden">· </span>
                    {formatDate(u.createdAt)}
                  </span>
                </div>
              </div>
              <ChevronRightIcon
                className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3.5">
          <span className="size-10 animate-pulse rounded-full bg-muted" />
          <span className="flex-1 space-y-2">
            <span className="block h-3.5 w-40 animate-pulse rounded bg-muted" />
            <span className="block h-3 w-56 animate-pulse rounded bg-muted/70" />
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
