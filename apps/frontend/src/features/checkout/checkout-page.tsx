import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { CheckIcon, ChevronDownIcon, ImageIcon, LockIcon } from 'lucide-react'
import {
  ITEM_CONDITION_LABELS,
  LEGAL_VERSION,
  formatPrice,
  shippingSchedule,
  type Address,
  type CartLine,
  type CartResponse,
} from '@sepotto/shared'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ApiRequestError } from '@/lib/api'
import { useDocumentTitle } from '@/lib/document-title'
import { cn } from '@/lib/utils'
import { LoadError } from '@/features/admin/page-parts'
import { useCart } from '@/features/cart/queries'
import { formatDayRange, formatShipDay } from '@/features/listing-detail/detail-format'
import { AddressBox } from './address-box'
import { NO_CORPORATE, type Billing, type Corporate } from './address-format'
import { CardPreview } from './card-preview'
import { EMPTY_CARD, TEST_CARDS, bankFor, checkCard, groupDigits, type CardFields } from './card'
import { CheckoutHeader, OrderDocLinks, StepsBar } from './checkout-parts'
import { clearCheckoutConsent, hasCheckoutConsent } from './checkout-consent-store'
import { useMe } from '@/features/auth/use-me'
import { canViewTransition } from '@/lib/view-transition'
import { useAddresses, usePlaceOrder } from './queries'
import photo800 from './img/odeme-posetler-800.webp'
import photo1400 from './img/odeme-posetler-1400.webp'
import './checkout.css'

const tl = (n: number) => formatPrice(n, 'TRY')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Ödeme (`/odeme`, karar #84). Solda adres, kart ve ürünler;
 * sağda sayfa kenarına uzanan fotoğraf, sipariş özeti fotoğrafın üstüne ve sola taşar (Sipariş alındı sayfasıyla aynı sahne).
 * GERÇEK ÖDEME YOK: kart bilgisi tarayıcıda kalır, yalnız test kartları geçer. Tutarlar sunucunun hesabıdır; sipariş anında
 * değiştiyse sunucu siparişi açmaz, sayfa yeni tutarı gösterip yeniden onay ister ("Yeni tutarla öde").
 */
export function CheckoutPage() {
  useDocumentTitle('Ödeme')
  const cart = useCart()
  const addresses = useAddresses()
  // Ödeme sayfası oturum isteyen rotada: kullanıcı burada bellidir
  const { data: me } = useMe()
  const [consent] = useState(() => hasCheckoutConsent(me?.id))

  if (!consent) {
    toast.info('Ödemeye geçmeden önce Sepetim’de iki onayı verin.', { id: 'pay-consent' })
    return <Navigate to="/sepetim" replace />
  }
  if (cart.isPending || addresses.isPending)
    return (
      <Frame>
        <PageSkeleton />
      </Frame>
    )
  // Yalnız hiç veri yoksa: arka plandaki tazeleme düşerse doldurulan form ekranda kalır
  if (!cart.data || !addresses.data) {
    const retry = () => void Promise.all([cart.refetch(), addresses.refetch()])
    return (
      <Frame>
        <div className="mx-auto mt-10 max-w-3xl rounded-xl border bg-card">
          <LoadError message={(cart.error ?? addresses.error)?.message ?? 'Ödeme sayfası yüklenemedi'} onRetry={retry} />
        </div>
      </Frame>
    )
  }
  if (!cart.data.lines.length) return <Navigate to="/sepetim" replace />
  return <Checkout cart={cart.data} refetchCart={cart.refetch} addresses={addresses.data} refetchAddresses={addresses.refetch} />
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <CheckoutHeader back={{ to: '/sepetim', label: 'Sepete dön' }} />
      {children}
    </>
  )
}

function PageSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Ödeme sayfası yükleniyor"
      className="mx-auto grid w-full max-w-7xl gap-5 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_23rem]"
    >
      <div className="space-y-5">
        <div className="h-8 w-32 animate-pulse rounded bg-muted" />
        <div className="h-36 animate-pulse rounded-xl bg-card" />
        <div className="h-72 animate-pulse rounded-xl bg-card" />
      </div>
      <div className="h-80 animate-pulse rounded-xl bg-card max-lg:hidden" />
    </div>
  )
}

type Busy = 'idle' | 'paying' | 'ok'
type CardError = { field: keyof CardFields | null; message: string; kind: 'field' | 'declined' | 'notTest' }

function Checkout({
  cart,
  refetchCart,
  addresses,
  refetchAddresses,
}: {
  cart: CartResponse
  refetchCart: () => Promise<unknown>
  addresses: Address[]
  refetchAddresses: () => Promise<{ data?: Address[] }>
}) {
  const navigate = useNavigate()
  const place = usePlaceOrder()
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [chosenAddress, setAddressId] = useState<string | null>(null)
  const [billing, setBilling] = useState<Billing>({ same: true, addressId: null })
  const [corporate, setCorporate] = useState<Corporate>(NO_CORPORATE)
  const [corpErrors, setCorpErrors] = useState<Partial<Record<'companyName' | 'taxNumber' | 'taxOffice', string>>>({})
  const [card, setCard] = useState<CardFields>(EMPTY_CARD)
  const [cardError, setCardError] = useState<CardError | null>(null)
  const [installments, setInstallments] = useState(1)
  const [busy, setBusy] = useState<Busy>('idle')
  const [priceNote, setPriceNote] = useState<{ from: number; to: number } | null>(null)
  const filling = useRef(0)

  // Seçim yoksa ya da seçili adres silindiyse varsayılan adres (yoksa ilki)
  const address =
    addresses.find((a) => a.id === chosenAddress) ?? addresses.find((a) => a.isDefault) ?? addresses[0] ?? null
  const addressId = address?.id ?? null

  const s = cart.summary
  const options = s.installments.options.length
    ? s.installments.options
    : [{ count: 1, monthly: s.total, last: s.total, total: s.total, interestFree: true }]
  // Sepet değişip seçilen taksit artık yoksa tek çekim
  const plan = options.find((o) => o.count === installments) ?? options[0]
  const groups = useMemo(() => groupBySeller(cart.lines), [cart.lines])
  const [schedule] = useState(() => shippingSchedule(new Date()))

  /* Test kartını doldur: kartın üstüne harf harf yazılır, güvenlik kodunda kart döner (izlenebilir olsun diye yavaş) */
  const fillCard = async (number: string) => {
    const run = ++filling.current
    setCardError(null)
    const type = async (field: keyof CardFields, text: string, ms: number, fmt: (t: string) => string = (t) => t) => {
      document.getElementById(`pay-card-${field}`)?.focus()
      for (let i = 1; i <= text.length; i++) {
        if (filling.current !== run) return false
        setCard((c) => ({ ...c, [field]: fmt(text.slice(0, i)) }))
        await wait(ms)
      }
      return true
    }
    setCard(EMPTY_CARD)
    await wait(80)
    if (!(await type('number', number, 26, groupDigits))) return
    if (!(await type('holder', 'DENİZ AYDIN', 22))) return
    if (!(await type('expiry', '0829', 70, (t) => (t.length > 2 ? `${t.slice(0, 2)}/${t.slice(2)}` : t)))) return
    if (!(await type('cvc', '123', 90))) return
    await wait(450)
    ;(document.activeElement as HTMLElement | null)?.blur()
  }

  const fail = (e: CardError) => {
    setCardError(e)
    const target = e.field ? document.getElementById(`pay-card-${e.field}`) : document.getElementById('pay-card-error')
    document.getElementById('pay-card-h')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    target?.focus({ preventScroll: true })
  }

  const pay = async () => {
    if (busy !== 'idle') return
    if (!address) {
      toast.error('Teslimat adresi ekleyin.')
      document.getElementById('pay-address-h')?.focus()
      return
    }
    if (!billing.same && !billing.addressId) {
      toast.error('Fatura adresi seçin.')
      document.getElementById('pay-billing')?.focus()
      return
    }
    if (corporate.on) {
      const ce: typeof corpErrors = {}
      if (corporate.companyName.trim().length < 2) ce.companyName = 'Firma adını yazın'
      if (!/^\d{10}$/.test(corporate.taxNumber)) ce.taxNumber = 'Vergi numarası 10 haneli olmalı'
      if (corporate.taxOffice.trim().length < 2) ce.taxOffice = 'Vergi dairesini yazın'
      setCorpErrors(ce)
      const first = Object.keys(ce)[0]
      if (first) {
        document.getElementById(`pay-corp-${first}`)?.focus()
        return
      }
    }
    filling.current++
    const check = checkCard(card)
    if (!check.ok) {
      fail({ field: check.field, message: check.message, kind: 'notTest' in check ? 'notTest' : 'field' })
      return
    }
    setCardError(null)
    setBusy('paying')
    // Bankanın doğrulaması taklit edilir (SMS sayfası YOK, tasarım kararı); reddedilen test kartı sunucuya hiç gitmez
    if (check.declined) {
      await wait(1500)
      setBusy('idle')
      fail({ field: null, message: 'Bankanız bu ödemeyi onaylamadı. Başka bir kartla deneyin.', kind: 'declined' })
      return
    }
    const bank = bankFor(check.digits)
    try {
      const [res] = await Promise.all([
        place.mutateAsync({
          idempotencyKey,
          addressId: address.id,
          billingAddressId: billing.same ? null : billing.addressId,
          corporate: corporate.on
            ? { companyName: corporate.companyName, taxNumber: corporate.taxNumber, taxOffice: corporate.taxOffice }
            : null,
          installments: plan.count,
          card: { brand: check.brand, bank: bank?.name ?? null, last4: check.digits.slice(-4) },
          legalVersion: LEGAL_VERSION,
          acceptPreInfo: true,
          acceptContract: true,
          expectedTotal: s.total,
          cartKey: s.contentKey,
        }),
        wait(1500),
      ])
      setBusy('ok')
      clearCheckoutConsent()
      await wait(900)
      // Safari'nin motoru bu geçişte bazen çöküyor (sipariş alınmışken boş sayfa kalırdı): orada sayfa geçişsiz açılır (karar #117)
      void navigate(`/siparis/${res.number}`, { replace: true, viewTransition: canViewTransition })
    } catch (e) {
      const code = e instanceof ApiRequestError ? e.code : ''
      // Adres tazelenene kadar düğme kilitli kalır (silinmiş adresle ikinci istek gitmesin)
      const fresh = code === 'ADDRESS_NOT_FOUND' ? ((await refetchAddresses()).data ?? addresses) : addresses
      setBusy('idle')
      if (code === 'ORDER_TOTAL_CHANGED') {
        const from = s.total
        const fresh = (await refetchCart()) as { data?: CartResponse }
        if (fresh.data && !fresh.data.lines.length) {
          toast.error('Sepetinizdeki ürünler artık satın alınamıyor.')
          void navigate('/sepetim', { replace: true })
          return
        }
        setPriceNote({ from, to: fresh.data?.summary.total ?? from })
        document.getElementById('pay-items-h')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      } else if (code === 'CART_EMPTY') {
        toast.error(e instanceof Error ? e.message : 'Sepetiniz boş.')
        void navigate('/sepetim', { replace: true })
      } else if (code === 'LEGAL_OUTDATED') {
        clearCheckoutConsent()
        toast.error(e instanceof Error ? e.message : 'Sözleşmeler güncellendi.')
        void navigate('/sepetim', { replace: true })
      } else if (code === 'ADDRESS_NOT_FOUND') {
        // Adres başka sekmede silinmiş: hangisi olduğu söylenir ve oraya dönülür (kalan adrese habersiz sipariş ya da fatura gitmesin)
        const gone = (id: string | null) => id !== null && !fresh.some((a) => a.id === id)
        const billingGone = !billing.same && gone(billing.addressId)
        if (billingGone) setBilling({ same: false, addressId: null })
        if (billingGone && !gone(address.id)) {
          toast.error('Seçtiğiniz fatura adresi silinmiş. Yeniden seçin.')
          document.getElementById('pay-billing')?.focus()
        } else {
          toast.error((e as ApiRequestError).message)
          document.getElementById('pay-address-h')?.focus()
        }
      } else if (code === 'CARD_NOT_ALLOWED') {
        fail({ field: 'number', message: 'Bu tanıtım sitesinde yalnız test kartları geçer.', kind: 'notTest' })
      } else if (code === 'INSTALLMENT_NOT_AVAILABLE') {
        setInstallments(1)
        toast.error(e instanceof Error ? e.message : 'Taksit seçeneği değişti.')
        void refetchCart()
      } else {
        toast.error(
          e instanceof ApiRequestError && e.status > 0 && e.status < 500
            ? e.message
            : 'Sipariş verilemedi. Bir süre sonra yeniden deneyin.',
        )
      }
    }
  }

  const payLabel = priceNote && priceNote.from !== priceNote.to ? 'Yeni tutarla öde' : 'Ödemeyi tamamla'
  const payButton = (className?: string) => (
    <button
      type="button"
      onClick={() => void pay()}
      aria-busy={busy !== 'idle' || undefined}
      className={cn(
        'relative flex items-center justify-center gap-2.5 overflow-hidden rounded-full font-semibold text-background transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        busy === 'ok' ? 'pay-btn-ok bg-success' : busy === 'paying' ? 'cursor-progress bg-primary' : 'bg-foreground hover:bg-primary',
        className,
      )}
    >
      {busy === 'paying' && <span className="pay-btn-fill" aria-hidden />}
      {busy === 'ok' ? (
        <>
          <CheckIcon className="relative size-4.5" strokeWidth={3} aria-hidden />
          <span className="relative">Ödeme onaylandı</span>
        </>
      ) : busy === 'paying' ? (
        <>
          <span className="relative size-4.5 animate-spin rounded-full border-2 border-background/35 border-t-background" aria-hidden />
          <span className="relative">Bankanızla doğrulanıyor…</span>
        </>
      ) : (
        <>
          <LockIcon className="relative size-4" aria-hidden />
          <span className="relative">{payLabel}</span>
        </>
      )}
    </button>
  )

  return (
    <div className="flex min-h-svh flex-col">
      <CheckoutHeader back={{ to: '/sepetim', label: 'Sepete dön' }} />
      <div className="grid flex-1 [container-type:inline-size] lg:grid-cols-[minmax(0,1fr)_minmax(25rem,38%)]">
        <div className="min-w-0 px-3 pb-10 sm:px-6 lg:pr-[6.25rem] lg:pb-16 lg:pl-[max(1.5rem,calc((100cqw-var(--container-7xl))/2+1.5rem))]">
          <h1 className="pay-rise pt-6 pb-5 text-[1.6rem] leading-none font-bold tracking-[-0.04em] sm:pt-8 sm:text-[1.9rem]">Ödeme</h1>
          <div className="mb-5 lg:hidden">
            <StepsBar step={1} done={busy === 'ok'} />
          </div>
          <div className="grid gap-5">
            <AddressBox
              addresses={addresses}
              selectedId={addressId}
              onSelect={setAddressId}
              billing={billing}
              onBilling={setBilling}
              corporate={corporate}
              onCorporate={(c) => {
                setCorporate(c)
                setCorpErrors({})
              }}
              corporateErrors={corpErrors}
            />

            <section
              aria-labelledby="pay-card-h"
              className="pay-rise pay-card-section rounded-xl border bg-card"
              style={{ '--d': '0.12s' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-3 border-b px-5 py-4 max-sm:px-4">
                <h2 id="pay-card-h" className="scroll-mt-4 text-[1.03rem] font-semibold tracking-[-0.01em]">
                  Ödeme
                </h2>
                <span className="text-[0.84rem] text-muted-foreground">Kredi ya da banka kartı</span>
              </div>
              <div className="pay-box grid gap-6 p-5 max-sm:p-4">
                <div className="min-w-0">
                  <CardPreview
                    idPrefix="pay-card"
                    value={card}
                    invalid={cardError?.field ?? null}
                    onChange={(c) => {
                      filling.current++
                      setCard(c)
                      if (cardError) setCardError(null)
                    }}
                  />
                  <div className="mt-3 flex max-w-[19.5rem] flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[0.78rem] text-muted-foreground">
                    <span>Tanıtım sitesi · gerçek kart bilgisi girmeyin</span>
                    <DropdownMenu>
                      <DropdownMenuTrigger className="flex items-center gap-1 font-semibold text-foreground/80 underline decoration-foreground/25 underline-offset-3 outline-none hover:text-primary focus-visible:text-primary">
                        Test kartını doldur
                        <ChevronDownIcon className="size-3.5" aria-hidden />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-60">
                        {TEST_CARDS.map((t) => (
                          <DropdownMenuItem key={t.number} onSelect={() => void fillCard(t.number)} className="justify-between gap-4">
                            {t.label}
                            <span className="text-xs text-muted-foreground tabular-nums">{t.number.slice(0, 4)} …</span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div aria-live="polite">
                    {cardError?.kind === 'field' && (
                      <p className="mt-2.5 max-w-[19.5rem] text-[0.84rem] text-destructive">{cardError.message}</p>
                    )}
                    {cardError && cardError.kind !== 'field' && (
                      <div
                        id="pay-card-error"
                        tabIndex={-1}
                        role="alert"
                        className="mt-3.5 max-w-[19.5rem] rounded-lg border border-destructive/25 bg-destructive/5 px-3.5 py-3 text-[0.875rem] leading-relaxed text-destructive outline-none"
                      >
                        <b className="block font-semibold">{cardError.kind === 'declined' ? 'Kart reddedildi' : 'Bu kart kullanılamaz'}</b>
                        {cardError.message}
                      </div>
                    )}
                  </div>
                </div>
                <Installments options={options} value={plan.count} onChange={setInstallments} limitedBy={s.installments.limitedBy} />
              </div>
            </section>

            <section
              aria-labelledby="pay-items-h"
              className="pay-rise rounded-xl border bg-card"
              style={{ '--d': '0.19s' } as React.CSSProperties}
            >
              <div className="flex items-center justify-between gap-3 border-b px-5 py-4 max-sm:px-4">
                <h2 id="pay-items-h" className="scroll-mt-4 text-[1.03rem] font-semibold tracking-[-0.01em]">
                  Ürünler
                </h2>
                <span className="text-[0.84rem] text-muted-foreground">
                  {groups.length} satıcı · {groups.length} paket
                </span>
              </div>
              {priceNote && (
                <div
                  role="alert"
                  className="mx-5 mt-4 rounded-r-md border-l-3 border-warning bg-warning-soft px-3.5 py-3 text-[0.875rem] leading-relaxed text-warning-strong max-sm:mx-4"
                >
                  <b className="block font-semibold">Sepetiniz değişti</b>
                  {priceNote.from === priceNote.to
                    ? 'Toplam aynı ama ürünler değişti. Aşağıdaki güncel ürünleri kontrol edip ödeyin.'
                    : `Toplam ${tl(priceNote.from)} yerine ${tl(priceNote.to)}. Kontrol edip yeni tutarla ödeyebilirsiniz.`}
                </div>
              )}
              {groups.map((g) => (
                <div key={g.handle} className="border-t first:border-t-0 [div[role=alert]+&]:mt-4 [div[role=alert]+&]:border-t">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 bg-muted/35 px-5 py-3.5 text-[0.8125rem] text-muted-foreground max-sm:px-4">
                    <b className="text-[0.9rem] font-semibold text-foreground">{g.name}</b>
                    <span>
                      En geç {formatShipDay(schedule.shipBy)} kargoda · Teslim{' '}
                      <b className="font-semibold text-foreground/85">{formatDayRange(schedule.deliveryFrom, schedule.deliveryTo)}</b>
                    </span>
                  </div>
                  <ul className="px-5 max-sm:px-4">
                    {g.lines.map((l) => (
                      <ItemRow key={l.number} line={l} />
                    ))}
                  </ul>
                  <p className="flex justify-between px-5 pb-4 text-[0.8125rem] text-muted-foreground max-sm:px-4">
                    <span>{g.lines.length} ürün · 1 paket</span>
                    {s.shippingBySeller[g.handle] ? (
                      <span>
                        Kargo <b className="font-semibold text-foreground/80 tabular-nums">{tl(s.shippingBySeller[g.handle]!)}</b>
                      </span>
                    ) : (
                      <span className="font-semibold text-success-strong">Ücretsiz kargo</span>
                    )}
                  </p>
                </div>
              ))}
            </section>
          </div>
        </div>

        <div className="relative max-lg:px-3 max-lg:pb-28 sm:max-lg:px-6">
          <div className="pay-photo max-lg:hidden" aria-hidden>
            <img src={photo1400} srcSet={`${photo800} 800w, ${photo1400} 1400w`} sizes="40vw" alt="" decoding="async" />
          </div>
          <aside
            aria-label="Sipariş özeti"
            className="pay-rise relative z-10 lg:sticky lg:top-6 lg:mt-24 lg:mb-16 lg:-ml-18 lg:w-[23rem] lg:max-w-[calc(100%-1.5rem)]"
            style={{ '--d': '0.15s' } as React.CSSProperties}
          >
            <div className="rounded-xl border bg-card shadow-[0_30px_60px_-30px_rgb(16_40_38/0.45)] max-lg:shadow-none">
              <div className="border-b px-5 py-4 max-lg:hidden">
                <StepsBar step={1} done={busy === 'ok'} grow />
              </div>
              <div className="flex items-center justify-between border-b px-5 py-4">
                <h2 className="text-[1.03rem] font-semibold tracking-[-0.01em]">Sipariş özeti</h2>
                <span className="text-[0.84rem] text-muted-foreground">{s.itemCount} ürün</span>
              </div>
              <div className="px-5 py-4">
                <dl className="text-[0.9375rem] text-foreground/80">
                  <div className="flex justify-between py-1">
                    <dt>Ürünler</dt>
                    <dd className="tabular-nums">{tl(s.itemsTotal)}</dd>
                  </div>
                  <div className="flex justify-between py-1">
                    <dt>Kargo</dt>
                    <dd className={cn('tabular-nums', !s.shippingTotal && 'text-success-strong')}>
                      {s.shippingTotal ? tl(s.shippingTotal) : 'Ücretsiz'}
                    </dd>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between border-t pt-3.5 text-foreground">
                    <dt className="font-semibold">Toplam</dt>
                    <dd>
                      <CountTo value={s.total} className="text-[1.7rem] leading-tight font-bold tracking-[-0.035em] tabular-nums" />
                    </dd>
                  </div>
                </dl>
                {plan.count > 1 && (
                  <p key={plan.count} className="pay-rise text-right text-[0.8125rem] text-muted-foreground tabular-nums">
                    {plan.count} × {tl(plan.monthly)}
                    {plan.total !== s.total && ` · toplam ${tl(plan.total)}`}
                  </p>
                )}
                {payButton('mt-4 hidden h-13 w-full text-base lg:flex')}
                <OrderDocLinks
                  facts={{
                    sellers: groups.map((g) => ({ name: g.name })),
                    items: cart.lines.map((l) => ({ title: l.title, quantity: l.quantity, amount: l.price * l.quantity })),
                    shipping: s.shippingTotal,
                    total: plan.total,
                    installments: plan.count,
                    address,
                    format: tl,
                  }}
                />
              </div>
            </div>
          </aside>
        </div>
      </div>

      <div className="sticky bottom-0 z-20 flex items-center gap-3.5 border-t bg-background/95 px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden">
        <span className="shrink-0 leading-tight">
          <span className="block text-[0.75rem] text-muted-foreground">Toplam</span>
          <b className="text-lg tracking-[-0.03em] tabular-nums">{tl(plan.total)}</b>
        </span>
        {payButton('h-12 flex-1 text-[0.9375rem]')}
      </div>
    </div>
  )
}

/* ── Taksit: seçenekler alt alta, her satırda aylık tutar; seçili satırın vurgusu kayar ── */
function Installments({
  options,
  value,
  onChange,
  limitedBy,
}: {
  options: CartResponse['summary']['installments']['options']
  value: number
  onChange: (n: number) => void
  limitedBy: CartResponse['summary']['installments']['limitedBy']
}) {
  const box = useRef<HTMLDivElement>(null)
  const ind = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const row = box.current?.querySelector<HTMLElement>(`[data-count="${value}"]`)
      if (!row || !ind.current) return
      ind.current.style.top = `${row.offsetTop}px`
      ind.current.style.height = `${row.offsetHeight}px`
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [value, options.length])
  const why =
    limitedBy === 'USED'
      ? `İkinci el ürün olduğu için en çok ${options.at(-1)?.count ?? 1} taksit.`
      : limitedBy === 'CATEGORY'
        ? options.length > 1
          ? `Sepetteki ürünlerde en çok ${options.at(-1)?.count} taksit yapılabilir.`
          : 'Sepetteki bir ürün için yasal düzenleme gereği taksit yapılamaz.'
        : null
  return (
    <fieldset className="min-w-0">
      <legend className="text-[0.9375rem] font-semibold">Taksit</legend>
      {why && <p className="mt-0.5 mb-3 text-[0.8125rem] text-muted-foreground">{why}</p>}
      <div ref={box} className={cn('relative overflow-hidden rounded-lg border', !why && 'mt-3')}>
        <span ref={ind} className="pay-inst-ind" aria-hidden />
        {options.map((o) => (
          <label
            key={o.count}
            data-count={o.count}
            className="relative flex cursor-pointer items-center gap-3 border-t px-3.5 py-3 text-[0.9rem] first:border-t-0"
          >
            <input
              type="radio"
              name="pay-installments"
              checked={o.count === value}
              onChange={() => onChange(o.count)}
              className="size-4 accent-primary"
            />
            <span className="min-w-0 flex-1">
              {o.count === 1 ? 'Tek çekim' : `${o.count} taksit`}
              {o.count > 1 && (
                <span className={cn('block text-[0.78rem]', o.interestFree ? 'text-success-strong' : 'text-muted-foreground')}>
                  {o.interestFree ? 'Peşin fiyatına' : `Toplam ${tl(o.total)}`}
                </span>
              )}
            </span>
            <span className="shrink-0 text-right font-semibold whitespace-nowrap tabular-nums">
              {o.count === 1 ? tl(o.total) : tl(o.monthly)}
              {o.count > 1 && <span className="block text-[0.75rem] font-normal text-muted-foreground">{o.count} ay</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function ItemRow({ line }: { line: CartLine }) {
  return (
    <li className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-4 border-t py-3 first:border-t-0 max-sm:grid-cols-[3.5rem_minmax(0,1fr)]">
      <span className="aspect-square overflow-hidden rounded-lg border bg-muted">
        {line.coverThumbUrl ? (
          <img src={line.coverThumbUrl} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">
            <ImageIcon className="size-4" aria-hidden />
          </span>
        )}
      </span>
      <span className="min-w-0">
        <span className="block font-medium leading-snug [overflow-wrap:anywhere]">{line.title}</span>
        <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">
          {[line.condition && ITEM_CONDITION_LABELS[line.condition], `${line.quantity} adet`].filter(Boolean).join(' · ')}
        </span>
      </span>
      <b className="text-right font-semibold whitespace-nowrap tabular-nums max-sm:col-start-2 max-sm:text-left">
        {tl(line.price * line.quantity)}
      </b>
    </li>
  )
}

/** Tutar değişince eski değerden yenisine sayarak geçer (fiyat değiştiğinde göz farkı yakalasın) */
function CountTo({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(value)
  const prev = useRef(value)
  useEffect(() => {
    const from = prev.current
    prev.current = value
    if (from === value) return
    const t0 = performance.now()
    let raf = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 1200)
      setShown(Math.round((from + (value - from) * (1 - (1 - k) ** 3)) * 100) / 100)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return (
    <span className={className} aria-live="polite">
      {tl(shown)}
    </span>
  )
}

function groupBySeller(lines: CartLine[]) {
  const by = new Map<string, { handle: string; name: string; lines: CartLine[] }>()
  for (const l of lines) {
    const g = by.get(l.seller.handle) ?? { handle: l.seller.handle, name: l.seller.displayName, lines: [] }
    g.lines.push(l)
    by.set(l.seller.handle, g)
  }
  return [...by.values()]
}
