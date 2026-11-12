import { Controller, type Control, type FieldErrors as RhfErrors, type UseFormRegister } from 'react-hook-form'
import type { CategoryFieldOption } from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { ListingFormValues } from './form-model'

interface Props {
  fields: CategoryFieldOption[]
  control: Control<ListingFormValues>
  register: UseFormRegister<ListingFormValues>
  errors: RhfErrors<ListingFormValues>
}

/** Seçili alt kategorinin özel alanları (yönetici tanımlar). Her tür kendi giriş biçimiyle. */
export function AttributeFields({ fields, control, register, errors }: Props) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {fields.map((f) => {
        const id = `attr-${f.key}`
        const name = `attributes.${f.key}` as const
        const error = errors.attributes?.[f.key]
        return (
          <FormField
            key={f.key}
            id={id}
            label={f.label}
            required={f.required}
            aside={f.required ? undefined : 'İsteğe bağlı'}
            error={error}
          >
            {(a11y) => {
              switch (f.type) {
                case 'TEXT':
                  return <Input {...a11y} {...register(name)} maxLength={200} className="h-11" />
                case 'NUMBER':
                  return (
                    <Input {...a11y} {...register(name)} inputMode="decimal" placeholder="Sayı girin" className="h-11" />
                  )
                case 'SELECT':
                  return (
                    <select
                      {...a11y}
                      {...register(name)}
                      className="h-11 w-full cursor-pointer rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20"
                    >
                      <option value="">Seçin</option>
                      {f.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  )
                case 'BOOLEAN':
                  return (
                    <Controller
                      control={control}
                      name={name}
                      render={({ field }) => (
                        // Grubun adı alanın adı, düğmelerin adı Evet / Hayır (ekran okuyucu: "Eşyalı, Evet, seçili")
                        <div
                          id={id}
                          role="radiogroup"
                          aria-label={f.label}
                          aria-invalid={a11y['aria-invalid']}
                          aria-describedby={a11y['aria-describedby']}
                          className="flex gap-2"
                        >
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
                                // Seçili olana yeniden tıklayınca seçim kalkar (isteğe bağlı alanı boş bırakmak için)
                                onClick={() => field.onChange(checked ? null : v)}
                                className={cn(
                                  'h-11 flex-1 rounded-lg border text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                                  checked ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
                                  a11y['aria-invalid'] && !checked && 'border-destructive',
                                )}
                              >
                                {text}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    />
                  )
              }
            }}
          </FormField>
        )
      })}
    </div>
  )
}
