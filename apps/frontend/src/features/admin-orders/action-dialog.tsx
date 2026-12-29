import { useId, useState } from 'react'
import { toast } from 'sonner'
import {
  PLATFORM_CANCEL_REASONS,
  adminCancelPackageSchema,
  adminDeliverPackageSchema,
  disputeDecisionSchema,
  reasonLabel,
  type AdminPackageView,
  type DisputeKind,
  type PlatformCancelReason,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { DeskDialog, FieldNote } from '@/features/admin/desk'
import { ReauthCancelled } from '@/features/admin/reauth'
import { CASE_TITLES, openCase, tl } from './parts'
import { useAdminPackageAction, type AdminPackageAction } from './queries'

export type AdminActionKind = AdminPackageAction['kind']

const TITLES: Record<AdminActionKind, string> = {
  cancel: 'Paketi iptal et',
  deliver: 'Teslim edildi say',
  decide: 'Karara bağla',
}
const DONE: Record<string, string> = {
  cancel: 'Paket iptal edildi; alıcıya iade, stok geri eklendi.',
  refund: 'Tutar alıcıya iade edildi, paket kapandı.',
  deliver: 'Paket teslim edildi sayıldı.',
  BUYER: 'Karar kaydedildi: alıcı haklı.',
  SELLER: 'Karar kaydedildi: satıcı haklı.',
}
/** Kararın sonucu, anlaşmazlığın konusuna göre */
const EFFECTS: Record<DisputeKind, { BUYER: (amount: string) => string; SELLER: string }> = {
  RETURN_REJECTED: { BUYER: (a) => `İade onaylanır; satıcı ürünü alınca ${a} ödenir`, SELLER: 'Ret geçerli, ürün alıcıda kalır' },
  RETURN_PROBLEM: { BUYER: (a) => `${a} alıcıya iade edilir`, SELLER: 'İade kabul edilmez, tutar iade edilmez' },
  NOT_DELIVERED: { BUYER: (a) => `${a} alıcıya iade edilir`, SELLER: 'Paket teslim edilmiş sayılır' },
}
const NOTE_MAX: Record<AdminActionKind, number> = { cancel: 300, deliver: 300, decide: 500 }

/**
 * Karar #92, #105 · yönetimin paket müdahalesi. Gerekçe zorunlu (5+). Paket o arada değiştiyse (409) ya da yönetici taraf çıktıysa (403)
 * hata pencerede yazar, ekran güncel hâli yükler. İstek sürerken pencere kapanmaz.
 */
export function AdminActionDialog({
  number,
  kind,
  pkg: p,
  onClose,
}: {
  number: string
  kind: AdminActionKind
  pkg: AdminPackageView
  onClose: () => void
}) {
  const mutation = useAdminPackageAction(number)
  const uid = useId()
  const [reason, setReason] = useState<PlatformCancelReason | null>(null)
  const [outcome, setOutcome] = useState<'BUYER' | 'SELLER' | null>(null)
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const busy = mutation.isPending
  const open = openCase(p)
  // Kargoya verilmiş paket iptal edilmez, tutarı iade edilir: stok geri gelmez (karar #125)
  const refund = kind === 'cancel' && p.shippedAt !== null
  const title = refund ? 'Tutarı iade et' : TITLES[kind]
  const amount = tl(open?.ret?.amount ?? p.paidTotal)

  const parsed =
    kind === 'cancel'
      ? adminCancelPackageSchema.safeParse({ reason, note })
      : kind === 'deliver'
        ? adminDeliverPackageSchema.safeParse({ note })
        : disputeDecisionSchema.safeParse({ outcome, note })
  const issue = (field: string) =>
    !tried || parsed.success ? undefined : parsed.error.issues.find((i) => i.path[0] === field)?.message

  const submit = () => {
    setTried(true)
    if (!parsed.success) return
    setProblem(null)
    mutation.mutate({ kind, id: p.id, body: parsed.data } as AdminPackageAction, {
      onSuccess: () => {
        toast.success(DONE[kind === 'decide' ? outcome! : refund ? 'refund' : kind])
        onClose()
      },
      onError: (err) => {
        if (err instanceof ReauthCancelled) return
        setProblem(
          err instanceof ApiRequestError
            ? [403, 404, 409].includes(err.status)
              ? `${err.message} Sipariş güncel hâliyle yenilendi.`
              : err.message
            : 'İşlem kaydedilemedi. Tekrar deneyin.',
        )
      },
    })
  }

  const first = p.items[0]
  const what = first ? `${first.title}${p.items.length > 1 ? ` ve ${p.items.length - 1} ürün daha` : ''}` : ''
  const noteError = issue('note')

  return (
    <DeskDialog
      title={title}
      description={what}
      onClose={onClose}
      onSubmit={submit}
      submitLabel={kind === 'decide' ? 'Kararı kaydet' : title}
      danger={kind === 'cancel' || outcome === 'BUYER'}
      busy={busy}
      problem={problem}
    >
      <p className="dk-subline">
        <b>{what}</b>
        <span>{kind === 'decide' && open ? `${CASE_TITLES[open.dispute.kind]}, ${amount}` : amount}</span>
      </p>
      {kind === 'decide' && open && <DisputeContext p={p} open={open} />}
      {kind === 'cancel' && (
        <Choice
          legend={refund ? 'İade nedeni' : 'İptal nedeni'}
          error={issue('reason')}
          value={reason}
          disabled={busy}
          onChange={(v) => setReason(v as PlatformCancelReason)}
          options={(Object.keys(PLATFORM_CANCEL_REASONS) as PlatformCancelReason[])
            .filter((k) => refund || k !== 'NOT_DELIVERED')
            .map((k) => ({ value: k, label: PLATFORM_CANCEL_REASONS[k] }))}
        />
      )}
      {kind === 'decide' && open && (
        <Choice
          legend="Karar"
          error={issue('outcome')}
          value={outcome}
          disabled={busy}
          onChange={(v) => setOutcome(v as 'BUYER' | 'SELLER')}
          options={[
            { value: 'BUYER', label: 'Alıcı haklı', effect: EFFECTS[open.dispute.kind].BUYER(amount), danger: true },
            { value: 'SELLER', label: 'Satıcı haklı', effect: EFFECTS[open.dispute.kind].SELLER },
          ]}
        />
      )}
      <div className="dk-field">
        <label htmlFor={`${uid}-note`}>{kind === 'deliver' ? 'Not' : 'Açıklama'}</label>
        <textarea
          id={`${uid}-note`}
          rows={3}
          className="dk-input"
          value={note}
          disabled={busy}
          maxLength={NOTE_MAX[kind]}
          placeholder={kind === 'deliver' ? 'Yalnız işlem geçmişinde görünür' : 'Alıcı ve satıcı görür'}
          onChange={(e) => setNote(e.target.value)}
          aria-required
          aria-invalid={!!noteError}
          aria-describedby={noteError ? `${uid}-hata` : undefined}
        />
        <p className="dk-count">
          <FieldNote id={`${uid}-hata`} error={noteError} />
          <small className="tabular-nums">
            {note.length}/{NOTE_MAX[kind]}
          </small>
        </p>
      </div>
      <p className="dk-note">
        {kind === 'cancel' &&
          (refund
            ? 'Tutar alıcının kartına iade edilir, stok değişmez. İki tarafa bildirim gider.'
            : 'Tutar alıcının kartına iade edilir, ürünler stoğa döner. İki tarafa bildirim gider.')}
        {kind === 'deliver' && 'Alıcının iade süresi bugünden başlar, alıcıya bildirim gider.'}
        {kind === 'decide' && 'Karar kesindir, değiştirilemez. İki tarafa bildirim gider.'}
      </p>
    </DeskDialog>
  )
}

/** Tek seçim: karar bölmesindeki seçenek satırları */
function Choice({
  legend,
  value,
  error,
  disabled,
  onChange,
  options,
}: {
  legend: string
  value: string | null
  error?: string
  disabled: boolean
  onChange: (v: string) => void
  options: { value: string; label: string; effect?: string; danger?: boolean }[]
}) {
  const name = useId()
  return (
    <fieldset className="dk-field" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="dk-choices" data-boxed>
        {options.map((o) => (
          <label key={o.value} data-danger={o.danger || undefined}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span>
              <b>{o.label}</b>
              {o.effect && <small>{o.effect}</small>}
            </span>
          </label>
        ))}
      </div>
      <FieldNote error={error} />
    </fieldset>
  )
}

/** İki tarafın sözü yan yana */
function DisputeContext({ p, open }: { p: AdminPackageView; open: NonNullable<ReturnType<typeof openCase>> }) {
  const { dispute: d, ret: r } = open
  const buyer = r ?? p.issue
  const sellerSays =
    d.kind === 'RETURN_REJECTED' ? r?.rejectReason : [d.reason && `${reasonLabel(d.reason)}.`, d.note].filter(Boolean).join(' ')
  return (
    <dl className="dk-dispute">
      <div>
        <dt>Alıcı</dt>
        <dd>
          {buyer && <b>{reasonLabel(buyer.reason)}</b>}
          {buyer?.note && <span>{buyer.note}</span>}
          {d.kind === 'RETURN_REJECTED' && d.note && <span>İtirazı: {d.note}</span>}
        </dd>
      </div>
      <div>
        <dt>Satıcı</dt>
        <dd>{sellerSays || 'Süresinde yanıt vermedi'}</dd>
      </div>
    </dl>
  )
}
