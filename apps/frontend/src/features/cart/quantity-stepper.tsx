import { useEffect, useRef } from 'react'
import { MinusIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Adet: − sayı + (Baymard: düğmeyle değişir, toplam anında güncellenir). `removeAtOne`: adet 1'deyken "−" çöp kutusu olur ve
 * ürünü çıkarır (kullanıcılar ürünü "−" ile çıkarmaya çalışıyor). Stok sınırında "+" kapanır, nedeni ipucunda. Düğme adları
 * ürünle birlikte okunur ("Adedi artır: Siyah kablolu kulaklık").
 */
export function QuantityStepper({
  value,
  max,
  label,
  onChange,
  onRemove,
  limitText,
  disabled = false,
  size = 'md',
  className,
}: {
  value: number
  max: number
  label: string
  onChange: (next: number) => void
  /** Verilirse adet 1'de "−" ürünü çıkarır */
  onRemove?: () => void
  /** Sınıra gelince "+" düğmesinin ipucu (verilmezse stok) */
  limitText?: string
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  const trash = !!onRemove && value <= 1
  const minus = useRef<HTMLButtonElement>(null)
  const plus = useRef<HTMLButtonElement>(null)
  const pressed = useRef<'minus' | 'plus' | null>(null)
  // Sınıra gelip pasifleşen düğmede odak kaybolmasın: öteki düğmeye geçer
  useEffect(() => {
    if (pressed.current === 'plus' && plus.current?.disabled) minus.current?.focus()
    if (pressed.current === 'minus' && minus.current?.disabled) plus.current?.focus()
  }, [value, max])
  const atMax = value >= max
  const btn = cn(
    'grid place-items-center rounded-full text-foreground/75 transition-colors outline-none hover:bg-muted hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50 disabled:text-foreground/25 disabled:hover:bg-transparent',
    size === 'sm' ? 'size-8' : size === 'lg' ? 'size-11' : 'size-10',
  )
  return (
    <div
      role="group"
      aria-label={`Adet: ${label}`}
      className={cn('inline-flex shrink-0 items-center rounded-full border border-input bg-card', size === 'lg' && 'h-12', className)}
    >
      <button
        type="button"
        ref={minus}
        className={cn(btn, trash && 'hover:text-destructive')}
        disabled={disabled || (!trash && value <= 1)}
        aria-label={trash ? `Sepetten çıkar: ${label}` : `Adedi azalt: ${label}`}
        onClick={() => {
          pressed.current = 'minus'
          if (trash) onRemove?.()
          else onChange(value - 1)
        }}
      >
        {trash ? <Trash2Icon className="size-4" aria-hidden /> : <MinusIcon className="size-4" aria-hidden />}
      </button>
      <output className={cn('text-center font-semibold tabular-nums', size === 'sm' ? 'min-w-6 text-sm' : 'min-w-7')} aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        ref={plus}
        className={btn}
        disabled={disabled || atMax}
        aria-label={`Adedi artır: ${label}`}
        title={atMax ? (limitText ?? `Stokta ${max} adet var`) : undefined}
        onClick={() => {
          pressed.current = 'plus'
          onChange(value + 1)
        }}
      >
        <PlusIcon className="size-4" aria-hidden />
      </button>
    </div>
  )
}
