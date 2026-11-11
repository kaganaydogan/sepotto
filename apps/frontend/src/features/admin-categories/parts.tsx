import { useState } from 'react'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  HashIcon,
  ListIcon,
  ToggleRightIcon,
  TypeIcon,
  type LucideIcon,
} from 'lucide-react'
import { FIELD_TYPE_LABELS, type FieldType } from '@sepotto/shared'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

/** Kategori yönetimi ekranlarının ortak parçaları. */

/** Her alan türünün simgesi ve rengi: listede tür bir bakışta anlaşılsın. */
const FIELD_TYPE_STYLE: Record<FieldType, { icon: LucideIcon; tone: string }> = {
  NUMBER: { icon: HashIcon, tone: 'bg-sky-50 text-sky-700 ring-sky-600/15' },
  SELECT: { icon: ListIcon, tone: 'bg-violet-50 text-violet-700 ring-violet-600/15' },
  TEXT: { icon: TypeIcon, tone: 'bg-slate-100 text-slate-700 ring-slate-500/15' },
  BOOLEAN: { icon: ToggleRightIcon, tone: 'bg-teal-50 text-teal-700 ring-teal-600/15' },
}

export function FieldTypeIcon({ type, className }: { type: FieldType; className?: string }) {
  const { icon: Icon, tone } = FIELD_TYPE_STYLE[type]
  return (
    <span
      className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset', tone, className)}
      title={FIELD_TYPE_LABELS[type]}
    >
      <Icon className="size-4" aria-hidden />
    </span>
  )
}

/**
 * Hiyerarşi adımı etiketi: "① Ana kategoriler", "② Alt kategoriler", "③ Özel alanlar".
 * Yönetici hangi seviyede çalıştığını her zaman görsün.
 */
export function StepLabel({ step, children, className }: { step: 1 | 2 | 3; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-primary uppercase', className)}>
      {/* Numara süs: ekran okuyucu yalnız başlığı okur */}
      <span
        aria-hidden
        className="flex size-5 items-center justify-center rounded-full bg-primary text-[11px] text-primary-foreground tabular-nums"
      >
        {step}
      </span>
      {children}
    </span>
  )
}

type CategoryState = 'active' | 'inactive' | 'parentInactive'

const STATE_STYLES: Record<CategoryState, { label: string; badge: string; dot: string }> = {
  active: { label: 'Aktif', badge: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20', dot: 'bg-emerald-500' },
  inactive: { label: 'Pasif', badge: 'bg-slate-100 text-slate-700 ring-slate-500/20', dot: 'bg-slate-400' },
  parentInactive: {
    label: 'Ana kategori pasif',
    badge: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    dot: 'bg-amber-500',
  },
}

/**
 * Durum rozeti. Alt kategori kendisi aktif ama ana kategorisi pasifse "Ana kategori pasif":
 * yeni ilanda yine seçilemez (karar #32).
 */
export function CategoryStatusBadge({
  isActive,
  parentActive = true,
  className,
}: {
  isActive: boolean
  parentActive?: boolean
  className?: string
}) {
  const state: CategoryState = !isActive ? 'inactive' : parentActive ? 'active' : 'parentInactive'
  const s = STATE_STYLES[state]
  return (
    <span
      className={cn(
        'inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        s.badge,
        className,
      )}
    >
      <span className={cn('size-1.5 rounded-full', s.dot)} aria-hidden />
      {s.label}
    </span>
  )
}

/**
 * Yukarı / aşağı taşı düğmeleri (karar #34). Klavyeyle ve dokunmatik ekranda da çalışır.
 * `label`: ekran okuyucunun okuyacağı ad ("Otomobil kategorisini yukarı taşı").
 */
export function ReorderButtons({
  label,
  isFirst,
  isLast,
  busy,
  onMove,
}: {
  label: string
  isFirst: boolean
  isLast: boolean
  busy: boolean
  onMove: (direction: 'up' | 'down') => void
}) {
  return (
    <div className="flex shrink-0 items-center">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        disabled={isFirst || busy}
        onClick={() => onMove('up')}
        aria-label={`${label} yukarı taşı`}
        title="Yukarı taşı"
      >
        <ArrowUpIcon />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        disabled={isLast || busy}
        onClick={() => onMove('down')}
        aria-label={`${label} aşağı taşı`}
        title="Aşağı taşı"
      >
        <ArrowDownIcon />
      </Button>
    </div>
  )
}

/**
 * İşlem penceresi: gönderim sürerken (Esc, X, dışarı tıklama ile) kapanmaz.
 * İçerik her açılışta sıfırdan kurulur (önceki hata/değer kalmaz).
 */
export function ActionDialog({
  open,
  onClose,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  className?: string
  children: (lock: { setBusy: (busy: boolean) => void }) => React.ReactNode
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className={cn('gap-5 sm:max-w-md', className)}>{open && children({ setBusy })}</DialogContent>
    </Dialog>
  )
}
