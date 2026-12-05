import { useState } from 'react'
import { Link } from 'react-router'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { ChevronRightIcon } from 'lucide-react'
import { ACCOUNT_REQUEST_LABELS, type AdminUserSummary, type ModerationStatus } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useAdminSummary, useAdminUsers } from '@/features/admin-users/queries'
import { formatRelative } from '@/features/admin-users/format'
import { ListingQueuePanel } from '@/features/admin-listings/queue-panel'
import { usePendingQueue } from '@/features/admin-listings/queries'
import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'
import { ActivityFeed } from './activity-feed'
import { INBOX_KEY, useStaffInbox } from './inbox'
import { Breadcrumb, Freshness, LoadError, Panel, PanelLink } from './page-parts'

const TZ = 'Europe/Istanbul'
const todayFormat = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ })

/**
 * Yönetim › Genel bakış (Karar #78 · A düzeni "iş önce"). Solda yöneticinin yapacağı iş (onay kuyruğu, açık hesap
 * talepleri), sağda platformun durumu. Uydurma grafik / karşılaştırma yok: her sayı gerçek veriden ve ilgili süzülmüş listeye
 * götürür (Filtreli geçiş). Moderatör: onay kuyruğu ve ilanlar.
 */
export function AdminHomePage() {
  const { data: me } = useMe()
  const [now] = useState(() => new Date())
  const inbox = useStaffInbox().data
  const queryClient = useQueryClient()
  const refreshing = useIsFetching({ predicate: (q) => HOME_KEYS.some((k) => q.queryKey[0] === k) }) > 0
  const updatedAt = Math.max(
    0,
    ...queryClient
      .getQueryCache()
      .findAll({ predicate: (q) => HOME_KEYS.some((k) => q.queryKey[0] === k) })
      .map((q) => q.state.dataUpdatedAt),
  )
  if (!me) return null
  const isAdmin = me.role === 'ADMIN'
  const waiting = inbox ? inbox.listings.pending + (inbox.requests?.open ?? 0) : null

  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Genel bakış' }]} />
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="space-y-1">
          <h1 className="text-[1.65rem] leading-tight font-[650] tracking-[-0.025em]">Genel bakış</h1>
          <p className="text-sm text-muted-foreground first-letter:uppercase">
            {todayFormat.format(now)}
            {waiting !== null && <> · {waiting > 0 ? `${waiting} iş bekliyor` : 'bekleyen iş yok'}</>}
          </p>
        </div>
        <Freshness
          updatedAt={updatedAt}
          refreshing={refreshing}
          onRefresh={() => void Promise.all(HOME_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [k] })))}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <ListingQueuePanel />
          {isAdmin && (inbox?.requests?.open ?? 0) > 0 && <OpenRequestsPanel />}
          {isAdmin && <PendingRegistrationsPanel />}
        </div>
        <div className="grid min-w-0 grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-1">
          {isAdmin && <AccountsPanel />}
          <ListingsPanel />
          {isAdmin && <RecentPanel />}
        </div>
      </div>
    </div>
  )
}

/** Genel bakışın verisi bu sorgulardan: "Yenile" hepsini tazeler, "Güncellendi" en son gelen veriyi gösterir. */
const HOME_KEYS = ['admin-users', 'admin-listings', INBOX_KEY[0]]

/** Açık dondurma / silme talebi olan hesaplar: yöneticinin işi (yalnız varken görünür). */
function OpenRequestsPanel() {
  const users = useAdminUsers({ q: '', status: undefined, openRequest: true, page: 1 })
  const items = users.data?.items.slice(0, 5) ?? []
  return (
    <Panel
      title="Açık hesap talepleri"
      count={users.data?.total}
      action={<PanelLink to="/yonetim/kullanicilar?durum=tumu&talep=1">Tümü</PanelLink>}
    >
      {users.isError ? (
        <LoadError message={users.error.message} onRetry={() => void users.refetch()} />
      ) : (
        <ul className="divide-y" aria-busy={users.isPending || undefined}>
          {items.map((u) => (
            <li key={u.id}>
              <Link
                to={`/yonetim/kullanicilar/${u.id}`}
                className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
              >
                <UserAvatar firstName={u.firstName} lastName={u.lastName} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {u.firstName} {u.lastName}
                    {u.openRequest && <span className="font-medium text-warning-strong"> · {ACCOUNT_REQUEST_LABELS[u.openRequest]}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                </span>
                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** Doğrulama bekleyen kayıtlar: kişi e-postasını doğrulayınca kendiliğinden açılır; yöneticinin işi değil (karar #62). */
function PendingRegistrationsPanel() {
  const summary = useAdminSummary()
  const s = summary.data
  const total = s?.counts.PENDING ?? 0
  return (
    <Panel
      title="Doğrulama bekleyen kayıtlar"
      count={total}
      quietCount
      action={total > 0 && <PanelLink to="/yonetim/kullanicilar">Tümü</PanelLink>}
    >
      {summary.isError ? (
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      ) : !s ? (
        <SkeletonRows />
      ) : s.pending.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Doğrulama bekleyen kayıt yok.</p>
      ) : (
        <>
          <p className="border-b bg-surface px-4 py-2 text-xs text-muted-foreground sm:px-5">
            E-postasını doğrulayınca hesap kendiliğinden açılır; sizden bir işlem beklenmez. Gerekirse elle onaylayabilirsiniz.
          </p>
          <ul className="divide-y">
            {s.pending.map((u) => (
              <li key={u.id}>
                <Link
                  to={`/yonetim/kullanicilar/${u.id}`}
                  className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
                >
                  <UserAvatar firstName={u.firstName} lastName={u.lastName} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {u.firstName} {u.lastName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{u.email}</span>
                  </span>
                  <span className="hidden text-xs whitespace-nowrap text-muted-foreground sm:block">
                    {formatRelative(u.createdAt)} başvurdu
                  </span>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  )
}

/** Hesapların duruma göre sayısı: her satır ilgili süzülmüş listeye götürür. */
function AccountsPanel() {
  const summary = useAdminSummary()
  const s = summary.data
  return (
    <Panel title="Hesaplar" hint={s ? `${total(s)} kayıt` : undefined}>
      {summary.isError ? (
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      ) : !s ? (
        <SkeletonRows />
      ) : (
        <ul className="divide-y">
          <CountRow
            to="/yonetim/kullanicilar?durum=aktif"
            label="Aktif"
            value={s.counts.ACTIVE}
            note={s.newThisWeek > 0 ? `son 7 günde ${s.newThisWeek} yeni` : undefined}
          />
          <CountRow to="/yonetim/kullanicilar" label="Doğrulama bekleyen" value={s.counts.PENDING} />
          <CountRow to="/yonetim/kullanicilar?durum=askida" label="Askıda" value={s.counts.SUSPENDED} />
          <CountRow to="/yonetim/kullanicilar?durum=reddedilen" label="Reddedilen kayıt" value={s.counts.REJECTED} />
          <CountRow to="/yonetim/kullanicilar?durum=tumu&talep=1" label="Açık hesap talebi" value={s.openRequests} />
        </ul>
      )}
    </Panel>
  )
}
const total = (s: AdminUserSummary) => Object.values(s.counts).reduce((a, b) => a + b, 0)

/** İlanların duruma göre dağılımı (gerçek sayılar; İlanlar ekranındaki sekmelerle aynı). */
const LISTING_ROWS: { status: ModerationStatus; label: string; slug: string; swatch: string }[] = [
  { status: 'PUBLISHED', label: 'Yayında', slug: 'yayinda', swatch: 'bg-success' },
  { status: 'PENDING_REVIEW', label: 'Onay bekleyen', slug: 'bekleyen', swatch: 'bg-warning' },
  { status: 'REJECTED', label: 'Reddedilen', slug: 'reddedilen', swatch: 'bg-destructive' },
  { status: 'REMOVED', label: 'Kaldırılan', slug: 'kaldirilan', swatch: 'bg-foreground/55' },
  { status: 'INACTIVE', label: 'Pasif', slug: 'pasif', swatch: 'bg-muted-foreground/45' },
  { status: 'COMPLETED', label: 'Tamamlanan', slug: 'tamamlanan', swatch: 'bg-info' },
]

function ListingsPanel() {
  const queue = usePendingQueue()
  const counts = queue.data?.counts
  const sum = counts ? LISTING_ROWS.reduce((a, r) => a + counts[r.status], 0) : 0
  return (
    <Panel title="İlanlar" hint={counts ? `${sum} ilan` : undefined}>
      {queue.isError ? (
        <LoadError message={queue.error.message} onRetry={() => void queue.refetch()} />
      ) : !counts ? (
        <SkeletonRows />
      ) : (
        <>
          {sum > 0 && (
            <div
              className="mx-4 mt-3.5 mb-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full sm:mx-5"
              role="img"
              aria-label={`İlanların duruma göre dağılımı: ${LISTING_ROWS.map((r) => `${r.label} ${counts[r.status]}`).join(', ')}`}
            >
              {LISTING_ROWS.filter((r) => counts[r.status] > 0).map((r) => (
                <span key={r.status} className={r.swatch} style={{ width: `${(counts[r.status] / sum) * 100}%` }} />
              ))}
            </div>
          )}
          <ul className="divide-y">
            {LISTING_ROWS.map((r) => (
              <CountRow
                key={r.status}
                to={r.status === 'PENDING_REVIEW' ? '/yonetim/ilanlar' : `/yonetim/ilanlar?durum=${r.slug}`}
                label={r.label}
                value={counts[r.status]}
                swatch={r.swatch}
              />
            ))}
          </ul>
        </>
      )}
    </Panel>
  )
}

/** Son hesap işlemleri (cümle biçiminde akış). Tamamı İşlem geçmişi ekranında. */
function RecentPanel() {
  const summary = useAdminSummary()
  const recent = summary.data?.recent ?? []
  return (
    <Panel title="Son hesap işlemleri" action={<PanelLink to="/yonetim/kullanicilar/islem-gecmisi">Tümü</PanelLink>}>
      {summary.isError ? (
        <LoadError message={summary.error.message} onRetry={() => void summary.refetch()} />
      ) : !summary.data ? (
        <SkeletonRows />
      ) : recent.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Henüz hesap işlemi yapılmadı.</p>
      ) : (
        <ActivityFeed entries={recent.slice(0, 4)} />
      )}
    </Panel>
  )
}

function CountRow({ to, label, value, note, swatch }: { to: string; label: string; value: number; note?: string; swatch?: string }) {
  return (
    <li>
      <Link
        to={to}
        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset sm:px-5"
      >
        <span className="flex min-w-0 items-center gap-2">
          {swatch && <span className={cn('size-2 shrink-0 rounded-[2px]', swatch)} aria-hidden />}
          <span className="truncate">{label}</span>
        </span>
        <span className="flex items-baseline gap-1.5 whitespace-nowrap">
          {note && <span className="text-xs text-muted-foreground">{note}</span>}
          <span className="font-semibold tabular-nums">{value.toLocaleString('tr-TR')}</span>
        </span>
      </Link>
    </li>
  )
}

function SkeletonRows() {
  return (
    <ul className="divide-y" aria-busy="true" aria-label="Yükleniyor">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <span className="h-3 w-32 animate-pulse rounded bg-muted" />
          <span className="h-3 w-8 animate-pulse rounded bg-muted" />
        </li>
      ))}
    </ul>
  )
}
