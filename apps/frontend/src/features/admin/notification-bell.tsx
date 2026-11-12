import { Link } from 'react-router'
import { BellIcon, CheckCircle2Icon, ClipboardCheckIcon, ClockIcon, InboxIcon, type LucideIcon } from 'lucide-react'
import { isStaff, type SessionUser } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAdminSummary } from '@/features/admin-users/queries'
import { useListingSummary } from '@/features/admin-listings/queries'
import { formatRelative } from '@/features/admin-users/format'
import { cn } from '@/lib/utils'

interface Task {
  key: string
  icon: LucideIcon
  tone: string
  title: string
  detail?: string
  to: string
}

/**
 * Bildirim zili: yetkilinin bekleyen işleri. Moderatör ve yönetici: onay bekleyen ilanlar.
 * Yalnız yönetici: onay bekleyen kayıt başvurusu, açık hesap talebi. Veri yönetim paneliyle aynı özetlerden gelir.
 * Şikâyetler · kişisel bildirimler bu zile eklenecek.
 */
export function NotificationBell({ me }: { me: SessionUser }) {
  const isAdmin = me.role === 'ADMIN'
  // Zil yalnız yetkililerde. Üyede istek hiç atılmaz (yönetim uçları zaten 403 döner); kişisel bildirimler sonra eklenecek.
  const staff = isStaff(me.role)
  const summary = useAdminSummary(isAdmin)
  const listings = useListingSummary(staff)
  if (!staff) return null

  const data = isAdmin ? summary.data : undefined
  const listingData = listings.data
  const ready = !!listingData && (!isAdmin || !!data)
  const tasks: Task[] = []
  if (listingData && listingData.pending > 0) {
    tasks.push({
      key: 'listings',
      icon: ClipboardCheckIcon,
      tone: 'bg-amber-100 text-amber-700',
      title: `${listingData.pending} ilan onay bekliyor`,
      detail: listingData.oldestPendingAt ? `En eskisi ${formatRelative(listingData.oldestPendingAt)} gönderildi` : undefined,
      to: '/yonetim/ilanlar',
    })
  }
  if (data && data.counts.PENDING > 0) {
    const oldest = data.pending[0]
    tasks.push({
      key: 'pending',
      icon: ClockIcon,
      tone: 'bg-amber-100 text-amber-700',
      title: `${data.counts.PENDING} kayıt başvurusu onay bekliyor`,
      detail: oldest ? `En eskisi ${formatRelative(oldest.createdAt)} geldi` : undefined,
      to: '/yonetim/kullanicilar',
    })
  }
  if (data && data.openRequests > 0) {
    tasks.push({
      key: 'requests',
      icon: InboxIcon,
      tone: 'bg-sky-100 text-sky-700',
      title: `${data.openRequests} hesapta açık dondurma/silme talebi var`,
      to: '/yonetim/kullanicilar?durum=tumu&talep=1',
    })
  }
  const count = (listingData?.pending ?? 0) + (data ? data.counts.PENDING + data.openRequests : 0)
  const badge = count > 99 ? '99+' : String(count)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="relative rounded-full text-muted-foreground hover:text-foreground data-[state=open]:bg-muted"
          // Veri gelmeden "bekleyen iş yok" denmez
          aria-label={!ready ? 'Bildirimler' : count > 0 ? `Bildirimler: ${count} bekleyen iş` : 'Bildirimler: bekleyen iş yok'}
        >
          <BellIcon className="size-5" aria-hidden />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-none font-semibold text-white ring-2 ring-card tabular-nums"
            >
              {badge}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="w-80 p-0">
        <DropdownMenuLabel className="flex items-baseline justify-between px-4 py-3">
          <span className="text-sm font-semibold text-foreground">Bildirimler</span>
          {count > 0 && <span className="text-xs font-normal text-muted-foreground">{count} bekleyen iş</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="m-0" />

        <div className="p-1.5">
          {summary.isError || listings.isError ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Bildirimler yüklenemedi.</p>
          ) : tasks.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
              <CheckCircle2Icon className="size-7 text-emerald-600" aria-hidden />
              <p className="text-sm font-medium">Bekleyen iş yok</p>
              <p className="text-xs text-muted-foreground">Yeni ilan, başvuru veya talep gelince burada görünür.</p>
            </div>
          ) : (
            tasks.map(({ key, icon: Icon, tone, title, detail, to }) => (
              <DropdownMenuItem key={key} asChild className="items-start gap-3 px-2.5 py-2.5">
                <Link to={to}>
                  <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', tone)}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 leading-snug">
                    <span className="block text-sm font-medium">{title}</span>
                    {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
                  </span>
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
