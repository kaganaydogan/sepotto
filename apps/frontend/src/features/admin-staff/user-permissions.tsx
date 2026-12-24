import { useMemo, useState } from 'react'
import { EyeIcon, LockIcon, UserCogIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  permissionLabel,
  updateUserPermissionsSchema,
  type AdminUserDetail,
  type Permission,
  type UserExtraPermission,
  type UserPermissionsView,
} from '@sepotto/shared'
import {
  DeskButton,
  SearchBox,
  TermField,
  TimeLeft,
  fullName,
  UnsavedGuard,
  openTerm,
  termUntil,
  useDeskDialogs,
  useSaveKey,
} from '@/features/admin/desk'
import { useShowMenu } from '@/features/admin/chrome'
import { formatDay } from '@/features/admin/days'
import { LoadError } from '@/features/admin/page-parts'
import { Ago } from '@/features/admin/ui'
import { formatDateTime } from '@/features/admin-users/format'
import { UserTop } from '@/features/admin-users/user-top'
import { ChangeBar, ChangePane } from './change-pane'
import { ExtraDialog, RoleDialog, type PermissionPerson } from './dialogs'
import { check, failure, usePermissionDraft } from './draft'
import { PermissionGrid, type GridFilter } from './permission-grid'
import { useUpdatePermissions, useUserPermissions } from './queries'

/** Karar #104, #105 · Kullanıcı detayının Yetkiler sekmesi (yalnız Sistem Yöneticisi görür): rolünden gelenler + kişiye özel ek yetkiler */
export function UserPermissionsDesk({ user, isSelf, state }: { user: AdminUserDetail; isSelf: boolean; state?: unknown }) {
  const access = useUserPermissions(user.id)
  if (access.data) return <Editor user={user} access={access.data} isSelf={isSelf} state={state} />
  return (
    <div className="dk dk-main-side dk-topped dk-order" aria-busy={access.isPending || undefined}>
      <UserTop user={user} section="yetkiler" state={state} />
      <section className="dk-main">
        {access.isError ? (
          <LoadError message={access.error.message} onRetry={() => void access.refetch()} />
        ) : (
          <p className="dk-empty dk-empty-lg">Yükleniyor…</p>
        )}
      </section>
    </div>
  )
}

const FILTERS: [GridFilter, string][] = [
  ['tumu', 'Tümü'],
  ['acik', 'Açık'],
  ['ozel', 'Özel'],
]

function Editor({
  user,
  access,
  isSelf,
  state,
}: {
  user: AdminUserDetail
  access: UserPermissionsView
  isSelf: boolean
  state?: unknown
}) {
  const dialogs = useDeskDialogs()
  const showMenu = useShowMenu()
  const fromRole = useMemo(() => new Set(access.rolePermissions), [access.rolePermissions])
  // Rolüne sonradan eklenen yetki ek olarak kayıtlı kalabilir: rolden gelen sayılır, listede tekrar etmez
  const extras = useMemo(() => access.extras.filter((e) => !fromRole.has(e.permission)), [access.extras, fromRole])
  const saved = useMemo(() => extras.map((e) => e.permission), [extras])
  const until = useMemo(() => new Map(extras.map((e) => [e.permission, e.until])), [extras])
  const draft = usePermissionDraft(saved, fromRole)
  const save = useUpdatePermissions()

  const [term, setTerm] = useState(() => openTerm())
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<GridFilter>('tumu')

  const lockNote = isSelf
    ? 'Kendi yetkinizi değiştiremezsiniz'
    : access.role === 'ADMIN'
      ? 'Bütün yetkiler rolünden geliyor'
      : user.status !== 'ACTIVE'
        ? 'Hesap aktif değil'
        : null
  const person: PermissionPerson = { ...user, staffRole: access.staffRole?.name ?? null }

  const discard = () => {
    draft.reset()
    setTerm(openTerm())
    setReason('')
    setErrors({})
    setProblem(null)
    setOpen(false)
  }
  const submit = async () => {
    setOpen(true)
    setProblem(null)
    const day = termUntil(term)
    const result = check(updateUserPermissionsSchema, {
      grant: draft.added.map((permission) => ({ permission, until: day })),
      revoke: draft.removed,
      reason,
    })
    if (!result.data) return setErrors(result.errors)
    setErrors({})
    try {
      await save.mutateAsync({ id: user.id, body: result.data })
      toast.success(
        draft.added.length > 0 ? `${user.firstName}: ${draft.added.length} yetki verildi` : `${user.firstName}: ${draft.removed.length} yetki kaldırıldı`,
      )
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

  return (
    <div className="dk dk-main-side dk-topped dk-order" data-detail>
      <UserTop
        user={user}
        section="yetkiler"
        state={state}
        action={
          lockNote ? (
            <span className="dk-lock">
              <LockIcon aria-hidden />
              {lockNote}
            </span>
          ) : (
            <>
              <DeskButton onClick={() => showMenu({ name: fullName(user), permissions: [...access.rolePermissions, ...saved] })}>
                <EyeIcon aria-hidden />
                Menüsünü gör
              </DeskButton>
              <DeskButton onClick={() => dialogs.show((close) => <RoleDialog person={person} role={access.role} onClose={close} />)}>
                <UserCogIcon aria-hidden />
                Rolü değiştir
              </DeskButton>
            </>
          )
        }
        filter={
          <div className="dk-filter">
            <SearchBox label="Yetki ara" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="dk-seg" role="group" aria-label="Süz">
              {FILTERS.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        }
      />
      <section className="dk-main" aria-label="Yetkiler">
        <div className="dk-body">
          <PermissionGrid
            draft={draft}
            extra
            fromRole={fromRole}
            until={until}
            locked={!!lockNote || save.isPending}
            query={query}
            filter={filter}
          />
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
          placeholder="Ör. Yılbaşı yoğunluğunda destek"
          errors={errors}
          problem={problem}
          busy={save.isPending}
          submitLabel={draft.added.length === 0 ? 'Yetkiyi kaldır' : draft.removed.length > 0 ? 'Kaydet' : 'Yetkiyi ver'}
          onSubmit={() => void submit()}
          onDiscard={discard}
        >
          {draft.added.length > 0 && <TermField value={term} onChange={setTerm} error={errors.grant ?? errors.until} />}
        </ChangePane>
      ) : (
        <aside className="dk-side" aria-label="Kişiye özel yetkiler">
          <header>
            <h2>
              Kişiye özel <span>{extras.length}</span>
            </h2>
          </header>
          <div className="dk-side-body">
            {extras.length === 0 ? (
              <p className="dk-empty">Özel yetkisi yok</p>
            ) : (
              <ul className="dk-extras">
                {extras.map((e) => (
                  <ExtraRow
                    key={e.id}
                    extra={e}
                    onTerm={
                      lockNote
                        ? undefined
                        : () =>
                            dialogs.show((close) => (
                              <ExtraDialog mode="term" person={person} permission={e.permission} until={e.until} onClose={close} />
                            ))
                    }
                    onRemove={
                      lockNote
                        ? undefined
                        : (p) => {
                            draft.set([p], false)
                            setOpen(true)
                          }
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        </aside>
      )}
      <UnsavedGuard count={draft.count} />
      {dialogs.host}
    </div>
  )
}

function ExtraRow({ extra, onTerm, onRemove }: { extra: UserExtraPermission; onTerm?: () => void; onRemove?: (p: Permission) => void }) {
  const name = permissionLabel(extra.permission)
  return (
    <li>
      <div>
        <b>{name}</b>
        <span className="dk-left">
          <TimeLeft until={extra.until} />
        </span>
      </div>
      <p>{extra.reason}</p>
      <small title={formatDateTime(extra.grantedAt)}>
        {extra.grantedBy}, <Ago iso={extra.grantedAt} />
        {extra.until && ` · Son gün ${formatDay(extra.until)}`}
      </small>
      {onTerm && onRemove && (
        <div className="dk-acts">
          <button type="button" aria-label={`${name}: süreyi değiştir`} onClick={onTerm}>
            Süreyi değiştir
          </button>
          <button type="button" className="dk-red" aria-label={`${name}: kaldır`} onClick={() => onRemove(extra.permission)}>
            Kaldır
          </button>
        </div>
      )}
    </li>
  )
}
