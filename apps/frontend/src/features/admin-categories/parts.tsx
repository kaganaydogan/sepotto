import { ArrowDownIcon, ArrowUpIcon, EllipsisIcon, EyeIcon, EyeOffIcon } from 'lucide-react'
import { DeskButton } from '@/features/admin/desk'
import { Pill } from '@/features/admin/ui'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

/** Kategori yönetimi ekranlarının ortak parçaları (karar #105). */

/**
 * Durum etiketi. Alt kategori kendisi aktif ama ana kategorisi pasifse "Ana kategori pasif": yeni ilanda yine seçilemez (karar #32).
 */
export function CategoryPill({ isActive, parentActive = true }: { isActive: boolean; parentActive?: boolean }) {
  if (!isActive) return <Pill tone="muted">Pasif</Pill>
  return parentActive ? <Pill tone="success">Aktif</Pill> : <Pill tone="warning">Ana kategori pasif</Pill>
}

/** Yukarı / aşağı taşı (karar #34). `label`: ekran okuyucunun okuyacağı ad ("Otomobil kategorisini"). */
export function OrderButtons({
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
    <span className="dk-order-btns">
      <DeskButton
        kind="plain"
        size="sm"
        icon
        disabled={isFirst || busy}
        onClick={() => onMove('up')}
        aria-label={`${label} yukarı taşı`}
        title="Yukarı taşı"
      >
        <ArrowUpIcon aria-hidden />
      </DeskButton>
      <DeskButton
        kind="plain"
        size="sm"
        icon
        disabled={isLast || busy}
        onClick={() => onMove('down')}
        aria-label={`${label} aşağı taşı`}
        title="Aşağı taşı"
      >
        <ArrowDownIcon aria-hidden />
      </DeskButton>
    </span>
  )
}

/** "…" menüsü: satırda çerçevesiz, başlıkta çerçeveli */
export function MoreMenu({ label, plain, children }: { label: string; plain?: boolean; children: React.ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <DeskButton icon kind={plain ? 'plain' : undefined} size={plain ? 'sm' : undefined} aria-label={`${label} için işlemler`}>
          <EllipsisIcon aria-hidden />
        </DeskButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="w-52 p-1.5 [&_[role=menuitem]]:px-2 [&_[role=menuitem]]:py-2">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ToggleItem({ isActive, onSelect }: { isActive: boolean; onSelect: () => void }) {
  return (
    <DropdownMenuItem variant={isActive ? 'destructive' : 'default'} onSelect={onSelect}>
      {isActive ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
      {isActive ? 'Pasife al' : 'Aktifleştir'}
    </DropdownMenuItem>
  )
}
