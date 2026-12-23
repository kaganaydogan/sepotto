import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Columns3Icon, CopyIcon, EllipsisIcon, LockIcon, PencilIcon, Trash2Icon, Undo2Icon, UserCogIcon, UserPlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  PERMISSIONS,
  permissionLabel,
  staffRolePermissionsSchema,
  type StaffMember,
  type StaffRoleHistoryEntry,
  type StaffRoleView,
} from '@sepotto/shared'
import { DeskButton, UnsavedGuard, fullName, useSaveKey, type useDeskDialogs } from '@/features/admin/desk'
import { Ago } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { useMe } from '@/features/auth/use-me'
import { UserAvatar } from '@/components/user-avatar'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ChangeBar, ChangePane } from './change-pane'
import { AddPeopleDialog, DeleteRoleDialog, RoleDialog, RoleFormDialog } from './dialogs'
import { check, failure, usePermissionDraft, type PermissionSet } from './draft'
import { PermissionGrid } from './permission-grid'
import { useRoleHistory, useRolePermissions } from './queries'

type Dialogs = ReturnType<typeof useDeskDialogs>
const NONE: PermissionSet = new Set()
const ROLES_PATH = '/yonetim/roller'

/** Rolün yetkileri + sağda kişileri ve geçmişi; değişiklik başlayınca sağ bölme onaya döner */
export function RoleEditor({
  role,
  roles,
  members,
  dialogs,
  back,
  onCopy,
}: {
  role: StaffRoleView
  roles: StaffRoleView[]
  members: StaffMember[]
  dialogs: Dialogs
  back: React.ReactNode
  onCopy: () => void
}) {
  const navigate = useNavigate()
  const draft = usePermissionDraft(role.permissions, NONE)
  const save = useRolePermissions()
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const people = members.filter((m) => m.staffRole?.id === role.id)

  const discard = () => {
    draft.reset()
    setReason('')
    setErrors({})
    setProblem(null)
    setOpen(false)
  }
  const submit = async () => {
    setOpen(true)
    setProblem(null)
    const result = check(staffRolePermissionsSchema, { permissions: [...draft.now], version: role.version, reason })
    if (!result.data) {
      setErrors(result.errors)
      setProblem(result.errors.permissions ?? null)
      return
    }
    setErrors({})
    try {
      await save.mutateAsync({ id: role.id, body: result.data })
      toast.success(`${role.name} rolü güncellendi`)
      discard()
    } catch (e) {
      const f = failure(e)
      if (f) {
        setErrors(f.errors)
        setProblem(f.problem)
      }
    }
  }
  useSaveKey(draft.count > 0 && !save.isPending, () => void submit())

  /** Geçmişteki değişikliği tersine çevirir: yalnız taslağı hazırlar, gerekçe ve kaydetme kişide */
  const undo = (entry: StaffRoleHistoryEntry) => {
    const off = entry.added.filter((p) => draft.now.has(p))
    const on = entry.removed.filter((p) => !draft.now.has(p))
    if (off.length + on.length === 0) return void toast.info('Bu değişiklik zaten geri alınmış')
    draft.set(on, true, off)
    setReason(`${formatDateTime(entry.at)} değişikliği geri alındı`)
    setOpen(true)
  }

  return (
    <>
      <section className="dk-main" aria-labelledby="rol-adi">
        <header className="dk-head">
          {back}
          <div>
            <h2 id="rol-adi">{role.name}</h2>
            {role.description && <p>{role.description}</p>}
          </div>
          <DeskButton onClick={() => dialogs.show((close) => <RoleFormDialog role={role} roles={roles} onClose={close} />)}>
            <PencilIcon aria-hidden />
            Düzenle
          </DeskButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <DeskButton icon aria-label="Rol işlemleri">
                <EllipsisIcon aria-hidden />
              </DeskButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-52 p-1.5">
              <DropdownMenuItem className="px-2 py-2" onSelect={onCopy}>
                <CopyIcon aria-hidden />
                Kopyasını oluştur
              </DropdownMenuItem>
              <DropdownMenuItem asChild className="px-2 py-2">
                <Link to={`${ROLES_PATH}?gorunum=karsilastir`}>
                  <Columns3Icon aria-hidden />
                  Karşılaştır
                </Link>
              </DropdownMenuItem>
              {!role.builtIn && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    className="px-2 py-2"
                    onSelect={() =>
                      dialogs.show((close) => (
                        <DeleteRoleDialog
                          role={role}
                          roles={roles}
                          onClose={close}
                          onDeleted={(to) => void navigate(to ? `${ROLES_PATH}/${to}` : ROLES_PATH, { replace: true })}
                        />
                      ))
                    }
                  >
                    <Trash2Icon aria-hidden />
                    Rolü sil
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <div className="dk-body">
          <PermissionGrid draft={draft} locked={save.isPending} />
        </div>
        <ChangeBar count={draft.count} onDiscard={discard} onOpen={() => setOpen(true)} />
      </section>
      {draft.count > 0 ? (
        <ChangePane
          draft={draft}
          open={open}
          onOpenChange={setOpen}
          reason={reason}
          onReason={setReason}
          placeholder="Ör. İade itirazlarına da bakacaklar"
          errors={errors}
          problem={problem}
          busy={save.isPending}
          submitLabel="Rolü güncelle"
          onSubmit={() => void submit()}
          onDiscard={discard}
        >
          <Effect people={people} added={draft.added} />
        </ChangePane>
      ) : (
        <RoleSide role={role} people={people} dialogs={dialogs} onUndo={undo} />
      )}
      <UnsavedGuard count={draft.count} />
    </>
  )
}

/** Kimler etkilenecek; ek yetkisi artık rolünden gelecek olanlar */
function Effect({ people, added }: { people: StaffMember[]; added: readonly string[] }) {
  if (people.length === 0) return <p>Bu rolde kimse yok</p>
  const covered = people.filter((p) => p.extras.some((x) => added.includes(x)))
  return (
    <div className="dk-effect">
      <h3>Etkilenen {people.length} kişi</h3>
      <p>{people.map(fullName).join(', ')}</p>
      {covered.length > 0 && <small>{covered.map((p) => p.firstName).join(', ')}: özel yetkisi artık rolünden gelecek</small>}
    </div>
  )
}

function RoleSide({
  role,
  people,
  dialogs,
  onUndo,
}: {
  role: StaffRoleView
  people: StaffMember[]
  dialogs: Dialogs
  onUndo: (entry: StaffRoleHistoryEntry) => void
}) {
  const history = useRoleHistory(role.id)
  return (
    <aside className="dk-side" aria-label="Rolün kişileri ve geçmişi">
      <header>
        <h2>
          Kişiler <span>{people.length}</span>
        </h2>
        <DeskButton size="sm" onClick={() => dialogs.show((close) => <AddPeopleDialog role={role} onClose={close} />)}>
          <UserPlusIcon aria-hidden />
          Ekle
        </DeskButton>
      </header>
      <div className="dk-side-body">
        <PeopleList people={people} dialogs={dialogs} />
        <h3>Değişiklikler</h3>
        {history.isPending ? (
          <p className="dk-empty">Yükleniyor…</p>
        ) : history.isError ? (
          <p className="dk-empty">Geçmiş yüklenemedi</p>
        ) : history.data.length === 0 ? (
          <p className="dk-empty">Henüz değişiklik yok</p>
        ) : (
          <ul className="dk-feed">
            {history.data.map((h) => (
              <HistoryRow key={h.id} entry={h} onUndo={onUndo} />
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

const HISTORY_TITLES: Record<string, string> = { 'role.create': 'Rol oluşturuldu', 'role.update': 'Ad ya da açıklama değişti' }

function HistoryRow({ entry, onUndo }: { entry: StaffRoleHistoryEntry; onUndo: (e: StaffRoleHistoryEntry) => void }) {
  const changes = [...entry.added.map((p) => `+ ${permissionLabel(p)}`), ...entry.removed.map((p) => `− ${permissionLabel(p)}`)]
  const title = HISTORY_TITLES[entry.action]
  return (
    <li>
      <span>
        <b>{title ?? changes.join(', ')}</b>
        {entry.reason && <p>{entry.reason}</p>}
        <small title={formatDateTime(entry.at)}>
          {entry.actor}, <Ago iso={entry.at} />
        </small>
      </span>
      {!title && (
        <DeskButton kind="plain" icon size="sm" title="Geri al" aria-label="Bu değişikliği geri al" onClick={() => onUndo(entry)}>
          <Undo2Icon aria-hidden />
        </DeskButton>
      )}
    </li>
  )
}

function PeopleList({ people, dialogs }: { people: StaffMember[]; dialogs: Dialogs }) {
  const me = useMe().data
  const sorted = useMemo(() => people.toSorted((a, b) => fullName(a).localeCompare(fullName(b), 'tr')), [people])
  if (sorted.length === 0) return <p className="dk-empty">Bu rolde kimse yok</p>
  return (
    <ul className="dk-people">
      {sorted.map((p) => (
        <li key={p.id}>
          <Link to={`/yonetim/kullanicilar/${p.id}?bolum=yetkiler`}>
            <UserAvatar firstName={p.firstName} lastName={p.lastName} size="sm" />
            <span>
              <b>{fullName(p)}</b>
              <small>
                {p.lastSeenAt ? <Ago iso={p.lastSeenAt} /> : 'Hiç girmedi'}
                {p.extras.length > 0 && <em>+{p.extras.length} özel</em>}
              </small>
            </span>
          </Link>
          {p.id !== me?.id && (
            <DeskButton
              kind="plain"
              icon
              size="sm"
              title="Rolü değiştir"
              aria-label={`${fullName(p)}: rolü değiştir`}
              onClick={() =>
                dialogs.show((close) => <RoleDialog person={{ ...p, staffRole: p.staffRole?.name ?? null }} role={p.role} onClose={close} />)
              }
            >
              <UserCogIcon aria-hidden />
            </DeskButton>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Sistem Yöneticisi: bütün yetkiler açık ve kilitli */
export function AdminRole({ members, dialogs, back }: { members: StaffMember[]; dialogs: Dialogs; back: React.ReactNode }) {
  const draft = usePermissionDraft(PERMISSIONS, NONE)
  const people = members.filter((m) => m.role === 'ADMIN')
  return (
    <>
      <section className="dk-main" aria-labelledby="rol-adi">
        <header className="dk-head">
          {back}
          <div>
            <h2 id="rol-adi">Sistem Yöneticisi</h2>
            <p>Bütün yetkiler; rol ve yetki dağıtır</p>
          </div>
          <span className="dk-lock">
            <LockIcon aria-hidden />
            Değiştirilemez
          </span>
        </header>
        <div className="dk-body">
          <PermissionGrid draft={draft} locked />
        </div>
      </section>
      <aside className="dk-side" aria-label="Rolün kişileri">
        <header>
          <h2>
            Kişiler <span>{people.length}</span>
          </h2>
        </header>
        <div className="dk-side-body">
          <PeopleList people={people} dialogs={dialogs} />
        </div>
      </aside>
    </>
  )
}
