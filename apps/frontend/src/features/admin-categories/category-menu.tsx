import { ArrowUpRightIcon, CreditCardIcon, FolderInputIcon, PencilIcon } from 'lucide-react'
import type { AdminCategoryNode } from '@sepotto/shared'
import { useCan } from '@/features/admin/can'
import type { useDeskDialogs } from '@/features/admin/desk'
import { categorySearchHref } from '@/features/search/search-params'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { CategoryNameDialog, ConfirmDialog, InstallmentsDialog, MoveCategoryDialog } from './dialogs'
import { MoreMenu, ToggleItem } from './parts'
import { useSetCategoryActive } from './queries'
import { categoryStatusCopy } from './status-copy'

/** Kategorinin işlemleri; yetkisi olmayanın satırı görünmez (karar #104), hiçbiri yoksa menü de */
export function CategoryMenu({
  category: c,
  parent,
  childCount = 0,
  dialogs,
  plain,
}: {
  category: AdminCategoryNode
  /** Ana kategoride null */
  parent: { isActive: boolean; maxInstallments: number | null } | null
  childCount?: number
  dialogs: ReturnType<typeof useDeskDialogs>
  plain?: boolean
}) {
  const may = useCan()
  const setActive = useSetCategoryActive()
  const parentActive = parent?.isActive ?? true
  const onSite = c.isActive && parentActive
  if (!onSite && !may('category.edit') && !may('category.toggle') && !may('category.installments')) return null
  return (
    <MoreMenu label={c.name} plain={plain}>
      {may('category.edit') && (
        <DropdownMenuItem
          onSelect={() => dialogs.show((close) => <CategoryNameDialog mode={{ kind: 'rename', category: c }} onClose={close} />)}
        >
          <PencilIcon aria-hidden /> Yeniden adlandır
        </DropdownMenuItem>
      )}
      {may('category.edit') && parent && (
        <DropdownMenuItem onSelect={() => dialogs.show((close) => <MoveCategoryDialog category={c} onClose={close} />)}>
          <FolderInputIcon aria-hidden /> Taşı
        </DropdownMenuItem>
      )}
      {may('category.installments') && (
        <DropdownMenuItem
          onSelect={() =>
            dialogs.show((close) => <InstallmentsDialog category={c} parentLimit={parent?.maxInstallments ?? null} onClose={close} />)
          }
        >
          <CreditCardIcon aria-hidden /> Taksit sınırı
        </DropdownMenuItem>
      )}
      {onSite && (
        <DropdownMenuItem asChild>
          <a href={categorySearchHref(c.id)} target="_blank" rel="noopener noreferrer">
            <ArrowUpRightIcon aria-hidden /> Sitede aç
            <span className="sr-only"> (yeni sekmede)</span>
          </a>
        </DropdownMenuItem>
      )}
      {may('category.toggle') && (
        <>
          <DropdownMenuSeparator />
          <ToggleItem
            isActive={c.isActive}
            onSelect={() =>
              dialogs.show((close) => (
                <ConfirmDialog
                  copy={categoryStatusCopy({ ...c, parentActive, childCount })}
                  run={() => setActive.mutateAsync({ id: c.id, active: !c.isActive })}
                  onClose={close}
                />
              ))
            }
          />
        </>
      )}
    </MoreMenu>
  )
}
