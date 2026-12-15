import { useState } from 'react'
import { Link } from 'react-router'
import { CircleAlertIcon, ImageIcon, LightbulbIcon, Loader2Icon, PencilIcon } from 'lucide-react'
import { canOwnerEdit, formatPrice, type MyListingListItem, type OwnerAction } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { actionMeta } from './action-meta'
import { useOwnerAction } from './queries'

/**
 * İşlem onay penceresi: önce sonucu açıklar, "Vazgeç" hiçbir istek göndermez, onaylanınca işlem yapılır.
 * İstek sürerken pencere kapanmaz ve düğmeler kilitlenir (çift tıklama ikinci istek göndermez).
 * İlan bu arada değiştiyse (409: moderatör karar verdi, başka sekmede işlem yapıldı) hata pencerede gösterilir
 * ve liste tazelenir.
 */
export interface ActionTarget {
  listing: MyListingListItem
  action: OwnerAction
  /** Her açılışta yeni: pencere içeriği (hata mesajı vb.) temiz başlar */
  key: number
}

export function ActionDialog({
  open,
  target,
  onClose,
  onDone,
}: {
  open: boolean
  /** Kapanırken de dolu kalır: kapanma animasyonu boyunca içerik görünür (boş kutu titremez) */
  target: ActionTarget | null
  onClose: () => void
  /** İşlem başarılı: sayfa bilgi mesajını gösterir (ilanın gittiği sekmeye bağlantıyla) */
  onDone: (listing: MyListingListItem, action: OwnerAction) => void
}) {
  const mutation = useOwnerAction()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !mutation.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-5 sm:max-w-md">
        {target && (
          <DialogBody
            key={target.key}
            listing={target.listing}
            action={target.action}
            mutation={mutation}
            onClose={onClose}
            onDone={onDone}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DialogBody({
  listing,
  action,
  mutation,
  onClose,
  onDone,
}: {
  listing: MyListingListItem
  action: OwnerAction
  mutation: ReturnType<typeof useOwnerAction>
  onClose: () => void
  onDone: (listing: MyListingListItem, action: OwnerAction) => void
}) {
  const meta = actionMeta(action, listing.status)
  const [error, setError] = useState<{ message: string; details: string[]; fixable: boolean } | null>(null)
  const busy = mutation.isPending

  const confirm = () => {
    setError(null)
    mutation.mutate(
      { id: listing.id, action },
      {
        onSuccess: () => {
          onClose()
          onDone(listing, action)
        },
        onError: (e) => {
          // Eksik alan (yeniden onaya gönderirken kategori pasife alınmış olabilir): ayrıntıları madde madde göster
          const details = e instanceof ApiRequestError && e.fieldErrors ? Object.values(e.fieldErrors).flat() : []
          // Eksik ilan düzenleme sayfasında düzeltilebilir (ör. pasif ilanın kategorisi kapatıldıysa)
          const fixable = e instanceof ApiRequestError && e.code === 'LISTING_INCOMPLETE' && canOwnerEdit(listing.status)
          setError({ message: e.message, details, fixable })
          if (e instanceof ApiRequestError && (e.status === 404 || e.status === 409)) mutation.refresh()
        },
      },
    )
  }

  return (
    <>
      <DialogHeader className="pr-0">
        <DialogTitle>{meta.title}</DialogTitle>
        <DialogDescription className="sr-only">İşlemin sonucu aşağıda açıklanıyor.</DialogDescription>
      </DialogHeader>

      {/* Hangi ilan: yanlış ilanda işlem yapılmasın */}
      <div className="flex items-center gap-3 rounded-xl bg-muted/50 p-2.5 ring-1 ring-border">
        <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
          {listing.coverThumbUrl ? (
            <img src={listing.coverThumbUrl} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
          )}
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium">{listing.title || 'Başlıksız ilan'}</p>
          <p className="text-sm text-muted-foreground">
            <span className="tabular-nums">No {listing.number}</span> · {formatPrice(listing.price, listing.currency)}
          </p>
        </div>
      </div>

      <ul className="space-y-2 text-sm">
        {meta.points.map((p) => (
          <li key={p} className="flex gap-2.5">
            <span
              aria-hidden
              className={cn('mt-[0.45rem] size-1.5 shrink-0 rounded-full', meta.destructive ? 'bg-destructive' : 'bg-primary')}
            />
            <span>{p}</span>
          </li>
        ))}
      </ul>

      {meta.tip && (
        <p className="flex gap-2.5 rounded-lg bg-warning-soft px-3 py-2.5 text-sm text-warning-strong ring-1 ring-warning/20">
          <LightbulbIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          {meta.tip}
        </p>
      )}

      {error && (
        <div role="alert" className="flex gap-2.5 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="space-y-1">
            <p className="font-medium">{error.message}</p>
            {error.details.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4">
                {error.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            )}
            {error.fixable && (
              <Link
                to={`/ilanlarim/${listing.id}/duzenle`}
                className="inline-flex items-center gap-1 pt-1 font-semibold underline-offset-4 hover:underline"
              >
                <PencilIcon className="size-3.5" aria-hidden />
                İlanı düzenleyip düzeltin
              </Link>
            )}
          </div>
        </div>
      )}

      <DialogFooter>
        {/* Geri dönüşü olmayan işlemde odak "Vazgeç"te başlar: Enter'a yanlışlıkla basmak bir şey silmez */}
        <Button variant="outline" size="lg" className="h-10" onClick={onClose} disabled={busy} autoFocus={meta.destructive}>
          Vazgeç
        </Button>
        <Button
          size="lg"
          className={cn('h-10', meta.destructive && 'bg-destructive text-white hover:bg-destructive/90')}
          onClick={confirm}
          disabled={busy}
        >
          {busy && <Loader2Icon className="animate-spin" aria-hidden />}
          {meta.confirm}
        </Button>
      </DialogFooter>
    </>
  )
}
