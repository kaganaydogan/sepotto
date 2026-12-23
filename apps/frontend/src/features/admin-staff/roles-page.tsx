import { useNavigate, useParams, useSearchParams, Link } from 'react-router'
import { ChevronLeftIcon, Columns3Icon, InboxIcon, LockIcon, PlusIcon, ShieldPlusIcon } from 'lucide-react'
import { PERMISSIONS, type StaffMember, type StaffRoleView, type StaffRolesResponse } from '@sepotto/shared'
import { DeskButton, useDeskDialogs } from '@/features/admin/desk'
import { Breadcrumb, LoadError } from '@/features/admin/page-parts'
import { CompareRoles } from './compare-roles'
import { RoleFormDialog } from './dialogs'
import { ExtrasTable, RequestsTable } from './extras-tables'
import { useStaffMembers, useStaffRoles } from './queries'
import { AdminRole, RoleEditor } from './role-editor'

/** Sistem Yöneticisi listede sabit bir roldür (kaydı yok): her yetkiye sahip, değişmez */
const ADMIN_ID = 'yonetici'
const ROLES_PATH = '/yonetim/roller'
type View = 'karsilastir' | 'ozel' | 'istekler'
const VIEWS: readonly string[] = ['karsilastir', 'ozel', 'istekler'] satisfies View[]

/** Karar #104, #105 · Yönetim › Roller ve yetkiler (yalnız Sistem Yöneticisi). `?gorunum=` öteki üç görünümü açar. */
export function AdminRolesPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const roles = useStaffRoles()
  const members = useStaffMembers()

  const gorunum = params.get('gorunum')
  const view = !id && gorunum && VIEWS.includes(gorunum) ? (gorunum as View) : null
  const failed = !roles.data && roles.isError ? roles : !members.data && members.isError ? members : null
  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Roller ve yetkiler' }]} />
      {roles.data && members.data ? (
        <RolesDesk data={roles.data} members={members.data} id={id} view={view} ended={params.get('durum') === 'biten'} />
      ) : failed ? (
        <div className="dk">
          <LoadError message={failed.error!.message} onRetry={() => void failed.refetch()} />
        </div>
      ) : (
        <div className="dk dk-three" aria-busy="true" aria-label="Yükleniyor">
          <div className="dk-list animate-pulse" />
          <div className="animate-pulse" />
          <div className="dk-side animate-pulse" />
        </div>
      )}
    </>
  )
}

function RolesDesk({
  data,
  members,
  id,
  view,
  ended,
}: {
  data: StaffRolesResponse
  members: StaffMember[]
  id: string | undefined
  view: View | null
  ended: boolean
}) {
  const navigate = useNavigate()
  const dialogs = useDeskDialogs()
  const { roles } = data
  const role = view ? undefined : id ? roles.find((r) => r.id === id) : roles[0]
  const isAdminRole = id === ADMIN_ID
  const addRole = (copyOf?: StaffRoleView) =>
    dialogs.show((close) => (
      <RoleFormDialog roles={roles} copyOf={copyOf} onClose={close} onCreated={(r) => void navigate(`${ROLES_PATH}/${r.id}`)} />
    ))
  const extraCount = members.reduce((n, m) => n + m.extras.length, 0)
  // Telefonda önce liste görünür; rol ya da görünüm seçilince ayrıntı
  const detail = id !== undefined || view !== null
  const back = (
    <Link to={ROLES_PATH} className="dk-back">
      <ChevronLeftIcon aria-hidden />
      Roller
    </Link>
  )

  return (
    <div className={`dk ${role || isAdminRole ? 'dk-three' : 'dk-list-main'}`} data-detail={detail || undefined}>
      <nav className="dk-list" aria-label="Roller">
        <header>
          <h1>Roller</h1>
          <DeskButton kind="main" size="sm" onClick={() => addRole()}>
            <PlusIcon aria-hidden />
            Yeni rol
          </DeskButton>
        </header>
        <div className="dk-items">
          {roles.map((r) => (
            <RoleLink key={r.id} id={r.id} name={r.name} people={r.members} permissions={r.permissions.length} active={role?.id === r.id} />
          ))}
          <RoleLink id={ADMIN_ID} name="Sistem Yöneticisi" people={data.admins} permissions={PERMISSIONS.length} active={isAdminRole} locked />
        </div>
        <div className="dk-links">
          <Link to={`${ROLES_PATH}?gorunum=karsilastir`} aria-current={view === 'karsilastir' ? 'page' : undefined}>
            <Columns3Icon aria-hidden />
            <b>Rolleri karşılaştır</b>
          </Link>
        </div>
        <h2>Kişiye özel</h2>
        <div className="dk-links">
          <Link to={`${ROLES_PATH}?gorunum=ozel`} aria-current={view === 'ozel' ? 'page' : undefined}>
            <ShieldPlusIcon aria-hidden />
            <b>Verilen yetkiler</b>
            {extraCount > 0 && <span>{extraCount}</span>}
          </Link>
          <Link to={`${ROLES_PATH}?gorunum=istekler`} aria-current={view === 'istekler' ? 'page' : undefined}>
            <InboxIcon aria-hidden />
            <b>Yetki istekleri</b>
            {data.requests > 0 && <span className="dk-alert">{data.requests}</span>}
          </Link>
        </div>
      </nav>

      {view === 'karsilastir' ? (
        <CompareRoles roles={roles} admins={data.admins} members={members} back={back} />
      ) : view === 'ozel' ? (
        <ExtrasTable key={String(ended)} ended={ended} count={extraCount} dialogs={dialogs} back={back} />
      ) : view === 'istekler' ? (
        <RequestsTable key={String(ended)} ended={ended} count={data.requests} dialogs={dialogs} back={back} />
      ) : role ? (
        <RoleEditor key={role.id} role={role} roles={roles} members={members} dialogs={dialogs} back={back} onCopy={() => addRole(role)} />
      ) : isAdminRole ? (
        <AdminRole members={members} dialogs={dialogs} back={back} />
      ) : (
        <section className="dk-main">
          <div className="dk-head">{back}</div>
          <p className="dk-empty dk-empty-lg">Rol bulunamadı</p>
        </section>
      )}
      {dialogs.host}
    </div>
  )
}

function RoleLink(p: { id: string; name: string; people: number; permissions: number; active: boolean; locked?: boolean }) {
  return (
    <Link to={`${ROLES_PATH}/${p.id}`} aria-current={p.active ? 'page' : undefined}>
      <b>
        {p.name}
        {p.locked && <LockIcon aria-label="Değiştirilemez" />}
      </b>
      <small>{p.people > 0 ? `${p.people} kişi` : 'Kimse yok'}</small>
      <span>{p.permissions} yetki</span>
    </Link>
  )
}
