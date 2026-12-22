import { CheckIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** `newPasswordSchema`nın (packages/shared) kuralları; kural değişirse burası da değişir */
const RULES: { label: string; test: (value: string) => boolean }[] = [
  { label: 'En az 8 karakter', test: (v) => v.length >= 8 },
  { label: 'Harf', test: (v) => /\p{L}/u.test(v) },
  { label: 'Rakam', test: (v) => /\d/.test(v) },
]

/** Yeni şifrenin kuralları: yazdıkça işaretlenir. `id` şifre alanının `aria-describedby`sine verilir. */
export function PasswordRules({ id, value, className }: { id: string; value: string; className?: string }) {
  return (
    <ul id={id} className={cn('flex flex-wrap gap-x-4 gap-y-1.5 text-sm', className)}>
      {RULES.map(({ label, test }) => {
        const ok = test(value)
        return (
          <li
            key={label}
            data-ok={ok}
            className={cn('flex items-center gap-1.5 transition-colors duration-200', ok ? 'text-success-strong' : 'text-muted-foreground')}
          >
            <span
              aria-hidden
              className={cn(
                'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-200',
                ok ? 'border-success bg-success text-white' : 'border-muted-foreground/50',
              )}
            >
              <CheckIcon
                strokeWidth={3.5}
                className={cn('size-2.5 transition-[scale,opacity] duration-200 ease-out', ok ? 'scale-100 opacity-100' : 'scale-50 opacity-0')}
              />
            </span>
            {label}
            {ok && <span className="sr-only"> (tamam)</span>}
          </li>
        )
      })}
    </ul>
  )
}
