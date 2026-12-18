import { useId, useState } from 'react'
import { toast } from 'sonner'
import { CircleAlertIcon, Loader2Icon } from 'lucide-react'
import {
  PLATFORM_CANCEL_REASONS,
  RETURN_REASONS,
  adminCancelPackageSchema,
  adminDeliverPackageSchema,
  disputeDecisionSchema,
  reasonLabel,
  type AdminPackageView,
  type PlatformCancelReason,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { ReauthCancelled } from '@/features/admin/reauth'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { tl } from './parts'
import { useAdminPackageAction, type AdminPackageAction } from './queries'

export type AdminActionKind = AdminPackageAction['kind']

export interface AdminActionTarget {
  kind: AdminActionKind
  pkg: AdminPackageView
  /** Her açılışta yeni: form temiz başlar */
  key: number
}

const TITLES: Record<AdminActionKind, string> = {
  cancel: 'Paketi iptal et',
  deliver: 'Teslim edildi say',
  decide: 'İtirazı karara bağla',
}
const DONE: Record<string, string> = {
  cancel: 'Paket iptal edildi; alıcıya iade, stok geri eklendi.',
  deliver: 'Paket teslim edildi sayıldı.',
  BUYER: 'İtiraz alıcı lehine karara bağlandı; paket iade edildi.',
  SELLER: 'İtiraz satıcı lehine karara bağlandı.',
}
const NOTE_MAX: Record<AdminActionKind, number> = { cancel: 300, deliver: 300, decide: 500 }

/**
 * Karar #92 · yönetimin paket müdahalesi. Gerekçe zorunlu (5+). Paket o arada değiştiyse (409) ya da yönetici taraf çıktıysa (403)
 * hata pencerede yazar, ekran güncel hâli yükler. İstek sürerken pencere kapanmaz.
 */
export function AdminActionDialog({
  number,
  target,
  open,
  onClose,
}: {
  number: string
  target: AdminActionTarget | null
  open: boolean
  onClose: () => void
}) {
  const mutation = useAdminPackageAction(number)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !mutation.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-[32rem]">
        {target && <Body key={target.key} target={target} mutation={mutation} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Body({
  target,
  mutation,
  onClose,
}: {
  target: AdminActionTarget
  mutation: ReturnType<typeof useAdminPackageAction>
  onClose: () => void
}) {
  const { kind, pkg: p } = target
  const uid = useId()
  const [reason, setReason] = useState<PlatformCancelReason | null>(null)
  const [outcome, setOutcome] = useState<'BUYER' | 'SELLER' | null>(null)
  const [note, setNote] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = mutation.isPending

  const parsed =
    kind === 'cancel'
      ? adminCancelPackageSchema.safeParse({ reason, note })
      : kind === 'deliver'
        ? adminDeliverPackageSchema.safeParse({ note })
        : disputeDecisionSchema.safeParse({ outcome, note })
  const issue = (field: string) => (parsed.success ? null : (parsed.error.issues.find((i) => i.path[0] === field)?.message ?? null))
  const choiceError = shown ? issue(kind === 'cancel' ? 'reason' : 'outcome') : null
  const noteError = shown ? issue('note') : null

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setShown(true)
    if (!parsed.success) return
    setError(null)
    const action = { kind, id: p.id, body: parsed.data } as AdminPackageAction
    mutation.mutate(action, {
      onSuccess: () => {
        toast.success(kind === 'decide' ? DONE[outcome!] : DONE[kind])
        onClose()
      },
      onError: (err) =>
        !(err instanceof ReauthCancelled) &&
        setError(
          err instanceof ApiRequestError && [403, 404, 409].includes(err.status)
            ? `${err.message} Sipariş güncel hâliyle yenilendi.`
            : err instanceof ApiRequestError
              ? err.message
              : 'İşlem kaydedilemedi. Tekrar deneyin.',
        ),
    })
  }

  const first = p.items[0]
  const what = first ? `${first.title}${p.items.length > 1 ? ` ve ${p.items.length - 1} ürün daha` : ''}` : ''
  const destructive = kind === 'cancel' || (kind === 'decide' && outcome === 'BUYER')

  return (
    <form onSubmit={submit} noValidate className="contents">
      <DialogHeader className="pr-0">
        <DialogTitle>{TITLES[kind]}</DialogTitle>
        <DialogDescription className="text-foreground/80">{what}</DialogDescription>
      </DialogHeader>

      <fieldset disabled={busy} className="grid min-w-0 gap-4 text-sm">
        {kind === 'decide' && <DisputeContext p={p} />}

        {kind === 'cancel' && (
          <Choice
            name={`${uid}-reason`}
            legend="Gerekçe"
            error={choiceError}
            value={reason}
            onChange={(v) => setReason(v as PlatformCancelReason)}
            options={(Object.keys(PLATFORM_CANCEL_REASONS) as PlatformCancelReason[]).map((k) => ({
              value: k,
              label: PLATFORM_CANCEL_REASONS[k],
            }))}
          />
        )}
        {kind === 'decide' && (
          <Choice
            name={`${uid}-outcome`}
            legend="Karar"
            error={choiceError}
            value={outcome}
            onChange={(v) => setOutcome(v as 'BUYER' | 'SELLER')}
            options={[
              {
                value: 'BUYER',
                label: 'Alıcı haklı: iade kabul edilir',
                effect: `${tl(p.paidTotal)} alıcıya iade edilir, ürünler stoğa döner.`,
              },
              { value: 'SELLER', label: 'Satıcı haklı: red geçerli', effect: 'Paket teslim edildi olarak kalır.' },
            ]}
          />
        )}

        <div className="grid gap-1.5">
          <label htmlFor={`${uid}-note`} className="font-semibold">
            {kind === 'deliver' ? 'Not' : 'Açıklama'}
            <span className="text-destructive" aria-hidden>
              {' '}
              *
            </span>
          </label>
          <Textarea
            id={`${uid}-note`}
            rows={3}
            value={note}
            maxLength={NOTE_MAX[kind]}
            onChange={(e) => setNote(e.target.value)}
            aria-required
            aria-invalid={!!noteError}
            aria-describedby={`${uid}-note-hint`}
            className="max-h-48 min-h-20 resize-y"
          />
          <div className="flex items-start justify-between gap-3">
            {noteError ? (
              <p role="alert" className="text-sm font-medium text-destructive-strong">
                {noteError}
              </p>
            ) : (
              <p id={`${uid}-note-hint`} className="text-xs text-muted-foreground">
                {kind === 'deliver' ? (
                  'Yalnız işlem geçmişinde görünür.'
                ) : (
                  <>
                    <strong className="font-medium text-foreground">Alıcı ve satıcı görür.</strong> İşlem geçmişine de yazılır.
                  </>
                )}
              </p>
            )}
            <p className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {note.length}/{NOTE_MAX[kind]}
            </p>
          </div>
        </div>

        <p className="rounded-md bg-muted/60 px-3 py-2.5 text-[0.8125rem] text-foreground/85">
          {kind === 'cancel' && (
            <>
              <b className="font-semibold tabular-nums">{tl(p.paidTotal)}</b> alıcının kartına iade edilir, ürünler stoğa döner. İki tarafa
              bildirim gider.
            </>
          )}
          {kind === 'deliver' && <>Paket teslim edildi olur; alıcının iade süresi bugünden başlar. Alıcıya bildirim gider.</>}
          {kind === 'decide' && <>Karar kesindir, değiştirilemez. İki tarafa bildirim gider.</>}
        </p>
      </fieldset>

      {error && (
        <p
          role="alert"
          className="flex gap-2.5 rounded-md bg-destructive-soft px-3 py-2.5 text-sm text-destructive-strong ring-1 ring-destructive/20"
        >
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          {error}
        </p>
      )}

      <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
        <Button type="button" variant="outline" className="h-10" disabled={busy} onClick={onClose}>
          Vazgeç
        </Button>
        <Button
          type="submit"
          disabled={busy}
          className={cn('h-10', destructive && 'bg-destructive-solid text-white hover:bg-destructive-solid/90')}
        >
          {busy && <Loader2Icon className="animate-spin" aria-hidden />}
          {busy ? 'Kaydediliyor…' : kind === 'decide' ? 'Kararı kaydet' : TITLES[kind]}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Tek seçim: seçenek satırı (Şikâyet kararındaki gibi) */
function Choice({
  name,
  legend,
  value,
  error,
  onChange,
  options,
}: {
  name: string
  legend: string
  value: string | null
  error: string | null
  onChange: (v: string) => void
  options: { value: string; label: string; effect?: string }[]
}) {
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 font-semibold">
        {legend}
        <span className="text-destructive" aria-hidden>
          {' '}
          *
        </span>
      </legend>
      <div className="divide-y overflow-hidden rounded-md border" role="radiogroup" aria-label={legend}>
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-start gap-3 px-3 py-2.5 transition-colors hover:bg-muted/60',
              value === o.value && 'bg-primary/[0.07]',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="mt-0.5 size-4 accent-[var(--primary)]"
            />
            <span className="min-w-0">
              <span className="block font-medium">{o.label}</span>
              {o.effect && <span className="block text-[0.8125rem] text-muted-foreground">{o.effect}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive-strong">
          {error}
        </p>
      )}
    </fieldset>
  )
}

/** İtirazın bağlamı: alıcının iade gerekçesi, satıcının reddi, alıcının itirazı */
function DisputeContext({ p }: { p: AdminPackageView }) {
  const r = p.returnRequest
  const d = p.dispute?.opened
  return (
    <dl className="grid gap-2.5 rounded-md border px-3 py-2.5 text-[0.8125rem]">
      {r && (
        <div>
          <dt className="font-semibold">Alıcının iade gerekçesi</dt>
          <dd className="text-foreground/85">
            {RETURN_REASONS[r.reason as keyof typeof RETURN_REASONS] ?? reasonLabel(r.reason)}
            {r.note && <> · “{r.note}”</>}
          </dd>
        </div>
      )}
      {r?.rejectReason && (
        <div>
          <dt className="font-semibold">Satıcının reddi</dt>
          <dd className="text-foreground/85">“{r.rejectReason}”</dd>
        </div>
      )}
      <div>
        <dt className="font-semibold">Alıcının itirazı</dt>
        <dd className="text-foreground/85">{d?.note ? `“${d.note}”` : 'Açıklama yazmadı.'}</dd>
      </div>
    </dl>
  )
}
