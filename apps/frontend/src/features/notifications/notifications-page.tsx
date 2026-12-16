import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CheckCheckIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Crumb, EmptyState, LoadError, PageHead, Pager } from '@/components/list-page'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NotificationBody } from './notification-parts'
import {
  useDeleteNotification,
  useDeleteReadNotifications,
  useGoToNotification,
  useNotifications,
  useReadAllNotifications,
} from './queries'

const TOOL = 'h-auto min-h-9 max-w-full shrink rounded-full py-1.5 text-left whitespace-normal'

/**
 * Karar #90 · Bildirimlerim (`/bildirimler`): en yeni üstte, sayfa sayfa (`?sayfa=2`). Tıklanan bildirim okunur ve ilgili ekrana
 * gider; "Tümünü okundu yap" listenin sayım anına kadar gelenleri okur. Her bildirim tek tek silinir; "Okunmuşları sil" onayla,
 * okunmamışa dokunmaz.
 */
export function NotificationsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('sayfa')) || 1)
  const list = useNotifications(page)
  const readAll = useReadAllNotifications()
  const remove = useDeleteNotification()
  const removeRead = useDeleteReadNotifications()
  const go = useGoToNotification()
  const [confirming, setConfirming] = useState(false)
  const data = list.data
  const readCount = data ? data.total - data.unread : 0

  const setPage = (p: number) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old)
        if (p > 1) next.set('sayfa', String(p))
        else next.delete('sayfa')
        return next
      },
      { preventScrollReset: false },
    )

  // Silinenlerle sayfa boşaldıysa son dolu sayfaya dön
  const emptyPage = !!data && data.items.length === 0 && data.total > 0 && page > 1
  useEffect(() => {
    if (emptyPage && data) setPage(Math.max(1, Math.ceil(data.total / data.pageSize)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyPage])

  const deleteOne = (id: string) => remove.mutate(id, { onError: () => toast.error('Bildirim silinemedi. Yeniden deneyin.') })
  const deleteRead = () =>
    removeRead.mutate(data!.asOf, {
      onSuccess: () => setConfirming(false),
      onError: () => toast.error('Bildirimler silinemedi. Yeniden deneyin.'),
    })

  return (
    <div className="pb-16">
      <PageHead
        crumbs={<Crumb>Bildirimler</Crumb>}
        title="Bildirimler"
        sub={data && data.unread > 0 ? `${data.unread} okunmamış` : undefined}
      />

      {list.isPending ? (
        <div className="grid max-w-3xl gap-2" aria-busy>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-[4.75rem] animate-pulse rounded-[0.625rem] bg-muted" />
          ))}
        </div>
      ) : list.isError ? (
        <LoadError what="Bildirimlerin" onRetry={() => void list.refetch()} busy={list.isFetching} />
      ) : data!.total === 0 ? (
        <EmptyState title="Henüz bildirimin yok" action="Alışverişe başla" to="/ilanlar" />
      ) : (
        <section aria-label="Bildirimler" aria-busy={list.isFetching || undefined} className="max-w-3xl">
          <div className="mb-3 flex flex-wrap justify-end gap-2">
            {data!.unread > 0 && (
              <Button variant="outline" className={TOOL} disabled={readAll.isPending} onClick={() => readAll.mutate(data!.asOf)}>
                <CheckCheckIcon aria-hidden />
                Tümünü okundu yap
              </Button>
            )}
            {readCount > 0 && (
              <Button variant="outline" className={TOOL} onClick={() => setConfirming(true)}>
                <Trash2Icon aria-hidden />
                Okunmuşları sil
              </Button>
            )}
          </div>
          <ul className="divide-y overflow-hidden rounded-[0.625rem] border bg-card">
            {data!.items.map((n) => (
              <li key={n.id} className="flex items-stretch hover:bg-muted/60">
                <button
                  type="button"
                  onClick={() => go(n.id)}
                  className="flex min-w-0 flex-1 items-start gap-3.5 py-3.5 pl-4 text-left focus-visible:bg-muted/60 max-sm:pl-3"
                >
                  <NotificationBody n={n} />
                </button>
                <button
                  type="button"
                  aria-label={`Sil: ${n.title}, ${n.subject}`}
                  disabled={remove.isPending && remove.variables === n.id}
                  onClick={() => deleteOne(n.id)}
                  className="flex w-12 shrink-0 justify-center pt-3 text-muted-foreground hover:text-destructive-strong focus-visible:text-destructive-strong disabled:opacity-50"
                >
                  <span className="grid size-8 place-items-center rounded-full hover:bg-background">
                    <XIcon className="size-4" aria-hidden />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Pager page={data!.page} total={data!.total} pageSize={data!.pageSize} onPage={setPage} />
        </section>
      )}

      <Dialog open={confirming} onOpenChange={(next) => !removeRead.isPending && setConfirming(next)}>
        <DialogContent showCloseButton={false} className="gap-5 sm:max-w-sm">
          <DialogHeader className="pr-0">
            <DialogTitle>Okunmuş bildirimler silinsin mi?</DialogTitle>
            <DialogDescription>{readCount} bildirim silinir; geri alınamaz.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" className="rounded-full" disabled={removeRead.isPending} onClick={() => setConfirming(false)}>
              Vazgeç
            </Button>
            <Button variant="destructive" className="rounded-full" disabled={removeRead.isPending} onClick={deleteRead}>
              Sil
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
