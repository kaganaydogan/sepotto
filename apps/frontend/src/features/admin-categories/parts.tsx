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
import { StatusText } from '@/features/admin/list-parts'

/** Kategori yönetimi ekranlarının ortak parçaları. */

/** Her alan türünün simgesi ve rengi (temadan): listede tür bir bakışta anlaşılsın. */
const FIELD_TYPE_STYLE: Record<FieldType, { icon: LucideIcon; tone: string }> = {
  NUMBER: { icon: HashIcon, tone: 'bg-info-soft text-info-strong ring-info/20' },
  SELECT: { icon: ListIcon, tone: 'bg-accent text-accent-foreground ring-primary/20' },
  TEXT: { icon: TypeIcon, tone: 'bg-muted text-foreground/80 ring-border' },
  BOOLEAN: { icon: ToggleRightIcon, tone: 'bg-success-soft text-success-strong ring-success/20' },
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

type CategoryState = 'active' | 'inactive' | 'parentInactive'

/** Kategori durumu: renkli nokta + düz yazı (karar #78; rozet yok). Renk değişkenlerden: koyu temada da okunur. */
const STATE_STYLES: Record<CategoryState, { label: string; text: string; dot: string }> = {
  active: { label: 'Aktif', text: 'text-success-strong', dot: 'bg-success' },
  inactive: { label: 'Pasif', text: 'text-muted-foreground', dot: 'bg-muted-foreground/60' },
  parentInactive: { label: 'Ana kategori pasif', text: 'text-warning-strong', dot: 'bg-warning' },
}

/**
 * Durum yazısı. Alt kategori kendisi aktif ama ana kategorisi pasifse "Ana kategori pasif":
 * yeni ilanda yine seçilemez (karar #32).
 */
export function CategoryStatusText({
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
  return <StatusText dot={s.dot} label={s.label} className={cn('font-medium', s.text, className)} />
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
