import { useState } from 'react'
import { LockIcon } from 'lucide-react'
import {
  FIELD_LABEL_MAX,
  FIELD_OPTIONS_MAX_COUNT,
  FIELD_OPTIONS_MIN_COUNT,
  FIELD_TYPES,
  FIELD_TYPE_HINTS,
  FIELD_TYPE_LABELS,
  createFieldSchema,
  updateFieldSchema,
  type AdminCategoryField,
  type FieldType,
} from '@sepotto/shared'
import { Check, DeskDialog, FieldNote } from '@/features/admin/desk'
import { fieldMessages, useCategorySubmit } from './actions'
import { useCreateField, useUpdateField } from './queries'

/** "Benzin\n\n Dizel \n" → ["Benzin", "Dizel"] (boş satırlar atılır) */
const toOptions = (text: string) =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

/** Özel alan ekle / düzenle. Tür sonradan değişmez (karar #33); kurallar sunucuyla aynı şemadan. */
export function FieldDialog({ categoryId, field, onClose }: { categoryId: string; field: AdminCategoryField | null; onClose: () => void }) {
  const [label, setLabel] = useState(field?.label ?? '')
  const [type, setType] = useState<FieldType | undefined>(field?.type)
  const [required, setRequired] = useState(field?.required ?? false)
  const [text, setText] = useState(field?.options.join('\n') ?? '')
  const create = useCreateField(categoryId)
  const update = useUpdateField(categoryId)
  const form = useCategorySubmit(onClose)
  const options = type === 'SELECT' ? toOptions(text) : []
  const removed = field?.options.filter((o) => !options.includes(o)) ?? []

  const submit = () => {
    if (field) {
      const parsed = updateFieldSchema.safeParse({ label, required, options })
      const errors = parsed.success ? {} : fieldMessages(parsed.error.issues)
      // Düzenlemede şema türü bilmez; en az seçenek kuralı kayıtlı türe göre burada (sunucuda da) denetlenir
      if (type === 'SELECT' && options.length < FIELD_OPTIONS_MIN_COUNT)
        errors.options ??= `Seçenek listesinde en az ${FIELD_OPTIONS_MIN_COUNT} seçenek olmalı`
      if (!parsed.success || Object.keys(errors).length > 0) return form.setErrors(errors)
      return void form.run(() => update.mutateAsync({ fieldId: field.id, ...parsed.data }), 'Alan kaydedildi')
    }
    const parsed = createFieldSchema.safeParse({ label, type, required, options })
    if (!parsed.success) return form.setErrors(fieldMessages(parsed.error.issues))
    void form.run(() => create.mutateAsync(parsed.data), `${parsed.data.label} alanı eklendi`)
  }

  return (
    <DeskDialog
      title={field ? 'Alanı düzenle' : 'Özel alan ekle'}
      description="Bu alt kategoride ilan verirken sorulan bilgi"
      submitLabel={field ? 'Kaydet' : 'Alanı ekle'}
      busy={form.busy}
      problem={form.problem}
      onSubmit={submit}
      onClose={onClose}
    >
      <label className="dk-field">
        Alan adı
        <input
          className="dk-input"
          value={label}
          maxLength={FIELD_LABEL_MAX}
          autoComplete="off"
          placeholder="Ör. Kilometre"
          aria-invalid={!!form.errors.label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <FieldNote error={form.errors.label} />
      </label>
      <fieldset className="dk-field">
        <legend>Tür</legend>
        {field ? (
          <span className="dk-lock">
            <LockIcon aria-hidden />
            {FIELD_TYPE_LABELS[field.type]}, sonradan değişmez
          </span>
        ) : (
          <div className="dk-choices" data-boxed>
            {FIELD_TYPES.map((t) => (
              <label key={t}>
                <input type="radio" name="tur" checked={type === t} onChange={() => setType(t)} />
                <span>
                  <b>{FIELD_TYPE_LABELS[t]}</b>
                  <small>{FIELD_TYPE_HINTS[t]}</small>
                </span>
              </label>
            ))}
          </div>
        )}
        <FieldNote error={form.errors.type} />
      </fieldset>
      {type === 'SELECT' && (
        <label className="dk-field">
          Seçenekler
          <textarea
            className="dk-input"
            rows={4}
            value={text}
            placeholder={'Benzin\nDizel\nLPG'}
            aria-invalid={!!form.errors.options}
            onChange={(e) => setText(e.target.value)}
          />
          <span className="dk-count">
            {form.errors.options ? <FieldNote error={form.errors.options} /> : <small>Her satıra bir seçenek</small>}
            <small className="tabular-nums">
              {options.length}/{FIELD_OPTIONS_MAX_COUNT}
            </small>
          </span>
          {removed.length > 0 && <small>{removed.join(', ')} yeni ilanlardan kalkar, eski ilanlarda durur</small>}
        </label>
      )}
      <label className="dk-optbox">
        <Check checked={required} onChange={(e) => setRequired(e.target.checked)} />
        <span>
          <b>Zorunlu</b>
          <small>İlan veren boş bırakamaz</small>
        </span>
      </label>
    </DeskDialog>
  )
}
