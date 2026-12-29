import { useState } from 'react'
import { toast } from 'sonner'
import { REASON_MIN, type BulkResult } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { Check, DeskButton, DeskDialog, ReasonBox } from './desk'
import type { Bulk } from './bulk'

/** Satırın başındaki seçim kutusu; kendi kaydında kapalı */
export function PickCell({ label, checked, off, onChange }: { label: string; checked: boolean; off?: boolean; onChange: () => void }) {
  return (
    <td className="dk-tick dk-full">
      <label>
        <Check checked={checked} disabled={off} onChange={onChange} aria-label={`Seç: ${label}`} />
      </label>
    </td>
  )
}

/** Başlıktaki "hepsini seç" kutusu (yalnız bu sayfadakiler) */
export function PickHead({ bulk }: { bulk: Pick<Bulk<unknown>, 'chosen' | 'all' | 'pickAll' | 'clear'> }) {
  return (
    <th className="dk-tick">
      <label>
        <Check
          checked={bulk.all}
          some={bulk.chosen.length > 0 && !bulk.all}
          onChange={bulk.all ? bulk.clear : bulk.pickAll}
          aria-label="Sayfadakilerin hepsini seç"
        />
      </label>
    </th>
  )
}

/** Seçim varken listenin altındaki çubuk (sayfalama satırının yerinde) */
export function BulkBar({
  bulk,
  unit,
  children,
}: {
  bulk: Pick<Bulk<unknown>, 'chosen' | 'all' | 'pickAll' | 'clear'>
  unit: string
  children: React.ReactNode
}) {
  return (
    <footer className="dk-foot dk-bulk" role="region" aria-label="Toplu işlem">
      <b aria-live="polite">
        {bulk.chosen.length} {unit} seçildi
      </b>
      {!bulk.all && (
        <DeskButton kind="plain" size="sm" className="dk-bulk-all" onClick={bulk.pickAll}>
          Hepsini seç
        </DeskButton>
      )}
      <DeskButton kind="plain" size="sm" onClick={bulk.clear}>
        Vazgeç
      </DeskButton>
      <span>{children}</span>
    </footer>
  )
}

/**
 * Toplu işlemin onayı: hangi kayıtlar, gerekiyorsa tek gerekçe. Kaydedilemeyen varsa pencere açık kalır ve her birinin nedenini yazar;
 * ötekiler kaydedilmiştir.
 */
export function BulkDialog({
  title,
  description,
  records,
  reason: wants,
  note,
  danger,
  submitLabel,
  doneText,
  run,
  onClose,
}: {
  title: string
  description: string
  records: { key: string; label: string }[]
  /** Gerekçe isteniyorsa ipucu */
  reason?: string
  note?: string
  danger?: boolean
  submitLabel: string
  /** "3 ilan yayına alındı." */
  doneText: (n: number) => string
  run: (reason: string | undefined) => Promise<BulkResult>
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [failed, setFailed] = useState<{ count: number; items: BulkResult['failed'] } | null>(null)
  const text = reason.trim()
  const error = wants && tried && text.length < REASON_MIN ? `En az ${REASON_MIN} karakter yazın` : undefined
  const nameOf = (key: string) => records.find((r) => r.key === key)?.label ?? 'Kayıt'

  const submit = async () => {
    setTried(true)
    if (wants && text.length < REASON_MIN) return
    setProblem(null)
    setBusy(true)
    try {
      const r = await run(wants ? text : undefined)
      if (r.done > 0) toast.success(doneText(r.done))
      if (r.failed.length > 0) setFailed({ count: r.done, items: r.failed })
      else onClose()
    } catch (e) {
      setProblem(e instanceof ApiRequestError ? (e.fieldErrors?.reason?.[0] ?? e.message) : 'İşlem kaydedilemedi. Tekrar deneyin.')
    } finally {
      setBusy(false)
    }
  }

  if (failed) {
    return (
      <DeskDialog
        title={`${failed.items.length} kayıt değişmedi`}
        description={`${failed.count} kayıt kaydedildi, ${failed.items.length} kayıt kaydedilemedi.`}
        onClose={onClose}
        onSubmit={onClose}
        submitLabel="Tamam"
        cancelLabel={null}
      >
        <ul className="dk-bulk-list" role="alert">
          {failed.items.map((f) => (
            <li key={f.key}>
              <b>{nameOf(f.key)}</b>
              <small>{f.message}</small>
            </li>
          ))}
        </ul>
      </DeskDialog>
    )
  }
  return (
    <DeskDialog
      title={title}
      description={description}
      onClose={onClose}
      onSubmit={() => void submit()}
      submitLabel={submitLabel}
      danger={danger}
      busy={busy}
      problem={problem}
    >
      <ul className="dk-bulk-list" tabIndex={0} aria-label="Seçilenler">
        {records.map((r) => (
          <li key={r.key}>
            <b>{r.label}</b>
          </li>
        ))}
      </ul>
      {wants && <ReasonBox value={reason} onChange={setReason} error={error} placeholder={wants} />}
      {note && <p className="dk-note">{note}</p>}
    </DeskDialog>
  )
}
