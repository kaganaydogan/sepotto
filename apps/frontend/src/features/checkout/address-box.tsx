import { useState } from 'react'
import { PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import {
  ADDRESS_LIMIT,
  CITIES_BY_NAME,
  cityByName,
  districtsOf,
  formatPhone,
  normalizePhone,
  type Address,
  type AddressInput,
} from '@sepotto/shared'
import { Checkbox } from '@/components/ui/checkbox'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useSaveAddress } from './queries'
import { addressLine, type Billing, type Corporate } from './address-format'

const fieldCls =
  'h-11.5 w-full rounded-lg border border-input bg-background px-3 text-[0.9375rem] outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 aria-invalid:border-destructive aria-invalid:bg-destructive/5'
const labelCls = 'mb-1.5 block text-[0.8125rem] font-semibold text-foreground/85'

/**
 * Teslimat adresi kutusu (karar #84). Seçili adres tek bakışta; "Değiştir" kayıtlı adresleri açar; adres yoksa form
 * doğrudan açık. Fatura varsayılan olarak teslimat adresine; kurumsal fatura isteğe bağlı (firma adı, vergi no, vergi dairesi).
 * TC kimlik numarası istenmez.
 */
export function AddressBox({
  addresses,
  selectedId,
  onSelect,
  billing,
  onBilling,
  corporate,
  onCorporate,
  corporateErrors,
}: {
  addresses: Address[]
  selectedId: string | null
  onSelect: (id: string) => void
  billing: Billing
  onBilling: (b: Billing) => void
  corporate: Corporate
  onCorporate: (c: Corporate) => void
  corporateErrors: Partial<Record<'companyName' | 'taxNumber' | 'taxOffice', string>>
}) {
  const [picking, setPicking] = useState(false)
  const [editing, setEditing] = useState<Address | 'new' | null>(null)
  const selected = addresses.find((a) => a.id === selectedId)
  const formOpen = editing !== null || addresses.length === 0

  return (
    <section
      aria-labelledby="pay-address-h"
      className="pay-rise rounded-xl border bg-card"
      style={{ '--d': '0.05s' } as React.CSSProperties}
    >
      <div className="flex items-center justify-between gap-3 border-b px-5 py-4 max-sm:px-4">
        <h2 id="pay-address-h" tabIndex={-1} className="text-[1.03rem] font-semibold tracking-[-0.01em] outline-none">
          Teslimat adresi
        </h2>
        {picking && !formOpen && <span className="text-[0.84rem] text-muted-foreground">{addresses.length} kayıtlı adres</span>}
      </div>
      <div className="p-5 max-sm:p-4">
        {formOpen ? (
          <AddressForm
            initial={editing === 'new' || editing === null ? undefined : editing}
            canCancel={addresses.length > 0}
            onCancel={() => setEditing(null)}
            onSaved={(a) => {
              onSelect(a.id)
              setEditing(null)
              setPicking(false)
            }}
          />
        ) : picking ? (
          <>
            <div role="radiogroup" aria-label="Kayıtlı adresler" className="grid gap-3 sm:grid-cols-2">
              {addresses.map((a) => (
                <label
                  key={a.id}
                  className={cn(
                    'relative cursor-pointer rounded-lg border p-4 pl-11 text-[0.875rem] leading-relaxed text-foreground/80 transition-colors hover:border-muted-foreground/60',
                    a.id === selectedId && 'border-primary bg-primary/[0.03] shadow-[inset_0_0_0_1px_var(--color-primary)]',
                  )}
                >
                  <input
                    type="radio"
                    name="pay-address"
                    checked={a.id === selectedId}
                    onChange={() => onSelect(a.id)}
                    className="absolute top-[1.15rem] left-4 size-4 accent-primary"
                  />
                  <b className="block text-[0.9375rem] font-semibold text-foreground">
                    {a.title}
                    {a.isDefault && <span className="ml-1.5 text-xs font-medium text-muted-foreground">Varsayılan</span>}
                  </b>
                  {a.fullName} · <span className="whitespace-nowrap">{formatPhone(a.phone)}</span>
                  <br />
                  {addressLine(a)}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      setEditing(a)
                    }}
                    className="mt-1.5 block text-[0.8125rem] font-semibold text-muted-foreground underline decoration-foreground/25 underline-offset-3 hover:text-primary"
                  >
                    Düzenle
                  </button>
                </label>
              ))}
              {addresses.length < ADDRESS_LIMIT && (
                <button
                  type="button"
                  onClick={() => setEditing('new')}
                  className="flex min-h-28 items-center justify-center gap-2 rounded-lg border border-dashed text-[0.875rem] font-semibold text-foreground/80 hover:border-primary hover:text-primary"
                >
                  <PlusIcon className="size-4" aria-hidden />
                  Yeni adres ekle
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPicking(false)}
              className="mt-4 h-11 rounded-full bg-foreground px-5 text-[0.9375rem] font-semibold text-background hover:bg-primary"
            >
              Bu adresi kullan
            </button>
          </>
        ) : (
          selected && (
            <>
              <div className="flex items-start justify-between gap-4 text-[0.9375rem] leading-relaxed text-foreground/80">
                <p className="min-w-0 [overflow-wrap:anywhere]">
                  <b className="font-semibold text-foreground">{selected.title}</b> ·{' '}
                  <b className="font-semibold text-foreground">{selected.fullName}</b> · <span className="whitespace-nowrap">{formatPhone(selected.phone)}</span>
                  <br />
                  {addressLine(selected)}
                </p>
                <button
                  type="button"
                  onClick={() => setPicking(true)}
                  aria-label="Teslimat adresini değiştir"
                  className="shrink-0 text-[0.875rem] font-semibold underline decoration-foreground/30 underline-offset-3 hover:text-primary"
                >
                  Değiştir
                </button>
              </div>
              <BillingFields
                addresses={addresses}
                billing={billing}
                onBilling={onBilling}
                corporate={corporate}
                onCorporate={onCorporate}
                errors={corporateErrors}
              />
            </>
          )
        )}
      </div>
    </section>
  )
}

function BillingFields({
  addresses,
  billing,
  onBilling,
  corporate,
  onCorporate,
  errors,
}: {
  addresses: Address[]
  billing: Billing
  onBilling: (b: Billing) => void
  corporate: Corporate
  onCorporate: (c: Corporate) => void
  errors: Partial<Record<'companyName' | 'taxNumber' | 'taxOffice', string>>
}) {
  const field = (k: 'companyName' | 'taxNumber' | 'taxOffice', label: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className={k === 'companyName' ? 'sm:col-span-2' : undefined}>
      <label htmlFor={`pay-corp-${k}`} className={labelCls}>
        {label}
      </label>
      <input
        id={`pay-corp-${k}`}
        className={fieldCls}
        value={corporate[k]}
        aria-invalid={!!errors[k] || undefined}
        aria-describedby={errors[k] ? `pay-corp-${k}-e` : undefined}
        onChange={(e) =>
          onCorporate({ ...corporate, [k]: k === 'taxNumber' ? e.target.value.replace(/\D/g, '').slice(0, 10) : e.target.value })
        }
        {...extra}
      />
      {errors[k] && (
        <p id={`pay-corp-${k}-e`} className="mt-1 text-[0.8125rem] text-destructive">
          {errors[k]}
        </p>
      )}
    </div>
  )
  return (
    <div className="mt-4 border-t pt-4">
      <div className="flex flex-wrap gap-x-7 gap-y-3 text-[0.875rem]">
        <label className="flex cursor-pointer items-center gap-2.5">
          <Checkbox
            checked={billing.same}
            onCheckedChange={(v) =>
              onBilling({ same: v === true, addressId: v === true ? null : (billing.addressId ?? addresses[0]?.id ?? null) })
            }
          />
          Fatura adresim aynı
        </label>
        <label className="flex cursor-pointer items-center gap-2.5">
          <Checkbox checked={corporate.on} onCheckedChange={(v) => onCorporate({ ...corporate, on: v === true })} />
          Kurumsal fatura istiyorum
        </label>
      </div>
      {!billing.same && (
        <div className="mt-4 max-w-sm">
          <label htmlFor="pay-billing" className={labelCls}>
            Fatura adresi
          </label>
          <select
            id="pay-billing"
            className={fieldCls}
            value={billing.addressId ?? ''}
            onChange={(e) => onBilling({ same: false, addressId: e.target.value })}
          >
            {!billing.addressId && (
              <option value="" disabled>
                Seçin
              </option>
            )}
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title} · {a.district} / {a.city}
              </option>
            ))}
          </select>
        </div>
      )}
      {corporate.on && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {field('companyName', 'Firma adı', { autoComplete: 'organization', maxLength: 120 })}
          {field('taxNumber', 'Vergi numarası', { inputMode: 'numeric', maxLength: 10 })}
          {field('taxOffice', 'Vergi dairesi', { maxLength: 60 })}
        </div>
      )}
    </div>
  )
}

type FormKey = 'title' | 'fullName' | 'phone' | 'city' | 'district' | 'neighborhood' | 'line'

/** Adres formu: il ve ilçe listeden (ilçe, il seçilince dolar); telefon "05XX XXX XX XX" biçiminde kaydedilir */
export function AddressForm({
  initial,
  canCancel,
  onCancel,
  onSaved,
}: {
  initial?: Address
  canCancel: boolean
  onCancel: () => void
  onSaved: (a: Address) => void
}) {
  const save = useSaveAddress()
  const [v, setV] = useState<Record<FormKey, string>>({
    title: initial?.title ?? '',
    fullName: initial?.fullName ?? '',
    phone: initial ? formatPhone(initial.phone) : '',
    city: initial?.city ?? '',
    district: initial?.district ?? '',
    neighborhood: initial?.neighborhood ?? '',
    line: initial?.line ?? '',
  })
  const [isDefault, setIsDefault] = useState(initial?.isDefault ?? false)
  const [errors, setErrors] = useState<Partial<Record<FormKey, string>>>({})
  const districts = v.city ? districtsOf(cityByName(v.city)?.code ?? 0) : []

  const set = (k: FormKey, value: string) => {
    setV((cur) => ({ ...cur, [k]: value, ...(k === 'city' ? { district: '' } : null) }))
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }))
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    // Tarayıcıda hızlı denetim: boş alanlar sunucuya gitmeden işaretlenir (kuralların aslı sunucuda)
    const local: Partial<Record<FormKey, string>> = {}
    if (!v.title.trim()) local.title = 'Adres başlığı yazın'
    if (v.fullName.trim().length < 3) local.fullName = 'Ad soyad yazın'
    if (!/^05\d{9}$/.test(normalizePhone(v.phone))) local.phone = 'Geçerli bir cep telefonu yazın (05XX XXX XX XX)'
    if (!v.city) local.city = 'İl seçin'
    if (!v.district) local.district = 'İlçe seçin'
    if (v.neighborhood.trim().length < 2) local.neighborhood = 'Mahalle yazın'
    if (v.line.trim().length < 5) local.line = 'Açık adresi yazın'
    const first = (Object.keys(local) as FormKey[])[0]
    if (first) {
      setErrors(local)
      document.getElementById(`pay-addr-${first}`)?.focus()
      return
    }
    const input: AddressInput = { ...(v as Required<typeof v>), city: v.city as AddressInput['city'], isDefault }
    save.mutate(
      { id: initial?.id, input },
      {
        onSuccess: (a) => {
          toast.success(initial ? 'Adres güncellendi.' : 'Adres kaydedildi.')
          onSaved(a)
        },
        onError: (err) => {
          if (err instanceof ApiRequestError && err.fieldErrors) {
            const fe = Object.fromEntries(Object.entries(err.fieldErrors).map(([k, m]) => [k, m[0]])) as Partial<Record<FormKey, string>>
            setErrors(fe)
            const f = (Object.keys(fe) as FormKey[])[0]
            if (f) document.getElementById(`pay-addr-${f}`)?.focus()
          } else toast.error(err.message || 'Adres kaydedilemedi.')
        },
      },
    )
  }

  const text = (k: FormKey, label: string, extra?: React.InputHTMLAttributes<HTMLInputElement>, wide = false) => (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label htmlFor={`pay-addr-${k}`} className={labelCls}>
        {label}
      </label>
      <input
        id={`pay-addr-${k}`}
        className={fieldCls}
        value={v[k]}
        onChange={(e) => set(k, e.target.value)}
        aria-invalid={!!errors[k] || undefined}
        aria-describedby={errors[k] ? `pay-addr-${k}-e` : undefined}
        {...extra}
      />
      {errors[k] && (
        <p id={`pay-addr-${k}-e`} className="mt-1 text-[0.8125rem] text-destructive">
          {errors[k]}
        </p>
      )}
    </div>
  )
  const select = (k: 'city' | 'district', label: string, options: readonly string[], placeholder: string) => (
    <div>
      <label htmlFor={`pay-addr-${k}`} className={labelCls}>
        {label}
      </label>
      <select
        id={`pay-addr-${k}`}
        className={fieldCls}
        value={v[k]}
        disabled={k === 'district' && !v.city}
        onChange={(e) => set(k, e.target.value)}
        aria-invalid={!!errors[k] || undefined}
        aria-describedby={errors[k] ? `pay-addr-${k}-e` : undefined}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      {errors[k] && (
        <p id={`pay-addr-${k}-e`} className="mt-1 text-[0.8125rem] text-destructive">
          {errors[k]}
        </p>
      )}
    </div>
  )

  return (
    <form noValidate onSubmit={submit} className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
      {text('title', 'Adres başlığı', { placeholder: 'Ev, İş', maxLength: 30 })}
      {text('phone', 'Cep telefonu', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', placeholder: '05XX XXX XX XX' })}
      {text('fullName', 'Ad soyad', { autoComplete: 'name', maxLength: 80 }, true)}
      {select(
        'city',
        'İl',
        CITIES_BY_NAME.map((c) => c.name),
        'Seçin',
      )}
      {select('district', 'İlçe', districts, v.city ? 'Seçin' : 'Önce il seçin')}
      {text('neighborhood', 'Mahalle', { maxLength: 80 }, true)}
      {text('line', 'Açık adres (cadde, sokak, bina ve daire no)', { autoComplete: 'street-address', maxLength: 250 }, true)}
      {!initial?.isDefault && (
        <label className="flex cursor-pointer items-center gap-2.5 text-[0.875rem] sm:col-span-2">
          <Checkbox checked={isDefault} onCheckedChange={(c) => setIsDefault(c === true)} />
          Varsayılan adresim olsun
        </label>
      )}
      <div className="flex flex-wrap gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={save.isPending}
          className="h-11.5 rounded-full bg-foreground px-6 text-[0.9375rem] font-semibold text-background hover:bg-primary disabled:opacity-60"
        >
          {save.isPending ? 'Kaydediliyor…' : 'Adresi kaydet'}
        </button>
        {canCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="h-11.5 rounded-full border px-5 text-[0.9375rem] font-semibold hover:border-foreground"
          >
            Vazgeç
          </button>
        )}
      </div>
    </form>
  )
}
