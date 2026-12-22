import { useState } from 'react'
import { toast } from 'sonner'
import { ImageIcon } from 'lucide-react'
import {
  PHOTO_TYPE_LABELS,
  SETTING_BOUNDS,
  SUPPORTED_PHOTO_TYPES,
  listingLimitsUpdateSchema,
  type AdminSettings,
  type ListingLimits,
  type SupportedPhotoType,
} from '@sepotto/shared'
import { ApiRequestError } from '@/lib/api'
import { ReauthCancelled } from '@/features/admin/reauth'
import { Breadcrumb, LoadError, PageHeader } from '@/features/admin/page-parts'
import { Ago, Card } from '@/features/admin/ui'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useAdminSettings, useSaveSettings } from './queries'

/**
 * Karar #94 · Yönetim › Ayarlar (yalnız Sistem Yöneticisi). İlan sınırları: değişince satıcının ilan formu yeni sınırla çalışır; yayındaki
 * ilanlara dokunulmaz (fotoğraf sınırı yalnız yeni fotoğraf eklerken uygulanır). Kaydetmek şifre doğrulaması ister; iki yönetici aynı
 * anda kaydederse ikincisinin kaydı ötekini ezmez, güncel değerler yüklenir.
 */
export function AdminSettingsPage() {
  const settings = useAdminSettings()
  return (
    <div className="space-y-5">
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Ayarlar' }]} />
      <PageHeader title="Ayarlar" />
      {settings.isPending ? (
        <ul className="divide-y admin-box" aria-busy="true" aria-label="Yükleniyor">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className="flex items-center gap-6 px-4 py-4">
              <span className="h-3 w-40 animate-pulse rounded bg-muted" />
              <span className="h-8 w-28 animate-pulse rounded bg-muted" />
            </li>
          ))}
        </ul>
      ) : settings.isError ? (
        <div className="admin-box">
          <LoadError message={settings.error.message} onRetry={() => void settings.refetch()} />
        </div>
      ) : (
        // Sürüm değişince (kayıt ya da başkasının değişikliği) form yeni değerlerle baştan kurulur
        <LimitsForm key={settings.data.version} data={settings.data} onStale={() => void settings.refetch()} />
      )}
    </div>
  )
}

type Draft = { maxPhotos: string; maxPhotoSizeMb: string; maxDescriptionLength: string; allowedPhotoTypes: SupportedPhotoType[] }
const toDraft = (l: ListingLimits): Draft => ({
  maxPhotos: String(l.maxPhotos),
  maxPhotoSizeMb: String(l.maxPhotoSizeMb),
  maxDescriptionLength: String(l.maxDescriptionLength),
  allowedPhotoTypes: l.allowedPhotoTypes.filter((t): t is SupportedPhotoType => (SUPPORTED_PHOTO_TYPES as readonly string[]).includes(t)),
})
const num = (v: string) => (v.trim() === '' ? Number.NaN : Number(v))

function LimitsForm({ data, onStale }: { data: AdminSettings; onStale: () => void }) {
  const initial = toDraft(data.limits)
  const [draft, setDraft] = useState<Draft>(initial)
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const save = useSaveSettings()
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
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
        toast.error('Ayarlar bu arada değişti; güncel değerler yüklendi')
        onStale()
        return
      }
      setNotice(error instanceof ApiRequestError ? error.message : 'Ayarlar kaydedilemedi. Tekrar deneyin.')
    }
  }

  const b = SETTING_BOUNDS
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="max-w-3xl">
      <Card
        title="İlan sınırları"
        icon={ImageIcon}
        aside={
          data.updated && (
            <span>
              {data.updated.by} · <Ago iso={data.updated.at} />
            </span>
          )
        }
      >
        {notice && (
          <div className="border-b px-4 py-3">
            <FormNotice notice={{ tone: 'error', message: notice }} />
          </div>
        )}
        <div className="divide-y">
          <NumberRow
            id="maxPhotos"
            label="İlan başına fotoğraf"
            unit="adet"
            bounds={b.maxPhotos}
            value={draft.maxPhotos}
            error={errors.maxPhotos}
            onChange={(v) => set('maxPhotos', v)}
          />
          <NumberRow
            id="maxPhotoSizeMb"
            label="Fotoğraf boyutu"
            unit="MB"
            bounds={b.maxPhotoSizeMb}
            value={draft.maxPhotoSizeMb}
            error={errors.maxPhotoSizeMb}
            onChange={(v) => set('maxPhotoSizeMb', v)}
          />
          <NumberRow
            id="maxDescriptionLength"
            label="Açıklama uzunluğu"
            unit="karakter"
            bounds={b.maxDescriptionLength}
            value={draft.maxDescriptionLength}
            error={errors.maxDescriptionLength}
            onChange={(v) => set('maxDescriptionLength', v)}
          />
          <fieldset className="grid gap-2 px-4 py-3.5 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center">
            <legend className="sr-only">Fotoğraf türleri</legend>
            <span aria-hidden className="text-sm font-medium">
              Fotoğraf türleri
            </span>
            <div>
              <div className="flex flex-wrap gap-2">
                {SUPPORTED_PHOTO_TYPES.map((t) => {
                  const on = draft.allowedPhotoTypes.includes(t)
                  return (
                    <label
                      key={t}
                      className={cn(
                        'flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm transition-colors',
                        on ? 'border-primary/40 bg-accent/60 font-medium' : 'hover:bg-muted',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) =>
                          set(
                            'allowedPhotoTypes',
                            SUPPORTED_PHOTO_TYPES.filter((x) => (x === t ? e.target.checked : draft.allowedPhotoTypes.includes(x))),
                          )
                        }
                        className="size-4 accent-[var(--primary)]"
                      />
                      {PHOTO_TYPE_LABELS[t]}
                    </label>
                  )
                })}
              </div>
              {errors.allowedPhotoTypes && (
                <p role="alert" className="mt-1.5 text-xs text-destructive-strong">
                  {errors.allowedPhotoTypes}
                </p>
              )}
            </div>
          </fieldset>
        </div>
        <div className="flex items-center justify-end gap-2 border-t bg-muted/30 px-4 py-3">
          <Button type="button" variant="outline" disabled={!dirty || save.isPending} onClick={() => (setDraft(initial), setErrors({}))}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </div>
      </Card>
    </form>
  )
}

function NumberRow({
  id,
  label,
  unit,
  bounds,
  value,
  error,
  onChange,
}: {
  id: string
  label: string
  unit: string
  bounds: { min: number; max: number }
  value: string
  error?: string
  onChange: (v: string) => void
}) {
  const range = `${bounds.min.toLocaleString('tr-TR')}–${bounds.max.toLocaleString('tr-TR')}`
  return (
    <div className="grid gap-2 px-4 py-3.5 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div>
        <div className="flex items-center gap-2.5">
          <Input
            id={id}
            inputMode="numeric"
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
            aria-invalid={!!error}
            aria-describedby={`${id}-range${error ? ` ${id}-error` : ''}`}
            className="h-9 w-28 tabular-nums"
          />
          <span className="text-sm text-muted-foreground">{unit}</span>
          <span id={`${id}-range`} className="ml-auto text-xs text-muted-foreground tabular-nums sm:ml-2">
            {range}
          </span>
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-destructive-strong">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
