import { useState } from 'react'
import { AlertTriangleIcon, ArrowLeftIcon, CheckIcon, ChevronRightIcon } from 'lucide-react'
import type { CategoryOption, MyListing } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { findSubcategory } from './form-model'

interface Props {
  categories: CategoryOption[]
  value: string | null
  onChange: (id: string) => void
  /** Kayıtlı ilanın kategorisi (artık seçilemiyorsa adını göstermek için) */
  saved: MyListing['category']
  error?: string
}

/**
 * Kategori seçimi: önce ana kategori, sonra alt kategori (ilan alt kategoriye verilir, karar #31).
 * Seçim yapılınca tek satırlık özet kalır; "Değiştir" ile yeniden açılır.
 */
export function CategoryPicker({ categories, value, onChange, saved, error }: Props) {
  const selected = findSubcategory(categories, value)
  const [editing, setEditing] = useState(!value)
  const [openRoot, setOpenRoot] = useState<string | null>(selected?.root.id ?? null)
  const root = categories.find((c) => c.id === openRoot) ?? null
  const unavailable = !!value && !selected // kayıtlı kategori pasife alınmış

  if (!editing && selected) {
    return (
      <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-3 sm:p-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
          <CategoryIcon name={selected.root.name} className="size-5.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted-foreground">{selected.root.name}</p>
          <p className="truncate font-semibold">{selected.child.name}</p>
        </div>
        <Button type="button" variant="outline" size="lg" onClick={() => setEditing(true)}>
          Değiştir
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {unavailable && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Kayıtlı kategori ({saved?.parentName} › {saved?.name}) artık kullanılmıyor. Lütfen yeni bir kategori seçin.
          </span>
        </p>
      )}
      <div
        className={cn(
          'grid overflow-hidden rounded-xl border sm:grid-cols-2',
          error && 'border-destructive ring-3 ring-destructive/15',
        )}
      >
        {/* Ana kategoriler (telefonda alt kategori açıkken gizlenir) */}
        <div className={cn('border-b sm:border-r sm:border-b-0', root && 'hidden sm:block')}>
          <p className="border-b bg-muted/40 px-4 py-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Ana kategori
          </p>
          <ul className="max-h-80 overflow-y-auto p-1.5">
            {categories.map((c) => {
              const active = c.id === openRoot
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOpenRoot(c.id)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                      active ? 'bg-primary/8 font-semibold text-primary' : 'hover:bg-muted',
                    )}
                  >
                    <CategoryIcon name={c.name} className="size-4.5 shrink-0 text-primary/70" />
                    <span className="flex-1">{c.name}</span>
                    <span className="text-xs text-muted-foreground">{c.children.length}</span>
                    <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>

        {/* Alt kategoriler */}
        <div className={cn(!root && 'hidden sm:block')}>
          <div className="flex items-center gap-2 border-b bg-muted/40 px-2 py-1 sm:px-4 sm:py-2">
            {root && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="sm:hidden"
                aria-label="Ana kategorilere dön"
                onClick={() => setOpenRoot(null)}
              >
                <ArrowLeftIcon aria-hidden />
              </Button>
            )}
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {root ? `${root.name} › Alt kategori` : 'Alt kategori'}
            </p>
          </div>
          {root ? (
            <ul className="max-h-80 overflow-y-auto p-1.5">
              {root.children.map((child) => {
                const active = child.id === value
                return (
                  <li key={child.id}>
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        onChange(child.id)
                        setEditing(false)
                      }}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                        active ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
                      )}
                    >
                      <span className="flex-1 font-medium">{child.name}</span>
                      {child.fields.length > 0 && (
                        <span
                          className={cn('hidden max-w-[55%] truncate text-xs md:block', active ? 'text-primary-foreground/75' : 'text-muted-foreground')}
                        >
                          {child.fields.map((f) => f.label).join(', ')}
                        </span>
                      )}
                      {active && <CheckIcon className="size-4" aria-hidden />}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">Önce soldan bir ana kategori seçin.</p>
          )}
        </div>
      </div>
      {selected && (
        <Button type="button" variant="link" className="h-auto px-0" onClick={() => setEditing(false)}>
          Vazgeç, {selected.child.name} kalsın
        </Button>
      )}
    </div>
  )
}
