import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { BellIcon, CheckCircle2Icon, ClipboardCheckIcon, FlagIcon, InboxIcon, type LucideIcon } from 'lucide-react'
import { isStaff, type SessionUser, type StaffInbox } from '@sepotto/shared'
import { waitInfo } from '@/features/admin-listings/wait'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { newCount, useMarkInboxSeen, useStaffInbox } from './inbox'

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

type Fresh = { listings: number; reports: number; requests: number }
const freshOf = (i: StaffInbox): Fresh => ({ listings: i.listings.new, reports: i.reports.new, requests: i.requests?.new ?? 0 })

function tasksOf(inbox: StaffInbox, fresh: Fresh): Task[] {
  const tasks: Task[] = []
  if (inbox.listings.pending > 0) {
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
  if (inbox.reports.open > 0) {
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
  return tasks
}

/**
 * Bildirim zili (karar #78): yetkilinin bekleyen işleri. Rozet zil en son açıldıktan SONRA gelen işleri sayar ve zil açılınca
 * söner (iş bitmese de); işin kendisi yan menüde ve Genel bakışta bekleyen olarak durur, iş bitince azalır.
 * Moderatör ve yönetici: onay bekleyen ilanlar. Yalnız yönetici: açık hesap talepleri. E-postasını doğrulamamış kayıt
 * yöneticinin işi değildir (karar #62). Moderatör ve yönetici: açık şikâyetler (karar #89). Kişisel bildirimler bu zile eklenecek.
 */
export function NotificationBell({ me }: { me: SessionUser }) {
  // Zil yalnız yetkililerde. Üyede istek hiç atılmaz (yönetim uçları zaten 403 döner); kişisel bildirimler sonra eklenecek.
  const staff = isStaff(me.role)
  const inbox = useStaffInbox(staff)
  const markSeen = useMarkInboxSeen()
  // Açılış anında hangi işlerin yeni olduğu: rozet hemen söner ama açık menüde "yeni" işareti kalır
  const [freshAtOpen, setFreshAtOpen] = useState<Fresh>({ listings: 0, reports: 0, requests: 0 })
  // Zil veri gelmeden açıldıysa: menü hâlâ açıkken GELEN İLK yanıt görülmüş sayılır (bir kez). Kapanınca beklemez;
  // sonraki yoklamalar kendiliğinden görülmüş sayılmaz.
  const waitingForData = useRef(false)

  const data = inbox.data
  const fresh = newCount(data)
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

  if (!staff) return null

  const badge = fresh > 99 ? '99+' : String(fresh)
  const tasks = data ? tasksOf(data, freshAtOpen) : []

  const onOpenChange = (open: boolean) => {
    if (!open) {
      waitingForData.current = false
      return
    }
    if (data) seeNow(data)
    else waitingForData.current = true
  }

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="relative rounded-full text-muted-foreground hover:text-foreground data-[state=open]:bg-muted max-[18em]:size-9!"
          // Veri gelmeden "yeni iş yok" denmez
          aria-label={!data ? 'Bildirimler' : fresh > 0 ? `Bildirimler: ${fresh} yeni iş` : 'Bildirimler: yeni iş yok'}
        >
          <BellIcon className="size-5" aria-hidden />
          {fresh > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground ring-2 ring-background tabular-nums"
            >
              {badge}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="w-80 p-0">
        <DropdownMenuLabel className="flex items-baseline justify-between px-4 py-3">
          <span className="text-sm font-semibold text-foreground">Bildirimler</span>
          {tasks.length > 0 && <span className="text-xs font-normal text-muted-foreground">Bekleyen işler</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="m-0" />

        <div className="p-1.5">
          {inbox.isError && !data ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Bildirimler yüklenemedi.</p>
          ) : !data ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Yükleniyor…</p>
          ) : tasks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
              <CheckCircle2Icon className="size-7 text-success" aria-hidden />
              <p className="text-sm font-medium">Bekleyen iş yok</p>
            </div>
          ) : (
            tasks.map(({ key, icon: Icon, tone, title, detail, fresh: n, to }) => (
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
            ))
          )}
        </div>

        <DropdownMenuSeparator className="m-0" />
        <DropdownMenuItem asChild className="justify-center rounded-none rounded-b-lg py-2.5 text-sm font-medium text-primary">
          <Link to="/yonetim">Yönetim paneline git</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
