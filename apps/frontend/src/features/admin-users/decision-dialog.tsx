import { useId, useState } from 'react'
import { toast } from 'sonner'
import { REASON_MAX, reasonOptionalFormSchema, reasonRequiredSchema, type AdminUserDetail } from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useCan } from '@/features/admin/can'
import { Check, DeskDialog, FieldNote, Who } from '@/features/admin/desk'
import { ReauthCancelled } from '@/features/admin/reauth'
import { useRefreshAdminUsers, useUserDecision } from './queries'

const PRESETS = [
  { label: 'Kurallara aykırı ilan', text: 'Kurallara aykırı ilan paylaşımı.' },
  { label: 'İletişim bilgisi', text: 'İlanda telefon veya e-posta paylaşımı.' },
  { label: 'Sahte ilan', text: 'Sahte veya yanıltıcı ilan.' },
]

/**
 * Askıya al (gerekçe zorunlu, karar #22) ve etkinleştir (not isteğe bağlı). Askıda kargoya verilmemiş satışlar varsa alıcılar
 * beklemesin diye iptali önerilir (karar #92). Hesap bu arada değiştiyse pencere kapanır, güncel hâli yüklenir.
 */
export function AccountDialog({ user, action, onClose }: { user: AdminUserDetail; action: 'SUSPEND' | 'ACTIVATE'; onClose: () => void }) {
  const uid = useId()
  const may = useCan()
  const suspend = action === 'SUSPEND'
  const decision = useUserDecision(user.id)
  const refresh = useRefreshAdminUsers()
  const openSales = suspend && may('order.cancel') ? (user.seller?.openToShip ?? 0) : 0
  const [cancelOpenSales, setCancelOpenSales] = useState(true)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const parsed = (suspend ? reasonRequiredSchema : reasonOptionalFormSchema).safeParse({ reason })
  const error = tried && !parsed.success ? parsed.error.issues[0]?.message : undefined

  const submit = () => {
    setTried(true)
    if (!parsed.success) return
    setProblem(null)
    decision.mutate(
      { action, reason: parsed.data.reason, cancelOpenSales: openSales > 0 && cancelOpenSales },
      {
        onSuccess: (updated) => {
          toast.success(
            suspend
              ? 'Hesap askıya alındı, açık oturumları kapatıldı.'
              : updated.status === 'FROZEN'
                ? 'Askı kaldırıldı. Hesap, üyenin dondurduğu hâliyle duruyor.'
                : 'Hesap etkinleştirildi.',
          )
          onClose()
        },
        onError: (e) => {
          if (e instanceof ReauthCancelled) return
          if (e instanceof ApiRequestError && (e.status === 409 || e.status === 404)) {
            toast.error(e.message)
            onClose()
            void refresh()
            return
          }
          setProblem(e instanceof ApiRequestError ? (e.fieldErrors?.reason?.[0] ?? e.message) : 'İşlem kaydedilemedi. Tekrar deneyin.')
        },
      },
    )
  }

  const effect = suspend
    ? 'Açık oturumları hemen kapanır, etkinleştirilene kadar giriş yapamaz.'
    : 'Hesap yeniden açılır, kişi giriş yapabilir.'
  return (
    <DeskDialog
      title={suspend ? 'Hesabı askıya al' : 'Hesabı etkinleştir'}
      description={effect}
      submitLabel={suspend ? 'Askıya al' : 'Etkinleştir'}
      danger={suspend}
      busy={decision.isPending}
      problem={problem}
      onClose={onClose}
      onSubmit={submit}
    >
      <Who person={user} note={user.email} />
      <p>{effect}</p>
      {openSales > 0 && (
        <label className="dk-optbox">
          <Check checked={cancelOpenSales} disabled={decision.isPending} onChange={(e) => setCancelOpenSales(e.target.checked)} />
          <span>
            <b>Kargoya verilmemiş {openSales} satışını iptal et</b>
            <small>Tutar alıcılara iade edilir, ürünler stoğa döner. Kargodakiler sürer.</small>
          </span>
        </label>
      )}
      <div className="dk-field">
        <label htmlFor={`${uid}-reason`}>{suspend ? 'Gerekçe' : 'Not (isteğe bağlı)'}</label>
        {suspend && (
          <div className="dk-presets" role="group" aria-label="Hazır gerekçeler">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                title={p.text}
                aria-pressed={reason === p.text}
                disabled={decision.isPending}
                onClick={() => setReason(p.text)}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        <textarea
          id={`${uid}-reason`}
          rows={3}
          className="dk-input"
          value={reason}
          maxLength={REASON_MAX}
          disabled={decision.isPending}
          placeholder="Yalnız yönetim görür"
          onChange={(e) => setReason(e.target.value)}
          aria-required={suspend}
          aria-invalid={!!error}
          aria-describedby={error ? `${uid}-hata` : undefined}
        />
        <p className="dk-count">
          <FieldNote id={`${uid}-hata`} error={error} />
          <small className="tabular-nums">
            {reason.length}/{REASON_MAX}
          </small>
        </p>
      </div>
    </DeskDialog>
  )
}
