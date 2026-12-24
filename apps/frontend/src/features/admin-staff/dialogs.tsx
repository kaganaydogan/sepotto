import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  PERMISSION_AREAS,
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  changeRoleSchema,
  createStaffRoleSchema,
  deleteStaffRoleSchema,
  dependentPermissions,
  grantPermissionsSchema,
  permissionArea,
  permissionLabel,
  rejectPermissionRequestSchema,
  updateStaffRoleSchema,
  updateUserPermissionsSchema,
  type Permission,
  type PermissionRequestView,
  type Role,
  type StaffRoleView,
} from '@sepotto/shared'
import {
  Check,
  DeskDialog,
  FieldNote,
  ReasonBox,
  SearchBox,
  SelectBox,
  TermField,
  Who,
  fullName,
  openTerm,
  termUntil,
  useSettled,
  type PersonLike,
} from '@/features/admin/desk'
import { formatDay } from '@/features/admin/days'
import { useAdminUsers } from '@/features/admin-users/queries'
import { UserAvatar } from '@/components/user-avatar'
import { AREA_ICONS } from './area-icons'
import { check, failure } from './draft'
import {
  useAssignRole,
  useCreateRole,
  useDeleteRole,
  useGrantPermissions,
  useRejectRequest,
  useStaffMembers,
  useStaffRoles,
  useUpdatePermissions,
  useUpdateRole,
} from './queries'

/** Pencerelerin ortak gönderimi: hatalar alanların altında ya da üstte; olunca bildirim ve kapanış */
function useSubmit(onClose: () => void) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setErrors({})
    setProblem(null)
    try {
      await work()
      toast.success(done)
      onClose()
    } catch (e) {
      const f = failure(e)
      if (f) {
        setErrors(f.errors)
        setProblem(f.problem)
      }
    } finally {
      setBusy(false)
    }
  }
  return { errors, setErrors, problem, setProblem, busy, run }
}

export interface PermissionPerson extends PersonLike {
  id: string
  email: string
  /** Rolünün adı */
  staffRole: string | null
}

// ───────────── Rol ─────────────

/** Yeni rol, kopya ya da ad ve açıklama düzenleme */
export function RoleFormDialog({
  role,
  copyOf,
  roles,
  onCreated,
  onClose,
}: {
  role?: StaffRoleView
  copyOf?: StaffRoleView
  roles: StaffRoleView[]
  onCreated?: (role: StaffRoleView) => void
  onClose: () => void
}) {
  const [name, setName] = useState(role?.name ?? (copyOf ? `${copyOf.name} kopyası`.slice(0, ROLE_NAME_MAX) : ''))
  const [description, setDescription] = useState(role?.description ?? '')
  const [from, setFrom] = useState(copyOf?.id ?? roles[0]?.id ?? '')
  const create = useCreateRole()
  const update = useUpdateRole()
  const form = useSubmit(onClose)

  const submit = () => {
    if (role) {
      const { data, errors } = check(updateStaffRoleSchema, { name, description, version: role.version })
      if (!data) return form.setErrors(errors)
      return void form.run(() => update.mutateAsync({ id: role.id, body: data }), 'Rol kaydedildi')
    }
    const { data, errors } = check(createStaffRoleSchema, { name, description, permissions: roles.find((r) => r.id === from)?.permissions ?? [] })
    if (!data) return form.setErrors(errors)
    void form.run(async () => onCreated?.(await create.mutateAsync(data)), `${data.name} rolü oluşturuldu`)
  }

  return (
    <DeskDialog
      title={role ? 'Rolü düzenle' : 'Yeni rol'}
      description="Rolün adı ve kısa açıklaması"
      submitLabel={role ? 'Kaydet' : 'Rolü oluştur'}
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <label className="dk-field">
        Rol adı
        <input
          className="dk-input"
          value={name}
          maxLength={ROLE_NAME_MAX}
          placeholder="Ör. Sipariş Sorumlusu"
          aria-invalid={!!form.errors.name}
          onChange={(e) => setName(e.target.value)}
        />
        <FieldNote error={form.errors.name} />
      </label>
      <label className="dk-field">
        Kısa açıklama
        <input
          className="dk-input"
          value={description}
          maxLength={ROLE_DESCRIPTION_MAX}
          placeholder="Ör. Siparişlere ve iadelere bakar"
          onChange={(e) => setDescription(e.target.value)}
        />
        <FieldNote error={form.errors.description} />
      </label>
      {!role && (
        <label className="dk-field">
          Başlangıç yetkileri
          <SelectBox value={from} onChange={(e) => setFrom(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ile aynı ({r.permissions.length})
              </option>
            ))}
          </SelectBox>
          <FieldNote error={form.errors.permissions} />
        </label>
      )}
    </DeskDialog>
  )
}

export function DeleteRoleDialog({
  role,
  roles,
  onDeleted,
  onClose,
}: {
  role: StaffRoleView
  roles: StaffRoleView[]
  onDeleted: (movedTo: string | null) => void
  onClose: () => void
}) {
  const others = roles.filter((r) => r.id !== role.id)
  const [moveToId, setMoveToId] = useState(others[0]?.id ?? '')
  const [reason, setReason] = useState('')
  const remove = useDeleteRole()
  const form = useSubmit(onClose)
  const submit = () => {
    const target = role.members > 0 ? moveToId : null
    const { data, errors } = check(deleteStaffRoleSchema, { moveToId: target, reason })
    if (!data) return form.setErrors(errors)
    void form.run(async () => {
      await remove.mutateAsync({ id: role.id, body: data })
      onDeleted(target)
    }, `${role.name} rolü silindi`)
  }
  return (
    <DeskDialog
      title={`${role.name} rolünü sil`}
      description="Rol silinir; roldeki kişiler seçilen role geçer."
      submitLabel="Rolü sil"
      danger
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      {role.members > 0 ? (
        <label className="dk-field">
          {role.members} kişi şu role geçsin
          <SelectBox value={moveToId} onChange={(e) => setMoveToId(e.target.value)}>
            {others.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </SelectBox>
          <FieldNote error={form.errors.moveToId} />
        </label>
      ) : (
        <p>Bu rolde kimse yok.</p>
      )}
      <ReasonBox value={reason} onChange={setReason} error={form.errors.reason} placeholder="Ör. İki ekip birleşti" />
    </DeskDialog>
  )
}

/** Kişinin rolünü değiştir / ekibe al. Seçeneğin yanında yetki sayısının nasıl değişeceği yazar. */
export function RoleDialog({
  person,
  role,
  unverified = false,
  onClose,
}: {
  person: PermissionPerson
  role: Role
  unverified?: boolean
  onClose: () => void
}) {
  const roles = useStaffRoles()
  const [choice, setChoice] = useState('')
  const [reason, setReason] = useState('')
  const assign = useAssignRole()
  const form = useSubmit(onClose)
  const current = roles.data?.roles.find((r) => role === 'MODERATOR' && r.name === person.staffRole)
  const total = PERMISSION_AREAS.flatMap((a) => a.items).length

  const options: { value: string; label: string; note: string; permissions: readonly Permission[] | 'all' }[] = [
    ...(roles.data?.roles ?? []).map((r) => ({ value: r.id, label: r.name, note: r.description, permissions: r.permissions })),
    { value: 'ADMIN', label: 'Sistem Yöneticisi', note: 'Bütün yetkiler; rol ve yetki dağıtır', permissions: 'all' as const },
    ...(role === 'MEMBER' ? [] : [{ value: 'MEMBER', label: 'Üye', note: 'Yönetim erişimi ve özel yetkileri kapanır', permissions: [] }]),
  ]
  const currentValue = current?.id ?? role
  const delta = (next: readonly Permission[] | 'all') => {
    const had = role === 'ADMIN' ? total : (current?.permissions.length ?? 0)
    if (next === 'all') return [total - had, 0]
    if (role === 'ADMIN') return [0, total - next.length]
    const before = new Set(current?.permissions)
    const plus = next.filter((p) => !before.has(p)).length
    return [plus, had - (next.length - plus)]
  }

  const submit = () => {
    const staff = choice !== 'ADMIN' && choice !== 'MEMBER'
    const body = choice ? { role: staff ? 'MODERATOR' : choice, ...(staff && { staffRoleId: choice }), reason } : { reason }
    const { data, errors } = check(changeRoleSchema, body)
    if (!data) return form.setErrors(errors)
    const label = options.find((o) => o.value === choice)!.label
    void form.run(() => assign.mutateAsync({ id: person.id, body: data }), `${person.firstName} artık ${label}`)
  }

  return (
    <DeskDialog
      title={role === 'MEMBER' ? 'Ekibe al' : 'Rolü değiştir'}
      description="Yeni rolü seçin ve gerekçe yazın; kişiye e-postayla bildirilir."
      submitLabel={role === 'MEMBER' ? 'Ekibe al' : 'Rolü değiştir'}
      busy={form.busy}
      problem={form.problem ?? (roles.isError ? roles.error.message : null)}
      onSubmit={submit}
      onClose={onClose}
    >
      <Who person={person} note={person.email} />
      <div className="dk-stack">
        <div className="dk-options" role="radiogroup" aria-label="Yeni rol" aria-invalid={!!form.errors.role}>
          {options.map((o) => {
            const same = o.value === currentValue
            const [plus, minus] = delta(o.permissions)
            return (
              <label key={o.value}>
                <input
                  type="radio"
                  name="rol"
                  checked={choice === o.value}
                  disabled={same || (unverified && o.value !== 'MEMBER')}
                  onChange={() => setChoice(o.value)}
                />
                <span className="dk-opt">
                  <b>{o.label}</b>
                  <small>{same ? 'Şu anki rolü' : unverified && o.value !== 'MEMBER' ? 'E-postası doğrulanmamış' : o.note}</small>
                </span>
                {!same && (
                  <span className="dk-delta">
                    {plus > 0 && <i title={`${plus} yetki eklenir`}>+{plus}</i>}
                    {minus > 0 && (
                      <i data-off title={`${minus} yetki kalkar`}>
                        −{minus}
                      </i>
                    )}
                  </span>
                )}
              </label>
            )
          })}
        </div>
        <FieldNote error={form.errors.role && 'Rol seçin'} />
      </div>
      <ReasonBox value={reason} onChange={setReason} error={form.errors.reason} placeholder="Ör. İlan inceleme ekibine katıldı" />
    </DeskDialog>
  )
}

// ───────────── Kişi seçimi ─────────────

function PersonOption({ person, checked, onChange }: { person: PermissionPerson; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label>
      <Check checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={fullName(person)} />
      <UserAvatar firstName={person.firstName} lastName={person.lastName} size="sm" />
      <span className="dk-opt">
        <b>{fullName(person)}</b>
        <small>
          {person.staffRole ?? 'Üye'}, {person.email}
        </small>
      </span>
    </label>
  )
}

const toggled = <T,>(set: ReadonlySet<T>, value: T, on: boolean): Set<T> => {
  const next = new Set(set)
  if (on) next.add(value)
  else next.delete(value)
  return next
}

/** Role kişi ekle: ekipten ya da üyelerden (ad / e-posta ile aranır) */
export function AddPeopleDialog({ role, onClose }: { role: StaffRoleView; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [reason, setReason] = useState('')
  const [picked, setPicked] = useState<ReadonlyMap<string, PermissionPerson>>(new Map())
  const settled = useSettled(q.trim())
  const members = useStaffMembers()
  const search = useAdminUsers({ q: settled, status: 'ACTIVE', openRequest: false, page: 1 })
  const assign = useAssignRole()
  const form = useSubmit(onClose)

  const people = useMemo(() => {
    const word = settled.toLocaleLowerCase('tr')
    const staff = (members.data ?? [])
      .filter((m) => m.role === 'MODERATOR' && m.status === 'ACTIVE' && m.staffRole?.id !== role.id)
      .filter((m) => `${fullName(m)} ${m.email}`.toLocaleLowerCase('tr').includes(word))
      .map((m) => ({ ...m, staffRole: m.staffRole?.name ?? null }))
    const others = (search.data?.items ?? []).filter((u) => u.role === 'MEMBER').map((u) => ({ ...u, staffRole: null }))
    const list: PermissionPerson[] = [...staff, ...others]
    // Seçilen, arama değişse de listede kalır
    return [...[...picked.values()].filter((p) => !list.some((l) => l.id === p.id)), ...list]
  }, [members.data, search.data, settled, picked, role.id])

  const submit = () => {
    const { data, errors } = check(changeRoleSchema, { role: 'MODERATOR', staffRoleId: role.id, reason })
    if (!data || picked.size === 0) return form.setErrors({ ...errors, ...(picked.size === 0 && { people: 'Kişi seçin' }) })
    const list = [...picked.values()]
    void form.run(
      async () => {
        // Sırayla: biri olmazsa durur, eklenenler seçimden düşer, neden yazılır
        for (const p of list) {
          await assign.mutateAsync({ id: p.id, body: data })
          setPicked((m) => new Map([...m].filter(([id]) => id !== p.id)))
        }
      },
      list.length > 1 ? `${list.length} kişi ${role.name} oldu` : `${list[0].firstName} artık ${role.name}`,
    )
  }

  return (
    <DeskDialog
      title={`${role.name} rolüne kişi ekle`}
      description="Kişileri seçin ve gerekçe yazın."
      submitLabel={picked.size > 1 ? `${picked.size} kişiyi ekle` : 'Ekle'}
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="dk-stack">
        <SearchBox label="Ad veya e-posta" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="dk-options" role="group" aria-label="Kişiler" aria-invalid={!!form.errors.people}>
          {people.map((p) => (
            <PersonOption
              key={p.id}
              person={p}
              checked={picked.has(p.id)}
              onChange={(on) => setPicked((m) => new Map(on ? [...m, [p.id, p]] : [...m].filter(([id]) => id !== p.id)))}
            />
          ))}
          {people.length === 0 && <span className="dk-empty block">{search.isPending ? 'Yükleniyor…' : 'Eşleşen kişi yok'}</span>}
        </div>
        <FieldNote error={form.errors.people} />
      </div>
      <ReasonBox value={reason} onChange={setReason} error={form.errors.reason} placeholder="Ör. Sipariş ekibine katıldı" />
    </DeskDialog>
  )
}

// ───────────── Kişiye özel yetki ─────────────

/** Bir ya da birden çok ekip üyesine yetki ver. `request`: yetki isteğini karşılıyorsa (kişi değişmez, istek onaylanır). */
export function GrantDialog({
  people: initialPeople = [],
  permissions: initial = [],
  request,
  onClose,
}: {
  people?: string[]
  permissions?: Permission[]
  request?: PermissionRequestView
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [people, setPeople] = useState<ReadonlySet<string>>(new Set(request ? [request.user.id] : initialPeople))
  const [keys, setKeys] = useState<ReadonlySet<Permission>>(new Set(request?.permissions ?? initial))
  const [term, setTerm] = useState(() => openTerm())
  const [reason, setReason] = useState(request?.reason ?? '')
  const members = useStaffMembers()
  const grant = useGrantPermissions()
  const form = useSubmit(onClose)

  const word = q.trim().toLocaleLowerCase('tr')
  const list = (members.data ?? []).filter(
    (m) =>
      m.role === 'MODERATOR' &&
      m.status === 'ACTIVE' &&
      (!request || m.id === request.user.id) &&
      (people.has(m.id) || `${fullName(m)} ${m.email}`.toLocaleLowerCase('tr').includes(word)),
  )
  const pick = (key: Permission, on: boolean) => {
    const { base } = permissionArea(key)
    // "… gör" kalkınca ona bağlılar da kalkar: işaretsiz görünen yetki verilmiş olmasın
    setKeys((s) => (on ? toggled(base ? toggled(s, base, true) : s, key, true) : new Set([...s].filter((k) => !dependentPermissions(key).includes(k)))))
  }
  const submit = () => {
    const { data, errors } = check(grantPermissionsSchema, {
      userIds: [...people],
      permissions: [...keys],
      until: termUntil(term),
      reason,
      requestId: request?.id,
    })
    if (!data) return form.setErrors(errors)
    const first = members.data?.find((m) => m.id === data.userIds[0])?.firstName ?? 'Kişi'
    void form.run(
      () => grant.mutateAsync(data),
      data.userIds.length > 1 ? `${data.userIds.length} kişiye yetki verildi` : `${first}: ${data.permissions.length} yetki verildi`,
    )
  }

  return (
    <DeskDialog
      wide
      title="Kişiye özel yetki ver"
      description="Kişileri, yetkileri ve süreyi seçin."
      submitLabel="Yetkiyi ver"
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="dk-cols">
        <div className="dk-stack">
          <h3>Kime</h3>
          {!request && <SearchBox label="Ad veya e-posta" value={q} onChange={(e) => setQ(e.target.value)} />}
          <div className="dk-options" role="group" aria-label="Kime" aria-invalid={!!form.errors.userIds}>
            {list.map((m) => (
              <PersonOption
                key={m.id}
                person={{ ...m, staffRole: m.staffRole?.name ?? null }}
                checked={people.has(m.id)}
                onChange={(on) => !request && setPeople((s) => toggled(s, m.id, on))}
              />
            ))}
            {list.length === 0 && <span className="dk-empty block">{members.isPending ? 'Yükleniyor…' : 'Eşleşen ekip üyesi yok'}</span>}
          </div>
          <FieldNote error={form.errors.userIds} />
        </div>
        <div className="dk-stack">
          <h3>Hangi yetki</h3>
          <div className="dk-options dk-options-tight" role="group" aria-label="Hangi yetki" aria-invalid={!!form.errors.permissions}>
            {PERMISSION_AREAS.map((area) => {
              const Icon = AREA_ICONS[area.key]
              return [
                <p key={area.key}>
                  <Icon aria-hidden />
                  {area.label}
                </p>,
                ...area.items.map((i) => (
                  <label key={i.key}>
                    <Check checked={keys.has(i.key)} onChange={(e) => pick(i.key, e.target.checked)} />
                    <span className="dk-opt">{i.label}</span>
                    {i.personal && <em className="dk-tag">Kişisel veri</em>}
                  </label>
                )),
              ]
            })}
          </div>
          <FieldNote error={form.errors.permissions} />
        </div>
      </div>
      <div className="dk-cols">
        <TermField value={term} onChange={setTerm} error={form.errors.until} />
        <ReasonBox value={reason} onChange={setReason} error={form.errors.reason} placeholder="Ör. Yılbaşı yoğunluğunda destek" />
      </div>
    </DeskDialog>
  )
}

/** Ek yetkinin süresini değiştir (`mode: 'term'`) ya da kaldır */
export function ExtraDialog({
  mode,
  person,
  permission,
  until,
  onClose,
}: {
  mode: 'term' | 'revoke'
  person: PermissionPerson
  permission: Permission
  until: string | null
  onClose: () => void
}) {
  const [term, setTerm] = useState(() => openTerm(until))
  const [reason, setReason] = useState('')
  const update = useUpdatePermissions()
  const form = useSubmit(onClose)
  const submit = () => {
    const change = mode === 'term' ? { grant: [{ permission, until: termUntil(term) }] } : { revoke: [permission] }
    const { data, errors } = check(updateUserPermissionsSchema, { ...change, reason })
    if (!data) return form.setErrors(errors)
    void form.run(() => update.mutateAsync({ id: person.id, body: data }), mode === 'term' ? 'Süre değişti' : `${person.firstName}: yetki kaldırıldı`)
  }
  return (
    <DeskDialog
      title={mode === 'term' ? 'Süreyi değiştir' : 'Yetkiyi kaldır'}
      description="Gerekçe yazın; kişiye e-postayla bildirilir."
      submitLabel={mode === 'term' ? 'Kaydet' : 'Kaldır'}
      danger={mode === 'revoke'}
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <Who person={person} note={`${person.staffRole ?? 'Üye'}, ${person.email}`} />
      <p className="dk-one">
        <b>{permissionLabel(permission)}</b>
        <span>{until ? `Son gün ${formatDay(until)}` : 'Süresiz'}</span>
      </p>
      {mode === 'term' && <TermField value={term} onChange={setTerm} error={form.errors.grant ?? form.errors.until} />}
      <ReasonBox
        value={reason}
        onChange={setReason}
        error={form.errors.reason}
        placeholder={mode === 'term' ? 'Ör. İş bir ay daha sürecek' : 'Ör. İş bitti'}
      />
    </DeskDialog>
  )
}

export function RejectRequestDialog({ request, onClose }: { request: PermissionRequestView; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const reject = useRejectRequest()
  const form = useSubmit(onClose)
  const submit = () => {
    const { data, errors } = check(rejectPermissionRequestSchema, { reason })
    if (!data) return form.setErrors(errors)
    void form.run(() => reject.mutateAsync({ id: request.id, reason: data.reason }), `${request.user.firstName}: istek reddedildi`)
  }
  return (
    <DeskDialog
      title="İsteği reddet"
      description="Gerekçe kişiye e-postayla iletilir."
      submitLabel="Reddet"
      danger
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <Who person={request.user} note={`${request.user.staffRole ?? 'Üye'}, ${request.user.email}`} />
      <p className="dk-one">
        <b>{request.permissions.map(permissionLabel).join(', ')}</b>
      </p>
      <ReasonBox value={reason} onChange={setReason} error={form.errors.reason} placeholder="Ör. İptaller sipariş ekibinde kalıyor" />
      <p className="dk-note">Gerekçe kişiye gider.</p>
    </DeskDialog>
  )
}
