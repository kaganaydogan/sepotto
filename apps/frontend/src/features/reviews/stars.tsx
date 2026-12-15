import { useId, useState } from 'react'
import { RATING_WORDS } from '@sepotto/shared'
import { cn } from '@/lib/utils'

/*
 * Karar #87 · yıldızlar. Gösterim kesirli (4,6 → dördüncü yıldızdan sonra beşincinin %60'ı): gri sıranın üstüne kırpılmış sarı sıra.
 * Yıldız bilgi taşımaz: puan her yerde ayrıca sayıyla yazılır, ekran okuyucuya da "5 üzerinden 4,6" söylenir.
 */

const STAR_PATH = 'M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z'

export function StarIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('shrink-0', className)}>
      <path d={STAR_PATH} fill="currentColor" />
    </svg>
  )
}

/** Kesirli yıldız sırası (yalnız görsel); boyu `size` sınıfıyla (`size-4`) */
export function Stars({ value, className, size = 'size-4' }: { value: number; className?: string; size?: string }) {
  const row = (tone: string) => (
    <span className={cn('flex gap-px', tone)}>
      {[0, 1, 2, 3, 4].map((i) => (
        <StarIcon key={i} className={size} />
      ))}
    </span>
  )
  const pct = Math.max(0, Math.min(100, (value / 5) * 100))
  return (
    <span aria-hidden className={cn('relative inline-flex shrink-0 align-middle', className)}>
      {row('text-rating-track')}
      <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${pct}%` }}>
        {row('text-rating')}
      </span>
    </span>
  )
}

/**
 * Puan seçici: beş seçenekli radyo grubu (klavyede oklarla gezilir). Fare üstündeyken seçilecek puan ve adı önceden görünür;
 * seçilen puanın adı ("Çok iyi") yanında yazar.
 */
export function StarPicker({
  value,
  onChange,
  invalid,
  describedBy,
  disabled,
  labelledBy,
}: {
  value: number
  onChange: (n: number) => void
  invalid?: boolean
  describedBy?: string
  disabled?: boolean
  labelledBy: string
}) {
  const name = useId()
  const [hover, setHover] = useState(0)
  const shown = hover || value
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      className="flex flex-wrap items-center gap-x-3 gap-y-1"
      onMouseLeave={() => setHover(0)}
    >
      <div className="flex">
        {[1, 2, 3, 4, 5].map((n) => (
          <label
            key={n}
            onMouseEnter={() => !disabled && setHover(n)}
            className={cn(
              'group relative grid size-10 cursor-pointer place-items-center rounded-md sm:size-11',
              'has-focus-visible:ring-3 has-focus-visible:ring-ring/50',
              disabled && 'cursor-default',
            )}
          >
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              disabled={disabled}
              onChange={() => onChange(n)}
              aria-label={`${n} yıldız, ${RATING_WORDS[n]}`}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
            <StarIcon
              className={cn(
                'size-8 sm:size-9 transition-[color,transform] duration-150 group-hover:scale-110 motion-reduce:transition-none',
                n <= shown ? 'text-rating' : 'text-rating-track',
              )}
            />
          </label>
        ))}
      </div>
      <span aria-hidden className="text-[0.95rem] font-semibold sm:min-w-[6.5rem]">
        {RATING_WORDS[shown] ?? ''}
      </span>
    </div>
  )
}
