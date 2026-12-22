import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CheckCheckIcon, SettingsIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { NOTIFICATION_TABS, type NotificationItem, type NotificationTab } from '@sepotto/shared'
import { Crumb, EmptyState, LoadError, PageHead, Pager, TabList } from '@/components/list-page'
import { BTN_LINE } from '@/components/list-page-styles'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { dayKey, formatDayHeading } from '@/features/admin-users/format'
import { NotificationBody } from './notification-parts'
import {
  useDeleteNotification,
  useDeleteReadNotifications,
  useGoToNotification,
  useNotifications,
  useReadAllNotifications,
} from './queries'

const TOOL =
  'inline-flex min-h-9 items-center gap-1.5 rounded-full px-2.5 py-1 text-left text-[0.84rem] font-semibold text-foreground/80 outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0'

const TAB_LABELS: Record<NotificationTab, string> = {
  tumu: 'Tümü',
  okunmamis: 'Okunmamış',
  siparis: 'Siparişlerim',
  satis: 'Satışlarım',
  ilan: 'İlanlar',
  mesaj: 'Mesaj ve yorumlar',
}
const EMPTY: Record<NotificationTab, string> = {
  tumu: 'Bildirim yok.',
  okunmamis: 'Okunmamış bildirim yok.',
  siparis: 'Siparişlerinizle ilgili bildirim yok.',
  satis: 'Satışlarınızla ilgili bildirim yok.',
  ilan: 'İlanlarla ilgili bildirim yok.',
  mesaj: 'Mesaj ve yorum bildirimi yok.',
}

/** Türkiye gününe göre ardışık gruplar (liste zaten en yeniden eskiye sıralı) */
function byDay(items: NotificationItem[]) {
  const days: { key: string; items: NotificationItem[] }[] = []
  for (const n of items) {
    const key = dayKey(n.at)
    const last = days.at(-1)
    if (last?.key === key) last.items.push(n)
    else days.push({ key, items: [n] })
  }
  return days
}

/**
 * Karar #90, #100 · Bildirimlerim (`/bildirimler`): Siparişlerim ve İlanlarım'ın iskeleti (vitrin bandı, solda sekmeler); liste güne
 * göre gruplu, en yeni üstte. Seçimler adreste: `?sekme=okunmamis&sayfa=2`. Tıklanan bildirim okunur ve ilgili ekrana gider;
 * "Tümünü okundu yap" listenin sayım anına kadar gelenleri okur. Her bildirim tek tek silinir; "Okunmuşları sil" onayla, okunmamışa
 * dokunmaz. Toplu işlemler BÜTÜN bildirimlere uygulanır: bu yüzden konu sekmelerinde gösterilmez.
 */
export function NotificationsPage() {
  const [params, setParams] = useSearchParams()
  const tab = NOTIFICATION_TABS.find((t) => t === params.get('sekme')) ?? 'tumu'
  const page = Math.max(1, Number(params.get('sayfa')) || 1)
  const list = useNotifications({ tab, page })
  const readAll = useReadAllNotifications()
  const remove = useDeleteNotification()
  const removeRead = useDeleteReadNotifications()
  const go = useGoToNotification()
  const [confirming, setConfirming] = useState(false)
  const data = list.data
  const readCount = data ? data.counts.tumu - data.unread : 0

  const set = (key: 'sekme' | 'sayfa', value: string | null) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (value) next.set(key, value)
      else next.delete(key)
      if (key === 'sekme') next.delete('sayfa')
      return next
    })
  const setPage = (p: number) => set('sayfa', p > 1 ? String(p) : null)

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

  const canReadAll = !!data && data.unread > 0 && (tab === 'tumu' || tab === 'okunmamis')
  const canDeleteRead = readCount > 0 && tab === 'tumu'
  const tools = (canReadAll || canDeleteRead) && (
    <div className="-mr-2.5 ml-auto flex flex-wrap justify-end gap-x-1 max-sm:-ml-2.5 max-sm:mr-0 max-sm:w-full max-sm:justify-start">
      {canReadAll && (
        <button type="button" className={TOOL} disabled={readAll.isPending} onClick={() => readAll.mutate(data.asOf)}>
          <CheckCheckIcon aria-hidden />
          Tümünü okundu yap
        </button>
      )}
      {canDeleteRead && (
        <button type="button" className={TOOL} onClick={() => setConfirming(true)}>
          <Trash2Icon aria-hidden />
          Okunmuşları sil
        </button>
      )}
    </div>
  )

  return (
    <>
      <PageHead
        band
        crumbs={<Crumb>Bildirimler</Crumb>}
        title="Bildirimler"
        sub={
          data && data.counts.tumu > 0 ? (
            <>
              {data.counts.tumu} bildirim
              {data.unread > 0 && (
                <>
                  , <b className="font-semibold text-foreground">{data.unread} okunmamış</b>
                </>
              )}
            </>
          ) : undefined
        }
        tools={
          // Çok büyük yazıda dar ekranda alt satıra iner (sayfayı taşırmaz)
          <Link to="/hesabim/bildirimler" className={cn(BTN_LINE, 'h-auto min-h-10.5 max-w-full min-w-0 gap-2 py-1.5 whitespace-normal')}>
            <SettingsIcon className="size-4 shrink-0" aria-hidden />
            Bildirim ayarları
          </Link>
        }
      />
      <div className="mx-auto w-full max-w-7xl px-4 pt-6 pb-16 sm:px-6 sm:pt-8">
        {list.isPending ? (
          <div aria-busy className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <div className="hidden lg:block" />
            <div className="h-96 animate-pulse rounded-[0.625rem] border bg-card" />
          </div>
        ) : list.isError ? (
          <LoadError what="Bildirimleriniz" onRetry={() => void list.refetch()} busy={list.isFetching} />
        ) : data!.counts.tumu === 0 ? (
          <EmptyState title="Henüz bildiriminiz yok" action="Alışverişe başla" to="/ilanlar" />
        ) : (
          <div className="grid grid-cols-1 gap-x-11 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <TabList
              tabs={NOTIFICATION_TABS.map((t) => ({ slug: t, label: TAB_LABELS[t], count: data!.counts[t] }))}
              value={tab}
              onChange={(t) => set('sekme', t === 'tumu' ? null : t)}
            />
            <section aria-label="Bildirimler" aria-busy={list.isFetching || undefined} className="grid min-w-0 grid-cols-1 content-start gap-6">
              {data!.items.length === 0 && <p className="py-6 text-muted-foreground">{EMPTY[tab]}</p>}
              {byDay(data!.items).map((day, i) => (
                <div key={day.key}>
                  <div className="mb-2 flex min-h-9 flex-wrap items-center gap-x-4">
                    <h2 className="text-[0.94rem] font-semibold">{formatDayHeading(day.items[0].at)}</h2>
                    {i === 0 && tools}
                  </div>
                  <ul className="divide-y overflow-hidden rounded-[0.625rem] border bg-card">
                    {day.items.map((n) => (
                      <li key={n.id} className="flex items-stretch transition-colors hover:bg-muted/60">
                        <button
                          type="button"
                          onClick={() => go(n.id)}
                          className="flex min-w-0 flex-1 items-start gap-3.5 py-3.5 pl-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset max-sm:pl-3"
                        >
                          <NotificationBody n={n} wide />
                        </button>
                        <button
                          type="button"
                          aria-label={`Sil: ${n.title}, ${n.subject}`}
                          disabled={remove.isPending && remove.variables === n.id}
                          onClick={() => deleteOne(n.id)}
                          className="flex w-12 shrink-0 items-start justify-center pt-3 text-muted-foreground outline-none hover:text-destructive-strong focus-visible:text-destructive-strong focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:opacity-50 sm:items-center sm:pt-0"
                        >
                          <span className="grid size-8 place-items-center rounded-full hover:bg-background">
                            <XIcon className="size-4" aria-hidden />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <Pager page={data!.page} total={data!.total} pageSize={data!.pageSize} onPage={setPage} />
            </section>
          </div>
        )}
      </div>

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
    </>
  )
}
