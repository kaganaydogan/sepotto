import { useState } from 'react'
import { toast } from 'sonner'
import { CheckIcon, CircleAlertIcon } from 'lucide-react'
import type { AdminUserDetail } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Panel } from '@/features/admin/page-parts'
import { ApiRequestError } from '@/lib/api'
import { ReauthCancelled } from '@/features/admin/reauth'
import { formatDateTime } from './format'
import { useDeletionDecision } from './queries'

const DAY = 86_400_000

/**
 * Karar #91 · Üyenin hesap silme talebi: son gün (talepten 30 gün), ön koşul (süren sipariş / iade yok), "Silmeyi uygula" (geri alınamaz,
 * onay penceresi) ve "Reddet" (gerekçe zorunlu; üyeye e-postayla gider, hesap açılır). Yalnız sistem yöneticisi görür (uç @Roles('ADMIN')).
 */
export function DeletionPanel({ user, deletion }: { user: AdminUserDetail; deletion: NonNullable<AdminUserDetail['deletion']> }) {
  const [dialog, setDialog] = useState<'apply' | 'reject' | null>(null)
  const daysLeft = Math.max(0, Math.ceil((new Date(deletion.dueAt).getTime() - Date.now()) / DAY))
  const blocked = deletion.openOrders > 0

  return (
    <Panel title="Hesap silme talebi">
      <div className="space-y-4 p-4 text-sm sm:p-5">
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-y-2">
          <dt className="text-muted-foreground">Talep</dt>
          <dd className="tabular-nums">{formatDateTime(deletion.requestedAt)}</dd>
          <dt className="text-muted-foreground">Son gün</dt>
          <dd className="tabular-nums">
            {formatDateTime(deletion.dueAt)}{' '}
            <span className={daysLeft <= 3 ? 'font-semibold text-destructive-strong' : 'text-muted-foreground'}>
              · {daysLeft} gün kaldı
            </span>
          </dd>
        </dl>
        <p className={blocked ? 'flex gap-2 text-warning-strong' : 'flex gap-2 text-success-strong'}>
          {blocked ? (
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          ) : (
            <CheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          )}
          {blocked ? `${deletion.openOrders} süren sipariş ya da iade var; tamamlanınca uygulanabilir.` : 'Süren sipariş ve iade yok.'}
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="destructive" disabled={blocked} onClick={() => setDialog('apply')}>
            Silmeyi uygula
          </Button>
          <Button variant="outline" onClick={() => setDialog('reject')}>
            Reddet
          </Button>
        </div>
      </div>
      <DecisionDialog user={user} kind={dialog} onClose={() => setDialog(null)} />
    </Panel>
  )
}

function DecisionDialog({ user, kind, onClose }: { user: AdminUserDetail; kind: 'apply' | 'reject' | null; onClose: () => void }) {
  const decide = useDeletionDecision(user.id)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    if (decide.isPending) return
    setReason('')
    setError(null)
    onClose()
  }
  const send = () => {
    if (kind === 'reject' && reason.trim().length < 3) {
      setError('Gerekçe yazın')
      return
    }
    setError(null)
    decide.mutate(
      { apply: kind === 'apply', reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success(kind === 'apply' ? 'Hesap silindi' : user.status === 'SUSPENDED' ? 'Talep reddedildi' : 'Talep reddedildi, hesap açıldı')
          close()
        },
        onError: (e) => !(e instanceof ReauthCancelled) && setError(e instanceof ApiRequestError ? e.message : 'İşlem yapılamadı'),
      },
    )
  }
  return (
    <Dialog open={kind !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle>{kind === 'apply' ? 'Hesap silinsin mi?' : 'Talep reddedilsin mi?'}</DialogTitle>
          <DialogDescription>
            {kind === 'apply'
              ? `${user.firstName} ${user.lastName} hesabının kişisel verileri silinir. Geri alınamaz; işlem geçmişine yazılır.`
              : 'Gerekçe üyeye e-postayla gider, hesabı yeniden açılır.'}
          </DialogDescription>
        </DialogHeader>
        {kind === 'reject' && (
          <div className="grid gap-1.5">
            <label htmlFor="deletion-reason" className="text-sm font-medium">
              Gerekçe
            </label>
            <Textarea
              id="deletion-reason"
              rows={4}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={Boolean(error)}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive-strong">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
          <Button variant="outline" onClick={close} disabled={decide.isPending}>
            Vazgeç
          </Button>
          <Button variant={kind === 'apply' ? 'destructive' : 'default'} onClick={send} disabled={decide.isPending}>
            {kind === 'apply' ? 'Silmeyi uygula' : 'Reddet'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
