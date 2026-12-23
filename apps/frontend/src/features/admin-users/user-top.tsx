import { roleName, type AdminUserDetail } from '@sepotto/shared'
import { useMe } from '@/features/auth/use-me'
import { useCan } from '@/features/admin/can'
import { fullName } from '@/features/admin/desk'
import { DeskTabs, type DeskTab } from '@/features/admin/desk-list'
import { shortDayTime } from '@/features/admin-orders/parts'
import { UserAvatar } from '@/components/user-avatar'
import { formatDate, formatDateTime } from './format'
import { UserStatusText } from './parts'

export const USER_SECTIONS = ['bilgiler', 'ilanlar', 'siparisler', 'guvenlik', 'gecmis', 'yetkiler'] as const
export type UserSection = (typeof USER_SECTIONS)[number]

/** Kişi sayfasının açılabilen bölümleri (karar #104, #105): yetkisi olmayana sekmesi görünmez */
export function useUserSections(user: AdminUserDetail): UserSection[] {
  const may = useCan()
  const isAdmin = useMe().data?.role === 'ADMIN'
  const open: Record<UserSection, boolean> = {
    bilgiler: true,
    ilanlar: may('listing.view'),
    siparisler: may('order.view'),
    guvenlik: user.sessions !== null && user.status !== 'DELETED',
    gecmis: true,
    yetkiler: isAdmin && user.role !== 'MEMBER',
  }
  return USER_SECTIONS.filter((s) => open[s])
}

/** Bütün bölümlerde aynı kalan üst kısım: kim, durumu, düğmeler, sayılar, sekmeler */
export function UserTop({
  user,
  section,
  state,
  action,
  filter,
}: {
  user: AdminUserDetail
  section: UserSection
  state?: unknown
  action?: React.ReactNode
  filter?: React.ReactNode
}) {
  const sections = useUserSections(user)
  const a = user.activity
  const LABELS: Record<UserSection, Pick<DeskTab, 'label' | 'count'>> = {
    bilgiler: { label: 'Bilgiler' },
    ilanlar: { label: 'İlanları', count: a.listings },
    siparisler: { label: 'Siparişleri', count: (a.sales ?? 0) + (a.orders ?? 0) },
    guvenlik: { label: 'Güvenlik' },
    gecmis: { label: 'Geçmiş' },
    yetkiler: { label: 'Yetkiler' },
  }
  const cells: { k: string; v: React.ReactNode; note?: string; bad?: boolean; title?: string }[] = [
    { k: 'Yayındaki ilan', v: a.published.toLocaleString('tr-TR') },
    ...(a.sales === null ? [] : [{ k: 'Satış', v: a.sales.toLocaleString('tr-TR') }]),
    ...(a.orders === null ? [] : [{ k: 'Sipariş', v: a.orders.toLocaleString('tr-TR') }]),
    ...(a.reports === null ? [] : [{ k: 'Hakkında şikâyet', v: a.reports.toLocaleString('tr-TR'), bad: a.reports > 0 }]),
    {
      k: 'Son giriş',
      v: user.lastLogin ? shortDayTime(user.lastLogin.at) : 'Hiç girmedi',
      note: user.lastLogin?.device?.replace(' · ', ', '),
      title: user.lastLogin ? formatDateTime(user.lastLogin.at) : undefined,
    },
    { k: 'Kayıt', v: formatDate(user.createdAt), title: formatDateTime(user.createdAt) },
  ]
  return (
    <div className="dk-top">
      <header className="dk-head">
        <UserAvatar firstName={user.firstName} lastName={user.lastName} />
        <div>
          <h1>{fullName(user)}</h1>
          <p>
            <UserStatusText status={user.status} />
            <span>
              {user.role !== 'MEMBER' && <b>{roleName(user)}, </b>}
              {user.email}
            </span>
          </p>
        </div>
        <div className="dk-head-acts">{action}</div>
      </header>
      <dl className="dk-glance">
        {cells.map((c) => (
          <div key={c.k} title={c.title}>
            <dt>{c.k}</dt>
            <dd>
              <b className={c.bad ? 'dk-soon' : undefined}>{c.v}</b>
              {c.note && <span>{c.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className="dk-tabrow">
        <DeskTabs
          label="Bölümler"
          tabs={sections.map((s) => ({ key: s, ...LABELS[s], href: s === 'bilgiler' ? '?' : `?bolum=${s}`, active: s === section }))}
          state={state}
          replace
        />
        {filter}
      </div>
    </div>
  )
}
