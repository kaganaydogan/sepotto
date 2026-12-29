import { useId, useState, type ReactNode } from 'react'
import { useForm, useWatch, type FieldValues, type Path, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { CircleAlertIcon } from 'lucide-react'
import {
  BUYER_CANCEL_REASONS,
  CARRIERS,
  RETURN_REASONS,
  SELLER_CANCEL_REASONS,
  buyerCancelSchema,
  isShipLate,
  openDisputeSchema,
  rejectReturnSchema,
  restocksOnCancel,
  returnPolicyOf,
  returnRequestSchema,
  sellerCancelSchema,
  shipPackageSchema,
  type BuyerCancelReason,
  type Carrier,
  type PackageCoreView,
  type ReturnReason,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { FormField } from '@/components/form-field'
import { applyApiErrors } from '@/lib/form-errors'
import { cn } from '@/lib/utils'
import { usePackageAction, type PackageRequest } from './queries'
import { tl } from './format'

/*
 * Paket işlemlerinin onay pencereleri (karar #86). "Vazgeç" istek göndermez; istek sürerken pencere kapanmaz, düğmeler
 * kilitlenir. Gövdeler paylaşılan zod şemasıyla tarayıcıda da denetlenir. Paket o arada değiştiyse (409) hata pencerede yazar,
 * ekranlar tazelenir.
 */

export type PackageDialogKind =
  'deliver' | 'buyer-cancel' | 'return' | 'ship' | 'seller-cancel' | 'approve-return' | 'reject-return' | 'dispute'

export interface DialogTarget {
  kind: PackageDialogKind
  pkg: PackageCoreView
  /** Her açılışta yeni: form temiz başlar */
  key: number
}

const TOASTS: Record<PackageDialogKind, string> = {
  deliver: 'Teslim alındı olarak işaretlendi',
  'buyer-cancel': 'Sipariş iptal edildi',
  return: 'İade isteğiniz satıcıya iletildi',
  ship: 'Kargo bilgisi kaydedildi',
  'seller-cancel': 'Sipariş iptal edildi',
  'approve-return': 'İade onaylandı',
  'reject-return': 'İade reddedildi, gerekçe alıcıya gösterilir',
  dispute: "İtirazınız Sepotto'ya iletildi",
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
  switch (target.kind) {
    case 'deliver':
      return (
        <ConfirmBody {...props} title="Ürünü teslim aldınız mı?" confirm="Teslim aldım" request={{ kind: 'deliver', id: p.id }}>
          <p>{what}</p>
          <p>İade süresi bugünden başlar: {returnPolicyOf(p.items.map((i) => i.condition)).days} gün.</p>
        </ConfirmBody>
      )
    case 'approve-return':
      return (
        <ConfirmBody {...props} title="İadeyi onayla" confirm="Onayla" request={{ kind: 'approve-return', id: p.id }}>
          <p>
            <b className="font-semibold tabular-nums">{tl(p.paidTotal)}</b> alıcıya iade edilir, ilan stoğu değişmez.
          </p>
        </ConfirmBody>
      )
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
      return <Dispute {...props} />
  }
}

interface BodyProps {
  kind: PackageDialogKind
  pkg: PackageCoreView
  what: string
  mutation: Mutation
  onClose: () => void
}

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
      <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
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

/** Gerekçe seçimi (tek seçim) */
function ReasonRadios<T extends FieldValues>({
  name,
  options,
  register,
  error,
}: {
  name: Path<T>
  options: [string, string][]
  register: ReturnType<typeof useForm<T>>['register']
  error?: string
}) {
  const id = useId()
  return (
    <fieldset aria-describedby={error ? `${id}-e` : undefined} aria-invalid={!!error || undefined}>
      <legend className="sr-only">Gerekçe</legend>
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

function ReturnRequest(props: BodyProps) {
  const reasons = (Object.entries(RETURN_REASONS) as [ReturnReason, string][]).filter(
    ([k]) => props.pkg.allowChangeOfMind || k !== 'CHANGED_MIND',
  )
  const form = useForm({
    resolver: zodResolver(returnRequestSchema) as Resolver<{ reason: ReturnReason; note: string | null }>,
    defaultValues: { reason: reasons[0]![0], note: '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  return (
    <Shell title="İade iste" confirm="İade iste" formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <p>{props.what}</p>
      <form
        id={formId}
        noValidate
        className="grid gap-3"
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'return', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['reason', 'note'])),
        )}
      >
        <ReasonRadios name="reason" options={reasons} register={form.register} error={form.formState.errors.reason?.message} />
        <FormField id={`${formId}-note`} label="Açıklama (satıcı görür)" error={form.formState.errors.note}>
          {(f) => <Textarea {...f} maxLength={500} rows={3} {...form.register('note')} />}
        </FormField>
      </form>
    </Shell>
  )
}

const CARRIER_OPTIONS = Object.entries(CARRIERS) as [Carrier, (typeof CARRIERS)[Carrier]][]

function Ship(props: BodyProps) {
  const editing = props.pkg.status === 'SHIPPED'
  // Seçilmemiş firma boş yazı: şema "Kargo firmasını seçin" der
  const form = useForm<{ carrier: string; trackingNo: string }>({
    resolver: zodResolver(shipPackageSchema) as unknown as Resolver<{ carrier: string; trackingNo: string }>,
    defaultValues: { carrier: props.pkg.carrier ?? '', trackingNo: props.pkg.trackingNo ?? '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const e = form.formState.errors
  return (
    <Shell
      title={editing ? 'Takip numarasını düzelt' : 'Kargoya verdim'}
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
          send({ kind: 'ship', id: props.pkg.id, body: { carrier: v.carrier as Carrier, trackingNo: v.trackingNo } }, (err) =>
            applyApiErrors(err, form.setError, ['carrier', 'trackingNo']),
          ),
        )}
      >
        <FormField id={`${formId}-carrier`} label="Kargo firması" error={e.carrier} required>
          {(f) => (
            <select
              {...f}
              {...form.register('carrier')}
              className="h-11 w-full rounded-md border border-input bg-card px-3 text-[0.94rem] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive"
            >
              <option value="">Seçin</option>
              {CARRIER_OPTIONS.map(([code, c]) => (
                <option key={code} value={code}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField id={`${formId}-no`} label="Takip numarası" error={e.trackingNo} required>
          {(f) => (
            <input
              {...f}
              {...form.register('trackingNo')}
              autoComplete="off"
              maxLength={40}
              className="h-11 w-full rounded-md border border-input bg-card px-3 text-[0.94rem] tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive"
            />
          )}
        </FormField>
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

/** Karar #92 · reddedilen iadeye Sepotto'ya itiraz: bir kez; açıklama isteğe bağlı, satıcı da görür */
function Dispute(props: BodyProps) {
  const form = useForm({
    resolver: zodResolver(openDisputeSchema) as Resolver<{ note: string | null }>,
    defaultValues: { note: '' },
  })
  const { error, send, busy } = useSend(props)
  const formId = useId()
  const rejected = props.pkg.returnRequest?.rejectReason
  return (
    <Shell title="Sepotto'ya itiraz et" confirm="İtiraz et" formId={formId} error={error} busy={busy} onClose={props.onClose}>
      <p>{props.what}</p>
      {rejected && <p className="text-foreground/75">Satıcının gerekçesi: “{rejected}”</p>}
      <form
        id={formId}
        noValidate
        onSubmit={form.handleSubmit((v) =>
          send({ kind: 'dispute', id: props.pkg.id, body: v }, (e) => applyApiErrors(e, form.setError, ['note'])),
        )}
      >
        <FormField id={`${formId}-note`} label="Açıklamanız (isteğe bağlı, satıcı da görür)" error={form.formState.errors.note}>
          {(f) => <Textarea {...f} maxLength={1000} rows={4} {...form.register('note')} />}
        </FormField>
      </form>
      <p>Bir kez itiraz edebilirsiniz. Sepotto en geç 5 iş günü içinde karar verir; alıcı haklı bulunursa tutar kartınıza iade edilir.</p>
    </Shell>
  )
}
