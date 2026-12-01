import { useState } from 'react'
import { useForm, useWatch, type FieldErrors, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { ListPlusIcon, LockIcon, PencilIcon } from 'lucide-react'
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
import { applyApiErrors } from '@/lib/form-errors'
import { FormField } from '@/components/form-field'
import { FormNotice } from '@/components/form-notice'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { ActionDialog } from './parts'
import { isStaleError, lockedSubmit } from './actions'
import { useCreateField, useRefreshCategories, useUpdateField } from './queries'

/** Form değerleri. Seçenekler kutuda her satıra bir tane yazılır; gönderirken listeye çevrilir. */
interface FieldForm {
  label: string
  type: FieldType | ''
  required: boolean
  options: string
}

const FIELDS = ['label', 'type', 'required', 'options'] as const

/** "Benzin\n\n Dizel \n" → ["Benzin", "Dizel"] (boş satırlar atılır) */
const toOptions = (text: string) =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)

/**
 * Formu ortak şemayla doğrular (sunucunun kullandığı kurallar). Düzenlemede tür değişmediği için
 * "en az 2 seçenek" kuralı alanın kayıtlı türüne göre burada ayrıca kontrol edilir.
 */
function resolverFor(editing: AdminCategoryField | null): Resolver<FieldForm> {
  return (values) => {
    const options = toOptions(values.options)
    const parsed = editing
      ? updateFieldSchema.safeParse({ label: values.label, required: values.required, options })
      : createFieldSchema.safeParse({ label: values.label, type: values.type || undefined, required: values.required, options })

    const errors: FieldErrors<FieldForm> = {}
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldForm
        if (key && !errors[key]) errors[key] = { type: 'validate', message: issue.message }
      }
    }
    if (editing?.type === 'SELECT' && !errors.options && options.length < FIELD_OPTIONS_MIN_COUNT) {
      errors.options = { type: 'validate', message: `Seçenek listesinde en az ${FIELD_OPTIONS_MIN_COUNT} seçenek olmalı` }
    }
    return Object.keys(errors).length > 0 ? { values: {}, errors } : { values, errors: {} }
  }
}

export function FieldDialog({
  categoryId,
  state,
  onClose,
}: {
  categoryId: string
  /** null: kapalı · { field: null }: yeni alan · { field }: düzenle */
  state: { field: AdminCategoryField | null } | null
  onClose: () => void
}) {
  return (
    <ActionDialog open={state !== null} onClose={onClose} className="sm:max-w-lg">
      {({ setBusy }) =>
        state && <FieldFormBody categoryId={categoryId} editing={state.field} setBusy={setBusy} onClose={onClose} />
      }
    </ActionDialog>
  )
}

function FieldFormBody({
  categoryId,
  editing,
  setBusy,
  onClose,
}: {
  categoryId: string
  editing: AdminCategoryField | null
  setBusy: (busy: boolean) => void
  onClose: () => void
}) {
  const create = useCreateField(categoryId)
  const update = useUpdateField(categoryId)
  const refresh = useRefreshCategories()
  const [notice, setNotice] = useState<string | null>(null)

  const form = useForm<FieldForm>({
    resolver: resolverFor(editing),
    defaultValues: {
      label: editing?.label ?? '',
      type: editing?.type ?? '',
      required: editing?.required ?? false,
      options: editing?.options.join('\n') ?? '',
    },
    mode: 'onTouched',
  })
  const {
    register,
    setValue,
    formState: { errors, isSubmitting },
  } = form
  const [type, required, optionsText, label] = useWatch({
    control: form.control,
    name: ['type', 'required', 'options', 'label'],
  })
  const optionCount = toOptions(optionsText).length
  const removedOptions = editing ? editing.options.filter((o) => !toOptions(optionsText).includes(o)) : []

  const submit = form.handleSubmit(async (values) => {
    setNotice(null)
    const options = values.type === 'SELECT' ? toOptions(values.options) : []
    try {
      if (editing) {
        await update.mutateAsync({ fieldId: editing.id, label: values.label, required: values.required, options })
        toast.success('Alan güncellendi.')
      } else {
        await create.mutateAsync({ label: values.label, type: values.type as FieldType, required: values.required, options })
        toast.success(`"${values.label.trim()}" alanı eklendi.`)
      }
      onClose()
    } catch (error) {
      if (isStaleError(error)) {
        toast.error(error.message)
        onClose()
        void refresh()
        return
      }
      setNotice(applyApiErrors(error, form.setError, FIELDS))
    }
  })

  return (
    <form onSubmit={lockedSubmit(submit, setBusy)} noValidate className="flex flex-col gap-5">
      <div className="flex gap-4 pr-6">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-primary ring-1 ring-primary/15">
          {editing ? <PencilIcon className="size-5" aria-hidden /> : <ListPlusIcon className="size-5" aria-hidden />}
        </span>
        <div className="space-y-1.5">
          <DialogTitle>{editing ? 'Alanı düzenle' : 'Özel alan ekle'}</DialogTitle>
          <DialogDescription>
            {editing
              ? 'Ad, zorunluluk ve seçenekler değiştirilebilir. Değişiklik yeni ve düzenlenen ilanlarda geçerli olur.'
              : 'Bu alt kategoride ilan verirken sorulacak bilgi (ör. Kilometre, Ürün durumu).'}
          </DialogDescription>
        </div>
      </div>

      {notice && <FormNotice notice={{ tone: 'error', message: notice }} />}

      <FormField id="field-label" label="Alan adı" error={errors.label}>
        {(field) => (
          <div className="space-y-1.5">
            <Input
              {...field}
              autoFocus
              maxLength={FIELD_LABEL_MAX}
              placeholder="Ör. Kilometre"
              autoComplete="off"
              className="h-10"
              {...register('label')}
            />
            <p className="text-right text-xs text-muted-foreground tabular-nums">
              {label.length}/{FIELD_LABEL_MAX}
            </p>
          </div>
        )}
      </FormField>

      {/* Tür: yeni alanda seçilir; sonradan değişmez (karar #33) */}
      <fieldset aria-describedby={errors.type ? 'field-type-error' : 'field-type-hint'} className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Alan türü</legend>
        {editing ? (
          <div id="field-type-hint" className="flex items-start gap-3 rounded-lg border bg-muted/40 px-3 py-2.5 text-sm">
            <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div>
              <p className="font-medium">{FIELD_TYPE_LABELS[editing.type]}</p>
              <p className="text-muted-foreground">
                Tür sonradan değiştirilemez; eski ilanlardaki değerler bozulmasın diye. Yanlışsa bu alanı pasife alıp
                yenisini ekleyin.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {FIELD_TYPES.map((t) => (
              <label
                key={t}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors',
                  'has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
                  type === t ? 'border-primary bg-accent' : 'hover:bg-muted/60',
                  errors.type && 'border-destructive',
                )}
              >
                <input
                  type="radio"
                  value={t}
                  className="mt-0.5 size-4 accent-primary"
                  {...register('type', { onChange: () => form.clearErrors('options') })}
                />
                <span>
                  <span className="block font-medium">{FIELD_TYPE_LABELS[t]}</span>
                  <span className="block text-xs text-muted-foreground">{FIELD_TYPE_HINTS[t]}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        <FieldError id="field-type-error" errors={[errors.type]} />
      </fieldset>

      {(editing?.type ?? type) === 'SELECT' && (
        <FormField
          id="field-options"
          label="Seçenekler"
          error={errors.options}
          hint={`Her satıra bir seçenek. En az ${FIELD_OPTIONS_MIN_COUNT}, en fazla ${FIELD_OPTIONS_MAX_COUNT}.`}
        >
          {(field) => (
            <div className="space-y-1.5">
              <Textarea
                {...field}
                rows={5}
                placeholder={'Benzin\nDizel\nLPG'}
                className="max-h-56 min-h-28 resize-y"
                {...register('options')}
              />
              <p className="text-right text-xs text-muted-foreground tabular-nums">{optionCount} seçenek</p>
              {removedOptions.length > 0 && (
                <p className="text-xs text-warning-strong">
                  Kaldırılan seçenek ({removedOptions.join(', ')}) yeni ilanlarda görünmez; eski ilanlarda olduğu gibi
                  kalır.
                </p>
              )}
            </div>
          )}
        </FormField>
      )}

      <div className="flex items-start gap-3">
        <Checkbox
          id="field-required"
          checked={required}
          onCheckedChange={(v) => setValue('required', v === true, { shouldDirty: true })}
          className="mt-0.5"
        />
        <div className="space-y-0.5">
          <Label htmlFor="field-required">Zorunlu alan</Label>
          <p className="text-xs text-muted-foreground">İlan veren bu alanı boş bırakamaz.</p>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={isSubmitting}>
          Vazgeç
        </Button>
        <Button type="submit" size="lg" disabled={isSubmitting}>
          {isSubmitting ? 'Kaydediliyor…' : editing ? 'Kaydet' : 'Alanı ekle'}
        </Button>
      </DialogFooter>
    </form>
  )
}
