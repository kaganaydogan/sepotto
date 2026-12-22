import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { REASON_MAX, ROLES, ROLE_LABELS, changeRoleSchema, type AdminUserDetail, type ChangeRoleInput, type Role } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { ReauthCancelled } from '@/features/admin/reauth'
import { applyApiErrors } from '@/lib/form-errors'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { UserAvatar } from '@/components/user-avatar'
import { cn } from '@/lib/utils'
import { useRefreshAdminUsers, useRoleChange } from './queries'

/** Rolün getirdiği yetki: seçince sonucun ne olacağı tek satırda */
const ROLE_EFFECT: Record<Role, string> = {
  MEMBER: 'Yönetim alanına erişimi bir sonraki işleminde kapanır.',
  MODERATOR: 'İlan inceleme ve şikâyet ekranlarına erişir.',
  ADMIN: 'Bütün yönetim ekranlarına, kullanıcı ve sipariş işlemlerine erişir.',
}

const FIELDS = ['role', 'reason'] as const
/** Sunucunun alana değil işleme ait 409'ları: pencere açık kalır, neden yazılır */
const STAY_OPEN = new Set(['LAST_ADMIN', 'ROLE_NEEDS_VERIFIED', 'ROLE_UNCHANGED'])

/**
 * Karar #94 · Rolü değiştir. Asıl kurallar sunucuda (son aktif Sistem Yöneticisi, açık talep, doğrulanmamış e-posta); pencere yalnız
 * erken ve anlaşılır geri bildirim verir. Gönderince şifre doğrulaması istenebilir.
 */
export function RoleDialog({ user, open, onClose }: { user: AdminUserDetail; open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="gap-5 sm:max-w-md">
        {open && <RoleForm user={user} onBusyChange={setBusy} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function RoleForm({ user, onBusyChange, onClose }: { user: AdminUserDetail; onBusyChange: (b: boolean) => void; onClose: () => void }) {
  const change = useRoleChange(user.id)
  const refresh = useRefreshAdminUsers()
  const [notice, setNotice] = useState<string | null>(null)
  const form = useForm<ChangeRoleInput>({
    resolver: zodResolver(changeRoleSchema),
    defaultValues: { role: undefined as unknown as Role, reason: '' },
    mode: 'onTouched',
  })
  const {
    register,
    formState: { errors, isSubmitting },
  } = form
  const role = useWatch({ control: form.control, name: 'role' })
  const reasonLength = useWatch({ control: form.control, name: 'reason' }).length
  const unverified = user.emailVerifiedAt === null

  const submit = form.handleSubmit(async (body) => {
    setNotice(null)
    try {
      await change.mutateAsync(body)
      toast.success(`Rol değişti: ${ROLE_LABELS[body.role]}`)
      onClose()
    } catch (error) {
      if (error instanceof ReauthCancelled) return
      if (error instanceof ApiRequestError && STAY_OPEN.has(error.code)) {
        setNotice(error.message)
        return
      }
      // Bu arada hesap değiştiyse (askı, silme talebi, başka yöneticinin işlemi): pencere kapanır, güncel hâli gösterilir
      if (error instanceof ApiRequestError && (error.status === 409 || error.status === 404)) {
        toast.error(error.message)
        onClose()
        void refresh()
        return
      }
      setNotice(applyApiErrors(error, form.setError, FIELDS))
    }
  })
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    onBusyChange(true)
    void submit(e).finally(() => onBusyChange(false))
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <DialogTitle className="pr-6">Rolü değiştir</DialogTitle>
      <div className="flex items-center gap-3 rounded-md border px-3 py-2.5">
        <UserAvatar firstName={user.firstName} lastName={user.lastName} size="sm" />
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">
            {user.firstName} {user.lastName}
          </p>
          <p className="truncate text-muted-foreground">{user.email}</p>
        </div>
      </div>
      <DialogDescription className="sr-only">Yeni rolü seçin ve gerekçe yazın; kullanıcıya e-postayla bildirilir.</DialogDescription>

      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Yeni rol</legend>
        <div className="divide-y overflow-hidden rounded-md border" role="radiogroup" aria-label="Yeni rol">
          {ROLES.map((r) => {
            const current = r === user.role
            const blocked = r !== 'MEMBER' && unverified && !current
            return (
              <label
                key={r}
                className={cn(
                  'flex items-start gap-3 px-3 py-2.5 text-sm transition-colors',
                  current || blocked ? 'cursor-not-allowed bg-muted/40 text-muted-foreground' : 'cursor-pointer hover:bg-muted/50',
                  role === r && 'bg-accent/60',
                )}
              >
                <input
                  type="radio"
                  value={r}
                  disabled={current || blocked}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                  {...register('role')}
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-2 font-medium text-foreground">
                    {ROLE_LABELS[r]}
                    {current && <span className="text-xs font-normal text-muted-foreground">şu anki rolü</span>}
                    {blocked && <span className="text-xs font-normal text-warning-strong">e-postası doğrulanmamış</span>}
                  </span>
                  <span className="block text-muted-foreground">{ROLE_EFFECT[r]}</span>
                </span>
              </label>
            )
          })}
        </div>
        <FieldError errors={[errors.role]} />
      </fieldset>

      <Field data-invalid={errors.reason ? true : undefined}>
        <FieldLabel htmlFor="role-reason">
          Gerekçe
          <span className="text-destructive" aria-hidden>
            *
          </span>
        </FieldLabel>
        <Textarea
          id="role-reason"
          rows={3}
          maxLength={REASON_MAX}
          placeholder="Ör. İlan inceleme ekibine katıldı."
          className="max-h-40 min-h-20 resize-none"
          aria-required
          aria-invalid={!!errors.reason}
          aria-describedby={errors.reason ? 'role-reason-error role-reason-hint' : 'role-reason-hint'}
          {...register('reason')}
        />
        <div className="flex items-start justify-between gap-3">
          <FieldError id="role-reason-error" errors={[errors.reason]} />
          <p className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
            {reasonLength}/{REASON_MAX}
          </p>
        </div>
        <p id="role-reason-hint" className="text-xs text-muted-foreground">
          Gerekçe yalnız yönetimde görünür; kullanıcıya yeni rolü e-postayla bildirilir.
        </p>
      </Field>

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? 'Kaydediliyor…' : 'Rolü değiştir'}
        </Button>
      </DialogFooter>
    </form>
  )
}
