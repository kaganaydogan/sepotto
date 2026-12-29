import { Controller, type Control, type FieldErrors as RhfErrors, type UseFormRegister } from 'react-hook-form'
import type { CategoryFieldOption } from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { FloatField } from './detail-fields'
import { FLOAT_INPUT, FLOAT_SELECT, SELECT_CHEVRON } from './field-styles'
import type { ListingFormValues } from './form-model'

interface Props {
  fields: CategoryFieldOption[]
  control: Control<ListingFormValues>
  register: UseFormRegister<ListingFormValues>
  errors: RhfErrors<ListingFormValues>
  /** Alanın kimliğine göre uyarı (telefon, e-posta) */
  warningFor: (id: string) => string | undefined
}

/** Seçili alt kategorinin özel alanları (yönetici tanımlar). Her tür kendi giriş biçimiyle. */
export function AttributeFields({ fields, control, register, errors, warningFor }: Props) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `attr-${f.key}`
        const name = `attributes.${f.key}` as const
        const error = errors.attributes?.[f.key]
        if (f.type === 'BOOLEAN') return <BooleanField key={f.key} id={id} field={f} name={name} control={control} error={error} />
        return (
          <FloatField
            key={f.key}
            id={id}
            label={f.required ? f.label : `${f.label} (isteğe bağlı)`}
            required={f.required}
            floated={f.type === 'SELECT'}
            error={error}
            warning={warningFor(id)}
          >
            {({ placeholder, ...a11y }) =>
              f.type === 'SELECT' ? (
                <select {...a11y} {...register(name)} style={SELECT_CHEVRON} className={FLOAT_SELECT}>
                  <option value="">Seçin</option>
                  {f.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  {...a11y}
                  placeholder={placeholder}
                  {...register(name)}
                  inputMode={f.type === 'NUMBER' ? 'decimal' : undefined}
                  maxLength={f.type === 'TEXT' ? 200 : undefined}
                  autoComplete="off"
                  className={cn(FLOAT_INPUT, 'h-14')}
                />
              )
            }
          </FloatField>
        )
      })}
    </div>
  )
}

/** Evet / Hayır: iki düğmeli radyo grubu. Seçili olana yeniden tıklayınca seçim kalkar (isteğe bağlı alan boş kalabilsin). */
function BooleanField({
  id,
  field: f,
  name,
  control,
  error,
}: {
  id: string
  field: CategoryFieldOption
  name: `attributes.${string}`
  control: Control<ListingFormValues>
  error?: { message?: string }
}) {
  const errorId = `${id}-error`
  return (
    <div className="scroll-mt-28">
      <p id={`${id}-label`} className="mb-2 text-[0.8rem] font-semibold text-foreground/80">
        {f.label}
        {f.required ? (
          <span aria-hidden className="ml-0.5 text-destructive">
            *
          </span>
        ) : (
          <span className="font-normal text-muted-foreground"> (isteğe bağlı)</span>
        )}
      </p>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          // Grubun adı alanın adı, düğmelerin adı Evet / Hayır (ekran okuyucu: "Eşyalı, Evet, seçili")
          <div id={id} role="radiogroup" aria-labelledby={`${id}-label`} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} className="flex gap-2">
            {[
              { v: true, text: 'Evet' },
              { v: false, text: 'Hayır' },
            ].map(({ v, text }) => {
              const checked = field.value === v
              return (
                <button
                  key={text}
                  // Hata olunca odak ilk düğmeye gelsin
                  ref={v ? field.ref : undefined}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => field.onChange(checked ? null : v)}
                  className={cn(
                    'h-12 flex-1 rounded-md border text-sm font-semibold transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-card hover:border-foreground/50',
                    error && !checked && 'border-destructive',
                  )}
                >
                  {text}
                </button>
              )
            })}
          </div>
        )}
      />
      <div className="mt-1.5 min-h-4 text-[0.8rem]">
        {error?.message && (
          <p id={errorId} className="font-medium text-destructive-strong">
            {error.message}
          </p>
        )}
      </div>
    </div>
  )
}
