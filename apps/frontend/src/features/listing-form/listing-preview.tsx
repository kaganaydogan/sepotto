import { useState } from 'react'
import { ImageIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, formatPrice, type CategoryFieldOption, type ListingPhotoView } from '@sepotto/shared'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { formatAttribute, parseLocaleNumber, type ListingFormValues } from './form-model'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  values: ListingFormValues
  fields: CategoryFieldOption[]
  categoryPath: string | null
  photos: ListingPhotoView[]
  listingNumber: number | null
}

/**
 * Önizleme: ilan yayımlanınca üyelerin göreceği hâline yakın. Başlık, fiyat, açıklama, galeri,
 * kategori ve özel alanlar. Gerçek ilan detay sayfası sonra; bu pencere formdaki güncel (kaydedilmemiş olsa da)
 * değerleri gösterir.
 */
export function ListingPreview({ open, onOpenChange, values, fields, categoryPath, photos, listingNumber }: Props) {
  const ordered = [...photos].sort((a, b) => Number(b.isCover) - Number(a.isCover)) // kapak önde
  const [index, setIndex] = useState(0)
  const current = ordered[Math.min(index, ordered.length - 1)]
  const price = parseLocaleNumber(values.price)
  // Ürün bilgisi (karar #69) önce, sonra kategoriye özel alanlar
  const product = [
    { label: 'Ürün durumu', value: values.condition ? ITEM_CONDITION_LABELS[values.condition] : null },
    { label: 'Marka', value: values.brand.trim() || null },
    { label: 'Şehir', value: values.city },
  ]
  const details = [...product, ...fields.map((f) => ({ label: f.label, value: formatAttribute(f, values.attributes[f.key] ?? null) }))].filter(
    (d): d is { label: string; value: string } => d.value !== null,
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl gap-0 p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle>Önizleme</DialogTitle>
          <DialogDescription>İlanınız onaylandığında herkes böyle görecek.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-6 p-5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          {/* Galeri */}
          <div className="space-y-2">
            <div className="grid aspect-[4/3] place-items-center overflow-hidden rounded-xl bg-muted">
              {current ? (
                <img src={current.url} alt="Seçili fotoğraf" className="size-full object-contain" />
              ) : (
                <span className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <ImageIcon className="size-8" aria-hidden />
                  Fotoğraf eklenmedi
                </span>
              )}
            </div>
            {ordered.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {ordered.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-label={`${i + 1}. fotoğrafı göster`}
                    aria-pressed={p === current}
                    className={cn(
                      'size-16 shrink-0 overflow-hidden rounded-lg ring-2 transition',
                      p === current ? 'ring-primary' : 'ring-transparent opacity-70 hover:opacity-100',
                    )}
                  >
                    <img src={p.thumbUrl} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Bilgiler */}
          <div className="space-y-4">
            {categoryPath && <p className="text-xs text-muted-foreground">{categoryPath}</p>}
            <h2 className="text-xl leading-snug font-bold break-words">{values.title.trim() || 'Başlık yazılmadı'}</h2>
            <p className="text-2xl font-bold text-primary">
              {typeof price === 'number' ? formatPrice(price, 'TRY') : 'Fiyat belirtilmedi'}
            </p>
            {details.length > 0 && (
              <dl className="divide-y rounded-xl border text-sm">
                {details.map((d) => (
                  <div key={d.label} className="flex justify-between gap-4 px-3 py-2">
                    <dt className="text-muted-foreground">{d.label}</dt>
                    <dd className="text-right font-medium">{d.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {listingNumber && <p className="text-xs text-muted-foreground">İlan no: {listingNumber}</p>}
          </div>
        </div>

        <div className="border-t px-5 py-4">
          <h3 className="mb-2 text-sm font-semibold">Açıklama</h3>
          <p className="text-sm leading-relaxed break-words whitespace-pre-line text-foreground/90">
            {values.description.trim() || 'Açıklama yazılmadı.'}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
