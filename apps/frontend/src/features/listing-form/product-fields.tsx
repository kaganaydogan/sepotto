import { useEffect, useState } from 'react'
import type { UseFormRegister } from 'react-hook-form'
import { CheckIcon } from 'lucide-react'
import { CITIES_BY_NAME, ITEM_CONDITION_LABELS, STOCK_MAX, type ItemCondition } from '@sepotto/shared'
import { FormField } from '@/components/form-field'
import { cn } from '@/lib/utils'
import type { ListingFormValues } from './form-model'

/*
 * Ürün bilgisi alanları (karar #69) ve formun adım dizini. Görünüm ana sayfanın dilidir (karar #67): düz, ince çerçeve,
 * seçilen seçenekte koyu çerçeve; renkli kutu yok.
 */

/** Ürün durumu: iki büyük seçenek (radyo grubu: ok tuşlarıyla da seçilir). */
export function ConditionField({
  value,
  error,
  onChange,
}: {
  value: ItemCondition | null
  error?: string
  onChange: (v: ItemCondition) => void
}) {
  const options: { value: ItemCondition; text: string }[] = [
    { value: 'NEW', text: 'Hiç kullanılmamış, kutusu açılmamış ya da etiketli' },
    { value: 'USED', text: 'Kullanılmış; varsa kusurlarını açıklamada belirtin' },
  ]
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = options[(i + step + options.length) % options.length]
    onChange(next.value)
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus()
  }
  return (
    <div id="condition" className="scroll-mt-40">
      <p id="condition-label" className="mb-2 text-sm font-semibold">
        Ürün durumu
      </p>
      <div
        role="radiogroup"
        aria-labelledby="condition-label"
        aria-describedby={error ? 'condition-error' : undefined}
        aria-required
        aria-invalid={!!error}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        {options.map((o, i) => {
          const checked = value === o.value
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={checked}
              data-value={o.value}
              tabIndex={checked || (!value && i === 0) ? 0 : -1}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'relative rounded-md border border-input bg-card px-4 py-3.5 text-left transition-[border-color,box-shadow] outline-none hover:border-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
                checked && 'border-foreground shadow-[inset_0_0_0_1px_var(--color-foreground)]',
                error && !checked && 'border-destructive',
              )}
            >
              <span className="block font-semibold">{ITEM_CONDITION_LABELS[o.value]}</span>
              <span className="mt-0.5 block pr-6 text-sm leading-snug text-muted-foreground">{o.text}</span>
              {checked && <CheckIcon className="absolute top-3.5 right-3.5 size-4.5" aria-hidden />}
            </button>
          )
        })}
      </div>
      {error ? (
        <p id="condition-error" role="alert" className="mt-2 text-sm font-medium text-destructive-strong">
          {error}
        </p>
      ) : (
        <p className="mt-2 min-h-5 text-sm text-muted-foreground">
          {value === 'USED' ? 'Kusurları açıklamada yazın; alıcı ne aldığını bilsin.' : value === 'NEW' ? 'Kutu ve fatura bilgisini açıklamaya ekleyin.' : ''}
        </p>
      )}
    </div>
  )
}

/** Stok: −/+ düğmeleri ve elle yazma (0–999; satışa çıkacak ilanda en az 1). */
export function StockField({
  register,
  value,
  error,
  onStep,
}: {
  register: UseFormRegister<ListingFormValues>
  value: string
  error?: { message?: string }
  onStep: (delta: 1 | -1) => void
}) {
  const n = Number(value)
  const field = register('stock')
  const stepper =
    'w-12 shrink-0 text-xl transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:text-muted-foreground/40 disabled:hover:bg-transparent'
  return (
    <FormField id="stock" label="Stok" error={error} hint="Elinizdeki adet.">
      {(a11y) => (
        <div
          className={cn(
            'flex h-12 overflow-hidden rounded-md border border-input bg-card transition-[border-color,box-shadow] hover:border-foreground focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
            a11y['aria-invalid'] && 'border-destructive ring-3 ring-destructive/20',
          )}
        >
          <button type="button" aria-label="Stoğu bir azalt" disabled={!(n > 1)} onClick={() => onStep(-1)} className={stepper}>
            −
          </button>
          <input
            {...a11y}
            {...field}
            onChange={(e) => {
              e.target.value = e.target.value.replace(/\D/g, '').slice(0, 3)
              void field.onChange(e)
            }}
            inputMode="numeric"
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-center text-base font-semibold tabular-nums outline-none"
          />
          <button type="button" aria-label="Stoğu bir artır" disabled={n >= STOCK_MAX} onClick={() => onStep(1)} className={stepper}>
            +
          </button>
        </div>
      )}
    </FormField>
  )
}

/** Seçim kutusunun oku (tarayıcının kendi oku gizlenir: bütün tarayıcılarda aynı görünsün) */
const CHEVRON: React.CSSProperties = {
  backgroundImage:
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1.5l5 5 5-5' fill='none' stroke='%2314211F' stroke-width='1.6'/%3E%3C/svg%3E\")",
}

/** Şehir: 81 il, Türkçe alfabeyle (karar #69). Tarayıcının kendi seçicisi: telefonda alışılmış liste açılır. */
export function CityField({ register, error }: { register: UseFormRegister<ListingFormValues>; error?: { message?: string } }) {
  return (
    <FormField id="city" label="Şehir" error={error} hint="Ürünün bulunduğu şehir; ilanda ve şehir süzgecinde görünür. Adresiniz görünmez.">
      {(a11y) => (
        <select
          {...a11y}
          {...register('city', { setValueAs: (v: string | null) => v || null })}
          style={CHEVRON}
          className={cn(
            'h-12 w-full cursor-pointer appearance-none rounded-md border border-input bg-card bg-[position:right_1rem_center] bg-no-repeat px-4 pr-10 text-base outline-none hover:border-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
            a11y['aria-invalid'] && 'border-destructive ring-3 ring-destructive/20',
          )}
        >
          <option value="">Şehir seçin</option>
          {CITIES_BY_NAME.map((c) => (
            <option key={c.code} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </FormField>
  )
}

/** Formun üstündeki adım dizini: ana sayfadaki sekme çizgisi gibi; bulunulan adımın altı çizili, biten adımda tik. */
export function StepIndex({ steps }: { steps: { id: string; label: string; done: boolean }[] }) {
  const [current, setCurrent] = useState(steps[0]?.id)
  const ids = steps.map((s) => s.id).join(',')
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setCurrent(e.target.id)
      },
      { rootMargin: '-40% 0px -55% 0px' },
    )
    for (const id of ids.split(',')) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [ids])
  return (
    <nav aria-label="İlan adımları" className="sticky top-0 z-20 -mx-4 border-b bg-background px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
      <ol className="flex gap-6 overflow-x-auto [scrollbar-width:none] sm:gap-9">
        {steps.map((s, i) => (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              aria-current={current === s.id ? 'step' : undefined}
              className={cn(
                'relative flex items-center gap-2 py-3.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground',
                'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:origin-left after:scale-x-0 after:bg-foreground after:transition-transform after:duration-300',
                'aria-[current=step]:text-foreground aria-[current=step]:after:scale-x-100',
              )}
            >
              <span
                className={cn(
                  'grid size-5.5 place-items-center rounded-full border text-xs font-semibold transition-colors',
                  s.done ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
                )}
              >
                {s.done ? <CheckIcon className="size-3.5" aria-label="tamamlandı" /> : i + 1}
              </span>
              {s.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
