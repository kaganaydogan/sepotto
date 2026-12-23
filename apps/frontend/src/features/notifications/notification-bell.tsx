import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { BellIcon, BellOffIcon, ClipboardCheckIcon, FlagIcon, InboxIcon, PackageIcon, ShieldIcon, type LucideIcon } from 'lucide-react'
import { NOTIFICATIONS_BELL_SIZE, isStaff, type SessionUser, type StaffInbox } from '@sepotto/shared'
import { waitInfo } from '@/features/admin-listings/wait'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { newCount, useMarkInboxSeen, useStaffInbox } from '@/features/admin/inbox'
import { NotificationBody } from './notification-parts'
import { useGoToNotification, useNotifications, useReadAllNotifications, useUnreadNotifications } from './queries'

interface Task {
  key: string
  icon: LucideIcon
  tone: string
  title: string
  detail?: string
  /** Zil açıldığında bu işten kaç tanesi yeniydi */
  fresh: number
  to: string
}

type Fresh = { listings: number; reports: number; requests: number; orders: number; permissionRequests: number }
const freshOf = (i: StaffInbox): Fresh => ({
  listings: i.listings?.new ?? 0,
  reports: i.reports?.new ?? 0,
  requests: i.requests?.new ?? 0,
  orders: i.orders?.new ?? 0,
  permissionRequests: i.permissionRequests?.new ?? 0,
})

function tasksOf(inbox: StaffInbox, fresh: Fresh): Task[] {
  const tasks: Task[] = []
  if (inbox.listings && inbox.listings.pending > 0) {
    tasks.push({
      key: 'listings',
      icon: ClipboardCheckIcon,
      tone: 'bg-warning-soft text-warning-strong',
      title: `${inbox.listings.pending} ilan onay bekliyor`,
      detail: inbox.listings.oldestPendingAt ? `En eskisi ${waitInfo(inbox.listings.oldestPendingAt).label} bekliyor` : undefined,
      fresh: fresh.listings,
      to: '/yonetim/ilanlar',
    })
  }
  if (inbox.reports && inbox.reports.open > 0) {
    tasks.push({
      key: 'reports',
      icon: FlagIcon,
      tone: 'bg-destructive/10 text-destructive-strong',
      title: `${inbox.reports.open} şikâyet karar bekliyor`,
      fresh: fresh.reports,
      to: '/yonetim/sikayetler',
    })
  }
  if (inbox.requests && inbox.requests.open > 0) {
    tasks.push({
      key: 'requests',
      icon: InboxIcon,
      tone: 'bg-info-soft text-info-strong',
      title: `${inbox.requests.open} hesapta açık dondurma/silme talebi var`,
      fresh: fresh.requests,
      to: '/yonetim/kullanicilar?durum=tumu&talep=1',
    })
  }
  // Karar #92 · kargo süresi geçen, itirazdaki ve satıcısı askıdaki paketler
  if (inbox.orders && inbox.orders.attention > 0) {
    tasks.push({
      key: 'orders',
      icon: PackageIcon,
      tone: 'bg-warning-soft text-warning-strong',
      title: `${inbox.orders.attention} sipariş ilgi bekliyor`,
      fresh: fresh.orders,
      to: '/yonetim/siparisler',
    })
  }
  // Karar #104 · ekip üyelerinin yetki istekleri (yalnız Sistem Yöneticisi)
  if (inbox.permissionRequests && inbox.permissionRequests.open > 0) {
    tasks.push({
      key: 'permission-requests',
      icon: ShieldIcon,
      tone: 'bg-warning-soft text-warning-strong',
      title: `${inbox.permissionRequests.open} yetki isteği bekliyor`,
      fresh: fresh.permissionRequests,
      to: '/yonetim/roller?gorunum=istekler',
    })
  }
  return tasks
}

/**
 * Bildirim zili, herkeste (karar #78, #90). Rozet: okunmamış kişisel bildirimler + (yetkilide) zil en son açıldıktan SONRA gelen
 * işler. Kişisel bildirim okununca (tıklanınca ya da "Tümünü okundu yap") düşer; yetkilinin iş rozeti zil açılınca söner (iş
 * bitmese de; işin kendisi yan menüde ve Genel bakışta bekleyen olarak durur). Liste zil açılınca istenir.
 */
export function NotificationBell({ me }: { me: SessionUser }) {
  const staff = isStaff(me.role)
  const inbox = useStaffInbox(staff)
  const markSeen = useMarkInboxSeen()
  const unread = useUnreadNotifications() ?? 0
  const [open, setOpen] = useState(false)
  const list = useNotifications({}, open)
  const readAll = useReadAllNotifications()
  const go = useGoToNotification()
  // Açılış anında hangi işlerin yeni olduğu: rozet hemen söner ama açık menüde "yeni" işareti kalır
  const [freshAtOpen, setFreshAtOpen] = useState<Fresh>({ listings: 0, reports: 0, requests: 0, orders: 0, permissionRequests: 0 })
  // Zil veri gelmeden açıldıysa: menü hâlâ açıkken GELEN İLK yanıt görülmüş sayılır (bir kez). Kapanınca beklemez;
  // sonraki yoklamalar kendiliğinden görülmüş sayılmaz.
  const waitingForData = useRef(false)

  const data = inbox.data
  const fresh = staff ? newCount(data) : 0
  const { mutate: markAsSeen } = markSeen

  const seeNow = (shown: StaffInbox) => {
    setFreshAtOpen(freshOf(shown))
    if (newCount(shown) > 0) markAsSeen(shown.asOf)
  }

  useEffect(() => {
    if (!waitingForData.current || !data) return
    waitingForData.current = false
    setFreshAtOpen(freshOf(data))
    if (newCount(data) > 0) markAsSeen(data.asOf)
  }, [data, markAsSeen])

  const total = unread + fresh
  const badge = total > 99 ? '99+' : String(total)
  // Karar #93: sayfa açıkken yeni bildirim ya da iş gelince zil bir kez sallanır (ilk yüklemede değil)
  const prevTotal = useRef<number | null>(null)
  const [ring, setRing] = useState(false)
  useEffect(() => {
    const prev = prevTotal.current
    prevTotal.current = total
    if (prev === null || total <= prev) return
    setRing(true)
    const t = setTimeout(() => setRing(false), 650)
    return () => clearTimeout(t)
  }, [total])
  const tasks = staff && data ? tasksOf(data, freshAtOpen) : []
  const items = list.data?.items.slice(0, NOTIFICATIONS_BELL_SIZE) ?? []
  const pageUnread = list.data?.unread ?? 0

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (!staff) return
    if (!next) {
      waitingForData.current = false
      return
    }
    if (data) seeNow(data)
    else waitingForData.current = true
  }

  // Yetkilide iş sayısı ayrı söylenir; veri gelmeden "yeni iş yok" denmez
  const unreadText = unread > 0 ? `${unread} okunmamış bildirim` : ''
  const label = staff
    ? !data
      ? 'Bildirimler'
      : `Bildirimler: ${[fresh > 0 ? `${fresh} yeni iş` : 'yeni iş yok', unreadText].filter(Boolean).join(', ')}`
    : unreadText
      ? `Bildirimler: ${unreadText}`
      : 'Bildirimler'

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className={cn(
            'relative rounded-full text-muted-foreground hover:text-foreground data-[state=open]:bg-muted max-[18em]:size-9!',
            ring && 'admin-ring',
          )}
          aria-label={label}
        >
          <BellIcon className="size-5" aria-hidden />
          {total > 0 && (
            <span
              key={badge}
              aria-hidden
              className="admin-pop absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground ring-2 ring-background tabular-nums"
            >
              {badge}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="w-[22rem] max-w-[calc(100vw-1rem)] p-0">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <DropdownMenuLabel className="p-0 text-sm font-semibold text-foreground">Bildirimler</DropdownMenuLabel>
          {pageUnread > 0 && list.data && (
            <DropdownMenuItem
              disabled={readAll.isPending}
              // Menü açık kalır: okunanlar yerinde soluklaşır
              onSelect={(e) => {
                e.preventDefault()
                readAll.mutate(list.data!.asOf)
              }}
              className="px-2 py-1 text-xs font-semibold text-primary"
            >
              Tümünü okundu yap
            </DropdownMenuItem>
          )}
        </div>
        <DropdownMenuSeparator className="m-0" />

        {staff && (!data || tasks.length > 0) && (
          <>
            <DropdownMenuGroup className="p-1.5">
              <DropdownMenuLabel className="px-2.5 pt-1 pb-1 text-xs font-medium text-muted-foreground">Bekleyen işler</DropdownMenuLabel>
              {!data && (
                <p className="px-2.5 py-2 text-sm text-muted-foreground">{inbox.isError ? 'Bekleyen işler yüklenemedi.' : 'Yükleniyor…'}</p>
              )}
              {tasks.map(({ key, icon: Icon, tone, title, detail, fresh: n, to }) => (
                <DropdownMenuItem key={key} asChild className="items-start gap-3 px-2.5 py-2.5">
                  <Link to={to}>
                    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', tone)}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 leading-snug">
                      <span className="block text-sm font-medium">{title}</span>
                      {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
                    </span>
                    {n > 0 && <span className="shrink-0 pt-0.5 text-xs font-semibold text-primary tabular-nums">{n} yeni</span>}
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator className="m-0" />
          </>
        )}

        <div className="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5">
          {list.isError && !list.data ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Bildirimler yüklenemedi.</p>
          ) : !list.data ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Yükleniyor…</p>
          ) : items.length === 0 && tasks.length > 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">Bildirim yok</p>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
              <BellOffIcon className="size-7 text-muted-foreground" aria-hidden />
              <p className="text-sm font-medium">Bildirim yok</p>
            </div>
          ) : (
            items.map((n) => (
              <DropdownMenuItem key={n.id} onSelect={() => go(n.id)} className="items-start gap-3 px-2.5 py-2.5">
                <NotificationBody n={n} compact />
              </DropdownMenuItem>
            ))
          )}
        </div>

        <DropdownMenuSeparator className="m-0" />
        <div className="flex">
          <DropdownMenuItem asChild className="flex-1 justify-center rounded-none py-2.5 text-sm font-medium text-primary">
            <Link to="/bildirimler">Tüm bildirimler</Link>
          </DropdownMenuItem>
          {staff && (
            <DropdownMenuItem asChild className="flex-1 justify-center rounded-none border-l py-2.5 text-sm font-medium text-primary">
              <Link to="/yonetim">Yönetim paneline git</Link>
            </DropdownMenuItem>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
