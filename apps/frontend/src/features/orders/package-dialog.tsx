import { useId, useState, type ReactNode } from 'react'
import { useForm, useWatch, type FieldValues, type Path, type Resolver, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { CircleAlertIcon, ImageIcon } from 'lucide-react'
import {
  BUYER_CANCEL_REASONS,
  CARRIERS,
  MISSING_REASONS,
  RETURN_PROBLEMS,
  RETURN_REASONS,
  SELLER_CANCEL_REASONS,
  approveReturnSchema,
  buyerCancelSchema,
  carrierName,
  contestMissingSchema,
  dayAfter,
  isShipLate,
  istanbulDay,
  noMovementDay,
  openDisputeSchema,
  rejectReturnSchema,
  reportMissingSchema,
  restocksOnCancel,
  returnPolicyOf,
  returnProblemSchema,
  returnRefund,
  returnRequestSchema,
  sellerCancelSchema,
  shipPackageSchema,
  shipReturnSchema,
  type BuyerCancelReason,
  type Carrier,
  type MissingReason,
  type PackageCoreView,
  type ReturnProblem,
  type ReturnReason,
  type ReturnView,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { FormField } from '@/components/form-field'
import { LINK_BTN } from '@/components/list-page-styles'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { QuantityStepper } from '@/features/cart/quantity-stepper'
import { AddressForm } from '@/features/checkout/address-box'
import { addressLine } from '@/features/checkout/address-format'
import { useAddresses } from '@/features/checkout/queries'
import { usePackageAction, type PackageRequest } from './queries'
import type { DialogTarget, PackageDialogKind } from './use-package-dialog'
import { tl } from './format'

/*
 * Paket işlemlerinin onay pencereleri (karar #86). "Vazgeç" istek göndermez; istek sürerken pencere kapanmaz, düğmeler
 * kilitlenir. Gövdeler paylaşılan zod şemasıyla tarayıcıda da denetlenir. Paket o arada değiştiyse (409) hata pencerede yazar,
 * ekranlar tazelenir.
 */

const FIELD_BOX =
  'h-11 w-full rounded-md border border-input bg-card px-3 text-[0.94rem] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive'

const TOASTS: Record<PackageDialogKind, string> = {
  deliver: 'Teslim alındı olarak işaretlendi',
  'buyer-cancel': 'Sipariş iptal edildi',
  return: 'İade isteğiniz satıcıya iletildi',
  ship: 'Kargo bilgisi kaydedildi',
  'seller-cancel': 'Sipariş iptal edildi',
  'approve-return': 'İade onaylandı',
  'reject-return': 'İade reddedildi, gerekçe alıcıya gösterilir',
  dispute: "İtirazınız Sepotto'ya iletildi",
  missing: 'Bildiriminiz satıcıya iletildi',
  'withdraw-return': 'İadeden vazgeçtiniz',
  'ship-return': 'Kargo bilgisi satıcıya iletildi',
  resend: 'Yeni kargo bilgisi alıcıya iletildi',
  refund: 'Tutar iade edildi',
  contest: 'Sepotto inceleyecek',
  'receive-return': 'İade tamamlandı',
  'return-problem': 'Sepotto inceleyecek',
}

export function PackageDialog({ target, open, onClose }: { target: DialogTarget | null; open: boolean; onClose: () => void }) {
  const mutation = usePackageAction()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !mutation.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-[30rem]">
        {target && <Body key={target.key} target={target} mutation={mutation} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

type Mutation = ReturnType<typeof usePackageAction>

function Body({ target, mutation, onClose }: { target: DialogTarget; mutation: Mutation; onClose: () => void }) {
  const p = target.pkg
  const first = p.items[0]
  const more = p.items.length > 1 ? ` ve ${p.items.length - 1} ürün daha` : ''
  const what = first ? `${first.title}${more}` : ''
  const props = { pkg: p, what, mutation, onClose, kind: target.kind }
  const r = target.ret
  switch (target.kind) {
    case 'deliver':
      return (
        <ConfirmBody {...props} title="Ürünü teslim aldınız mı?" confirm="Teslim aldım" request={{ kind: 'deliver', id: p.id }}>
          <p>{what}</p>
          <p>İade süresi bugünden başlar: {returnPolicyOf(p.items.map((i) => i.condition)).days} gün.</p>
        </ConfirmBody>
      )
    case 'refund':
      return (
        <ConfirmBody {...props} title="Tutarı iade et" confirm="İade et" request={{ kind: 'refund', id: p.id }}>
          <p>{what}</p>
          <p>
            <Amount value={p.paidTotal} /> alıcıya iade edilir, sipariş kapanır.
          </p>
        </ConfirmBody>
      )
    case 'withdraw-return':
      return (
        <ConfirmBody {...props} title="İadeden vazgeç" confirm="İadeden vazgeç" request={{ kind: 'withdraw-return', id: p.id }}>
          <p>Ürün sizde kalır. İade süresi dolmadıysa yeniden isteyebilirsiniz.</p>
        </ConfirmBody>
      )
    case 'approve-return':
      return r ? <ApproveReturn {...props} ret={r} /> : null
    case 'receive-return':
      return r ? <ReceiveReturn {...props} ret={r} /> : null
    case 'ship-return':
      return r ? <ShipReturn {...props} ret={r} /> : null
    case 'return-problem':
      return <ReturnProblemForm {...props} />
    case 'missing':
      return <Missing {...props} />
    case 'contest':
      return <Contest {...props} />
    case 'resend':
      return <Ship {...props} resend />
    case 'buyer-cancel':
      return <BuyerCancel {...props} />
    case 'return':
      return <ReturnRequest {...props} />
    case 'ship':
      return <Ship {...props} />
    case 'seller-cancel':
      return <SellerCancel {...props} />
    case 'reject-return':
      return <RejectReturn {...props} />
    case 'dispute':
      return r ? <Dispute {...props} ret={r} /> : null
  }
}

interface BodyProps {
  kind: PackageDialogKind
  pkg: PackageCoreView
  what: string
  mutation: Mutation
  onClose: () => void
}

const Amount = ({ value }: { value: number }) => <b className="font-semibold text-foreground tabular-nums">{tl(value)}</b>

/** Pencerenin iskeleti: başlık, içerik, hata, Vazgeç + onay */
function Shell({
  title,
  confirm,
  destructive,
  formId,
  error,
  busy,
  onClose,
  onConfirm,
  summary,
  children,
}: {
  title: string
  confirm: string
  destructive?: boolean
  formId?: string
  error: string | null
  busy: boolean
  onClose: () => void
  onConfirm?: () => void
  /** Düğmelerin üstünde, onlarla birlikte sabit duran satır */
  summary?: ReactNode
  children: ReactNode
}) {
  return (
    <>
      <DialogHeader className="pr-0">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">İşlemin sonucu aşağıda yazıyor.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-3 text-[0.906rem] leading-normal text-foreground/85">{children}</div>
      {error && (
        <p
          role="alert"
          className="flex gap-2.5 rounded-md bg-destructive-soft px-3 py-2.5 text-sm text-destructive-strong ring-1 ring-destructive/20"
        >
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          {error}
        </p>
      )}
      {/* Uzun pencerede (telefon) düğmeler altta sabit durur */}
      <div className={cn('sticky -bottom-6 z-10 -mx-6 -mb-6 grid gap-3.5 bg-card px-6 pt-3 pb-6', summary && 'border-t pt-3.5')}>
        {summary}
        <DialogFooter className="gap-2.5 max-sm:flex-row max-sm:[&>*]:flex-1">
          <Button type="button" variant="outline" className="h-11 rounded-full px-5" disabled={busy} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type={formId ? 'submit' : 'button'}
            form={formId}
            onClick={formId ? undefined : onConfirm}
            disabled={busy}
            className={cn(
              'h-11 rounded-full px-5 font-semibold',
              destructive
                ? 'bg-destructive text-white hover:bg-[color-mix(in_oklch,var(--destructive),black_12%)]'
                : 'bg-foreground text-background hover:bg-primary',
            )}
          >
            {confirm}
          </Button>
        </DialogFooter>
      </div>
    </>
  )
}

function useSend({ kind, mutation, onClose }: Pick<BodyProps, 'kind' | 'mutation' | 'onClose'>) {
  const [error, setError] = useState<string | null>(null)
  const send = (request: PackageRequest, onFieldError?: (e: unknown) => string | null) => {
    setError(null)
    mutation.mutate(request, {
      onSuccess: () => {
        onClose()
        toast.success(TOASTS[kind])
      },
      onError: (e) => setError(onFieldError ? onFieldError(e) : e.message),
    })
  }
  return { error, send, busy: mutation.isPending }
}

function ConfirmBody({
  title,
  confirm,
  request,
  children,
  ...rest
}: BodyProps & { title: string; confirm: string; request: PackageRequest; children: ReactNode }) {
  const { error, send, busy } = useSend(rest)
  return (
    <Shell title={title} confirm={confirm} error={error} busy={busy} onClose={rest.onClose} onConfirm={() => send(request)}>
      {children}
    </Shell>
  )
}

/** Gerekçe seçimi (tek seçim). `legend` verilirse başlık görünür. */
function ReasonRadios<T extends FieldValues>({
  name,
  legend,
  options,
  register,
  error,
}: {
  name: Path<T>
  legend?: string
  options: [string, string][]
  register: ReturnType<typeof useForm<T>>['register']
  error?: string
}) {
  const id = useId()
  return (
    <fieldset aria-describedby={error ? `${id}-e` : undefined} aria-invalid={!!error || undefined}>
      <legend className={legend ? 'mb-1 text-sm font-medium text-foreground' : 'sr-only'}>{legend ?? 'Gerekçe'}</legend>
      <div className="grid gap-0.5">
        {options.map(([value, label]) => (
          <label key={value} className="flex cursor-pointer items-center gap-2.5 py-1.5 text-foreground">
            <input type="radio" value={value} {...register(name)} className="size-4.25 accent-primary" />
            {label}
          </label>
        ))}
      </div>
      {error && (
        <p id={`${id}-e`} className="mt-1 text-sm text-destructive-strong">
          {error}
        </p>
      )}
    </fieldset>
  )
}

function BuyerCancel(props: BodyProps) {
  const [late] = useState(() => isShipLate(props.pkg.status, props.pkg.shipBy, new Date()))
  const reasons = (Object.entries(BUYER_CANCEL_REASONS) as [BuyerCancelReason, string][]).filter(([k]) => late || k !== 'SELLER_LATE')
  const form = useForm({
    resolver: zodResolver(buyerCancelSchema) as Resolver<{ reason: BuyerCancelReason }>,
    defaultValues: { reason: reasons[0]![0] },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  return (
    <Shell title="Siparişi iptal et" confirm="İptal et" destructive formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <p>
        {props.what} · <b className="font-semibold tabular-nums">{tl(props.pkg.paidTotal)}</b> kartınıza iade edilir.
      </p>
      <form id={formId} noValidate onSubmit={form.handleSubmit((v) => send({ kind: 'buyer-cancel', id: props.pkg.id, body: v }))}>
        <ReasonRadios name="reason" options={reasons} register={form.register} error={form.formState.errors.reason?.message} />
      </form>
    </Shell>
  )
}

type ReturnForm = { items: { itemId: string; quantity: number }[]; reason: ReturnReason; note: string | null }

/** Karar #124 · iade isteği: ürünler ve adetleri seçilir, iade tutarı seçime göre değişir. Tek ürün varsa seçili gelir. */
function ReturnRequest(props: BodyProps) {
  const p = props.pkg
  const items = p.items.filter((i) => i.returnableQuantity > 0)
  const form = useForm<ReturnForm>({
    resolver: zodResolver(returnRequestSchema) as unknown as Resolver<ReturnForm>,
    defaultValues: {
      items: items.length === 1 ? [{ itemId: items[0]!.id, quantity: items[0]!.returnableQuantity }] : [],
      reason: items.some((i) => i.condition === 'NEW') ? 'CHANGED_MIND' : 'NOT_AS_DESCRIBED',
      note: '',
    },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const e = form.formState.errors
  const picked = useWatch({ control: form.control, name: 'items' })
  const quantities = new Map(picked.map((i) => [i.itemId, i.quantity]))
  // Cayma yalnız seçilen bütün ürünler sıfırsa (sunucu da denetler)
  const mindOf = (list: ReturnForm['items']) => {
    const chosen = items.filter((i) => (list.length ? list.some((x) => x.itemId === i.id) : true))
    return list.length ? chosen.every((i) => i.condition === 'NEW') : chosen.some((i) => i.condition === 'NEW')
  }
  const reasons = (Object.entries(RETURN_REASONS) as [ReturnReason, string][]).filter(([k]) => k !== 'CHANGED_MIND' || mindOf(picked))
  const pick = (next: ReturnForm['items']) => {
    form.setValue('items', next, { shouldValidate: form.formState.isSubmitted })
    if (form.getValues('reason') === 'CHANGED_MIND' && !mindOf(next)) form.setValue('reason', 'NOT_AS_DESCRIBED')
  }
  const all = p.items.every((i) => i.returnedQuantity + (quantities.get(i.id) ?? 0) >= i.quantity)
  const itemsError = e.items?.message ?? e.items?.root?.message
  return (
    <Shell
      title="İade iste"
      confirm="İade iste"
      formId={formId}
      error={error}
      busy={busy}
      onClose={props.onClose}
      summary={
        <p className="flex items-baseline justify-between gap-4 text-[0.95rem] font-semibold text-foreground" aria-live="polite">
          <span>
            İade tutarı
            {all && p.shippingFee > 0 && <span className="ml-2 text-[0.8125rem] font-normal text-muted-foreground">kargo ücreti dahil</span>}
          </span>
          <span className="tabular-nums">{picked.length > 0 ? tl(returnRefund(p, quantities)) : '0 TL'}</span>
        </p>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'return', id: p.id, body: v }, (err) => applyApiErrors(err, form.setError, ['items', 'reason', 'note'])),
        )}
      >
        <fieldset aria-describedby={itemsError ? `${formId}-items` : undefined}>
          <legend className="sr-only">İade edilecek ürünler</legend>
          <ul className="divide-y overflow-hidden rounded-md border">
            {items.map((i) => {
              const q = quantities.get(i.id)
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-x-3 px-3 transition-colors has-checked:bg-muted/60">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={q !== undefined}
                      disabled={busy}
                      onChange={(ev) =>
                        pick(ev.target.checked ? [...picked, { itemId: i.id, quantity: i.returnableQuantity }] : picked.filter((x) => x.itemId !== i.id))
                      }
                      className="size-4.5 shrink-0 accent-primary"
                    />
                    <span className="grid size-13 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted">
                      {i.coverThumbUrl ? (
                        <img src={i.coverThumbUrl} alt="" className="size-full object-cover" />
                      ) : (
                        <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 leading-snug font-medium break-words text-foreground">{i.title}</span>
                      <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground tabular-nums">
                        {i.returnableQuantity} adet{i.returnableQuantity > 1 && <> · tanesi {tl(i.unitPrice)}</>}
                      </span>
                    </span>
                    <b className="font-semibold whitespace-nowrap text-foreground tabular-nums">{tl(i.unitPrice * (q ?? i.returnableQuantity))}</b>
                  </label>
                  {q !== undefined && i.returnableQuantity > 1 && (
                    <div className="mb-2.5 ml-7.5 flex w-full items-center gap-3 text-[0.875rem]">
                      İade adedi
                      <QuantityStepper
                        size="sm"
                        value={q}
                        max={i.returnableQuantity}
                        limitText={`En fazla ${i.returnableQuantity} adet`}
                        label={i.title}
                        disabled={busy}
                        onChange={(n) => pick(picked.map((x) => (x.itemId === i.id ? { ...x, quantity: n } : x)))}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {itemsError && (
            <p id={`${formId}-items`} role="alert" className="mt-1.5 text-sm text-destructive-strong">
              {itemsError}
            </p>
          )}
        </fieldset>
        <ReasonRadios name="reason" legend="İade nedeni" options={reasons} register={form.register} error={e.reason?.message} />
        <FormField id={`${formId}-note`} label="Açıklama (satıcı görür)" error={e.note}>
          {(f) => <Textarea {...f} maxLength={500} rows={2} {...form.register('note')} />}
        </FormField>
      </form>
    </Shell>
  )
}

const CARRIER_OPTIONS = Object.entries(CARRIERS) as [Carrier, (typeof CARRIERS)[Carrier]][]

function Ship({ resend, ...props }: BodyProps & { resend?: boolean }) {
  const editing = props.pkg.status === 'SHIPPED'
  // Seçilmemiş firma boş yazı: şema "Kargo firmasını seçin" der
  const form = useForm<{ carrier: string; trackingNo: string }>({
    resolver: zodResolver(shipPackageSchema) as unknown as Resolver<{ carrier: string; trackingNo: string }>,
    defaultValues: { carrier: props.pkg.carrier ?? '', trackingNo: resend ? '' : (props.pkg.trackingNo ?? '') },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const e = form.formState.errors
  return (
    <Shell
      title={resend ? 'Yeniden gönder' : editing ? 'Takip numarasını düzelt' : 'Kargoya verdim'}
      confirm="Kaydet"
      formId={formId}
      error={error}
      busy={busy}
      onClose={props.onClose}
    >
      <form
        id={formId}
        noValidate
        className="grid gap-3"
        onSubmit={form.handleSubmit((v) =>
          send({ kind: resend ? 'resend' : 'ship', id: props.pkg.id, body: { carrier: v.carrier as Carrier, trackingNo: v.trackingNo } }, (err) =>
            applyApiErrors(err, form.setError, ['carrier', 'trackingNo']),
          ),
        )}
      >
        <FormField id={`${formId}-carrier`} label="Kargo firması" error={e.carrier} required>
          {(f) => (
            <select {...f} {...form.register('carrier')} className={FIELD_BOX}>
              <CarrierOptions />
            </select>
          )}
        </FormField>
        <TrackingField form={form} id={`${formId}-no`} label={resend ? 'Yeni takip numarası' : 'Takip numarası'} />
      </form>
    </Shell>
  )
}

function SellerCancel(props: BodyProps) {
  const reasons = Object.entries(SELLER_CANCEL_REASONS) as [keyof typeof SELLER_CANCEL_REASONS, string][]
  const form = useForm({
    resolver: zodResolver(sellerCancelSchema) as Resolver<{ reason: keyof typeof SELLER_CANCEL_REASONS; note: string | null }>,
    defaultValues: { reason: reasons[0]![0], note: '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const reason = useWatch({ control: form.control, name: 'reason' })
  const qty = props.pkg.items.reduce((a, i) => a + i.quantity, 0)
  return (
    <Shell title="Siparişi iptal et" confirm="İptal et" destructive formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <p>Tutar alıcıya iade edilir, {restocksOnCancel(reason) ? `${qty} adet stok ilanınıza geri eklenir.` : 'stok geri eklenmez.'}</p>
      <form
        id={formId}
        noValidate
        className="grid gap-3"
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'seller-cancel', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['reason', 'note'])),
        )}
      >
        <ReasonRadios name="reason" options={reasons} register={form.register} error={form.formState.errors.reason?.message} />
        <FormField id={`${formId}-note`} label="Alıcıya not (isteğe bağlı)" error={form.formState.errors.note}>
          {(f) => <Textarea {...f} maxLength={300} rows={3} {...form.register('note')} />}
        </FormField>
      </form>
    </Shell>
  )
}

function RejectReturn(props: BodyProps) {
  const form = useForm({
    resolver: zodResolver(rejectReturnSchema) as Resolver<{ reason: string }>,
    defaultValues: { reason: '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  return (
    <Shell title="İadeyi reddet" confirm="Reddet" destructive formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <form
        id={formId}
        noValidate
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'reject-return', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['reason'])),
        )}
      >
        <FormField id={`${formId}-reason`} label="Gerekçe (alıcı görür)" error={form.formState.errors.reason} required>
          {(f) => <Textarea {...f} maxLength={500} rows={3} {...form.register('reason')} />}
        </FormField>
      </form>
    </Shell>
  )
}

function CarrierOptions() {
  return (
    <>
      <option value="">Seçin</option>
      {CARRIER_OPTIONS.map(([code, c]) => (
        <option key={code} value={code}>
          {c.name}
        </option>
      ))}
    </>
  )
}

function TrackingField<T extends { trackingNo: string }>({ form, id, label }: { form: UseFormReturn<T>; id: string; label: string }) {
  const name = 'trackingNo' as Path<T>
  const error = form.formState.errors.trackingNo as { message?: string } | undefined
  return (
    <FormField id={id} label={label} error={error} required>
      {(f) => <input {...f} {...form.register(name)} autoComplete="off" maxLength={40} className={cn(FIELD_BOX, 'tabular-nums')} />}
    </FormField>
  )
}

interface ReturnBodyProps extends BodyProps {
  ret: ReturnView
}

/** Karar #92 · reddedilen iadeye Sepotto'ya itiraz: bir kez; açıklamayı satıcı da görür */
function Dispute({ ret, ...props }: ReturnBodyProps) {
  const form = useForm<{ returnId: string; note: string }>({ resolver: zodResolver(openDisputeSchema), defaultValues: { returnId: ret.id, note: '' } })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  return (
    <Shell title="Sepotto'ya itiraz et" confirm="İtiraz et" formId={formId} error={error} busy={busy} onClose={props.onClose}>
      {ret.rejectReason && <p>Satıcının açıklaması: “{ret.rejectReason}”</p>}
      <form
        id={formId}
        noValidate
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'dispute', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['note'])),
        )}
      >
        <FormField id={`${formId}-note`} label="Açıklamanız (satıcı da görür)" error={form.formState.errors.note} required>
          {(f) => <Textarea {...f} maxLength={1000} rows={4} {...form.register('note')} />}
        </FormField>
      </form>
      <p>Bir kez itiraz edebilirsiniz; Sepotto'nun kararı kesindir.</p>
    </Shell>
  )
}

/** Karar #124 · iade onayı: ürünün geleceği adres ve ücretini satıcının ödediği kargo. Kayıtlı adresi yoksa burada eklenir. */
function ApproveReturn({ ret, ...props }: ReturnBodyProps) {
  const addresses = useAddresses()
  const [adding, setAdding] = useState(false)
  const form = useForm<{ addressId: string; carrier: string }>({
    resolver: zodResolver(approveReturnSchema) as unknown as Resolver<{ addressId: string; carrier: string }>,
    defaultValues: { addressId: '', carrier: props.pkg.carrier ?? '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const e = form.formState.errors
  const list = addresses.data
  const chosen = useWatch({ control: form.control, name: 'addressId' })
  const addressId = list?.some((a) => a.id === chosen) ? chosen : ((list?.find((a) => a.isDefault) ?? list?.[0])?.id ?? '')

  if (list && (adding || list.length === 0)) {
    return (
      <>
        <DialogHeader className="pr-0">
          <DialogTitle>İade adresi ekle</DialogTitle>
          <DialogDescription>Alıcı ürünü bu adrese gönderir.</DialogDescription>
        </DialogHeader>
        <AddressForm
          canCancel
          onCancel={() => (list.length === 0 ? props.onClose() : setAdding(false))}
          onSaved={(a) => {
            form.setValue('addressId', a.id)
            setAdding(false)
          }}
        />
      </>
    )
  }
  return (
    <Shell
      title="İadeyi onayla"
      confirm="Onayla"
      formId={formId}
      error={error ?? (addresses.isError ? 'Adresleriniz yüklenemedi. Pencereyi kapatıp tekrar deneyin.' : null)}
      busy={busy || !list}
      onClose={props.onClose}
    >
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(ev) => {
          form.setValue('addressId', addressId)
          void form.handleSubmit((v) =>
            send({ kind: 'approve-return', id: props.pkg.id, body: { addressId: v.addressId, carrier: v.carrier as Carrier } }, (err) =>
              applyApiErrors(err, form.setError, ['addressId', 'carrier']),
            ),
          )(ev)
        }}
      >
        <FormField id={`${formId}-address`} label="İade adresi" error={e.addressId} required>
          {(f) => (
            <select {...f} disabled={!list} value={addressId} onChange={(ev) => form.setValue('addressId', ev.target.value)} className={FIELD_BOX}>
              {!list && <option value="">Yükleniyor…</option>}
              {list?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} · {addressLine(a)}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <button type="button" className={cn(LINK_BTN, '-mt-2 justify-self-start')} disabled={!list} onClick={() => setAdding(true)}>
          Başka adres ekle
        </button>
        <FormField id={`${formId}-carrier`} label="İade kargo firması" error={e.carrier} required>
          {(f) => (
            <select {...f} {...form.register('carrier')} className={FIELD_BOX}>
              <CarrierOptions />
            </select>
          )}
        </FormField>
      </form>
      <p>
        Kargo ücretini siz ödersiniz. Ürün size ulaşınca <Amount value={ret.amount} /> alıcıya iade edilir.
      </p>
    </Shell>
  )
}

/** Karar #124 · iade ürünü kargoya verdim; kargodaysa takip numarasını düzeltir */
function ShipReturn({ ret, ...props }: ReturnBodyProps) {
  const form = useForm<{ trackingNo: string }>({
    resolver: zodResolver(shipReturnSchema) as Resolver<{ trackingNo: string }>,
    defaultValues: { trackingNo: ret.trackingNo ?? '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  return (
    <Shell
      title={ret.status === 'SHIPPED' ? 'Takip numarasını düzelt' : 'Kargoya verdim'}
      confirm="Kaydet"
      formId={formId}
      error={error}
      busy={busy}
      onClose={props.onClose}
    >
      <p>{carrierName(ret.carrier)} ile gönderdiğiniz paketin takip numarasını yazın.</p>
      <form
        id={formId}
        noValidate
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'ship-return', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['trackingNo'])),
        )}
      >
        <TrackingField form={form} id={`${formId}-no`} label="Takip numarası" />
      </form>
    </Shell>
  )
}

/** Karar #124 · iade ürünü teslim aldım: tutar ödenir. Kusur bildirilmediyse ürün yeniden satışa seçili gelir. */
function ReceiveReturn({ ret, ...props }: ReturnBodyProps) {
  const [restock, setRestock] = useState(ret.reason === 'CHANGED_MIND' || ret.reason === 'WRONG_ITEM')
  const { error, send, busy } = useSend(props)
  const n = ret.items.reduce((sum, i) => sum + i.quantity, 0)
  return (
    <Shell
      title="İade ürünü teslim aldınız mı?"
      confirm="Teslim aldım"
      error={error}
      busy={busy}
      onClose={props.onClose}
      onConfirm={() => send({ kind: 'receive-return', id: props.pkg.id, body: { restock } })}
    >
      <p>
        <Amount value={ret.amount} /> alıcıya iade edilir.
      </p>
      <label className="flex cursor-pointer items-center gap-2.5 py-1 text-foreground">
        <input
          type="checkbox"
          checked={restock}
          disabled={busy}
          onChange={(e) => setRestock(e.target.checked)}
          className="size-4.5 shrink-0 accent-primary"
        />
        {n > 1 ? 'Ürünleri' : 'Ürünü'} yeniden satışa çıkar (stok +{n})
      </label>
    </Shell>
  )
}

function ReturnProblemForm(props: BodyProps) {
  const form = useForm<{ reason: ReturnProblem; note: string }>({
    resolver: zodResolver(returnProblemSchema),
    defaultValues: { reason: 'USED_OR_DAMAGED', note: '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const e = form.formState.errors
  return (
    <Shell title="Üründe sorun var" confirm="Sepotto'ya gönder" formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'return-problem', id: props.pkg.id, body: v }, (err) => applyApiErrors(err, form.setError, ['reason', 'note'])),
        )}
      >
        <ReasonRadios
          name="reason"
          legend="Sorun"
          options={Object.entries(RETURN_PROBLEMS)}
          register={form.register}
          error={e.reason?.message}
        />
        <FormField id={`${formId}-note`} label="Açıklama (alıcı da görür)" error={e.note} required>
          {(f) => <Textarea {...f} maxLength={1000} rows={3} {...form.register('note')} />}
        </FormField>
      </form>
    </Shell>
  )
}

/** Karar #125 · paket ulaşmadı. "Hareket yok" kargoya verildikten birkaç iş günü sonra seçilebilir. */
function Missing(props: BodyProps) {
  const shipped = props.pkg.shippedAt
  const [reasons] = useState(() =>
    (Object.entries(MISSING_REASONS) as [MissingReason, string][]).filter(
      ([k]) => k !== 'NO_MOVEMENT' || (shipped && !dayAfter(noMovementDay(new Date(shipped)), istanbulDay(new Date()))),
    ),
  )
  const form = useForm<{ reason: MissingReason; note: string | null }>({
    resolver: zodResolver(reportMissingSchema) as Resolver<{ reason: MissingReason; note: string | null }>,
    defaultValues: { reason: reasons[0]![0], note: '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const e = form.formState.errors
  return (
    <Shell title="Paket ulaşmadı" confirm="Bildir" formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <form
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'missing', id: props.pkg.id, body: v }, (err) => applyApiErrors(err, form.setError, ['reason', 'note'])),
        )}
      >
        <ReasonRadios name="reason" legend="Ne oldu?" options={reasons} register={form.register} error={e.reason?.message} />
        <FormField id={`${formId}-note`} label="Açıklama (satıcı görür)" error={e.note}>
          {(f) => <Textarea {...f} maxLength={500} rows={3} {...form.register('note')} />}
        </FormField>
      </form>
    </Shell>
  )
}

function Contest(props: BodyProps) {
  const form = useForm<{ note: string }>({ resolver: zodResolver(contestMissingSchema), defaultValues: { note: '' } })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  return (
    <Shell title="Paket teslim edildi" confirm="Sepotto'ya gönder" formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <form
        id={formId}
        noValidate
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'contest', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['note'])),
        )}
      >
        <FormField id={`${formId}-note`} label="Teslim bilgisi (tarih, teslim alan kişi)" error={form.formState.errors.note} required>
          {(f) => <Textarea {...f} maxLength={1000} rows={3} {...form.register('note')} />}
        </FormField>
      </form>
    </Shell>
  )
}
