import { Link } from 'react-router'
import { toast } from 'sonner'
import {
  BanIcon,
  CopyIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  ImageIcon,
  MessageCircleQuestionMarkIcon,
  PackageIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import {
  LISTING_STATUS_LABELS,
  canOwnerEdit,
  formatPrice,
  ownerActionsFor,
  type MyListingListItem,
  type OwnerAction,
  type OwnerTabStatus,
} from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { BTN_DARK, BTN_LINE } from '@/components/list-page-styles'
import { cn } from '@/lib/utils'
import { formatDateTime, formatRelative } from '@/features/admin-users/format'
import { listingHref } from '@/features/search/search-params'
import { actionMeta } from './action-meta'
import { StockControl } from './stock-control'

/*
 * İlanlarım satırı (karar #86; Siparişlerim / Satışlarım ile aynı dil). Solda kapak; ortada ilan no ve kategori, ad,
 * fiyat, stok, durum (renkli nokta + ad · ne zaman), satış özeti ve cevap bekleyen sorular; yalnız gerçekten gereken not
 * (ret / kaldırma gerekçesi, kapanan kategori). Sağda o durumda yapılabilen işlemler (`ownerActionsFor`). Telefonda ana işlem tam
 * genişlik, diğerleri "⋯" menüsünde; geri dönüşü olmayan "Sil" her zaman menüde.
 */

/** Durumun bu ilana ne zaman geldiği ("Yayınlandı 2 gün önce"); tam tarih üzerine gelince görünür */
const DATE_LABEL: Record<OwnerTabStatus, string> = {
  DRAFT: 'Son kayıt',
  PENDING_REVIEW: 'Gönderildi',
  PUBLISHED: 'Yayınlandı',
  REJECTED: '', // durum adıyla aynı olanlarda yalnız zaman ("Reddedildi · 14 gün önce")
  INACTIVE: 'Pasife alındı',
  COMPLETED: '',
  REMOVED: '',
}

/** Durum noktası (renkler değişkenden, karar #36) */
const DOT: Record<OwnerTabStatus, string> = {
  DRAFT: 'bg-muted-foreground/50',
  PENDING_REVIEW: 'bg-warning',
  PUBLISHED: 'bg-success',
  REJECTED: 'bg-destructive',
  INACTIVE: 'bg-muted-foreground/50',
  COMPLETED: 'bg-info',
  REMOVED: 'bg-destructive',
}
const STATUS_TEXT: Partial<Record<OwnerTabStatus, string>> = {
  PUBLISHED: 'text-success-strong',
  PENDING_REVIEW: 'text-warning-strong',
  REJECTED: 'text-destructive-strong',
  REMOVED: 'text-destructive-strong',
  COMPLETED: 'text-info-strong',
}

/** Formu açan düğmenin adı (diğer düzenlenebilir durumlarda "Düzenle") */
const EDIT_LABEL: Partial<Record<OwnerTabStatus, string>> = { DRAFT: 'Devam et', REJECTED: 'Düzenle ve gönder' }

/** Düğme sırası: pasif ilanda ana işlem "Yeniden yayına al", yayındakinde en sık işlem "Tamamlandı" (satıldı) */
const BUTTON_ORDER: OwnerAction[] = ['SUBMIT', 'COMPLETE', 'DEACTIVATE']

export function ListingCard({ listing: l, onAction }: { listing: MyListingListItem; onAction: (action: OwnerAction) => void }) {
  const allowed = ownerActionsFor(l.status)
  // Taslak / reddedilen ilan formda düzeltilip oradan gönderilir: olduğu gibi göndermek aynı ret sebebini tekrarlar
  const fixInForm = l.status === 'DRAFT' || l.status === 'REJECTED'
  const buttons = BUTTON_ORDER.filter((a) => allowed.includes(a) && !(a === 'SUBMIT' && fixInForm))
  const editHref = l.status === 'DRAFT' ? `/ilan-ver/${l.id}` : canOwnerEdit(l.status) ? `/ilanlarim/${l.id}/duzenle` : null
  const href = l.status === 'PUBLISHED' ? listingHref(l.number) : l.status === 'PENDING_REVIEW' ? `/ilan-ver/${l.id}` : editHref
  const date = l.status === 'PUBLISHED' && l.publishedAt ? l.publishedAt : l.status === 'DRAFT' ? l.updatedAt : l.statusChangedAt
  const title = l.title || 'Başlıksız ilan'
  // Ana işlem: koyu düğme (formda düzelt, pasifte yeniden yayına al); yoksa çerçeveli
  const primarySubmit = buttons.includes('SUBMIT')
  const editDark = fixInForm

  return (
    <article className="group/card grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 px-4 py-4.5 transition-colors hover:bg-muted/25 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-x-5 sm:px-5 md:grid-cols-[8rem_minmax(0,1fr)_11rem]">
      <Cover listing={l} href={href} />

      <div className="min-w-0">
        <p className="truncate text-[0.78rem] text-muted-foreground">
          <span className="tabular-nums">No {l.number}</span>
          <span aria-hidden> · </span>
          {l.categoryPath ?? 'Kategori seçilmedi'}
        </p>
        <h3 className="mt-0.5 line-clamp-2 text-[0.97rem] leading-snug font-semibold break-words">
          {href ? (
            <Link to={href} className="hover:text-primary hover:underline focus-visible:underline focus-visible:outline-none">
              {title}
            </Link>
          ) : (
            title
          )}
        </h3>
        <p
          className={cn(
            'mt-1 font-bold tracking-tight tabular-nums',
            l.price === null ? 'text-sm font-medium text-muted-foreground' : 'text-[1.06rem]',
          )}
        >
          {formatPrice(l.price, l.currency)}
        </p>
        <StockControl listing={l} />
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted-foreground">
          <i aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[l.status])} />
          <span className={cn('font-semibold text-foreground/80', STATUS_TEXT[l.status])}>{LISTING_STATUS_LABELS[l.status]}</span>
          <span aria-hidden>·</span>
          <span>
            {DATE_LABEL[l.status] && `${DATE_LABEL[l.status]} `}
            <time dateTime={date} title={formatDateTime(date)}>
              {formatRelative(date)}
            </time>
          </span>
        </p>
        <Activity listing={l} />
      </div>

      <StatusNote listing={l} className="col-span-2 mt-3 sm:col-span-1 sm:col-start-2" />

      {/* İşlemler: telefonda satırın altında (ana işlem + ⋯), geniş ekranda sağ sütun */}
      <div className="col-span-2 mt-3.5 flex items-center gap-2 md:col-span-1 md:col-start-3 md:row-span-2 md:row-start-1 md:mt-0 md:flex-col md:items-stretch md:gap-2.25">
        {editHref && (
          <Link to={editHref} className={cn(editDark ? BTN_DARK : BTN_LINE, 'max-md:flex-1', primarySubmit && 'max-md:hidden')}>
            {EDIT_LABEL[l.status] ?? 'Düzenle'}
          </Link>
        )}
        {l.status === 'PENDING_REVIEW' && (
          <Link to={`/ilan-ver/${l.id}`} className={cn(BTN_LINE, 'max-md:flex-1')}>
            Görüntüle
          </Link>
        )}
        {buttons.map((a) => (
          <button
            key={a}
            type="button"
            onClick={() => onAction(a)}
            className={cn(a === 'SUBMIT' ? BTN_DARK : BTN_LINE, a === 'SUBMIT' ? 'max-md:flex-1' : 'max-md:hidden')}
          >
            {actionMeta(a, l.status).label}
          </button>
        ))}
        <MoreMenu
          listing={l}
          // Telefonda göze görünmeyen işlemler menüde
          mobileActions={buttons.filter((a) => a !== 'SUBMIT')}
          mobileEdit={primarySubmit ? editHref : null}
          canDelete={allowed.includes('DELETE')}
          onAction={onAction}
        />
      </div>
    </article>
  )
}

/** Satış özeti (karar #86) ve cevap bekleyen sorular (karar #82): satıcının ilgilenmesi gereken şeyler */
function Activity({ listing: l }: { listing: MyListingListItem }) {
  const { sold, openOrders } = l.sales
  const questions = l.pendingQuestions > 0 && l.status === 'PUBLISHED' && l.categoryActive ? l.pendingQuestions : 0
  if (!sold && !openOrders && !questions) return null
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem]">
      {(sold > 0 || openOrders > 0) && (
        <Link
          to={openOrders ? '/satislarim' : '/satislarim?sekme=tumu'}
          className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
        >
          <PackageIcon className="size-3.75 shrink-0" aria-hidden />
          {sold > 0 && `${sold} satıldı`}
          {sold > 0 && openOrders > 0 && ' · '}
          {openOrders > 0 && `${openOrders} sipariş bekliyor`}
        </Link>
      )}
      {questions > 0 && (
        <Link
          to={`${listingHref(l.number)}#soru-ve-cevap`}
          className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
        >
          <MessageCircleQuestionMarkIcon className="size-3.75 shrink-0" aria-hidden />
          {questions} soru cevap bekliyor
        </Link>
      )}
    </p>
  )
}

function MoreMenu({
  listing: l,
  mobileActions,
  mobileEdit,
  canDelete,
  onAction,
}: {
  listing: MyListingListItem
  mobileActions: OwnerAction[]
  mobileEdit: string | null
  canDelete: boolean
  onAction: (a: OwnerAction) => void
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
        <Button
          variant="ghost"
          size="icon-lg"
          className="shrink-0 text-muted-foreground max-md:ml-auto md:-mr-1 md:-mb-2 md:h-7 md:self-end"
        >
          <EllipsisIcon aria-hidden />
          <span className="sr-only">Diğer işlemler: {l.title || `ilan ${l.number}`}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {mobileEdit && (
          <DropdownMenuItem asChild className="py-2 md:hidden">
            <Link to={mobileEdit}>Düzenle</Link>
          </DropdownMenuItem>
        )}
        {mobileActions.map((a) => (
          <DropdownMenuItem key={a} onSelect={() => onAction(a)} className="py-2 md:hidden">
            {actionMeta(a, l.status).label}
          </DropdownMenuItem>
        ))}
        {(mobileEdit || mobileActions.length > 0) && <DropdownMenuSeparator className="md:hidden" />}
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
            <DropdownMenuItem variant="destructive" onSelect={() => onAction('DELETE')} className="py-2">
              <Trash2Icon aria-hidden />
              İlanı sil
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Cover({ listing: l, href }: { listing: MyListingListItem; href: string | null }) {
  // Listelerde görünmeyen ilanın kapağı soluk: tek bakışta "yayında değil" anlaşılsın
  const muted = l.status === 'INACTIVE' || l.status === 'COMPLETED' || l.status === 'REMOVED' || l.status === 'REJECTED'
  const img = (
    <span className="grid aspect-square w-full place-items-center overflow-hidden rounded-md bg-muted">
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
        <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
      )}
    </span>
  )
  return href ? (
    <Link to={href} tabIndex={-1} aria-hidden className="self-start sm:row-span-2">
      {img}
    </Link>
  ) : (
    <div className="self-start sm:row-span-2">{img}</div>
  )
}

/** Yalnız gerçekten gereken not: ret ve kaldırma gerekçesi, kapanan kategori */
function StatusNote({ listing: l, className }: { listing: MyListingListItem; className?: string }) {
  if (l.status === 'REJECTED')
    return (
      <Note className={className} tone="err" icon={TriangleAlertIcon} title="Moderatör düzeltme istedi">
        {l.statusReason}
      </Note>
    )
  if (l.status === 'REMOVED')
    return (
      <Note className={className} tone="mute" icon={BanIcon} title="Moderatör bu ilanı yayından kaldırdı">
        {l.statusReason}
      </Note>
    )
  if (l.status === 'PUBLISHED' && !l.categoryActive)
    return (
      <Note className={className} tone="warn" icon={TriangleAlertIcon} title="Kategorisi kapatıldı">
        İlan şu an kimseye görünmüyor; düzenleyip yeni bir kategori seçin.
      </Note>
    )
  return null
}

const NOTE_TONES = {
  err: 'bg-destructive-soft text-destructive-strong ring-destructive/20 [&>svg]:text-destructive',
  warn: 'bg-warning-soft text-warning-strong ring-warning/20 [&>svg]:text-warning',
  mute: 'bg-muted text-foreground ring-border [&>svg]:text-muted-foreground',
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
  children?: React.ReactNode
}) {
  return (
    <div className={cn('flex gap-2.5 rounded-md px-3.5 py-2.5 text-sm ring-1 ring-inset', NOTE_TONES[tone], className)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        {children && <p className="mt-0.5 text-[0.8125rem] break-words whitespace-pre-line">{children}</p>}
      </div>
    </div>
  )
}
