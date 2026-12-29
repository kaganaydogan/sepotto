import { useState } from 'react'
import { toast } from 'sonner'
import { LockIcon, MinusIcon, PlusIcon } from 'lucide-react'
import {
  ACCOUNT_DELETION_DAYS,
  ACCOUNT_EVENT_KEEP_DAYS,
  AUTO_CANCEL_LATE_BUSINESS_DAYS,
  AUTO_DELIVER_DAYS,
  AUTO_RETURN_APPROVE_BUSINESS_DAYS,
  AUTO_RETURN_REFUND_DAYS,
  DISPUTE_DAYS,
  DISPUTE_DECIDE_BUSINESS_DAYS,
  MISSING_ANSWER_BUSINESS_DAYS,
  RETURN_SHIP_DAYS,
  PHOTO_TYPE_LABELS,
  SETTING_BOUNDS,
  SHIP_WITHIN_BUSINESS_DAYS,
  SUPPORTED_PHOTO_TYPES,
  listingLimitsUpdateSchema,
  type AdminSettings,
  type ListingLimits,
  type SupportedPhotoType,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { useCan } from '@/features/admin/can'
import { Check, DeskButton, FieldNote, UnsavedGuard, useSaveKey } from '@/features/admin/desk'
import { Band, FactGrid } from '@/features/admin/desk-detail'
import { Breadcrumb, LoadError } from '@/features/admin/page-parts'
import { ReauthCancelled } from '@/features/admin/reauth'
import { useAudit } from '@/features/admin-audit/queries'
import { formatDateTime } from '@/features/admin-users/format'
import { useAdminSettings, useSaveSettings } from './queries'

/**
 * Karar #94, #105 · Yönetim › Ayarlar. İlan sınırları: değişince satıcının ilan formu yeni sınırla çalışır; yayındaki ilanlara dokunulmaz
 * (fotoğraf sınırı yalnız yeni fotoğraf eklerken uygulanır). Kaydetmek şifre doğrulaması ister; iki yönetici aynı anda kaydederse
 * ikincisinin kaydı ötekini ezmez, güncel değerler yüklenir. Sözleşmede yazılı süreler yalnız gösterilir.
 */
export function AdminSettingsPage() {
  const settings = useAdminSettings()
  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Ayarlar' }]} />
      <div className="dk dk-main-side">
        {settings.data ? (
          // Sürüm değişince (kayıt ya da başkasının değişikliği) form yeni değerlerle baştan kurulur
          <Limits key={settings.data.version} data={settings.data} onStale={() => void settings.refetch()} />
        ) : (
          <section className="dk-main">
            {settings.isError ? (
              <LoadError message={settings.error.message} onRetry={() => void settings.refetch()} />
            ) : (
              <div className="dk-loading" aria-busy="true" aria-label="Yükleniyor">
                <i />
                <i />
                <i />
                <i />
              </div>
            )}
          </section>
        )}
        <aside className="dk-side" aria-label="Son değişiklikler">
          <header>
            <h2>Son değişiklikler</h2>
          </header>
          <div className="dk-side-body dk-flush">
            <Changes />
          </div>
        </aside>
      </div>
    </>
  )
}

function Changes() {
  const allowed = useCan()('audit.view')
  const audit = useAudit('alan=ayar', allowed)
  const items = audit.data?.items.slice(0, 12) ?? []
  if (audit.isError) return <LoadError message={audit.error.message} onRetry={() => void audit.refetch()} />
  if (allowed && !audit.data) return null
  if (items.length === 0) return <p className="dk-empty">Henüz değişiklik yok</p>
  return (
    <ol className="dk-timeline">
      {items.map((a) => (
        <li key={a.id} data-staff>
          <b>{a.detail ?? 'Ayarları değiştirdi'}</b>
          <small>
            {a.actor.name}, <time dateTime={a.at}>{formatDateTime(a.at)}</time>
          </small>
        </li>
      ))}
    </ol>
  )
}

const NUMBERS = [
  { id: 'maxPhotos', label: 'İlan başına fotoğraf', unit: 'adet', step: 1 },
  { id: 'maxPhotoSizeMb', label: 'Fotoğraf boyutu', unit: 'MB', step: 1 },
  { id: 'maxDescriptionLength', label: 'Açıklama uzunluğu', unit: 'karakter', step: 100 },
] as const
type NumberKey = (typeof NUMBERS)[number]['id']

type Draft = Record<NumberKey, string> & { allowedPhotoTypes: SupportedPhotoType[] }
const toDraft = (l: ListingLimits): Draft => ({
  maxPhotos: String(l.maxPhotos),
  maxPhotoSizeMb: String(l.maxPhotoSizeMb),
  maxDescriptionLength: String(l.maxDescriptionLength),
  allowedPhotoTypes: SUPPORTED_PHOTO_TYPES.filter((t) => l.allowedPhotoTypes.includes(t)),
})
const num = (v: string) => (v.trim() === '' ? Number.NaN : Number(v))
const plain = (n: number) => n.toLocaleString('tr-TR')

function Limits({ data, onStale }: { data: AdminSettings; onStale: () => void }) {
  const canEdit = useCan()('setting.update')
  const initial = toDraft(data.limits)
  const [draft, setDraft] = useState<Draft>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const save = useSaveSettings()
  const locked = !canEdit || save.isPending
  const count = (Object.keys(initial) as (keyof Draft)[]).filter((k) => String(draft[k]) !== String(initial[k])).length

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }
  const discard = () => {
    setDraft(initial)
    setErrors({})
    setProblem(null)
  }

  const submit = async () => {
    setProblem(null)
    const parsed = listingLimitsUpdateSchema.safeParse({
      maxPhotos: num(draft.maxPhotos),
      maxPhotoSizeMb: num(draft.maxPhotoSizeMb),
      maxDescriptionLength: num(draft.maxDescriptionLength),
      allowedPhotoTypes: draft.allowedPhotoTypes,
      version: data.version,
    })
    if (!parsed.success) {
      const next: Partial<Record<keyof Draft, string>> = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof Draft
        next[key] ??= issue.code === 'invalid_type' ? 'Bir sayı girin' : issue.message
      }
      setErrors(next)
      return
    }
    try {
      await save.mutateAsync(parsed.data)
      toast.success('Ayarlar kaydedildi')
    } catch (error) {
      if (error instanceof ReauthCancelled) return
      if (error instanceof ApiRequestError && error.code === 'SETTINGS_CHANGED') {
        toast.error('Ayarlar bu arada değişti, güncel değerler yüklendi')
        onStale()
        return
      }
      setProblem(error instanceof ApiRequestError ? error.message : 'Ayarlar kaydedilemedi. Tekrar deneyin.')
    }
  }
  useSaveKey(count > 0 && !locked, () => void submit())

  return (
    <form
      noValidate
      className="dk-main"
      aria-label="Ayarlar"
      onSubmit={(e) => {
        e.preventDefault()
        if (count > 0 && !locked) void submit()
      }}
    >
      <header className="dk-head dk-tools">
        <h1>Ayarlar</h1>
        {!canEdit && (
          <span className="dk-lock">
            <LockIcon aria-hidden />
            Değiştirme yetkiniz yok
          </span>
        )}
      </header>
      <div className="dk-body">
        <Band title="İlan sınırları">
          {NUMBERS.map((n) => (
            <NumberRow
              key={n.id}
              {...n}
              bounds={SETTING_BOUNDS[n.id]}
              value={draft[n.id]}
              error={errors[n.id]}
              disabled={locked}
              onChange={(v) => set(n.id, v)}
            />
          ))}
          <fieldset className="dk-setrow" disabled={locked}>
            <div>
              <b id="foto-turleri">Fotoğraf türleri</b>
              {errors.allowedPhotoTypes ? <FieldNote error={errors.allowedPhotoTypes} /> : <small>Satıcının yükleyebildikleri</small>}
            </div>
            <div className="dk-types" role="group" aria-labelledby="foto-turleri">
              {SUPPORTED_PHOTO_TYPES.map((t) => (
                <label key={t}>
                  <Check
                    checked={draft.allowedPhotoTypes.includes(t)}
                    onChange={(e) =>
                      set(
                        'allowedPhotoTypes',
                        SUPPORTED_PHOTO_TYPES.filter((x) => (x === t ? e.target.checked : draft.allowedPhotoTypes.includes(x))),
                      )
                    }
                  />
                  {PHOTO_TYPE_LABELS[t]}
                </label>
              ))}
            </div>
          </fieldset>
        </Band>
        <Band
          title="Süreler"
          aside={
            <span className="dk-lock">
              <LockIcon aria-hidden />
              Sözleşmede yazılı
            </span>
          }
        >
          <FactGrid
            facts={[
              { label: 'Kargoya verme', value: `${SHIP_WITHIN_BUSINESS_DAYS} iş günü` },
              { label: 'Geciken siparişin iptali', value: `Son günden ${AUTO_CANCEL_LATE_BUSINESS_DAYS} iş günü sonra` },
              { label: 'Teslim edildi sayılma', value: `Kargodan ${AUTO_DELIVER_DAYS} gün sonra` },
              { label: 'Satıcının iade yanıtı', value: `${AUTO_RETURN_APPROVE_BUSINESS_DAYS} iş günü` },
              { label: 'İade reddine itiraz', value: `${DISPUTE_DAYS} gün` },
              { label: 'İade ürününün gönderilmesi', value: `Onaydan sonra ${RETURN_SHIP_DAYS} gün` },
              { label: 'İade tutarının ödenmesi', value: `En geç kargodan ${AUTO_RETURN_REFUND_DAYS} gün sonra` },
              { label: 'Ulaşmayan pakete yanıt', value: `${MISSING_ANSWER_BUSINESS_DAYS} iş günü` },
              { label: 'Anlaşmazlık kararı', value: `${DISPUTE_DECIDE_BUSINESS_DAYS} iş günü` },
              { label: 'Hesap silme talebi', value: `${ACCOUNT_DELETION_DAYS} gün` },
              { label: 'Hesap hareketleri', value: `${ACCOUNT_EVENT_KEEP_DAYS} gün saklanır` },
            ]}
          />
        </Band>
      </div>
      <div className="dk-savebar" data-open={count > 0 || undefined} inert={count === 0}>
        <div>
          <b role="status">{problem ? <FieldNote error={problem} /> : count > 0 && `${count} değişiklik`}</b>
          <DeskButton disabled={save.isPending} onClick={discard}>
            Vazgeç
          </DeskButton>
          <DeskButton type="submit" kind="main" disabled={locked}>
            {save.isPending ? 'Kaydediliyor…' : 'Kaydet'}
          </DeskButton>
        </div>
      </div>
      <UnsavedGuard count={count} />
    </form>
  )
}

function NumberRow({
  id,
  label,
  unit,
  step,
  bounds: { min, max },
  value,
  error,
  disabled,
  onChange,
}: {
  id: string
  label: string
  unit: string
  step: number
  bounds: { min: number; max: number }
  value: string
  error?: string
  disabled: boolean
  onChange: (v: string) => void
}) {
  const n = num(value)
  const move = (by: number) => onChange(String(Math.min(max, Math.max(min, (Number.isNaN(n) ? min : n) + by))))
  return (
    <div className="dk-setrow">
      <div>
        <label htmlFor={id}>
          <b>{label}</b>
        </label>
        {error ? (
          <FieldNote id={`${id}-hata`} error={error} />
        ) : (
          <small id={`${id}-aralik`}>
            {plain(min)} ile {plain(max)} arası
          </small>
        )}
      </div>
      <span className="dk-stepper" data-bad={!!error || undefined}>
        <button type="button" disabled={disabled || n <= min} aria-label={`${label}: azalt`} onClick={() => move(-step)}>
          <MinusIcon aria-hidden />
        </button>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={value}
          disabled={disabled}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-hata` : `${id}-aralik`}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault()
            move(e.key === 'ArrowUp' ? step : -step)
          }}
        />
        <button type="button" disabled={disabled || n >= max} aria-label={`${label}: artır`} onClick={() => move(step)}>
          <PlusIcon aria-hidden />
        </button>
      </span>
      <em>{unit}</em>
    </div>
  )
}
