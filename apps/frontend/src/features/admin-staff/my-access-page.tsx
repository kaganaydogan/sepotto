import { useMemo, useState } from 'react'
import { LockIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  createPermissionRequestSchema,
  permissionLabel,
  roleName,
  type MyStaffAccess,
  type PermissionRequestStatus,
  type PermissionRequestView,
} from '@sepotto/shared'
import { DeskButton, UnsavedGuard, useSaveKey } from '@/features/admin/desk'
import { Breadcrumb, LoadError } from '@/features/admin/page-parts'
import { Ago } from '@/features/admin/ui'
import { ChangeBar, ChangePane } from './change-pane'
import { check, failure, usePermissionDraft } from './draft'
import { PermissionGrid } from './permission-grid'
import { useMyAccess, useSendRequest, useWithdrawRequest } from './queries'

/** Karar #104 · Yönetim › Yetkilerim: ekip üyesi neye yetkisi olduğunu görür, eksik olanı listeden seçip gerekçesiyle ister */
export function MyAccessPage() {
  const access = useMyAccess()
  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Yetkilerim' }]} />
      {access.data ? (
        <AccessDesk access={access.data} />
      ) : (
        <div className="dk" aria-busy={access.isPending || undefined}>
          {access.isError ? (
            <LoadError message={access.error.message} onRetry={() => void access.refetch()} />
          ) : (
            <p className="dk-empty dk-empty-lg">Yükleniyor…</p>
          )}
        </div>
      )}
    </>
  )
}

function AccessDesk({ access }: { access: MyStaffAccess }) {
  const fromRole = useMemo(() => new Set(access.rolePermissions), [access.rolePermissions])
  const extras = useMemo(() => access.extras.filter((e) => !fromRole.has(e.permission)), [access.extras, fromRole])
  const saved = useMemo(() => extras.map((e) => e.permission), [extras])
  const until = useMemo(() => new Map(extras.map((e) => [e.permission, e.until])), [extras])
  const draft = usePermissionDraft(saved, fromRole)
  const send = useSendRequest()
  const withdraw = useWithdrawRequest()

  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const isAdmin = access.role === 'ADMIN'
  const waiting = access.requests.find((r) => r.status === 'OPEN')
  const locked = isAdmin || !!waiting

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
    const result = check(createPermissionRequestSchema, { permissions: draft.added, reason })
    if (!result.data) return setErrors(result.errors)
    setErrors({})
    try {
      await send.mutateAsync(result.data)
      toast.success('İsteğiniz gönderildi')
      discard()
    } catch (e) {
      const f = failure(e)
      if (f) {
        setErrors(f.errors)
        setProblem(f.problem)
      }
    }
  }
  useSaveKey(draft.count > 0 && !send.isPending, () => void submit())
  const takeBack = async () => {
    try {
      await withdraw.mutateAsync(undefined)
      toast.success('İstek geri çekildi')
    } catch (e) {
      toast.error(failure(e)?.problem ?? 'Geri çekilemedi')
    }
  }

  return (
    <div className="dk dk-main-side" data-detail>
      <section className="dk-main" aria-labelledby="yetkilerim">
        <header className="dk-head">
          <div>
            <h1 id="yetkilerim">Yetkilerim</h1>
            <p>{roleName(access)}</p>
          </div>
          {locked && (
            <span className="dk-lock">
              <LockIcon aria-hidden />
              {isAdmin ? 'Bütün yetkilere sahipsiniz' : 'İsteğiniz bekliyor'}
            </span>
          )}
        </header>
        <div className="dk-body">
          <PermissionGrid draft={draft} extra keepExtras fromRole={fromRole} until={until} locked={locked || send.isPending} />
        </div>
        <ChangeBar count={draft.count} onDiscard={discard} onOpen={() => setOpen(true)} />
      </section>
      {draft.count > 0 ? (
        <ChangePane
          draft={draft}
          open={open}
          onOpenChange={setOpen}
          title={`${draft.count} yetki isteniyor`}
          reason={reason}
          onReason={setReason}
          placeholder="Ör. İade itirazlarına da bakacağım"
          errors={errors}
          problem={problem}
          busy={send.isPending}
          submitLabel="Yetki iste"
          onSubmit={() => void submit()}
          onDiscard={discard}
        />
      ) : (
        <aside className="dk-side" aria-label="Yetki istekleriniz">
          <header>
            <h2>İstekleriniz</h2>
            {waiting && (
              <DeskButton size="sm" disabled={withdraw.isPending} onClick={() => void takeBack()}>
                Geri çek
              </DeskButton>
            )}
          </header>
          <div className="dk-side-body">
            {access.requests.length === 0 ? (
              <p className="dk-empty">{isAdmin ? 'İstek yok' : 'İstemek için listeden yetki seçin'}</p>
            ) : (
              <ul className="dk-feed">
                {access.requests.map((r) => (
                  <RequestRow key={r.id} request={r} />
                ))}
              </ul>
            )}
          </div>
        </aside>
      )}
      <UnsavedGuard count={draft.count} />
    </div>
  )
}

const STATUS: Record<PermissionRequestStatus, string> = { OPEN: 'Bekliyor', APPROVED: 'Verildi', REJECTED: 'Reddedildi' }

function RequestRow({ request: r }: { request: PermissionRequestView }) {
  return (
    <li>
      <span>
        <b>{r.permissions.map(permissionLabel).join(', ')}</b>
        <p>{r.status === 'REJECTED' && r.decision?.reason ? r.decision.reason : r.reason}</p>
        <small>
          <span className={r.status === 'REJECTED' ? 'dk-soon' : r.status === 'OPEN' ? 'dk-left' : undefined}>{STATUS[r.status]}</span>,{' '}
          <Ago iso={r.decision?.at ?? r.createdAt} />
        </small>
      </span>
    </li>
  )
}
