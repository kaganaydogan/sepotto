import type { ReactNode } from 'react'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'

/** Alana verilecek erişilebilirlik bilgileri: hata varsa alan "geçersiz" işaretlenir ve hata metnine bağlanır. */
export interface FieldA11yProps {
  id: string
  'aria-invalid': boolean
  'aria-describedby'?: string
}

interface FormFieldProps {
  id: string
  label: string
  error?: { message?: string }
  /** Hata yokken alanın altında görünen yardım metni */
  hint?: ReactNode
  children: (field: FieldA11yProps) => ReactNode
}

/**
 * Etiket + alan + yardım metni + hata. Bütün formlarda aynı görünüm ve ekran okuyucu desteği için.
 *
 *   <FormField id="email" label="E-posta" error={errors.email}>
 *     {(field) => <Input {...field} {...register('email')} />}
 *   </FormField>
 */
export function FormField({ id, label, error, hint, children }: FormFieldProps) {
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const describedBy = error ? errorId : hint ? hintId : undefined

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': describedBy })}
      {hint && !error && <FieldDescription id={hintId}>{hint}</FieldDescription>}
      <FieldError id={errorId} errors={[error]} />
    </Field>
  )
}
