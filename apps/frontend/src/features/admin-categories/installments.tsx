import { useState } from 'react'
import { toast } from 'sonner'
import { CreditCardIcon } from 'lucide-react'
import { BDDK_INSTALLMENT_PRESETS, effectiveMaxInstallments } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { reportActionError } from './actions'
import { useRefreshCategories, useSetInstallments } from './queries'

/** Seçilebilen sınırlar (sitenin taksit tablosundaki satırlar ve 0) */
const VALUES = [0, 2, 3, 4, 6, 9, 12] as const

/** Düğmede: "Taksit yok", "En çok 6 taksit", "Taksit sınırı yok" */
const buttonText = (n: number | null) => (n === null ? 'Taksit sınırı yok' : n <= 1 ? 'Taksit yok' : `En çok ${n} taksit`)

export const installmentText = (n: number | null) => (n === null ? 'sınır yok' : n <= 1 ? 'taksit yok' : `en çok ${n}`)

/**
 * Karar #81, #94 · kategorinin taksit sınırı. Düğme geçerli sınırı söyler (alt kategoride ana kategorinin sınırı da hesaba katılır);
 * pencerede değer ve BDDK hazır seçenekleri. Yalnız bundan sonraki gösterim ve siparişlere etki eder.
 */
export function InstallmentsButton({
  category,
  parentLimit,
}: {
  category: { id: string; name: string; maxInstallments: number | null }
  /** Alt kategoride ana kategorinin sınırı; ana kategoride verilmez */
  parentLimit?: number | null
}) {
  const [open, setOpen] = useState(false)
  const effective = effectiveMaxInstallments(category.maxInstallments, parentLimit)
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CreditCardIcon aria-hidden /> {buttonText(category.maxInstallments === null && parentLimit == null ? null : effective)}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-5 sm:max-w-lg">
          {open && <InstallmentsForm category={category} parentLimit={parentLimit} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function InstallmentsForm({
  category,
  parentLimit,
  onClose,
}: {
  category: { id: string; name: string; maxInstallments: number | null }
  parentLimit?: number | null
  onClose: () => void
}) {
  const [value, setValue] = useState<number | null>(category.maxInstallments)
  const save = useSetInstallments()
  const refresh = useRefreshCategories()
  const changed = value !== category.maxInstallments
  const capped = parentLimit != null && (value === null || value > parentLimit)

  const submit = async () => {
    try {
      await save.mutateAsync({ id: category.id, maxInstallments: value })
      toast.success(`Taksit sınırı kaydedildi: ${installmentText(value)}`)
      onClose()
    } catch (error) {
      reportActionError(error, refresh)
    }
  }

  const option = (v: number | null, label: string) => (
    <button
      key={String(v)}
      type="button"
      role="radio"
      aria-checked={value === v}
      onClick={() => setValue(v)}
      className={cn(
        'h-9 rounded-md border px-3 text-sm font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        value === v ? 'border-primary bg-accent text-foreground' : 'hover:bg-muted',
      )}
    >
      {label}
    </button>
  )

  return (
    <>
      <DialogTitle>Taksit sınırı · {category.name}</DialogTitle>
      <DialogDescription className="sr-only">Kategoride kredi kartına en çok kaç taksit yapılabileceğini seçin.</DialogDescription>
      <div role="radiogroup" aria-label="Taksit sınırı" className="flex flex-wrap gap-1.5">
        {option(null, 'Sınır yok')}
        {VALUES.map((v) => option(v, v === 0 ? 'Taksit yok' : String(v)))}
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">BDDK</p>
        <div className="flex flex-wrap gap-1.5">
          {BDDK_INSTALLMENT_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setValue(p.value)}
              className="rounded-md border bg-muted/40 px-2 py-1 text-xs transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {p.label} <span className="font-semibold tabular-nums">{p.value}</span>
            </button>
          ))}
        </div>
      </div>
      {capped && (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          Ana kategorinin sınırı {installmentText(parentLimit ?? null)}; geçerli olan düşük olanıdır.
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
          Vazgeç
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={!changed || save.isPending}>
          {save.isPending ? 'Kaydediliyor…' : 'Kaydet'}
        </Button>
      </DialogFooter>
    </>
  )
}
