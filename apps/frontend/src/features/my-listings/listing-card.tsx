import { useId, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import {
  BanIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  EllipsisIcon,
  EyeIcon,
  MessageCircleQuestionMarkIcon,
  ImageIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import {
  canOwnerEdit,
  formatPrice,
  ownerActionsFor,
  type MyListingListItem,
  type OwnerAction,
  type OwnerTabStatus,
} from '@sepotto/shared'
import { ListingStatusBadge } from '@/components/listing-status-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { listingHref } from '@/features/search/search-params'
import { actionMeta } from './action-meta'
import { StockControl } from './stock-control'

/** Karttaki zaman: ilanın bu duruma ne zaman geldiği ("Yayınlandı 2 gün önce"); tam tarih üzerine gelince görünür. */
const DATE_LABEL: Record<OwnerTabStatus, string> = {
  DRAFT: 'Son kayıt',
  PENDING_REVIEW: 'Gönderildi',
  PUBLISHED: 'Yayınlandı',
  REJECTED: 'Reddedildi',
  INACTIVE: 'Pasife alındı',
  COMPLETED: 'Tamamlandı',
  REMOVED: 'Kaldırıldı',
}

const ACTION_ICONS: Record<OwnerAction, React.ComponentType<{ className?: string }>> = {
  SUBMIT: PlayIcon,
  DEACTIVATE: PauseIcon,
  COMPLETE: CircleCheckIcon,
  DELETE: Trash2Icon,
}

/** Formu açan düğmenin adı (diğer düzenlenebilir durumlarda "Düzenle") */
const EDIT_LABEL: Partial<Record<OwnerTabStatus, string>> = { DRAFT: 'Devam et', REJECTED: 'Düzenle ve gönder' }

/** Düğme sırası: pasif ilanda ana işlem "Yeniden yayına al", yayındakinde en sık işlem "Tamamlandı" (satıldı). */
const BUTTON_ORDER: OwnerAction[] = ['SUBMIT', 'COMPLETE', 'DEACTIVATE']

/**
 * İlanlarım kartı. Solda kapak; sağda ilan no ve kategori, başlık, fiyat, durum; altta duruma özel not
 * (ret/kaldırma gerekçesi, onay bekleme) ve işlem satırı: solda zaman, sağda o durumda yapılabilen işlemler
 * (durum makinesinden: `ownerActionsFor`). Geri dönüşü olmayan "Sil" göz önünde değil, "⋯" menüsünde.
 */
export function ListingCard({
  listing: l,
  onAction,
}: {
  listing: MyListingListItem
  onAction: (action: OwnerAction) => void
}) {
  const allowed = ownerActionsFor(l.status)
  // Taslak/reddedilen ilan formda düzeltilip oradan gönderilir: olduğu gibi göndermek aynı ret sebebini tekrarlar.
  // Pasif ilanda "Yeniden yayına al" kartta kalır (düzenlemeden göndermek mümkün).
  const fixInForm = l.status === 'DRAFT' || l.status === 'REJECTED'
  const buttons = BUTTON_ORDER.filter((a) => allowed.includes(a) && !(a === 'SUBMIT' && fixInForm))
  // Taslak "İlan Ver" formunda sürer; reddedilen, pasif ve yayındaki ilan düzenleme sayfasında açılır
  const editHref = l.status === 'DRAFT' ? `/ilan-ver/${l.id}` : canOwnerEdit(l.status) ? `/ilanlarim/${l.id}/duzenle` : null
  // Başlık/kapak: yayındaki ilan herkese açık sayfasında, diğerleri formda veya durum ekranında açılır
  const href =
    l.status === 'PUBLISHED' ? listingHref(l.number) : l.status === 'PENDING_REVIEW' ? `/ilan-ver/${l.id}` : editHref
  // Taslakta son kayıt; diğerlerinde bu duruma geçiş anı (düzenleme "Pasife alındı az önce" yazdırmasın)
  const date = l.status === 'PUBLISHED' && l.publishedAt ? l.publishedAt : l.status === 'DRAFT' ? l.updatedAt : l.statusChangedAt
  const title = l.title || 'Başlıksız ilan'

  return (
    <article className="group/card grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 p-4 transition-colors hover:bg-muted/20 sm:grid-cols-[10.5rem_minmax(0,1fr)] sm:grid-rows-[auto_auto_1fr] sm:gap-x-5 sm:p-5">
      <Cover listing={l} href={href} className="sm:row-span-3" />

      {/* İlan bilgileri */}
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-xs text-muted-foreground">
              <span className="font-medium tabular-nums">No {l.number}</span>
              <span aria-hidden> · </span>
              {l.categoryPath ?? 'Kategori seçilmedi'}
            </p>
            <h3 className="line-clamp-2 text-[15px] leading-snug font-semibold break-words sm:text-base">
              {href ? (
                <Link to={href} className="hover:text-primary focus-visible:underline focus-visible:outline-none">
                  {title}
                </Link>
              ) : (
                title
              )}
            </h3>
          </div>
          <ListingStatusBadge status={l.status} className="max-sm:hidden" />
        </div>
        <p
          className={cn(
            'mt-1.5 leading-tight font-bold tracking-tight',
            l.price === null ? 'text-sm font-medium text-muted-foreground' : 'text-lg text-primary sm:text-xl',
          )}
        >
          {formatPrice(l.price, l.currency)}
        </p>
        <StockControl listing={l} />
        <PendingQuestions listing={l} />
        <ListingStatusBadge status={l.status} className="mt-2 sm:hidden" />
      </div>

      <StatusNote listing={l} className="col-span-2 mt-3 sm:col-span-1 sm:col-start-2" />

      {/* İşlem satırı: telefonda kartın tam genişliğinde, masaüstünde kapağın alt kenarına hizalı */}
      <div className="col-span-2 mt-3 flex flex-wrap items-center gap-x-2 gap-y-2.5 border-t pt-3 sm:col-span-1 sm:col-start-2 sm:self-end sm:border-t-0 sm:pt-0">
        <p className="mr-auto flex items-center gap-1.5 pr-1 text-xs text-muted-foreground">
          <ClockIcon className="size-3.5 shrink-0" aria-hidden />
          <span>
            {DATE_LABEL[l.status]}{' '}
            <time dateTime={date} title={formatDateTime(date)}>
              {formatRelative(date)}
            </time>
          </span>
        </p>

        {/* Telefonda "⋯" zamanın sağında, düğmeler alttaki satırda tam genişlik (dar ekranda taşmasın);
            masaüstünde hepsi tek satırda: zaman | düğmeler | ⋯ */}
        <div className="flex items-center gap-2 max-sm:order-last max-sm:w-full max-sm:gap-1.5 max-sm:empty:hidden">
          {editHref && (
            <Button
              asChild
              variant={fixInForm ? 'default' : 'outline'}
              size="lg"
              className="h-9 px-3.5 max-sm:min-w-0 max-sm:flex-1 max-sm:px-2 max-[400px]:[&_svg]:hidden"
            >
              <Link to={editHref}>
                <PencilIcon aria-hidden />
                {EDIT_LABEL[l.status] ?? 'Düzenle'}
              </Link>
            </Button>
          )}
          {l.status === 'PENDING_REVIEW' && (
            <Button asChild variant="outline" size="lg" className="h-9 px-3.5 max-sm:min-w-0 max-sm:flex-1">
              <Link to={`/ilan-ver/${l.id}`}>
                <EyeIcon aria-hidden />
                Görüntüle
              </Link>
            </Button>
          )}
          {buttons.map((a) => {
            const Icon = ACTION_ICONS[a]
            return (
              <Button
                key={a}
                variant={a === 'SUBMIT' ? 'default' : 'outline'}
                size="lg"
                onClick={() => onAction(a)}
                className="h-9 px-3.5 max-sm:min-w-0 max-sm:flex-1 max-sm:px-2 max-[400px]:[&_svg]:hidden"
              >
                <Icon aria-hidden />
                {actionMeta(a, l.status).label}
              </Button>
            )
          })}
        </div>
        <MoreMenu listing={l} canDelete={allowed.includes('DELETE')} onDelete={() => onAction('DELETE')} />
      </div>
    </article>
  )
}

/**
 * Karar #82: cevap bekleyen sorular (bildirim sonra gelene kadar satıcı buradan görür). Yalnız herkese açık ilanda:
 * cevap ancak ilan sayfasında verilir.
 */
function PendingQuestions({ listing: l }: { listing: MyListingListItem }) {
  if (l.pendingQuestions <= 0 || l.status !== 'PUBLISHED' || !l.categoryActive) return null
  return (
    <Link
      to={`${listingHref(l.number)}#soru-ve-cevap`}
      className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
    >
      <MessageCircleQuestionMarkIcon className="size-4 shrink-0" aria-hidden />
      {l.pendingQuestions} soru cevap bekliyor
    </Link>
  )
}

/** "⋯" menüsü: İlanı gör (yayındaysa), ilan numarasını kopyala (destek isterken işe yarar), Sil (yalnız silinebilen ilanda). */
function MoreMenu({
  listing: l,
  canDelete,
  onDelete,
}: {
  listing: MyListingListItem
  canDelete: boolean
  onDelete: () => void
}) {
  const copy = () => {
    navigator.clipboard
      .writeText(String(l.number))
      .then(() => toast.success(`İlan numarası kopyalandı: ${l.number}`))
      .catch(() => toast.error(`Kopyalanamadı. İlan numarası: ${l.number}`))
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-lg" className="shrink-0 text-muted-foreground">
          <EllipsisIcon aria-hidden />
          <span className="sr-only">Diğer işlemler: {l.title || `ilan ${l.number}`}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {/* Yayındaki ilan: herkesin gördüğü sayfa */}
        {l.status === 'PUBLISHED' && (
          <DropdownMenuItem asChild className="py-2">
            <Link to={listingHref(l.number)}>
              <ExternalLinkIcon aria-hidden />
              İlanı gör
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={copy} className="py-2">
          <CopyIcon aria-hidden />
          İlan numarasını kopyala
        </DropdownMenuItem>
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete} className="py-2">
              <Trash2Icon aria-hidden />
              İlanı sil
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Cover({ listing: l, href, className }: { listing: MyListingListItem; href: string | null; className?: string }) {
  // Listelerde görünmeyen ilanın kapağı soluk: tek bakışta "yayında değil" anlaşılsın
  const muted = l.status === 'INACTIVE' || l.status === 'COMPLETED' || l.status === 'REMOVED' || l.status === 'REJECTED'
  const img = (
    <span className="relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl bg-muted ring-1 ring-border">
      {l.coverThumbUrl ? (
        <img
          src={l.coverThumbUrl}
          alt=""
          loading="lazy"
          className={cn(
            'size-full object-cover transition-transform duration-300 group-hover/card:scale-[1.03]',
            muted && 'opacity-70 grayscale-[55%]',
          )}
        />
      ) : (
        <span className="flex flex-col items-center gap-1 text-[11px] text-muted-foreground">
          <ImageIcon className="size-5" aria-hidden />
          Fotoğraf yok
        </span>
      )}
      {l.photoCount > 1 && (
        <span className="absolute right-1.5 bottom-1.5 flex items-center gap-0.5 rounded-md bg-black/65 px-1.5 text-[10px] leading-4 font-medium text-white tabular-nums">
          <ImageIcon className="size-2.5" aria-hidden />
          {l.photoCount}
        </span>
      )}
    </span>
  )
  const box = cn('self-start', className)
  return href ? (
    <Link to={href} tabIndex={-1} aria-hidden className={box}>
      {img}
    </Link>
  ) : (
    <div className={box}>{img}</div>
  )
}

/** Duruma özel kısa bilgi: kullanıcı ilanın neden bu durumda olduğunu ve sırada ne yapabileceğini bilir. */
function StatusNote({ listing: l, className }: { listing: MyListingListItem; className?: string }) {
  const hint = cn('text-[13px] text-muted-foreground', className)
  switch (l.status) {
    case 'REJECTED':
      return <RejectedNote reason={l.statusReason} className={className} />
    case 'REMOVED':
      return (
        <Note className={className} tone="removed" icon={BanIcon} title="Moderatör bu ilanı yayından kaldırdı">
          {l.statusReason && <p className="break-words whitespace-pre-line">{l.statusReason}</p>}
          <p className="mt-1 text-xs opacity-75">Kaldırılan ilan yeniden yayına alınamaz ve silinemez.</p>
        </Note>
      )
    case 'PENDING_REVIEW':
      return (
        <Note className={className} tone="pending" icon={ClockIcon} title="Moderatör inceliyor">
          <p>İlanlar genellikle 1 gün içinde incelenir. İnceleme sürerken ilan değiştirilemez.</p>
        </Note>
      )
    case 'PUBLISHED':
      if (!l.categoryActive)
        return (
          <p className={cn(hint, 'text-warning-strong')}>
            Kategorisi kapatıldı; ilan şu an kimseye görünmüyor. Düzenleyip yeni bir kategori seçin.
          </p>
        )
      if (l.stock === 0) return <p className={hint}>Stok 0: ilan listelerde görünmüyor, ilan sayfasında "Tükendi" yazıyor.</p>
      return null
    case 'DRAFT':
      return <p className={hint}>Henüz gönderilmedi. Eksikleri tamamlayıp onaya gönderebilirsiniz.</p>
    case 'INACTIVE':
      return <p className={hint}>Listelerde görünmüyor. Yeniden yayına almak moderatör onayından geçer.</p>
    case 'COMPLETED':
      return <p className={hint}>İlan kapandı; listelerde görünmüyor.</p>
    default:
      return null
  }
}

/** Ret gerekçesi: kart sade kalsın diye kapalı gelir, tek tıkla açılır (görev: "ret gerekçesini aç"). */
function RejectedNote({ reason, className }: { reason: string | null; className?: string }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  return (
    <Note className={className} tone="rejected" icon={TriangleAlertIcon} title="Moderatör düzeltme istedi">
      <p>Gerekçeye göre ilanı düzenleyip yeniden onaya gönderebilirsiniz.</p>
      {reason && (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="mt-1.5 inline-flex items-center gap-1 rounded text-xs font-semibold underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {open ? 'Gerekçeyi gizle' : 'Ret gerekçesini gör'}
            <ChevronDownIcon className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
          <div id={panelId} hidden={!open} className="mt-2 rounded-md bg-white/80 px-3 py-2 ring-1 ring-red-600/15">
            <p className="text-[11px] font-medium tracking-wide text-red-900/70 uppercase">Ret gerekçesi</p>
            <p className="mt-0.5 break-words whitespace-pre-line text-red-950">{reason}</p>
          </div>
        </>
      )}
    </Note>
  )
}

const NOTE_TONES = {
  rejected: 'bg-red-50 text-red-900 ring-red-600/20 [&>svg]:text-red-600',
  removed: 'bg-zinc-100 text-zinc-900 ring-zinc-900/15 [&>svg]:text-zinc-700',
  pending: 'bg-amber-50 text-amber-950 ring-amber-600/20 [&>svg]:text-amber-600',
}

function Note({
  className,
  tone,
  icon: Icon,
  title,
  children,
}: {
  className?: string
  tone: keyof typeof NOTE_TONES
  icon: React.ComponentType<{ className?: string }>
  title: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('flex gap-2.5 rounded-lg px-3 py-2.5 text-sm ring-1 ring-inset', NOTE_TONES[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        <div className="text-[13px] opacity-90">{children}</div>
      </div>
    </div>
  )
}
