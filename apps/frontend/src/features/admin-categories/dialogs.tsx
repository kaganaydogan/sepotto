import { useState } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import {
  BDDK_INSTALLMENT_PRESETS,
  CATEGORY_NAME_MAX,
  effectiveMaxInstallments,
  renameCategorySchema,
  type AdminCategoryDetail,
} from '@sepotto/shared'
import { DeskDialog, FieldNote, SelectBox } from '@/features/admin/desk'
import { fieldMessages, useCategorySubmit } from './actions'
import { useCategoryTree, useCreateCategory, useMoveCategory, useRenameCategory, useSetInstallments } from './queries'
import type { ConfirmCopy } from './status-copy'

interface CategoryRef {
  id: string
  name: string
}

// ───────────── Ekle / yeniden adlandır ─────────────

type NameDialogMode = { kind: 'root' } | { kind: 'child'; parent: CategoryRef } | { kind: 'rename'; category: CategoryRef }

export function CategoryNameDialog({
  mode,
  onDone,
  onClose,
}: {
  mode: NameDialogMode
  /** Eklenen kategori (ör. yeni alt kategoriye gitmek için) */
  onDone?: (detail: AdminCategoryDetail) => void
  onClose: () => void
}) {
  const [name, setName] = useState(mode.kind === 'rename' ? mode.category.name : '')
  const create = useCreateCategory()
  const rename = useRenameCategory()
  const form = useCategorySubmit(onClose)

  const submit = () => {
    const parsed = renameCategorySchema.safeParse({ name })
    if (!parsed.success) return form.setErrors(fieldMessages(parsed.error.issues))
    const clean = parsed.data.name
    void form.run(
      async () => {
        if (mode.kind === 'rename') await rename.mutateAsync({ id: mode.category.id, name: clean })
        else onDone?.(await create.mutateAsync({ name: clean, parentId: mode.kind === 'child' ? mode.parent.id : null }))
      },
      mode.kind === 'rename' ? 'Kategori adı değişti' : `${clean} eklendi`,
    )
  }

  return (
    <DeskDialog
      title={mode.kind === 'root' ? 'Yeni ana kategori' : mode.kind === 'child' ? 'Yeni alt kategori' : 'Yeniden adlandır'}
      description="Kategorinin adı"
      submitLabel={mode.kind === 'rename' ? 'Kaydet' : 'Ekle'}
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <label className="dk-field">
        Kategori adı
        <input
          className="dk-input"
          value={name}
          maxLength={CATEGORY_NAME_MAX}
          autoComplete="off"
          placeholder={mode.kind === 'root' ? 'Ör. Spor ve Outdoor' : 'Ör. Kamp Malzemesi'}
          aria-invalid={!!form.errors.name}
          onChange={(e) => setName(e.target.value)}
        />
        {mode.kind === 'child' && !form.errors.name && <small>{mode.parent.name} altına eklenir</small>}
        <FieldNote error={form.errors.name} />
      </label>
    </DeskDialog>
  )
}

// ───────────── Başka ana kategoriye taşı ─────────────

export function MoveCategoryDialog({ category, onClose }: { category: CategoryRef & { parentId: string | null }; onClose: () => void }) {
  const targets = (useCategoryTree().data?.items ?? []).filter((r) => r.id !== category.parentId)
  const [to, setTo] = useState('')
  const target = targets.find((t) => t.id === to)
  const move = useMoveCategory()
  const form = useCategorySubmit(onClose)

  return (
    <DeskDialog
      title="Başka ana kategoriye taşı"
      description={`${category.name} ilanları ve özel alanlarıyla birlikte taşınır.`}
      submitLabel="Taşı"
      busy={form.busy}
      problem={form.problem}
      onSubmit={() => {
        if (!target) return form.setErrors({ parentId: 'Ana kategori seçin' })
        void form.run(() => move.mutateAsync({ id: category.id, parentId: target.id }), `${category.name} artık ${target.name} altında`)
      }}
      onClose={onClose}
    >
      <p>
        <b>{category.name}</b> ilanları ve özel alanlarıyla birlikte taşınır.
      </p>
      <label className="dk-field">
        Yeni ana kategori
        <SelectBox value={to} aria-invalid={!!form.errors.parentId} onChange={(e) => setTo(e.target.value)}>
          <option value="" disabled>
            Seçin
          </option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {!t.isActive && ' (pasif)'}
            </option>
          ))}
        </SelectBox>
        <FieldNote error={form.errors.parentId} />
      </label>
      {target?.isActive === false && <Warning>{target.name} pasif, aktifleşene kadar yeni ilanda seçilemez.</Warning>}
    </DeskDialog>
  )
}

// ───────────── Pasife al / aktifleştir (karar #32) ─────────────

export function ConfirmDialog({ copy, run, onClose }: { copy: ConfirmCopy; run: () => Promise<unknown>; onClose: () => void }) {
  const form = useCategorySubmit(onClose)
  return (
    <DeskDialog
      title={copy.title}
      description={copy.effects.join('. ')}
      submitLabel={copy.confirm}
      danger={copy.destructive}
      busy={form.busy}
      problem={form.problem}
      onSubmit={() => void form.run(run, copy.done)}
      onClose={onClose}
    >
      <p>
        <b>{copy.subject}</b>
      </p>
      <ul className="dk-effects">
        {copy.effects.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      {copy.warning && <Warning>{copy.warning}</Warning>}
    </DeskDialog>
  )
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="dk-warn">
      <TriangleAlertIcon aria-hidden />
      <span>{children}</span>
    </p>
  )
}

// ───────────── Taksit sınırı (karar #81, #94) ─────────────

/** Seçilebilen sınırlar (sitenin taksit tablosundaki satırlar ve 0) */
const LIMITS = [0, 2, 3, 4, 6, 9, 12] as const

/** Geçerli sınır: alt kategoride ana kategorinin sınırı da hesaba katılır */
export function installmentText(own: number | null, parent: number | null = null) {
  if (own === null && parent === null) return 'Sınır yok'
  const n = effectiveMaxInstallments(own, parent)
  return n <= 1 ? 'Taksit yok' : `En çok ${n}`
}

/** Başlığın altında: "taksit sınırı yok", "en çok 6 taksit" */
export function installmentPhrase(own: number | null, parent: number | null = null) {
  const text = installmentText(own, parent)
  return text === 'Sınır yok' ? 'taksit sınırı yok' : text === 'Taksit yok' ? 'taksit yok' : `${text.toLocaleLowerCase('tr')} taksit`
}

export function InstallmentsDialog({
  category,
  parentLimit,
  onClose,
}: {
  category: CategoryRef & { maxInstallments: number | null }
  /** Alt kategoride ana kategorinin sınırı */
  parentLimit: number | null
  onClose: () => void
}) {
  const [value, setValue] = useState<number | null>(category.maxInstallments)
  const save = useSetInstallments()
  const form = useCategorySubmit(onClose)
  const capped = parentLimit !== null && (value === null || value > parentLimit)
  return (
    <DeskDialog
      title="Taksit sınırı"
      description={`${category.name} kategorisinde kredi kartına en çok kaç taksit yapılabileceği`}
      submitLabel="Kaydet"
      busy={form.busy}
      problem={form.problem}
      onSubmit={() =>
        value === category.maxInstallments
          ? onClose()
          : void form.run(() => save.mutateAsync({ id: category.id, maxInstallments: value }), 'Taksit sınırı kaydedildi')
      }
      onClose={onClose}
    >
      <fieldset className="dk-field">
        <legend>{category.name}</legend>
        <div className="dk-pick">
          {[null, ...LIMITS].map((v) => (
            <label key={String(v)}>
              <input type="radio" name="taksit" checked={value === v} onChange={() => setValue(v)} />
              {v === null ? 'Sınır yok' : v === 0 ? 'Taksit yok' : v}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="dk-field">
        <span>BDDK sınırları</span>
        <div className="dk-presets" role="group" aria-label="BDDK sınırları">
          {BDDK_INSTALLMENT_PRESETS.map((p) => (
            <button key={p.label} type="button" aria-pressed={value === p.value} onClick={() => setValue(p.value)}>
              {p.label}, {p.value === 0 ? 'taksit yok' : p.value}
            </button>
          ))}
        </div>
      </div>
      {capped && <Warning>Ana kategorinin sınırı geçerli olur: {installmentPhrase(parentLimit)}</Warning>}
    </DeskDialog>
  )
}
