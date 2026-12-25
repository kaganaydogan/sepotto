import { Link, useLocation } from 'react-router'
import { ShieldAlertIcon, ShieldCheckIcon, UsersIcon } from 'lucide-react'
import {
  ACCOUNT_REQUEST_LABELS,
  ADMIN_USER_SORTS,
  defaultUserSort,
  roleName,
  type AdminUserListRow,
  type AdminUserSort,
  type UserStatus,
} from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { UserAvatar } from '@/components/user-avatar'
import { readDayRange } from '@/features/admin/days'
import { Check, fullName } from '@/features/admin/desk'
import { DayRange, DeskSearch, GoCell, ListDesk, SortBox, useListParams } from '@/features/admin/desk-list'
import { Breadcrumb } from '@/features/admin/page-parts'
import { Ago } from '@/features/admin/ui'
import { formatDate, formatDateTime } from './format'
import { UserStatusText } from './parts'
import { useAdminUsers } from './queries'

/** URL'deki sekme adı ↔ hesap durumu. "ekip" → yönetim ekibi, "tumu" → filtre yok. */
const TABS: { slug: string; status?: UserStatus; label: string }[] = [
  { slug: 'aktif', status: 'ACTIVE', label: 'Aktif' },
  { slug: 'bekleyen', status: 'PENDING', label: 'Doğrulama bekleyen' },
  { slug: 'askida', status: 'SUSPENDED', label: 'Askıda' },
  { slug: 'dondurulan', status: 'FROZEN', label: 'Dondurulan' },
  { slug: 'reddedilen', status: 'REJECTED', label: 'Reddedilen' },
  { slug: 'silinen', status: 'DELETED', label: 'Silinen' },
  { slug: 'ekip', label: 'Ekip' },
  { slug: 'tumu', label: 'Tümü' },
]
const SORTS: Record<AdminUserSort, string> = { yeni: 'En yeni', eski: 'En eski', ad: 'Ada göre' }

/** Detaydan "Kullanıcılar"a dönülünce aynı sekme/arama/sayfa açılsın diye listenin adresi taşınır. */
export interface UserListState {
  listSearch: string
}

/** Yönetim › Kullanıcılar (`user.view`) */
export function AdminUsersPage() {
  const { params, page, hrefWith, hrefForPage, go } = useListParams()
  const location = useLocation()
  const tab = TABS.find((t) => t.slug === params.get('durum')) ?? TABS[0]
  const staff = tab.slug === 'ekip'
  // Karar #110 · yalnız Ekip sekmesinde ve Sistem Yöneticisinde
  const isAdmin = useMe().data?.role === 'ADMIN'
  const noTwoFactor = staff && isAdmin && params.get('koruma') === 'yok'
  const q = params.get('ara')?.trim() ?? ''
  const openRequest = params.get('talep') === '1'
  const days = readDayRange(params)
  const sort = ADMIN_USER_SORTS.find((s) => s === params.get('sirala'))
  const users = useAdminUsers({ q, status: tab.status, staff, noTwoFactor, openRequest, from: days.from, to: days.to, sort, page })
  const counts = users.data?.counts
  const filtered = !!q || openRequest || noTwoFactor || !!days.label
  const unprotected = users.data?.staffWithoutTwoFactor ?? 0

  const countOf = (t: (typeof TABS)[number]) =>
    !counts
      ? undefined
      : t.slug === 'ekip'
        ? users.data?.staffCount
        : t.status
          ? counts[t.status]
          : Object.values(counts).reduce((a, b) => a + b, 0)

  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Kullanıcılar' }]} />
      <ListDesk
        title="Kullanıcılar"
        tabsLabel="Hesap durumu"
        tabs={TABS.map((t) => ({
          key: t.slug,
          label: t.label,
          href: hrefWith({ durum: t === TABS[0] ? null : t.slug, koruma: null }),
          active: t === tab,
          count: countOf(t),
        }))}
        tools={
          <>
            <label className="dk-toggle">
              <Check checked={openRequest} onChange={(e) => go({ talep: e.target.checked ? '1' : null })} />
              Açık hesap talebi olanlar
            </label>
            {staff && isAdmin && (unprotected > 0 || noTwoFactor) && (
              <label className="dk-toggle">
                <Check checked={noTwoFactor} onChange={(e) => go({ koruma: e.target.checked ? 'yok' : null })} />
                İki adımlı girişi olmayanlar <b>{unprotected}</b>
              </label>
            )}
            <DeskSearch value={q} onSearch={(v) => go({ ara: v })} label="Ad, soyad veya e-posta ile ara" placeholder="Ad veya e-posta" />
            <DayRange label="Kayıt günü" from={days.from} to={days.to} onChange={(bas, bit) => go({ bas, bit })} />
          </>
        }
        sort={<SortBox value={sort} fallback={defaultUserSort(tab.status)} options={SORTS} onChange={(v) => go({ sirala: v })} />}
        chips={days.label ? [{ key: 'gun', label: `Kayıt: ${days.label}`, href: hrefWith({ bas: null, bit: null }) }] : []}
        clearHref={filtered ? hrefWith({ ara: null, talep: null, koruma: null, bas: null, bit: null }) : undefined}
        query={users}
        empty={noTwoFactor ? 'Bütün ekip iki adımlı girişi kurmuş' : tab.status === 'PENDING' ? 'Doğrulama bekleyen kayıt yok' : `"${tab.label}" durumunda hesap yok`}
        emptyIcon={UsersIcon}
        unit="kişi"
        page={page}
        hrefForPage={hrefForPage}
      >
        <UserTable items={users.data?.items ?? []} listSearch={location.search} />
      </ListDesk>
    </>
  )
}

function UserTable({ items, listSearch }: { items: AdminUserListRow[]; listSearch: string }) {
  const state: UserListState = { listSearch }
  // Ekip sekmesinde (Sistem Yöneticisi): kim korumalı
  const seesTwoFactor = items.length > 0 && items.every((u) => u.twoFactor !== null)
  const seesOrders = items.some((u) => u.orders !== null)
  return (
    <table className="dk-table dk-tight">
      <thead>
        <tr>
          <th>Kullanıcı</th>
          <th>Rol</th>
          {seesTwoFactor && <th>İki adımlı giriş</th>}
          <th className="dk-num">İlan</th>
          {seesOrders && (
            <>
              <th className="dk-num">Satış</th>
              <th className="dk-num">Sipariş</th>
            </>
          )}
          <th>Kayıt</th>
          <th>Durum</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {items.map((u) => (
          <tr key={u.id} className="dk-row" data-mark={u.openRequest ? 'gold' : undefined}>
            <td className="dk-main-item dk-two dk-full">
              <span className="dk-item">
                <UserAvatar firstName={u.firstName} lastName={u.lastName} size="sm" />
                <span>
                  <Link to={`/yonetim/kullanicilar/${u.id}`} state={state} data-row>
                    <b>{fullName(u)}</b>
                  </Link>
                  <small>{u.email}</small>
                </span>
              </span>
            </td>
            <td className={u.role === 'MEMBER' ? 'dk-zero' : 'font-semibold'}>{roleName(u)}</td>
            {seesTwoFactor && (
              <td>
                <TwoFactorText on={u.twoFactor === true} />
              </td>
            )}
            <Count n={u.listings} />
            {seesOrders && (
              <>
                <Count n={u.sales ?? 0} />
                <Count n={u.orders ?? 0} />
              </>
            )}
            <td className="dk-two" title={formatDateTime(u.createdAt)}>
              {formatDate(u.createdAt)}
              <Since iso={u.createdAt} />
            </td>
            <td className="dk-two">
              <UserStatusText status={u.status} />
              {u.openRequest && <small className="dk-warnish font-semibold">{ACCOUNT_REQUEST_LABELS[u.openRequest]} var</small>}
            </td>
            <GoCell />
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TwoFactorText({ on }: { on: boolean }) {
  const Icon = on ? ShieldCheckIcon : ShieldAlertIcon
  return (
    <span className="dk-shield" data-on={on || undefined}>
      <Icon aria-hidden />
      {on ? 'Açık' : 'Kurulmadı'}
    </span>
  )
}

const Count = ({ n }: { n: number }) => <td className={`dk-num dk-hide-2 ${n === 0 ? 'dk-zero' : ''}`}>{n}</td>

/** Son 30 gündeyse "3 gün önce"; daha eskide tarih zaten üstte yazar */
function Since({ iso }: { iso: string }) {
  if (new Date(iso).getTime() < monthAgo()) return null
  return (
    <small>
      <Ago iso={iso} />
    </small>
  )
}
const monthAgo = () => Date.now() - 30 * 24 * 60 * 60 * 1000
