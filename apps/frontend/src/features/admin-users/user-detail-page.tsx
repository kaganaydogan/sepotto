import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import { ArrowUpRightIcon, BanIcon, LockIcon, PackageIcon, RotateCcwIcon, TagIcon, UserCogIcon, UserPlusIcon } from 'lucide-react'
import {
  ACCOUNT_REQUEST_LABELS,
  AUDIT_ACTION_LABELS,
  USER_ACTION_LABELS,
  USER_ACTION_PERMISSION,
  availableUserActions,
  formatPrice,
  roleChangeBlock,
  roleName,
  type AdminUserDetail,
  type UserAction,
  type UserAuditEntry,
} from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { useMe } from '@/features/auth/use-me'
import { useCan } from '@/features/admin/can'
import { DeskButton, useDeskDialogs } from '@/features/admin/desk'
import { Band, DetailState, FactGrid } from '@/features/admin/desk-detail'
import { GoCell } from '@/features/admin/desk-list'
import { Breadcrumb, EmptyState, LoadError } from '@/features/admin/page-parts'
import { ListingStatusPill, ListingThumb } from '@/features/admin-listings/listings-page'
import { useAdminListings } from '@/features/admin-listings/queries'
import { ItemThumb, PackageStatusPill, shortDayTime, tl } from '@/features/admin-orders/parts'
import { useAdminOrders } from '@/features/admin-orders/queries'
import { RoleDialog } from '@/features/admin-staff/dialogs'
import { UserPermissionsDesk } from '@/features/admin-staff/user-permissions'
import { AccountDialog } from './decision-dialog'
import { DeletionDecision, RegistrationDecision } from './decisions'
import { formatDateTime } from './format'
import { useAdminUser } from './queries'
import { UserSecurity } from './user-security'
import { USER_SECTIONS, UserTop, useUserSections } from './user-top'
import type { UserListState } from './users-page'

/** Karar #78, #105 · kişi sayfası: üstte kim olduğu ve sayıları, bölümler sekmede, sağda bekleyen karar ya da son işlemler */
export function AdminUserDetailPage() {
  const { id = '' } = useParams()
  const state = useLocation().state as UserListState | null
  const listSearch = state?.listSearch
  // Yalnız "?durum=..." biçimindeki değer kabul edilir; başka bir şey gelirse düz listeye dönülür
  const listHref = `/yonetim/kullanicilar${typeof listSearch === 'string' && listSearch.startsWith('?') ? listSearch : ''}`
  const user = useAdminUser(id)
  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Yönetim', to: '/yonetim' },
          { label: 'Kullanıcılar', to: listHref },
          { label: user.data ? `${user.data.firstName} ${user.data.lastName}` : 'Kullanıcı' },
        ]}
      />
      {user.data ? (
        <User key={id} user={user.data} state={state} />
      ) : (
        <DetailState
          error={user.error}
          retry={() => void user.refetch()}
          missing="Kullanıcı bulunamadı"
          backHref={listHref}
          backLabel="Kullanıcılara dön"
        />
      )}
    </>
  )
}

function User({ user, state }: { user: AdminUserDetail; state: unknown }) {
  const me = useMe().data
  const may = useCan()
  const [params] = useSearchParams()
  const dialogs = useDeskDialogs()
  const sections = useUserSections(user)
  const asked = USER_SECTIONS.find((s) => s === params.get('bolum'))
  const section = asked && sections.includes(asked) ? asked : 'bilgiler'

  if (section === 'yetkiler') return <UserPermissionsDesk user={user} isSelf={me?.id === user.id} state={state} />

  // Durum izin verse de kişinin yetkisi olmayan işlemin düğmesi görünmez (karar #104)
  const actions = me ? availableUserActions(user, me).filter((a) => may(USER_ACTION_PERMISSION[a])) : []
  // Karar #94 · rol: aktif, açık talebi olmayan, kendisi olmayan hesapta (sunucu ayrıca son yöneticiyi ve doğrulamayı denetler)
  const canChangeRole = me?.role === 'ADMIN' && roleChangeBlock(user, me.id) === null
  const open = (action: UserAction) =>
    dialogs.show((close) => <AccountDialog user={user} action={action as 'SUSPEND' | 'ACTIVATE'} onClose={close} />)

  const notice =
    me?.id === user.id
      ? 'Kendi durumunuzu değiştiremezsiniz'
      : user.role === 'ADMIN' && user.status === 'ACTIVE' && may('user.suspend')
        ? 'Yönetici askıya alınamaz, önce rolü değişir'
        : null
  // Söylenecek bir şey yoksa sağ bölme açılmaz, içerik ekranı doldurur
  const quiet = user.history.length === 0 && user.openRequests.length === 0 && !user.statusReason
  const side = quiet ? null : <Aside user={user} />
  const pending = actions.includes('APPROVE')
  const deletion = user.deletion && may('user.deletion') && user.id !== me?.id ? user.deletion : null

  return (
    <div className={cn('dk dk-topped dk-order', (side || pending || deletion) && 'dk-main-side')} data-detail>
      <UserTop
        user={user}
        section={section}
        state={state}
        action={
          <>
            {notice && (
              <span className="dk-lock">
                <LockIcon aria-hidden />
                {notice}
              </span>
            )}
            {user.status === 'ACTIVE' && (
              <a href={`/satici/${user.sellerHandle}`} target="_blank" rel="noopener noreferrer" className="dk-btn">
                Satıcı sayfası
                <ArrowUpRightIcon aria-hidden />
                <span className="sr-only"> (sitede, yeni sekmede açılır)</span>
              </a>
            )}
            {actions.includes('SUSPEND') && (
              <DeskButton className="dk-red" onClick={() => open('SUSPEND')}>
                <BanIcon aria-hidden /> {USER_ACTION_LABELS.SUSPEND}
              </DeskButton>
            )}
            {canChangeRole && (
              <DeskButton
                onClick={() =>
                  dialogs.show((close) => (
                    <RoleDialog person={user} role={user.role} unverified={user.emailVerifiedAt === null} onClose={close} />
                  ))
                }
              >
                {user.role === 'MEMBER' ? <UserPlusIcon aria-hidden /> : <UserCogIcon aria-hidden />}
                {user.role === 'MEMBER' ? 'Ekibe al' : 'Rolü değiştir'}
              </DeskButton>
            )}
            {actions.includes('ACTIVATE') && (
              <DeskButton kind="main" onClick={() => open('ACTIVATE')}>
                <RotateCcwIcon aria-hidden /> {USER_ACTION_LABELS.ACTIVATE}
              </DeskButton>
            )}
          </>
        }
      />
      <section className="dk-main" aria-label="Kişi">
        <div className="dk-body">
          <div key={section} className="dk-order-body">
            {section === 'bilgiler' && <Info user={user} />}
            {section === 'ilanlar' && <Listings userId={user.id} />}
            {section === 'siparisler' && <Orders userId={user.id} />}
            {section === 'guvenlik' && <UserSecurity user={user} />}
            {section === 'gecmis' && (
              <>
                <Log entries={user.history} />
                {user.history.length > 0 && may('audit.view') && <MoreLink to={`/yonetim/islem-gecmisi?hedef=${user.id}`}>İşlem geçmişinde aç</MoreLink>}
              </>
            )}
          </div>
          {side && <div className="dk-narrow dk-context">{side}</div>}
        </div>
      </section>
      {pending ? (
        <RegistrationDecision user={user} context={side} />
      ) : deletion ? (
        <DeletionDecision user={user} deletion={deletion} context={side} />
      ) : (
        side && (
          <aside className="dk-side dk-wide-only" aria-label="Son işlemler">
            <div className="dk-side-body dk-flush">{side}</div>
          </aside>
        )
      )}
      {dialogs.host}
    </div>
  )
}

// ───────────────────────── Sağ bölme ─────────────────────────

function Aside({ user }: { user: AdminUserDetail }) {
  const reason = user.statusReason && (user.status === 'REJECTED' || user.status === 'SUSPENDED') ? user.statusReason : null
  return (
    <>
      {reason && (
        <Band title={user.status === 'REJECTED' ? 'Ret gerekçesi' : 'Askı gerekçesi'} aside={<span>yalnız yönetim görür</span>}>
          <p className="dk-verdict whitespace-pre-line">{reason}</p>
        </Band>
      )}
      {user.openRequests.length > 0 && (
        <Band title="Hesap talebi">
          <ol className="dk-timeline">
            {user.openRequests.map((r) => (
              <li key={r.id} data-staff>
                <b>{ACCOUNT_REQUEST_LABELS[r.type]}</b>
                {r.note && <p>{r.note}</p>}
                <small>{formatDateTime(r.createdAt)}</small>
              </li>
            ))}
          </ol>
        </Band>
      )}
      {user.history.length > 0 && (
        <Band title="Son işlemler">
          <Log entries={user.history.slice(0, 6)} />
        </Band>
      )}
    </>
  )
}

/** Hesaba yapılan yönetim işlemleri: ne, ayrıntısı, gerekçesi, yapan */
function Log({ entries }: { entries: UserAuditEntry[] }) {
  if (entries.length === 0) return <p className="dk-empty">Henüz işlem yok</p>
  return (
    <ol className="dk-timeline">
      {entries.map((e) => (
        <li key={e.id} data-staff>
          <b data-bad={e.action === 'user.suspend' || e.action === 'user.reject' || undefined}>
            {AUDIT_ACTION_LABELS[e.action] ?? e.action}
          </b>
          {e.detail && <p>{e.detail}</p>}
          {e.reason && <p>{e.reason}</p>}
          <small>
            {e.actor.name}, <time dateTime={e.createdAt}>{formatDateTime(e.createdAt)}</time>
          </small>
        </li>
      ))}
    </ol>
  )
}

function MoreLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <p className="dk-more-link">
      <Link to={to}>{children}</Link>
    </p>
  )
}

// ───────────────────────── Bilgiler ─────────────────────────

function Info({ user }: { user: AdminUserDetail }) {
  const may = useCan()
  const none = (text: string) => <span className="dk-zero">{text}</span>
  return (
    <>
      <Band title="Hesap">
        <FactGrid
          facts={[
            { label: 'E-posta', value: user.email },
            {
              label: 'Doğrulama',
              value: user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt) : none('E-postası doğrulanmadı'),
            },
            { label: 'Telefon', value: user.phone ?? none('Girilmemiş') },
            { label: 'Rol', value: roleName(user) },
            { label: 'Kayıt', value: formatDateTime(user.createdAt) },
            { label: 'Son güncelleme', value: formatDateTime(user.updatedAt) },
          ]}
        />
      </Band>
      {user.seller && <SellerCard card={user.seller} />}
      {may('order.view') && <LatestOrders userId={user.id} />}
    </>
  )
}

const pct = (r: number | null) => (r === null ? '—' : `%${Math.round(r * 100)}`)

/** Karar #92 · satıcı karnesi: zamanında kargo sitenin aynı süredeki oranıyla yan yana; zayıf değer kırmızı */
function SellerCard({ card }: { card: NonNullable<AdminUserDetail['seller']> }) {
  const cells: { k: string; v: string; note: string; bad?: boolean }[] = [
    {
      k: 'Satış',
      v: card.sales.toLocaleString('tr-TR'),
      note: card.openToShip > 0 ? `${card.openToShip} paket kargo bekliyor` : 'Kargo bekleyen yok',
    },
    {
      k: 'Zamanında kargo',
      v: pct(card.onTimeRate),
      note: card.siteOnTimeRate !== null ? `Site ortalaması ${pct(card.siteOnTimeRate)}` : 'Karşılaştırma yok',
      bad: card.onTimeRate !== null && card.onTimeRate < 0.9,
    },
    {
      k: 'Satıcının iptali',
      v: card.sellerCancels.toLocaleString('tr-TR'),
      note: card.lateCancels > 0 ? `${card.lateCancels} geç kaldığı için` : 'Geç kalma yok',
    },
    {
      k: 'İade oranı',
      v: pct(card.returnRate),
      note: card.disputes > 0 ? `${card.disputes} anlaşmazlık, ${card.disputesLost} kez alıcı haklı` : 'Anlaşmazlık yok',
      bad: card.returnRate !== null && card.returnRate > 0.2,
    },
    {
      k: 'Satıcı puanı',
      v: card.rating ? card.rating.average.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—',
      note: card.rating ? `${card.rating.count} değerlendirme` : 'Değerlendirme yok',
    },
  ]
  return (
    <Band title="Satıcı karnesi" aside={<span>son {card.days} gün</span>}>
      <dl className="dk-card">
        {cells.map((c) => (
          <div key={c.k}>
            <dt>{c.k}</dt>
            <dd data-bad={c.bad || undefined}>{c.v}</dd>
            <dd>{c.note}</dd>
          </div>
        ))}
      </dl>
    </Band>
  )
}

// ───────────────────────── Siparişleri ve ilanları ─────────────────────────

const useOrdersOf = (userId: string) =>
  useAdminOrders({
    q: '',
    asama: undefined,
    sirala: undefined,
    dikkat: undefined,
    kullanici: userId,
    from: undefined,
    to: undefined,
    page: 1,
  })

function LatestOrders({ userId }: { userId: string }) {
  const items = useOrdersOf(userId).data?.items ?? []
  if (items.length === 0) return null
  return (
    <Band title="Son siparişler" aside={items.length > 4 && <Link to="?bolum=siparisler">Tümü</Link>}>
      <OrderRows items={items.slice(0, 4)} userId={userId} />
    </Band>
  )
}

function Orders({ userId }: { userId: string }) {
  const orders = useOrdersOf(userId)
  if (orders.isError) return <LoadError message={orders.error.message} onRetry={() => void orders.refetch()} />
  if (!orders.data) return <Waiting />
  if (orders.data.items.length === 0) return <EmptyState icon={PackageIcon} title="Siparişi yok" />
  return (
    <>
      <OrderRows items={orders.data.items} userId={userId} head />
      <MoreLink to={`/yonetim/siparisler?kullanici=${userId}`}>Siparişler ekranında aç</MoreLink>
    </>
  )
}

function OrderRows({
  items,
  userId,
  head,
}: {
  items: NonNullable<ReturnType<typeof useOrdersOf>['data']>['items']
  userId: string
  head?: boolean
}) {
  return (
    <table className="dk-table">
      <thead className={head ? undefined : 'sr-only'}>
        <tr>
          <th>Sipariş</th>
          <th>Karşı taraf</th>
          <th className="dk-num">Tutar</th>
          <th>Durum</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {items.map((r) => {
          const sold = r.seller.id === userId
          return (
            <tr key={r.id} className="dk-row">
              <td className="dk-main-item dk-two dk-full">
                <span className="dk-item">
                  <ItemThumb url={r.thumbUrl} className="size-9.5 rounded-[5px] ring-0" />
                  <span>
                    <Link to={`/yonetim/siparisler/${r.orderNumber}#paket-${r.id}`} data-row aria-label={`${r.orderNumber}, ${r.title}`}>
                      <b>{r.title}</b>
                    </Link>
                    <small>
                      {r.orderNumber}, {shortDayTime(r.createdAt)}
                    </small>
                  </span>
                </span>
              </td>
              <td className="dk-two">
                <span className="dk-cut block">{sold ? r.buyer.fullName : r.seller.fullName}</span>
                <small>{sold ? 'Alıcı' : 'Satıcı'}</small>
              </td>
              <td className="dk-num">
                <b>{tl(r.paidTotal)}</b>
              </td>
              <td>
                <PackageStatusPill status={r.status} />
              </td>
              <GoCell />
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Listings({ userId }: { userId: string }) {
  const listings = useAdminListings({ q: '', status: undefined, ownerId: userId, page: 1 })
  if (listings.isError) return <LoadError message={listings.error.message} onRetry={() => void listings.refetch()} />
  if (!listings.data) return <Waiting />
  if (listings.data.items.length === 0) return <EmptyState icon={TagIcon} title="İlanı yok" />
  return (
    <>
      <table className="dk-table">
        <thead>
          <tr>
            <th>İlan</th>
            <th className="dk-num">Fiyat</th>
            <th>Son işlem</th>
            <th>Durum</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {listings.data.items.map((l) => (
            <tr key={l.id} className="dk-row">
              <td className="dk-main-item dk-two dk-full">
                <span className="dk-item">
                  <ListingThumb url={l.coverThumbUrl} />
                  <span>
                    <Link to={`/yonetim/ilanlar/${l.id}`} data-row>
                      <b>{l.title || 'Başlıksız ilan'}</b>
                    </Link>
                    <small>
                      No {l.number}
                      {l.categoryPath && `, ${l.categoryPath.split(' › ').at(-1)}`}
                    </small>
                  </span>
                </span>
              </td>
              <td className="dk-num">
                <b>{formatPrice(l.price, l.currency)}</b>
              </td>
              <td>{shortDayTime(l.updatedAt)}</td>
              <td>
                <ListingStatusPill status={l.status} />
              </td>
              <GoCell />
            </tr>
          ))}
        </tbody>
      </table>
      <MoreLink to={`/yonetim/ilanlar?durum=tumu&sahip=${userId}`}>İlanlar ekranında aç</MoreLink>
    </>
  )
}

function Waiting() {
  return (
    <div className="dk-loading" aria-busy="true" aria-label="Yükleniyor">
      <i />
      <i />
      <i />
    </div>
  )
}
