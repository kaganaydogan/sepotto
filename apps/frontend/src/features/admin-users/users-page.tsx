import { useRef } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { ChevronRightIcon, FilterXIcon, SearchXIcon, UsersIcon } from 'lucide-react'
import { ACCOUNT_REQUEST_LABELS, ROLE_LABELS, type AdminUserListItem, type UserStatus } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import { useAdminUsers } from './queries'
import { formatDate, formatDateTime, formatRelative } from './format'
import { Breadcrumb, EmptyState, LoadError, PageHeader, Pager } from '@/features/admin/page-parts'
import { ListSearch, RowKeysHint, StatusTabs } from '@/features/admin/list-parts'
import { useRowKeys } from '@/features/admin/use-row-keys'
import { UserStatusText } from './parts'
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

/**
 * Yönetim › Kullanıcılar (yalnız Sistem Yöneticisi). İlanlar ekranıyla aynı dil (karar #75, #78): durum sekmeleri,
 * arama, sade tablo, J/K ile satır gezme (yalnız bir satırdayken). İşlem geçmişinin bağlantısı yan menüde (aynı bağlantı iki yerde olmaz, karar #61).
 */
export function AdminUsersPage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? DEFAULT_TAB
  const q = params.get('ara')?.trim() ?? ''
  const openRequest = params.get('talep') === '1'
  const page = toPage(params.get('sayfa'))
  const filtered = !!q || openRequest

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
    <div className="space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kullanıcılar' }]} />
      <PageHeader title="Kullanıcılar" description="Kayıtları onaylayın, hesapları askıya alın; dondurma ve silme taleplerini görün." />

      <section aria-label="Kullanıcı listesi">
        <StatusTabs
          label="Hesap durumu"
          tabs={TABS.map((t) => ({
            key: t.slug,
            label: t.label,
            href: hrefWith({ durum: t === DEFAULT_TAB ? null : t.slug }),
            active: t === tab,
            count: counts ? (t.status ? counts[t.status] : Object.values(counts).reduce((a, b) => a + b, 0)) : undefined,
          }))}
        />

        {/* Arama + açık talep süzgeci */}
        <div className="flex flex-col gap-2.5 py-3.5 md:flex-row">
          <ListSearch
            key={q}
            initial={q}
            onSearch={(value) => setParams(hrefWith({ ara: value || null }))}
            label="Ad, soyad veya e-posta ile ara"
            placeholder="Ad, soyad veya e-posta"
          />
          <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium shadow-xs transition-colors hover:bg-muted/50 has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
            <Checkbox checked={openRequest} onCheckedChange={(v) => setParams(hrefWith({ talep: v === true ? '1' : null }))} />
            Yalnız açık hesap talebi olanlar
          </label>
          {filtered && (
            <Button asChild variant="ghost" className="h-9 shrink-0 px-3 text-muted-foreground">
              <Link to={hrefWith({ ara: null, talep: null })}>
                <FilterXIcon aria-hidden /> Temizle
              </Link>
            </Button>
          )}
        </div>

        {users.isPending ? (
          <ListSkeleton />
        ) : users.isError ? (
          <div className="rounded-md border">
            <LoadError message={users.error.message} onRetry={() => void users.refetch()} />
          </div>
        ) : users.data.items.length === 0 ? (
          <div className="rounded-md border">
            {page > 1 ? (
              <EmptyState icon={UsersIcon} title="Bu sayfada kayıt yok">
                <Button asChild variant="outline" size="sm">
                  <Link to={hrefForPage(1)}>İlk sayfaya dön</Link>
                </Button>
              </EmptyState>
            ) : filtered ? (
              <EmptyState
                icon={SearchXIcon}
                title="Sonuç bulunamadı"
                description="Aramanıza veya süzgece uyan hesap yok. Farklı bir kelime deneyin ya da süzgeci kaldırın."
              >
                <Button asChild variant="outline" size="sm">
                  <Link to={hrefWith({ ara: null, talep: null })}>Aramayı temizle</Link>
                </Button>
              </EmptyState>
            ) : (
              <EmptyState
                icon={UsersIcon}
                title={tab.status === 'PENDING' ? 'Doğrulama bekleyen kayıt yok' : `"${tab.label}" durumunda hesap yok`}
                description={
                  tab.status === 'PENDING'
                    ? 'E-postasını henüz doğrulamamış kayıtlar burada listelenir; doğrulayınca kendiliğinden açılırlar.'
                    : undefined
                }
              />
            )}
          </div>
        ) : (
          <div className={cn('transition-opacity', users.isPlaceholderData && 'opacity-60')}>
            <UserList items={users.data.items} listSearch={location.search} />
            <Pager page={page} pageSize={users.data.pageSize} total={users.data.total} hrefFor={hrefForPage} className="pt-3" />
          </div>
        )}
      </section>
    </div>
  )
}

/**
 * Geniş liste sütunları: Kullanıcı | Rol | Durum (altında açık talep) | Kayıt (altında ne zaman). Ekrana değil listenin kendi
 * genişliğine bakılır (`@3xl`): yan menü açıkken dar kalırsa satırlar kart düzenine döner.
 */
const COLUMNS = '@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_9.5rem_11rem_8.5rem] @3xl:items-center @3xl:gap-4'

function UserList({ items, listSearch }: { items: AdminUserListItem[]; listSearch: string }) {
  const state: UserListState = { listSearch }
  const list = useRef<HTMLUListElement>(null)
  useRowKeys(list)
  return (
    <div className="@container">
      <div className="overflow-hidden rounded-md border">
        <div
          aria-hidden
          className="hidden items-center gap-3 border-b bg-surface px-4 py-2 text-xs font-medium text-muted-foreground @3xl:flex"
        >
          <div className={cn('flex-1', COLUMNS)}>
            <span>Kullanıcı</span>
            <span>Rol</span>
            <span>Durum</span>
            <span>Kayıt</span>
          </div>
          <span className="size-4" />
        </div>
        <ul ref={list} className="divide-y">
          {items.map((u) => (
            <li key={u.id}>
              <Link
                to={`/yonetim/kullanicilar/${u.id}`}
                state={state}
                data-row
                className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/70 focus-visible:shadow-[inset_2px_0_0_var(--primary)] focus-visible:outline-none"
              >
                <div className={cn('min-w-0 flex-1', COLUMNS)}>
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar firstName={u.firstName} lastName={u.lastName} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {u.firstName} {u.lastName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                    </div>
                  </div>
                  <span className={cn('hidden text-sm @3xl:block', u.role === 'MEMBER' ? 'text-muted-foreground' : 'font-semibold')}>
                    {ROLE_LABELS[u.role]}
                  </span>
                  {/* Dar listede durum, rol ve tarih adın altında tek satırda; genişte ayrı sütunlar */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pl-11 @3xl:mt-0 @3xl:block @3xl:pl-0">
                    <UserStatusText status={u.status} />
                    {u.openRequest && (
                      <span className="block text-xs font-medium text-warning-strong">{ACCOUNT_REQUEST_LABELS[u.openRequest]} var</span>
                    )}
                    {u.role !== 'MEMBER' && <span className="text-xs font-semibold @3xl:hidden">{ROLE_LABELS[u.role]}</span>}
                    <span className="text-xs text-muted-foreground @3xl:hidden">{formatDate(u.createdAt)}</span>
                  </div>
                  <time dateTime={u.createdAt} title={formatDateTime(u.createdAt)} className="hidden text-sm tabular-nums @3xl:block">
                    {formatDate(u.createdAt)}
                    <span className="block text-xs text-muted-foreground">{formatRelative(u.createdAt)}</span>
                  </time>
                </div>
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground/70 group-hover:text-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <RowKeysHint opens="hesabı açar" />
    </div>
  )
}

function ListSkeleton() {
  return (
    <ul className="divide-y rounded-md border" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 6 }, (_, i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <span className="size-8 animate-pulse rounded-full bg-muted" />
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
