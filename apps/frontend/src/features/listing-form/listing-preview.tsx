import { useState } from 'react'
import { ImageIcon } from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  WARRANTY_LABELS,
  formatPrice,
  formatShipping,
  invoiceLabel,
  type CategoryFieldOption,
  type ListingPhotoView,
} from '@sepotto/shared'
import { cn } from '@/lib/utils'
import { formatAttribute, parsePrice, type ListingFormValues } from './form-model'

interface Props {
  values: ListingFormValues
  fields: CategoryFieldOption[]
  categoryPath: string | null
  photos: ListingPhotoView[]
  listingNumber: number | null
  /** Telefonda stok (yayındaki ilanın düzenlemesinde yok) */
  showStock: boolean
}

/**
 * 3. adım · Önizleme ve onay (yeni tasarım): ilan yayımlanınca herkesin göreceği hâline yakın. Galeri, başlık, fiyat,
 * özellikler ve açıklama formdaki güncel (kaydedilmemiş olsa da) değerlerle gösterilir. "Masaüstü / Telefon" ile ilan
 * sayfasının telefonda nasıl görüneceği de görülür.
 */
export function PreviewStep({ values, fields, categoryPath, photos, listingNumber, showStock }: Props) {
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop')
  const [index, setIndex] = useState(0)
  const current = photos[Math.min(index, photos.length - 1)]
  const price = parsePrice(values.price)
  const fee = values.shippingPayer === 'BUYER' ? parsePrice(values.shippingFee) : null
  const shippingFee = typeof fee === 'number' ? fee : null
  const phone = device === 'phone'
  // Ürün bilgisi (karar #69) önce, sonra kategoriye özel alanlar
  const details = [
    { label: 'Kategori', value: categoryPath?.split(' › ').at(-1) ?? null },
    { label: 'Ürün durumu', value: values.condition ? ITEM_CONDITION_LABELS[values.condition] : null },
    { label: 'Marka', value: values.brand.trim() || null },
    ...fields.map((f) => ({ label: f.label, value: formatAttribute(f, values.attributes[f.key] ?? null) })),
    // Fatura ve garanti boşsa ilanda görünmez (karar #81)
    { label: 'Fatura', value: values.hasInvoice === null ? null : invoiceLabel(values.hasInvoice) },
    { label: 'Garanti', value: values.warranty ? WARRANTY_LABELS[values.warranty] : null },
    { label: 'Kargo', value: formatShipping(values.shippingPayer, shippingFee) },
    { label: 'Şehir', value: values.city },
    ...(showStock ? [{ label: 'Stok', value: values.stock.trim() ? `${values.stock.trim()} adet` : null }] : []),
  ].filter((d): d is { label: string; value: string } => d.value !== null)

  return (
    <section
      aria-labelledby="onizleme-baslik"
      className="lf-in rounded-lg bg-card lf-panel ring-1 ring-border"
    >
      <header className="flex items-center justify-between gap-4 px-4 pt-4 sm:px-6 sm:pt-5">
        <h2 id="onizleme-baslik" className="text-[1.05rem] font-semibold tracking-[-0.015em]">
          İlan sayfası
        </h2>
        {/* Telefonda zaten telefon görünümü var: seçim yalnız geniş ekranda */}
        <div role="radiogroup" aria-label="Görünüm" className="relative grid grid-cols-2 rounded-full border bg-muted p-1 text-[0.8rem] font-semibold max-md:hidden">
          <i
            aria-hidden
            className={cn(
              'absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-foreground transition-transform duration-450 ease-[cubic-bezier(.22,1,.36,1)]',
              phone && 'translate-x-full',
            )}
          />
          {(['desktop', 'phone'] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={device === d}
              onClick={() => setDevice(d)}
              className={cn('relative rounded-full px-4 py-1.5 transition-colors duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring/50', device === d ? 'text-background' : 'text-foreground/70')}
            >
              {d === 'desktop' ? 'Masaüstü' : 'Telefon'}
            </button>
          ))}
        </div>
      </header>

      <div className="px-4 pt-4 pb-5 sm:px-6 sm:pb-6">
        <div className={cn('mx-auto transition-[max-width] duration-700 ease-[cubic-bezier(.22,1,.36,1)]', phone ? 'max-w-[23rem]' : 'max-w-full')}>
          <div className={cn('overflow-hidden transition-[border-radius,border-width] duration-500', phone ? 'rounded-[1.6rem] border-8 border-foreground' : 'rounded-lg border')}>
            <div className={cn('grid gap-6', phone ? 'grid-cols-1 gap-4 pb-4' : 'p-4 sm:p-5 md:grid-cols-2')}>
              {/* Galeri */}
              <div className="min-w-0 space-y-2">
                <div className={cn('grid aspect-[4/3] place-items-center overflow-hidden bg-muted', !phone && 'rounded-md')}>
                  {current ? (
                    <img key={current.id} src={current.url} alt="Seçili fotoğraf" className="lf-photo-in size-full object-cover" />
                  ) : (
                    <span className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                      <ImageIcon className="size-8" aria-hidden />
                      Fotoğraf eklenmedi
                    </span>
                  )}
                </div>
                {photos.length > 1 && (
                  <div className={cn('flex gap-2 overflow-x-auto pb-1', phone && 'px-4')}>
                    {photos.map((p, i) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setIndex(i)}
                        aria-label={`${i + 1}. fotoğrafı göster`}
                        aria-pressed={p === current}
                        className={cn('size-14 shrink-0 overflow-hidden rounded-md ring-2 transition', p === current ? 'ring-primary' : 'opacity-60 ring-transparent hover:opacity-100')}
                      >
                        <img src={p.thumbUrl} alt="" className="size-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Bilgiler */}
              <div className={cn('min-w-0', phone && 'px-4')}>
                {categoryPath && <p className="text-[0.78rem] text-muted-foreground">{categoryPath}</p>}
                <h3 className="mt-1 text-xl leading-snug font-semibold tracking-[-0.015em] break-words">{values.title.trim() || 'Başlık yazılmadı'}</h3>
                <p className="mt-2 text-2xl font-bold tracking-[-0.02em]">{typeof price === 'number' ? formatPrice(price, 'TRY') : 'Fiyat belirtilmedi'}</p>
                {details.length > 0 && (
                  <dl className="mt-4 border-t text-sm">
                    {details.map((d) => (
                      <div key={d.label} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b py-2.5">
                        <dt className="text-muted-foreground">{d.label}</dt>
                        <dd className="font-medium break-words">{d.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {listingNumber && <p className="mt-3 text-xs text-muted-foreground">İlan no {listingNumber}</p>}
              </div>
            </div>

            <div className={cn('border-t', phone ? 'px-4 py-4' : 'px-4 py-4 sm:px-5')}>
              <h3 className="text-[0.95rem] font-semibold">Açıklama</h3>
              <p className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-line text-foreground/85">
                {values.description.trim() || 'Açıklama yazılmadı.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
