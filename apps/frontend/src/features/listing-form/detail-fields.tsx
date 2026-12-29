import { useRef } from 'react'
import type { UseFormRegister } from 'react-hook-form'
import {
  CITIES_BY_NAME,
  ITEM_CONDITION_LABELS,
  LISTING_PRICE_MIN,
  SHIPPING_FEE_MAX,
  SHIPPING_FEE_MIN,
  SHIPPING_PAYERS,
  SHIPPING_PAYER_LABELS,
  STOCK_MAX,
  WARRANTY_LABELS,
  WARRANTY_STATUSES,
  formatPrice,
  formatShipping,
  invoiceLabel,
  type ItemCondition,
  type ShippingPayer,
} from '@sepotto/shared'
import { TrendingUpIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FLOAT_INPUT, FLOAT_SELECT, SELECT_CHEVRON } from './field-styles'
import { parsePrice, priceToText, type ListingFormValues } from './form-model'
import { usePriceHint } from './queries'

/*
 * 2. adımın (İlan detayları) alanları, yeni tasarım. Etiket kutunun içindedir; yazmaya başlayınca yukarı kayar.
 * Erişilebilirlik FormField ile aynı: etiket alana bağlı, hata ya da ipucu `aria-describedby` ile okunur.
 */

export interface FloatA11y {
  id: string
  'aria-invalid': boolean
  'aria-describedby'?: string
  'aria-required'?: boolean
  /** Etiketin kayması için boş yer tutucu şart (":placeholder-shown") */
  placeholder: string
  /** Alanın adı yalın etiket ("Fiyat"): etiketteki kırmızı yıldız ada karışmasın; zorunluluk aria-required ile okunur */
  'aria-label': string
}

export function FloatField({
  id,
  label,
  required,
  error,
  warning,
  hint,
  aside,
  floated = false,
  className,
  children,
}: {
  id: string
  label: string
  required?: boolean
  error?: { message?: string }
  /** Göndermeye engel olmayan uyarı; ipucunun yerine yazar */
  warning?: string
  hint?: React.ReactNode
  /** Alanın altında sağda (ör. karakter sayacı) */
  aside?: React.ReactNode
  /** Etiket hep yukarıda (seçim kutusu: içi boşken de "Seçin" yazmaz) */
  floated?: boolean
  className?: string
  children: (a11y: FloatA11y) => React.ReactNode
}) {
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  return (
    <div id={`${id}-alan`} data-invalid={error ? true : undefined} className={cn('scroll-mt-28', className)}>
      <div className="relative">
        {children({
          id,
          'aria-invalid': !!error,
          'aria-describedby': error ? errorId : warning || hint ? hintId : undefined,
          ...(required && { 'aria-required': true }),
          placeholder: ' ',
          'aria-label': label,
        })}
        <label
          htmlFor={id}
          className={cn(
            'pointer-events-none absolute top-4 left-3.5 origin-[0_0] text-base whitespace-nowrap text-muted-foreground transition-[transform,color] duration-250 ease-[cubic-bezier(.22,1,.36,1)]',
            'peer-focus:-translate-y-2.5 peer-focus:scale-[.78] peer-focus:font-semibold peer-focus:text-primary',
            'peer-[:not(:placeholder-shown)]:-translate-y-2.5 peer-[:not(:placeholder-shown)]:scale-[.78] peer-[:not(:placeholder-shown)]:font-semibold peer-[:not(:placeholder-shown)]:text-foreground/80',
            floated && '-translate-y-2.5 scale-[.78] font-semibold text-foreground/80',
          )}
        >
          {label}
          {required && (
            <span aria-hidden className="ml-0.5 text-destructive">
              *
            </span>
          )}
        </label>
      </div>
      <div className="mt-1.5 flex min-h-4 justify-between gap-4 text-[0.8rem]">
        {error?.message ? (
          <p id={errorId} className="font-medium text-destructive-strong">
            {error.message}
          </p>
        ) : warning ? (
          <p id={hintId} role="status" className="font-medium text-warning-strong">
            {warning}
          </p>
        ) : hint ? (
          <p id={hintId} className="text-muted-foreground">
            {hint}
          </p>
        ) : (
          <span />
        )}
        {aside && <span className="shrink-0 text-muted-foreground tabular-nums">{aside}</span>}
      </div>
    </div>
  )
}

/** 2. adımın kutuları: "01 Fotoğraflar" gibi numaralı başlık, beyaz zemin. Adıma girerken sırayla belirir. */
export function Panel({
  id,
  no,
  title,
  aside,
  order = 0,
  children,
}: {
  id: string
  no: string
  title: string
  aside?: React.ReactNode
  order?: number
  children: React.ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-baslik`}
      style={{ '--lf-n': order * 1.5 } as React.CSSProperties}
      className="lf-in scroll-mt-24 rounded-lg bg-card lf-panel ring-1 ring-border"
    >
      <header className="flex items-baseline justify-between gap-4 px-4 pt-4 sm:px-6 sm:pt-5">
        <h2 id={`${id}-baslik`} className="flex items-baseline gap-2.5 text-[1.05rem] font-semibold tracking-[-0.015em]">
          <span className="text-[0.72rem] font-semibold tracking-[0.08em] text-primary" aria-hidden>
            {no}
          </span>
          {title}
        </h2>
        {aside && <span className="text-[0.8rem] text-muted-foreground">{aside}</span>}
      </header>
      <div className="px-4 pt-3 pb-5 sm:px-6 sm:pb-6">{children}</div>
    </section>
  )
}

/**
 * İki seçenekli seçici: seçilenin arkasındaki renkli zemin kayar (radyo grubu: ok tuşlarıyla da seçilir). Ürün durumu ve kargo
 * aynı bileşeni kullanır. Kimlikler `id`'den türer (`<id>-label`, `-hint`, `-error`); kapsayıcının kimliği `id` (eksikler özeti oraya götürür).
 */
function SegmentedField<T extends string>({
  id,
  label,
  required,
  options,
  labels,
  value,
  note,
  error,
  onChange,
}: {
  id: string
  label: string
  required?: boolean
  options: readonly [T, T]
  labels: Record<T, string>
  value: T | null
  note: string | null
  error?: string
  onChange: (v: T) => void
}) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = options[(i + step + options.length) % options.length]
    onChange(next)
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-value="${next}"]`)?.focus()
  }
  return (
    <div id={id} className="scroll-mt-28">
      <p id={`${id}-label`} className="mb-2 text-[0.8rem] font-semibold text-foreground/80">
        {label}
        {required && (
          <span aria-hidden className="ml-0.5 text-destructive">
            *
          </span>
        )}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={error ? `${id}-error` : note ? `${id}-hint` : undefined}
        aria-required={required || undefined}
        aria-invalid={!!error}
        className={cn(
          'relative grid grid-cols-2 rounded-[calc(var(--radius)+2px)] border border-input bg-muted p-1',
          error && 'border-destructive',
        )}
      >
        <i
          aria-hidden
          className={cn(
            'absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-md bg-primary shadow-[0_6px_16px_-6px_color-mix(in_oklch,var(--color-primary)_70%,transparent)] transition-[transform,opacity] duration-450 ease-[cubic-bezier(.22,1,.36,1)]',
            value ? 'opacity-100' : 'opacity-0',
            value === options[1] && 'translate-x-full',
          )}
        />
        {options.map((o, i) => {
          const checked = value === o
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={checked}
              data-value={o}
              tabIndex={checked || (!value && i === 0) ? 0 : -1}
              onClick={() => onChange(o)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'relative h-11 rounded-md font-semibold transition-colors duration-300 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                checked ? 'text-primary-foreground' : 'text-foreground/75 hover:text-foreground',
              )}
            >
              {labels[o]}
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 min-h-4 text-[0.8rem]">
        {error ? (
          <p id={`${id}-error`} className="font-medium text-destructive-strong">
            {error}
          </p>
        ) : (
          note && (
            <p key={note} id={`${id}-hint`} className="lf-in text-muted-foreground">
              {note}
            </p>
          )
        )}
      </div>
    </div>
  )
}

/** Ürün durumu (zorunlu) */
export function ConditionField({
  value,
  error,
  onChange,
}: {
  value: ItemCondition | null
  error?: string
  onChange: (v: ItemCondition) => void
}) {
  const note =
    value === 'USED'
      ? 'Kullanılmış; kusurları açıklamada belirtin.'
      : value === 'NEW'
        ? 'Kullanılmamış; kutusu ya da etiketi duruyor.'
        : null
  return (
    <SegmentedField
      id="condition"
      label="Ürün durumu"
      required
      options={['NEW', 'USED'] as const}
      labels={ITEM_CONDITION_LABELS}
      value={value}
      note={note}
      error={error}
      onChange={onChange}
    />
  )
}

/**
 * Kargo (karar #81): kim öder; alıcı öderse sabit ücret (1–2.000 TL). Gönderim süresi Satış ve İade Koşulları'yla aynı (karar #77).
 * Ücret alanı yalnız "Alıcı öder" seçiliyken görünür; ücretsize dönülünce yazılan ücret kayda gitmez (`shippingFeeFor`).
 */
export function ShippingField({
  register,
  payer,
  fee,
  error,
  onPayer,
  onFormat,
}: {
  register: UseFormRegister<ListingFormValues>
  payer: ShippingPayer
  fee: string
  error?: { message?: string }
  onPayer: (p: ShippingPayer) => void
  onFormat: (text: string) => void
}) {
  const parsed = parsePrice(fee)
  const note =
    payer === 'SELLER'
      ? 'Kargoyu siz ödersiniz; ilanda "Ücretsiz kargo" yazar. Ürünü en geç 3 iş günü içinde kargoya verirsiniz.'
      : 'Alıcı ilanda yazan ücreti öder. Ürünü en geç 3 iş günü içinde kargoya verirsiniz.'
  return (
    <div className="space-y-3">
      <SegmentedField
        id="shippingPayer"
        label="Kargo"
        options={SHIPPING_PAYERS}
        labels={SHIPPING_PAYER_LABELS}
        value={payer}
        note={note}
        onChange={onPayer}
      />
      {payer === 'BUYER' && (
        <FloatField
          id="shippingFee"
          label="Kargo ücreti"
          required
          error={error}
          className="lf-in sm:max-w-[16rem]"
          hint={
            typeof parsed === 'number' && parsed >= SHIPPING_FEE_MIN ? (
              <>
                İlanda: <strong className="font-semibold text-foreground">{formatShipping('BUYER', parsed)}</strong>
              </>
            ) : (
              `${SHIPPING_FEE_MIN} – ${SHIPPING_FEE_MAX.toLocaleString('tr-TR')} TL`
            )
          }
        >
          {(a11y) => (
            <>
              <input
                {...a11y}
                {...register('shippingFee', {
                  onBlur: (e) => {
                    const n = parsePrice(e.target.value)
                    if (typeof n === 'number') onFormat(priceToText(n))
                  },
                })}
                inputMode="decimal"
                autoComplete="off"
                className={cn(FLOAT_INPUT, 'h-14 pr-12 font-semibold')}
              />
              <span
                className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 font-semibold text-muted-foreground"
                aria-hidden
              >
                TL
              </span>
            </>
          )}
        </FloatField>
      )}
    </div>
  )
}

/** Fatura ve garanti (karar #81): isteğe bağlı; boş bırakılırsa ilanda görünmez. Tarayıcının kendi seçicisi (şehir gibi). */
export function InvoiceWarrantyFields({ register }: { register: UseFormRegister<ListingFormValues> }) {
  return (
    <>
      <FloatField id="hasInvoice" label="Fatura (isteğe bağlı)" floated hint="Boş bırakırsanız ilanda görünmez.">
        {({ placeholder: _p, ...a11y }) => (
          <select
            {...a11y}
            {...register('hasInvoice', {
              setValueAs: (v: string | boolean | null) => (v === 'true' || v === true ? true : v === 'false' || v === false ? false : null),
            })}
            style={SELECT_CHEVRON}
            className={FLOAT_SELECT}
          >
            <option value="">Belirtmeyin</option>
            <option value="true">{invoiceLabel(true)}</option>
            <option value="false">{invoiceLabel(false)}</option>
          </select>
        )}
      </FloatField>
      <FloatField id="warranty" label="Garanti (isteğe bağlı)" floated hint="Boş bırakırsanız ilanda görünmez.">
        {({ placeholder: _p, ...a11y }) => (
          <select
            {...a11y}
            {...register('warranty', { setValueAs: (v: string | null) => v || null })}
            style={SELECT_CHEVRON}
            className={FLOAT_SELECT}
          >
            <option value="">Belirtmeyin</option>
            {WARRANTY_STATUSES.map((w) => (
              <option key={w} value={w}>
                {WARRANTY_LABELS[w]}
              </option>
            ))}
          </select>
        )}
      </FloatField>
    </>
  )
}

/** Fiyat (yalnız TL, karar #69): yazarken binlik ayırıcıyla ilanda nasıl görüneceği altta yazar. */
export function PriceField({
  register,
  price,
  error,
  onFormat,
}: {
  register: UseFormRegister<ListingFormValues>
  price: string
  error?: { message?: string }
  /** Alandan çıkınca okunabilir biçime çevrilmiş metin ("6400" → "6.400") */
  onFormat: (text: string) => void
}) {
  const parsed = parsePrice(price)
  const hint =
    // 1 TL altı "Ücretsiz" diye gösterilmez: karar #69'dan beri en az 1 TL
    typeof parsed === 'number' && parsed >= LISTING_PRICE_MIN ? (
      <>
        İlanda: <strong className="font-semibold text-foreground">{formatPrice(parsed, 'TRY')}</strong>
      </>
    ) : (
      'Türk lirası olarak, en az 1 TL.'
    )
  return (
    <FloatField id="price" label="Fiyat" required error={error} hint={hint}>
      {(a11y) => (
        <>
          <input
            {...a11y}
            {...register('price', {
              // Alandan çıkınca binlik ayırıcıyla yazılır. Okunamayan ya da kuruşu iki haneden uzun metne dokunulmaz (hata
              // mesajı çıkar): yuvarlanıp başka tutara dönmez. Değer olaydan okunur (çizimdeki değer bir tuş geride olabilir).
              onBlur: (e) => {
                const n = parsePrice(e.target.value)
                if (typeof n === 'number') onFormat(priceToText(n))
              },
            })}
            inputMode="decimal" autoComplete="off" className={cn(FLOAT_INPUT, 'h-14 pr-12 text-[1.1rem] font-semibold tracking-tight')} />
          <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 font-semibold text-muted-foreground" aria-hidden>
            TL
          </span>
        </>
      )}
    </FloatField>
  )
}

/**
 * Fiyat yardımcısı: "Benzer ilanlar: 18.000 – 27.500 TL". Yeterli ilan yoksa (ya da istek başarısızsa) hiç görünmez.
 * Yalnız bilgi verir; fiyatı satıcı belirler.
 */
export function PriceHintNote({ categoryId, condition, categoryName }: { categoryId: string | null; condition: ItemCondition | null; categoryName: string | null }) {
  const { data } = usePriceHint(categoryId, condition)
  const hint = data?.hint
  if (!hint) return null
  const scope = [categoryName, hint.condition && ITEM_CONDITION_LABELS[hint.condition].toLocaleLowerCase('tr')].filter(Boolean).join(' · ')
  return (
    <p key={`${hint.low}-${hint.high}`} className="lf-in flex items-start gap-2 rounded-md bg-muted/70 px-3.5 py-2.5 text-[0.82rem] text-muted-foreground">
      <TrendingUpIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <span>
        Benzer ilanlar:{' '}
        <b className="font-semibold text-foreground tabular-nums">
          {hint.low === hint.high ? formatPrice(hint.low, 'TRY') : `${formatPrice(hint.low, 'TRY').replace(' TL', '')} – ${formatPrice(hint.high, 'TRY')}`}
        </b>
        <span className="text-muted-foreground">
          {' '}
          ({scope}, {hint.count} ilan)
        </span>
      </span>
    </p>
  )
}

/** Stok: −/+ ile sayı kayarak değişir; elle de yazılır (0–999; satışa çıkacak ilanda en az 1). */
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
  const inputRef = useRef<HTMLInputElement | null>(null)
  const step = (delta: 1 | -1) => {
    onStep(delta)
    inputRef.current?.animate(
      [{ transform: `translateY(${delta > 0 ? 60 : -60}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' },
    )
  }
  const stepper =
    'w-14 shrink-0 text-xl transition-colors hover:bg-muted active:bg-border/60 focus-visible:bg-muted focus-visible:outline-none disabled:text-muted-foreground/40 disabled:hover:bg-transparent'
  return (
    <div id="stock-alan" data-invalid={error ? true : undefined} className="scroll-mt-28">
      <div
        className={cn(
          'flex h-14 overflow-hidden rounded-md border border-input bg-card transition-[border-color,box-shadow] hover:border-foreground/50 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15',
          error && 'border-destructive ring-3 ring-destructive/15',
        )}
      >
        <button type="button" aria-label="Stoğu bir azalt" disabled={!(n > 1)} onClick={() => step(-1)} className={stepper}>
          −
        </button>
        <div className="relative flex min-w-0 flex-1 overflow-hidden border-x border-border">
          <label htmlFor="stock" className="pointer-events-none absolute inset-x-0 top-1.5 text-center text-[0.68rem] font-semibold text-foreground/80">
            Stok
            <span aria-hidden className="ml-0.5 text-destructive">
              *
            </span>
          </label>
          <input
            id="stock"
            aria-label="Stok"
            aria-invalid={!!error}
            aria-describedby={error ? 'stock-error' : 'stock-hint'}
            aria-required
            {...field}
            ref={(el) => {
              field.ref(el)
              inputRef.current = el
            }}
            onChange={(e) => {
              e.target.value = e.target.value.replace(/\D/g, '').slice(0, 3)
              void field.onChange(e)
            }}
            inputMode="numeric"
            autoComplete="off"
            className="w-full bg-transparent pt-3.5 text-center text-[1.05rem] font-semibold tabular-nums outline-none"
          />
        </div>
        <button type="button" aria-label="Stoğu bir artır" disabled={n >= STOCK_MAX} onClick={() => step(1)} className={stepper}>
          +
        </button>
      </div>
      <div className="mt-1.5 min-h-4 text-[0.8rem]">
        {error?.message ? (
          <p id="stock-error" className="font-medium text-destructive-strong">
            {error.message}
          </p>
        ) : (
          <p id="stock-hint" className="text-muted-foreground">
            Elinizdeki adet. Yayından sonra İlanlarım'dan onaysız değişir.
          </p>
        )}
      </div>
    </div>
  )
}

/** Şehir: 81 il, Türkçe alfabeyle (karar #69). Tarayıcının kendi seçicisi: telefonda alışılmış liste açılır. */
export function CityField({ register, error }: { register: UseFormRegister<ListingFormValues>; error?: { message?: string } }) {
  return (
    <FloatField id="city" label="Şehir" required floated error={error} hint="Adresiniz görünmez.">
      {({ placeholder: _p, ...a11y }) => (
        <select {...a11y} {...register('city', { setValueAs: (v: string | null) => v || null })} style={SELECT_CHEVRON} className={FLOAT_SELECT}>
          <option value="">Seçin</option>
          {CITIES_BY_NAME.map((c) => (
            <option key={c.code} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </FloatField>
  )
}
