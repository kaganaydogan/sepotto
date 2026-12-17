import { useState } from 'react'
import { Link } from 'react-router'
import { ChevronLeftIcon, LockIcon } from 'lucide-react'
import { formatPhone, type AddressSnapshot } from '@sepotto/shared'
import { BrandLogo } from '@/components/brand-logo'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DISTANCE_SALES, LEGAL_UPDATED, PRE_INFO } from '@/features/legal/legal-content'
import { LegalArticle } from '@/features/legal/legal-article'
import { cn } from '@/lib/utils'
import { addressLine } from './address-format'

/**
 * Ödeme ve Sipariş alındı sayfalarının sade üst şeridi (karar #84, masa kararı): logo, "Güvenli ödeme" ve geri dönüş. Site menüsü
 * ve arama yok: son adımda dikkat başka ürüne kaymasın.
 */
export function CheckoutHeader({ back }: { back: { to: string; label: string } }) {
  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" aria-label="Sepotto ana sayfa" className="rounded-md">
          <BrandLogo className="h-6" />
        </Link>
        <span className="flex items-center gap-1.5 text-[0.84rem] font-medium text-muted-foreground">
          <LockIcon className="size-3.5" aria-hidden />
          <span className="max-sm:sr-only">Güvenli ödeme</span>
        </span>
        <Link to={back.to} className="flex items-center gap-1 text-[0.875rem] font-semibold text-foreground/85 hover:text-primary">
          <ChevronLeftIcon className="size-4" aria-hidden />
          {back.label}
        </Link>
      </div>
    </header>
  )
}

const STEPS = ['Sepet', 'Adres ve ödeme', 'Onay'] as const

/**
 * Alışveriş adımları: üç ad ve altında ince bir ilerleme çubuğu (Sepetim, Ödeme). Çubuk bulunulan adıma kadar dolar; ödeme
 * onaylanınca sona kadar. `grow`: ilk açılışta dolum soldan kayar.
 */
export function StepsBar({ step, done = false, grow = false }: { step: 0 | 1 | 2; done?: boolean; grow?: boolean }) {
  const fill = done ? 100 : step * 50
  return (
    <div role="group" aria-label={`Alışveriş adımı: ${step + 1} / 3, ${STEPS[step]}`}>
      <div aria-hidden className="mb-2.5 grid grid-cols-3 text-[0.8125rem] text-muted-foreground/80">
        {STEPS.map((s, i) => (
          <span
            key={s}
            className={cn(
              i === 1 && 'text-center',
              i === 2 && 'text-right',
              i < step && 'text-foreground/75',
              (i === step || (done && i === 2)) && 'font-semibold text-foreground',
            )}
          >
            {s}
          </span>
        ))}
      </div>
      <div aria-hidden className="relative h-1 rounded-full bg-border">
        <i
          className={cn('pay-steps-fill absolute inset-y-0 left-0 rounded-full bg-primary', grow && 'is-growing')}
          style={{ width: `${fill}%` }}
        >
          <span className="absolute top-1/2 right-0 size-3 translate-x-1/2 -translate-y-1/2 rounded-full border-3 border-primary bg-background" />
        </i>
      </div>
    </div>
  )
}

export interface OrderDocFacts {
  sellers: { name: string; kind?: string }[]
  items: { title: string; quantity: number; amount: number }[]
  shipping: number
  total: number
  installments: number
  address: AddressSnapshot | null
  format: (n: number) => string
}

/**
 * Siparişe göre doldurulmuş Ön Bilgilendirme Formu / Mesafeli Satış Sözleşmesi (karar #84): belgenin genel ifadeleri yerine
 * bu siparişin satıcısı, ürünleri, tutarı ve teslimat adresi üstte; belgenin tam metni altında.
 */
export function OrderDocLinks({ facts }: { facts: OrderDocFacts }) {
  const [open, setOpen] = useState<'pre' | 'ds' | null>(null)
  const doc = open === 'ds' ? DISTANCE_SALES : PRE_INFO
  const link = (k: 'pre' | 'ds', label: string) => (
    <button
      type="button"
      onClick={() => setOpen(k)}
      className="font-semibold text-foreground/90 underline decoration-foreground/30 underline-offset-3 hover:text-primary"
    >
      {label}
    </button>
  )
  return (
    <>
      <p className="mt-3.5 text-center text-[0.78rem] leading-relaxed text-muted-foreground">
        Sepette onayladığınız belgeler bu siparişe göre güncellendi: {link('pre', 'Ön Bilgilendirme Formu')} ·{' '}
        {link('ds', 'Mesafeli Satış Sözleşmesi')}
      </p>
      <Dialog open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent className="flex max-h-[calc(100svh-1rem)] w-[calc(100%-1rem)] max-w-2xl flex-col gap-0 p-0 sm:max-h-[min(46rem,calc(100svh-3rem))]">
          <DialogHeader className="shrink-0 space-y-1 border-b py-3.5 pr-14 pl-5 text-left sm:pl-6">
            <DialogTitle className="text-lg">{doc.title}</DialogTitle>
            <DialogDescription className="text-xs sm:text-sm">Bu siparişe göre dolduruldu · sürüm {LEGAL_UPDATED}</DialogDescription>
          </DialogHeader>
          <div
            role="region"
            aria-label={`${doc.title} metni`}
            tabIndex={0}
            className="min-h-0 flex-1 overflow-y-auto px-5 py-5 outline-none sm:px-6"
          >
            <dl className="mb-6 grid gap-x-5 gap-y-2.5 rounded-lg border bg-muted/40 p-4 text-[0.875rem] sm:grid-cols-[9rem_minmax(0,1fr)]">
              <dt className="text-muted-foreground">Satıcı</dt>
              <dd>{facts.sellers.map((s) => (s.kind ? `${s.name} (${s.kind})` : s.name)).join(', ')}</dd>
              <dt className="text-muted-foreground">Ürünler</dt>
              <dd>
                {facts.items.map((i) => (
                  <span key={i.title} className="block">
                    {i.title} × {i.quantity}: {facts.format(i.amount)}
                  </span>
                ))}
              </dd>
              <dt className="text-muted-foreground">Kargo</dt>
              <dd>{facts.format(facts.shipping)}</dd>
              <dt className="text-muted-foreground">Toplam</dt>
              <dd className="font-semibold">
                {facts.format(facts.total)}
                {facts.installments > 1 && <span className="font-normal">, {facts.installments} taksit</span>}
              </dd>
              <dt className="text-muted-foreground">Teslimat</dt>
              <dd>
                {facts.address
                  ? `${facts.address.fullName}, ${formatPhone(facts.address.phone)}, ${addressLine(facts.address)}`
                  : 'Adres seçilmedi'}
              </dd>
            </dl>
            <LegalArticle doc={doc} headingAs="h3" newTab />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
