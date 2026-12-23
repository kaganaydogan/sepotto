import { Fragment } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { ChevronLeftIcon, CircleAlertIcon, CompassIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/document-title'
import { formatTime } from '@/features/admin-users/format'
import { useCrumbSlot } from './chrome'
import { DeskButton } from './desk'

/** Yönetim ekranlarının ortak parçaları: konum yolu, sayfa başlığı, sayfalama, hata ve boş durum. */

/**
 * Konum yolu: Yönetim / Kullanıcılar / Ayşe Yılmaz. Sonuncusu bulunulan sayfa (bağlantısız); sekmenin başlığı da odur.
 * Yönetim iskeletinde üst çubuğa taşınır (karar #78); orada dar ekranda yer yoksa sayfanın başında bir üst sayfaya
 * "‹ Kullanıcılar" geri bağlantısı görünür (yalnız alt sayfalarda: üst sayfaların yolu yan menüdedir).
 */
export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  const slot = useCrumbSlot()
  useDocumentTitle(items.at(-1)?.label ?? null)
  const trail = (
    <nav aria-label="Konum" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        {items.map((item, i) => (
          <Fragment key={i}>
            {i > 0 && (
              <li aria-hidden className="text-muted-foreground/70">
                /
              </li>
            )}
            {/* Dar yerde baştaki adımlar kısalır, bulunulan sayfa okunur kalır */}
            <li className={cn('min-w-0', i < items.length - 1 && 'shrink-[3]')}>
              {item.to ? (
                <Link to={item.to} className="block truncate rounded-sm transition-colors hover:text-foreground hover:underline hover:underline-offset-3">
                  {item.label}
                </Link>
              ) : (
                <span aria-current="page" className="block truncate font-medium text-foreground">
                  {item.label}
                </span>
              )}
            </li>
          </Fragment>
        ))}
      </ol>
    </nav>
  )
  if (!slot) return trail
  const parent = items.length > 2 ? items.findLast((item) => item.to) : undefined
  return (
    <>
      {createPortal(trail, slot)}
      {parent?.to && (
        <Link
          to={parent.to}
          className="dk-crumb -ml-1 inline-flex items-center gap-1 rounded-sm px-1 text-sm text-muted-foreground transition-colors hover:text-foreground md:hidden"
        >
          <ChevronLeftIcon className="size-4" aria-hidden />
          {parent.label}
        </Link>
      )}
    </>
  )
}

/** Yönetimde olmayan adres */
export function AdminNotFoundPage() {
  return (
    <>
      <Breadcrumb items={[{ label: 'Yönetim', to: '/yonetim' }, { label: 'Sayfa bulunamadı' }]} />
      <div className="dk dk-single">
        <section className="dk-main">
          <EmptyState icon={CompassIcon} title="Sayfa bulunamadı">
            <Link to="/yonetim" className="dk-btn">
              Genel bakışa dön
            </Link>
          </EmptyState>
        </section>
      </div>
    </>
  )
}

/** Yükleme hatası: mesaj + yeniden dene. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <CircleAlertIcon className="size-5" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="font-medium">Veriler yüklenemedi</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry}>
        Tekrar dene
      </Button>
    </div>
  )
}

/** Boş ekran (karar #93, sitenin boş ekran dili): büyük yumuşak daire içinde çizgi simge + tek başlık + varsa tek düğme. */
export function EmptyState({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className="admin-rise flex flex-col items-center gap-4 px-6 py-14 text-center">
      <span aria-hidden className="grid size-18 place-items-center rounded-full bg-accent">
        <Icon className="size-8 text-primary" strokeWidth={1.4} />
      </span>
      <p className="text-[1.05rem] font-semibold tracking-[-0.01em]">{title}</p>
      {children}
    </div>
  )
}

/**
 * Verinin tazeliği (Stripe'tan, karar #78): ne zaman güncellendiği hep görünür, elle yenilenebilir. Veri zaten 30 sn'de bir ve
 * sekmeye dönünce kendiliğinden yenilenir; bu satır bunu kullanıcıya söyler.
 */
export function Freshness({ updatedAt, refreshing, onRefresh }: { updatedAt: number; refreshing: boolean; onRefresh: () => void }) {
  return (
    <p className="flex items-center gap-x-2 whitespace-nowrap text-xs text-muted-foreground">
      <span className="size-1.5 max-md:hidden rounded-full bg-success" aria-hidden />
      <span className="max-md:sr-only">
        {refreshing ? 'Güncelleniyor…' : updatedAt ? `Güncellendi ${formatTime(new Date(updatedAt).toISOString())}` : 'Yükleniyor…'}
      </span>
      <DeskButton size="sm" onClick={onRefresh} disabled={refreshing}>
        <RefreshCwIcon className={cn(refreshing && 'animate-spin')} aria-hidden />
        Yenile
      </DeskButton>
    </p>
  )
}
