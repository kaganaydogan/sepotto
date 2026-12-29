import type { ReactNode } from 'react'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'

/** Alana verilecek erişilebilirlik bilgileri: hata varsa alan "geçersiz" işaretlenir ve hata metnine bağlanır. */
export interface FieldA11yProps {
  id: string
  'aria-invalid': boolean
  'aria-describedby'?: string
  'aria-required'?: boolean
}

interface FormFieldProps {
  id: string
  label: string
  error?: { message?: string }
  /** Hata yokken alanın altında görünen yardım metni */
  hint?: ReactNode
  /** Zorunlu alan: etiketin yanında kırmızı yıldız, ekran okuyucuya "zorunlu" bilgisi */
  required?: boolean
  /** Etiket satırının sağında küçük bilgi (ör. karakter sayacı "24/100") */
  aside?: ReactNode
  children: (field: FieldA11yProps) => ReactNode
}

/**
 * Etiket + alan + yardım metni + hata. Bütün formlarda aynı görünüm ve ekran okuyucu desteği için.
 *
 *   <FormField id="email" label="E-posta" error={errors.email}>
 *     {(field) => <Input {...field} {...register('email')} />}
 *   </FormField>
 */
/*
 * Hata satırının yeri baştan ayrılır: hata çıkınca alttaki alanlar ve basılmak üzere olan düğme kaymaz. Yardım metni olan alanda hata onun
 * yerine geçer. Giriş ve kayıt ekranları kendi aralıklarını korur.
 */
export function FormField({ id, label, error, hint, required, aside, children }: FormFieldProps) {
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const describedBy = error ? errorId : hint ? hintId : undefined

  const labelEl = (
    <FieldLabel htmlFor={id}>
      {label}
      {required && (
        <span aria-hidden className="-ml-1.5 text-destructive">
          *
        </span>
      )}
    </FieldLabel>
  )

  return (
    <Field data-invalid={error ? true : undefined}>
      {aside ? (
        // Dar ekranda büyük yazıyla sayaç etiketin yanına sığmazsa alt satıra iner (yana taşmaz)
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          {labelEl}
          <span className="text-xs text-muted-foreground tabular-nums">{aside}</span>
        </div>
      ) : (
        labelEl
      )}
      {children({
        id,
        'aria-invalid': !!error,
        'aria-describedby': describedBy,
        ...(required && { 'aria-required': true }),
      })}
      {hint && !error && <FieldDescription id={hintId}>{hint}</FieldDescription>}
      {hint ? (
        <FieldError id={errorId} errors={[error]} />
      ) : (
        <div className="-mt-1 -mb-2 min-h-4 in-[.auth-page]:contents">
          <FieldError id={errorId} errors={[error]} className="leading-4 in-[.auth-page]:leading-normal" />
        </div>
      )}
    </Field>
  )
}
