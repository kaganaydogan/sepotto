import { useState } from 'react'
import { toast } from 'sonner'
import { MapPinIcon, PlusIcon } from 'lucide-react'
import { ADDRESS_LIMIT, type Address } from '@sepotto/shared'
import { BTN_DARK, BTN_RED } from '@/components/list-page-styles'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AddressForm } from '@/features/checkout/address-box'
import { useAddresses, useDeleteAddress } from '@/features/checkout/queries'
import { ApiRequestError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AccountPage, LINK, LINK_RED, LoadFailed, Skeleton } from './account-shell'
import { useSetDefaultAddress } from './queries'
import { phoneText } from './format'

/**
 * Karar #91 · Adreslerim: ödeme sayfasındaki adres defterinin kendi sayfası (aynı uçlar, aynı form). Varsayılan adres kalın çerçeveli ve
 * ilk sırada; en çok `ADDRESS_LIMIT` adres. Silinen adres verilmiş siparişleri değiştirmez (siparişte kopyası durur).
 */
export function AddressesPage() {
  const addresses = useAddresses()
  const [editing, setEditing] = useState<Address | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Address | null>(null)
  const list = [...(addresses.data ?? [])].sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
  // İlk açılışta olan adresler listeyle birlikte gelir; sonradan eklenen kart kendisi yükselerek gelir
  const [initial, setInitial] = useState<Set<string> | null>(null)
  if (addresses.data && initial === null) setInitial(new Set(addresses.data.map((a) => a.id)))

  return (
    <AccountPage title="Adreslerim" sub={addresses.data && list.length > 0 ? `${list.length} adres, en çok ${ADDRESS_LIMIT}` : undefined}>
      {addresses.isPending ? (
        <Skeleton rows={2} height="h-44" />
      ) : addresses.isError ? (
        <LoadFailed
          message={addresses.error instanceof ApiRequestError ? addresses.error.message : 'Adresleriniz yüklenemedi.'}
          onRetry={() => void addresses.refetch()}
        />
      ) : list.length === 0 ? (
        <section className="flex flex-col items-center gap-5 rounded-2xl border bg-card px-6 py-14 text-center">
          <span aria-hidden className="grid size-20 place-items-center rounded-full bg-muted">
            <MapPinIcon className="size-9 text-brand-deep" strokeWidth={1.4} />
          </span>
          <h2 className="text-[1.2rem] font-semibold">Kayıtlı adresiniz yok</h2>
          <button type="button" className={BTN_DARK} onClick={() => setEditing('new')}>
            Adres ekle
          </button>
        </section>
      ) : (
        <ul className="account-rise grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => (
            <AddressCard
              key={a.id}
              a={a}
              isNew={initial !== null && !initial.has(a.id)}
              onEdit={() => setEditing(a)}
              onDelete={() => setDeleting(a)}
            />
          ))}
          {list.length < ADDRESS_LIMIT && (
            <li>
              <button
                type="button"
                onClick={() => setEditing('new')}
                className="account-card flex h-full min-h-44 w-full flex-col items-center justify-center gap-3 rounded-2xl border-[1.5px] border-foreground/15 font-semibold outline-none hover:border-foreground/40 hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="grid size-10 place-items-center rounded-full bg-card ring-1 ring-border">
                  <PlusIcon className="size-5" aria-hidden />
                </span>
                Yeni adres
              </button>
            </li>
          )}
        </ul>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[92svh] gap-4 overflow-y-auto sm:max-w-[36rem]">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Yeni adres' : 'Adresi düzenle'}</DialogTitle>
            <DialogDescription className="sr-only">Adres bilgilerini yazın.</DialogDescription>
          </DialogHeader>
          {editing !== null && (
            <AddressForm
              key={editing === 'new' ? 'new' : editing.id}
              initial={editing === 'new' ? undefined : editing}
              canCancel
              onCancel={() => setEditing(null)}
              onSaved={() => {
                toast.success('Adres kaydedildi')
                setEditing(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <DeleteDialog target={deleting} onClose={() => setDeleting(null)} />
    </AccountPage>
  )
}

function AddressCard({ a, isNew, onEdit, onDelete }: { a: Address; isNew: boolean; onEdit: () => void; onDelete: () => void }) {
  const setDefault = useSetDefaultAddress()
  return (
    <li
      className={cn(
        'flex h-full flex-col rounded-2xl bg-card p-5.5',
        isNew && 'account-open',
        a.isDefault ? 'border-2 border-foreground p-[1.3125rem]' : 'border',
      )}
    >
      <p className="flex items-baseline gap-2.5 text-[1.05rem] font-semibold">
        <span className="break-words">{a.title}</span>
        {a.isDefault && <span className="text-[0.84rem] font-medium text-muted-foreground">Varsayılan</span>}
      </p>
      <address className="mt-2 text-[0.95rem] leading-relaxed text-foreground/85 not-italic break-words">
        {a.fullName}
        <br />
        {a.neighborhood} {a.line}
        <br />
        {a.district} / {a.city}
        <br />
        <span className="text-muted-foreground tabular-nums">{phoneText(a.phone)}</span>
      </address>
      <div className="mt-auto flex flex-wrap gap-x-5 gap-y-2 pt-5">
        <button type="button" className={LINK} onClick={onEdit}>
          Düzenle<span className="sr-only">: {a.title}</span>
        </button>
        {!a.isDefault && (
          <button
            type="button"
            className={LINK}
            disabled={setDefault.isPending}
            onClick={() => setDefault.mutate(a.id, { onSuccess: () => toast.success('Varsayılan adres değişti') })}
          >
            Varsayılan yap<span className="sr-only">: {a.title}</span>
          </button>
        )}
        <button type="button" className={LINK_RED} onClick={onDelete}>
          Sil<span className="sr-only">: {a.title}</span>
        </button>
      </div>
    </li>
  )
}

function DeleteDialog({ target, onClose }: { target: Address | null; onClose: () => void }) {
  const del = useDeleteAddress()
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && !del.isPending && onClose()}>
      <DialogContent showCloseButton={false} className="gap-4 sm:max-w-[28rem]">
        <DialogHeader>
          <DialogTitle>Adres silinsin mi?</DialogTitle>
          <DialogDescription>Verilmiş siparişlerinizdeki adres değişmez.</DialogDescription>
        </DialogHeader>
        {target && (
          <p className="text-[0.95rem] break-words">
            <b className="font-semibold">{target.title}</b> · {target.neighborhood} {target.line}, {target.district} / {target.city}
          </p>
        )}
        <DialogFooter className="gap-2.5 max-sm:flex-col-reverse">
          <Button variant="outline" className="h-11 rounded-full px-5" onClick={onClose} disabled={del.isPending}>
            Vazgeç
          </Button>
          <button
            type="button"
            className={BTN_RED}
            disabled={del.isPending}
            onClick={() =>
              target &&
              del.mutate(target.id, {
                onSuccess: () => {
                  toast.success('Adres silindi')
                  onClose()
                },
                onError: (e) => toast.error(e instanceof ApiRequestError ? e.message : 'Adres silinemedi'),
              })
            }
          >
            Sil
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
