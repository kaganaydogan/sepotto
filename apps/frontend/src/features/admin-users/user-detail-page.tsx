import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { InfoIcon, ListIcon, PackageIcon, ShieldIcon, StoreIcon, UserXIcon } from 'lucide-react'
import {
  ACCOUNT_REQUEST_LABELS,
  USER_ACTION_LABELS,
  availableUserActions,
  roleChangeBlock,
  type AdminUserDetail,
  LISTING_STATUS_LABELS,
  formatPrice,
  type ListingStatus,
  type SellerScorecard,
  type UserAction,
  USER_ACTION_PERMISSION,
  roleName,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useMe } from '@/features/auth/use-me'
import { useCan } from '@/features/admin/can'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ACTION_META } from './action-meta'
import { DecisionDialog } from './decision-dialog'
import { RoleDialog } from './role-dialog'
import { formatDateTime } from './format'
import { Breadcrumb, EmptyState, LoadError, Panel, PanelLink } from '@/features/admin/page-parts'
import { ActivityFeed } from '@/features/admin/activity-feed'
import { Ago, KpiStrip, Pill, type KpiItem, type Tone } from '@/features/admin/ui'
import { useAdminListings } from '@/features/admin-listings/queries'
import { UserStatusText } from './parts'
import { UserAvatar } from '@/components/user-avatar'
import { useAdminUser } from './queries'
import { DeletionPanel } from './deletion-panel'
import type { UserListState } from './users-page'

/** Detayda gösterilen en fazla işlem sayısı (backend ile aynı). Fazlası "İşlem geçmişi" ekranında. */
const DETAIL_HISTORY_LIMIT = 50

/** Kullanıcı detayı + karar düğmeleri + bu hesabın işlem geçmişi (karar #78 görünümü). */
export function AdminUserDetailPage() {
  const { id = '' } = useParams()
  const listSearch = (useLocation().state as UserListState | null)?.listSearch
  // Yalnız "?durum=..." biçimindeki değer kabul edilir; başka bir şey gelirse düz listeye dönülür
  const listHref = `/yonetim/kullanicilar${typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''}`
  const user = useAdminUser(id)

  const crumbs = [
    { label: 'Yönetim', to: '/yonetim' },
    { label: 'Kullanıcılar', to: listHref },
    { label: user.data ? `${user.data.firstName} ${user.data.lastName}` : 'Kullanıcı' },
  ]

  return (
    <div className="space-y-5">
      <Breadcrumb items={crumbs} />

      {user.isPending ? (
        <DetailSkeleton />
      ) : user.isError ? (
        <div className="admin-box">
          {isMissing(user.error) ? (
            <EmptyState icon={UserXIcon} title="Kullanıcı bulunamadı">
              <Button asChild variant="outline" size="sm">
                <Link to={listHref}>Kullanıcı listesine dön</Link>
              </Button>
            </EmptyState>
          ) : (
            <LoadError message={user.error.message} onRetry={() => void user.refetch()} />
          )}
        </div>
      ) : (
        <UserDetail user={user.data} />
      )}
    </div>
  )
}

function UserDetail({ user }: { user: AdminUserDetail }) {
  const { data: me } = useMe()
  const [action, setAction] = useState<UserAction | null>(null)
  const isSelf = me?.id === user.id
  const may = useCan()
  // Durum izin verse de kişinin yetkisi olmayan işlemin düğmesi görünmez (karar #104)
  const actions = me ? availableUserActions(user, me).filter((a) => may(USER_ACTION_PERMISSION[a])) : []
  // Karar #94 · rol: aktif, açık talebi olmayan, kendisi olmayan hesapta (sunucu ayrıca son yöneticiyi ve doğrulamayı denetler)
  const canChangeRole = me?.role === 'ADMIN' && roleChangeBlock(user, me.id) === null
  const [roleOpen, setRoleOpen] = useState(false)
  const fullName = `${user.firstName} ${user.lastName}`
  // Doğrulama bekleyen ve reddedilen kayıt ilan veremez; diğerlerinin ilanları İlanlar ekranında hesap kimliğiyle süzülür
  const hasListings = user.status === 'ACTIVE' || user.status === 'SUSPENDED'
  const notice = isSelf
    ? 'Bu sizin hesabınız. Kendi hesabınızda durum değişikliği yapamazsınız.'
    : user.role === 'ADMIN' && user.status === 'ACTIVE'
      ? 'Sistem yöneticisi hesabı askıya alınamaz. Gerekirse önce rolü değiştirilmelidir.'
      : user.status === 'REJECTED'
        ? 'Reddedilen kayıt kesindir; bu hesapla yapılabilecek işlem yok.'
        : null
  const reason = user.statusReason && (user.status === 'REJECTED' || user.status === 'SUSPENDED') ? user.statusReason : null

  return (
    <>
      {/* Kim, durumu ne, ne yapılabilir */}
      <section aria-labelledby="kullanici-adi" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <UserAvatar firstName={user.firstName} lastName={user.lastName} size="lg" />
            <div className="min-w-0">
              <h1
                id="kullanici-adi"
                className="text-[1.75rem] leading-[1.1] font-bold tracking-[-0.04em] break-words text-brand-deep dark:text-foreground"
              >
                {fullName}
              </h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <UserStatusText status={user.status} />
                <span className={cn(user.role === 'MEMBER' ? 'text-muted-foreground' : 'font-semibold')}>{roleName(user)}</span>
                {user.openRequests.length > 0 && <span className="font-medium text-warning-strong">Açık hesap talebi</span>}
                <span className="break-all text-muted-foreground">{user.email}</span>
              </p>
            </div>
          </div>

          {(hasListings || actions.length > 0 || canChangeRole) && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {hasListings && may('listing.view') && (
                <Button asChild variant="outline" size="lg" className="h-9 flex-1 px-3.5 sm:flex-none">
                  <Link to={`/yonetim/ilanlar?durum=tumu&sahip=${user.id}`} aria-label={`${fullName} hesabının ilanları`}>
                    <ListIcon aria-hidden /> İlanları
                  </Link>
                </Button>
              )}
              {user.status === 'ACTIVE' && (
                <Button asChild variant="outline" size="lg" className="h-9 flex-1 px-3.5 sm:flex-none">
                  <a href={`/satici/${user.sellerHandle}`} target="_blank" rel="noopener noreferrer" className="admin-ext">
                    <StoreIcon aria-hidden /> Satıcı sayfası<span className="sr-only"> (sitede, yeni sekmede açılır)</span>
                  </a>
                </Button>
              )}
              {/* Karar #92 · alıcı ya da satıcı olarak siparişleri */}
              {may('order.view') && (
                <Button asChild variant="outline" size="lg" className="h-9 flex-1 px-3.5 sm:flex-none">
                  <Link to={`/yonetim/siparisler?kullanici=${user.id}`} aria-label={`${fullName} hesabının siparişleri`}>
                    <PackageIcon aria-hidden /> Siparişleri
                  </Link>
                </Button>
              )}
              {canChangeRole && (
                <Button variant="outline" size="lg" className="h-9 flex-1 px-3.5 sm:flex-none" onClick={() => setRoleOpen(true)}>
                  <ShieldIcon aria-hidden /> Rolü değiştir
                </Button>
              )}
              {actions.map((a) => {
                const Icon = ACTION_META[a].icon
                const danger = a === 'REJECT' || a === 'SUSPEND'
                return (
                  <Button
                    key={a}
                    size="lg"
                    variant={danger ? 'outline' : 'default'}
                    className={cn(
                      'h-9 flex-1 px-3.5 sm:flex-none',
                      danger && 'border-destructive/40 text-destructive-strong hover:bg-destructive-soft hover:text-destructive-strong',
                    )}
                    onClick={() => setAction(a)}
                  >
                    <Icon aria-hidden /> {USER_ACTION_LABELS[a]}
                  </Button>
                )
              })}
            </div>
          )}
        </div>

        {notice && (
          <p className="flex gap-2 rounded-md bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
            <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            {notice}
          </p>
        )}
        {reason && (
          <div
            className={cn(
              'rounded-md px-3.5 py-2.5 text-sm',
              user.status === 'SUSPENDED' ? 'bg-destructive-soft text-destructive-strong' : 'bg-muted text-muted-foreground',
            )}
          >
            <p className="text-xs font-semibold">{user.status === 'REJECTED' ? 'Ret gerekçesi' : 'Askı gerekçesi'}</p>
            <p className="mt-0.5 break-words whitespace-pre-line text-foreground">{reason}</p>
            <p className="mt-1 text-xs opacity-80">Yalnız yönetimde ve işlem geçmişinde görünür.</p>
          </div>
        )}
      </section>

      {user.seller && <SellerStrip userId={user.id} card={user.seller} />}
      {hasListings && may('listing.view') && <ListingShelf userId={user.id} />}
      <Panel title="Hesap bilgileri">
        <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
          <Item label="E-posta">
            <span className="break-all">{user.email}</span>
          </Item>
          <Item label="Telefon">{user.phone ?? <span className="text-muted-foreground">Girilmemiş</span>}</Item>
          <Item label="Rol">{roleName(user)}</Item>
          <Item label="Kayıt">
            {formatDateTime(user.createdAt)}{' '}
            <span className="text-muted-foreground">
              · <Ago iso={user.createdAt} />
            </span>
          </Item>
          <Item label="E-posta doğrulama">
            {user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt) : <span className="text-muted-foreground">Doğrulanmadı</span>}
          </Item>
          <Item label="Son güncelleme">{formatDateTime(user.updatedAt)}</Item>
          <Item label="Son giriş">
            {user.lastLogin ? (
              <>
                {formatDateTime(user.lastLogin.at)}
                {user.lastLogin.device && <span className="text-muted-foreground"> · {user.lastLogin.device}</span>}
              </>
            ) : (
              <span className="text-muted-foreground">Henüz giriş yok</span>
            )}
          </Item>
        </dl>
      </Panel>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        {user.deletion && may('user.deletion') ? (
          <DeletionPanel user={user} deletion={user.deletion} />
        ) : (
          <Panel title="Hesap talepleri" count={user.openRequests.length}>
            {user.openRequests.length === 0 ? (
              <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Açık dondurma veya silme talebi yok.</p>
            ) : (
              <ul className="space-y-3 p-4 sm:p-5">
                {user.openRequests.map((r) => (
                  <li key={r.id} className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-semibold text-warning-strong">{ACCOUNT_REQUEST_LABELS[r.type]}</span>
                      <time dateTime={r.createdAt} className="text-xs text-muted-foreground tabular-nums">
                        {formatDateTime(r.createdAt)}
                      </time>
                    </p>
                    {r.note && <p className="mt-1 break-words whitespace-pre-line">{r.note}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}

        <Panel
          title="İşlem geçmişi"
          hint="bu hesap"
          action={
            user.history.length >= DETAIL_HISTORY_LIMIT && (
              <PanelLink to={`/yonetim/islem-gecmisi?hedef=${user.id}`}>Tümü</PanelLink>
            )
          }
          footer={
            user.history.length >= DETAIL_HISTORY_LIMIT && (
              <span>Son {DETAIL_HISTORY_LIMIT} işlem gösteriliyor. Daha eskiler İşlem geçmişi ekranında.</span>
            )
          }
        >
          {user.history.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">Henüz işlem yok.</p>
          ) : (
            <ActivityFeed entries={user.history} withTarget={false} fullReason />
          )}
        </Panel>
      </div>

      <DecisionDialog user={user} action={action} onClose={() => setAction(null)} />
      <RoleDialog user={user} open={roleOpen} onClose={() => setRoleOpen(false)} />
    </>
  )
}

const pct = (r: number | null) => (r === null ? '—' : `%${Math.round(r * 100)}`)

/**
 * Karar #92, #93 · satıcı karnesi özet şeridinde (son 90 gün). Uydurma karşılaştırma yok: zamanında kargo sitenin aynı süredeki oranıyla
 * yan yana; zayıf değer kırmızı (zamanında kargo %90 altı, iade %20 üstü).
 */
function SellerStrip({ userId, card }: { userId: string; card: SellerScorecard }) {
  const items: KpiItem[] = [
    {
      key: 'satis',
      label: `Satış · ${card.days} gün`,
      value: card.sales,
      note: card.openToShip > 0 ? `Kargo bekleyen: ${card.openToShip}` : undefined,
      to: `/yonetim/siparisler?kullanici=${userId}`,
    },
    {
      key: 'zaman',
      label: 'Zamanında kargo',
      value: pct(card.onTimeRate),
      tone: card.onTimeRate !== null && card.onTimeRate < 0.9 ? 'danger' : undefined,
      note: card.siteOnTimeRate !== null ? `Site ortalaması ${pct(card.siteOnTimeRate)}` : undefined,
    },
    {
      key: 'iptal',
      label: 'Satıcının iptali',
      value: card.sellerCancels,
      note: card.lateCancels > 0 ? `Geç kaldığı için: ${card.lateCancels}` : undefined,
    },
    {
      key: 'iade',
      label: 'İade oranı',
      value: pct(card.returnRate),
      tone: card.returnRate !== null && card.returnRate > 0.2 ? 'danger' : undefined,
      note: card.disputes > 0 ? `${card.disputes} itiraz · ${card.disputesLost} kez alıcı haklı` : undefined,
    },
    {
      key: 'puan',
      label: 'Satıcı puanı',
      value: card.rating ? card.rating.average.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—',
      note: card.rating ? `${card.rating.count} değerlendirme` : 'Henüz değerlendirme yok',
    },
  ]
  return <KpiStrip items={items} label="Satıcı karnesi" />
}

/** Karar #93 · ilanları sitedeki gibi fotoğraflı kartlar (en yeni 6); tıklayınca yönetimdeki ilan sayfası */
function ListingShelf({ userId }: { userId: string }) {
  const listings = useAdminListings({ q: '', status: undefined, ownerId: userId, page: 1 })
  const items = listings.data?.items.slice(0, 6) ?? []
  if (listings.isSuccess && items.length === 0) return null
  return (
    <Panel
      title="İlanları"
      hint={listings.data ? `${listings.data.total} ilan` : undefined}
      action={<PanelLink to={`/yonetim/ilanlar?durum=tumu&sahip=${userId}`}>Tümü</PanelLink>}
    >
      <ul className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 xl:grid-cols-6">
        {listings.isPending
          ? Array.from({ length: 6 }, (_, i) => <li key={i} className="aspect-[3/4] animate-pulse rounded-lg bg-muted" />)
          : items.map((l) => (
              <li key={l.id}>
                <Link
                  to={`/yonetim/ilanlar/${l.id}`}
                  className="admin-lift block overflow-hidden rounded-lg bg-card ring-1 ring-border focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="block aspect-square bg-muted">
                    {l.coverThumbUrl && <img src={l.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />}
                  </span>
                  <span className="block space-y-1 p-2.5">
                    <span className="block truncate text-[0.8125rem] font-medium">{l.title || 'Başlıksız ilan'}</span>
                    <span className="block text-sm font-bold tabular-nums">{formatPrice(l.price, l.currency)}</span>
                    <ListingPill status={l.status} />
                  </span>
                </Link>
              </li>
            ))}
      </ul>
    </Panel>
  )
}

const LISTING_TONE: Partial<Record<ListingStatus, Tone>> = {
  PUBLISHED: 'success',
  PENDING_REVIEW: 'warning',
  REJECTED: 'danger',
  REMOVED: 'danger',
  COMPLETED: 'info',
}
function ListingPill({ status }: { status: ListingStatus }) {
  return <Pill tone={LISTING_TONE[status] ?? 'muted'}>{LISTING_STATUS_LABELS[status]}</Pill>
}

/** Hesap bilgisi: küçük gri etiket, altında değer (ızgaranın hücreleri ince çizgiyle ayrılır). */
function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 border-b px-4 py-3 text-sm last:border-b-0 sm:px-5 sm:[&:nth-last-child(-n+2)]:border-b-0 xl:[&:nth-last-child(-n+3)]:border-b-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Yükleniyor">
      <div className="flex items-center gap-4">
        <span className="size-14 animate-pulse rounded-full bg-muted" />
        <span className="flex-1 space-y-2">
          <span className="block h-5 w-48 animate-pulse rounded bg-muted" />
          <span className="block h-3.5 w-64 animate-pulse rounded bg-muted/70" />
        </span>
      </div>
      <div className="h-36 animate-pulse admin-box" />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="h-40 animate-pulse admin-box" />
        <div className="h-40 animate-pulse admin-box" />
      </div>
    </div>
  )
}

/** Bozuk kimlik (400) veya olmayan kullanıcı (404): ikisi de "bulunamadı". */
const isMissing = (e: Error) => e instanceof ApiRequestError && (e.status === 404 || e.status === 400)
