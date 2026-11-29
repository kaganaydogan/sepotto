import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Loader2Icon } from 'lucide-react'
import { STOCK_MAX, type MyListingListItem } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUpdateStock } from './queries'

/** Stoğu değiştirilebilen durumlar (sunucudaki `STOCK_EDITABLE_STATUSES` ile aynı; tamamlanan/kaldırılan ilan satışa çıkmaz) */
const EDITABLE: MyListingListItem['status'][] = ['DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'INACTIVE']

/**
 * İlanlarım kartındaki stok (karar #69): "Stok: 3 · Değiştir". Stok içerik değildir: yayındaki ilan yeniden onaya
 * düşmez. 0 = tükendi (ilan listelerden çıkar, ilan sayfasında "Tükendi" yazar).
 */
export function StockControl({ listing: l }: { listing: MyListingListItem }) {
  const [open, setOpen] = useState(false)
  if (!EDITABLE.includes(l.status)) return null
  return (
    <p className="mt-1 text-[0.8125rem] text-muted-foreground">
      <span className={cn('tabular-nums', l.stock === 0 && 'font-semibold text-warning-strong')}>
        {l.stock === 0 ? 'Tükendi (stok 0)' : `Stok: ${l.stock}`}
      </span>
      <span aria-hidden> · </span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="font-semibold text-foreground underline decoration-1 underline-offset-[.28em] hover:text-primary hover:decoration-2"
        aria-label={`Stoğu değiştir: ${l.title || 'Başlıksız ilan'}`}
      >
        Değiştir
      </button>
      <StockDialog key={String(open)} listing={l} open={open} onOpenChange={setOpen} />
    </p>
  )
}

function StockDialog({
  listing: l,
  open,
  onOpenChange,
}: {
  listing: MyListingListItem
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const id = useId()
  const [value, setValue] = useState(String(l.stock))
  const [error, setError] = useState<string | null>(null)
  const update = useUpdateStock()
  const n = Number(value)
  const valid = /^\d{1,3}$/.test(value) && n >= 0 && n <= STOCK_MAX
  const step = (d: 1 | -1) => setValue(String(Math.min(STOCK_MAX, Math.max(0, (Number(value) || 0) + d))))

  const save = async () => {
    if (!valid) return setError(`Stoğu 0 ile ${STOCK_MAX} arasında tam sayı olarak yazın`)
    try {
      await update.mutateAsync({ id: l.id, stock: n })
      toast.success(n === 0 ? 'Stok 0: ilan tükendi olarak görünecek' : `Stok ${n} olarak kaydedildi`)
      onOpenChange(false)
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Stok kaydedilemedi, yeniden deneyin')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Stoğu değiştir</DialogTitle>
          <DialogDescription className="break-words">
            {l.title || 'Başlıksız ilan'}. Yayındaki ilan yeniden onaya düşmez; 0 yazarsanız ilan tükendi olarak görünür.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label htmlFor={id} className="mb-2 block text-sm font-semibold">
            Stok
          </label>
          <div
            className={cn(
              'flex h-12 overflow-hidden rounded-md border border-input bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
              error && 'border-destructive ring-3 ring-destructive/20',
            )}
          >
            <button type="button" aria-label="Stoğu bir azalt" disabled={!(n > 0)} onClick={() => step(-1)} className="w-12 text-xl hover:bg-muted disabled:text-muted-foreground/40">
              −
            </button>
            <input
              id={id}
              value={value}
              onChange={(e) => {
                setValue(e.target.value.replace(/\D/g, '').slice(0, 3))
                setError(null)
              }}
              inputMode="numeric"
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
              className="min-w-0 flex-1 bg-transparent text-center text-base font-semibold tabular-nums outline-none"
            />
            <button type="button" aria-label="Stoğu bir artır" disabled={n >= STOCK_MAX} onClick={() => step(1)} className="w-12 text-xl hover:bg-muted disabled:text-muted-foreground/40">
              +
            </button>
          </div>
          {error && (
            <p id={`${id}-error`} role="alert" className="mt-2 text-sm font-medium text-destructive-strong">
              {error}
            </p>
          )}
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
              Kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
