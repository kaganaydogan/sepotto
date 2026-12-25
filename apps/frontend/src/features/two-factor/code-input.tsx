import { useEffect, useRef } from 'react'
import { TWO_FACTOR_DIGITS } from '@sepotto/shared'
import './two-factor.css'

/**
 * Altı gözlü kod alanı (karar #110). Gözler yalnız görünüştür; altında tek bir kutu durur, böylece yapıştırma, klavyenin kod önerisi ve
 * ekran okuyucu olağan çalışır. Son rakam yazılınca `onComplete` çağrılır.
 */
export function CodeInput({
  id,
  label,
  value,
  onChange,
  onComplete,
  error,
  busy = false,
  done = false,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  onComplete: (value: string) => void
  error?: string | null
  busy?: boolean
  done?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  // Dokunmatikte klavye kendiliğinden açılıp sayfayı kaydırmasın
  useEffect(() => {
    if (matchMedia('(hover: hover)').matches) input.current?.focus({ preventScroll: true })
  }, [])
  // Yanlış koddan sonra alan boşalır, yazmaya hemen devam edilir
  useEffect(() => {
    if (error) input.current?.focus({ preventScroll: true })
  }, [error])
  const at = Math.min(value.length, TWO_FACTOR_DIGITS - 1)
  const box = (i: number) => (
    <span key={i} className="tf-box" data-on={i === at || undefined}>
      {value[i] ?? ''}
    </span>
  )
  const boxes = Array.from({ length: TWO_FACTOR_DIGITS }, (_, i) => box(i))
  return (
    <div>
      <div className="tf-code" data-error={error ? '' : undefined} data-done={done || undefined}>
        <div aria-hidden className="contents">
          {boxes.slice(0, TWO_FACTOR_DIGITS / 2)}
          <span className="tf-dash" />
          {boxes.slice(TWO_FACTOR_DIGITS / 2)}
        </div>
        <input
          ref={input}
          id={id}
          aria-label={label}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          readOnly={busy || done}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, '').slice(0, TWO_FACTOR_DIGITS)
            onChange(next)
            if (next.length === TWO_FACTOR_DIGITS && next !== value) onComplete(next)
          }}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="auth-reveal mt-2.5 text-[0.9rem] font-medium text-destructive-strong">
          {error}
        </p>
      )}
    </div>
  )
}
