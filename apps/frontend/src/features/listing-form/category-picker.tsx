import { useState } from 'react'
import { AlertTriangleIcon } from 'lucide-react'
import type { CategoryOption, MyListing } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { categoryPhoto } from '@/features/home/home-images'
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

/** Ana sayfadaki kategori yuvarlağı (karar #67): fotoğraf; fotoğrafı olmayan kategoride simge. */
function CategoryRound({ name, className }: { name: string; className?: string }) {
  const photo = categoryPhoto(name)
  return (
    <span className={cn('grid aspect-square place-items-center overflow-hidden rounded-full bg-muted', className)}>
      {photo ? (
        <img src={photo} alt="" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.07]" />
      ) : (
        <CategoryIcon name={name} className="size-[38%] text-primary/70" />
      )}
    </span>
  )
}

/**
 * Kategori seçimi (ana sayfanın dili): önce ana kategori (fotoğraflı yuvarlaklar), sonra alt kategori (düz
 * düğmeler; ilan alt kategoriye verilir, karar #31). Seçim yapılınca tek satırlık özet kalır; "Değiştir" ile yeniden açılır.
 */
export function CategoryPicker({ categories, value, onChange, saved, error }: Props) {
  const selected = findSubcategory(categories, value)
  const [editing, setEditing] = useState(!value)
  const [openRoot, setOpenRoot] = useState<string | null>(selected?.root.id ?? null)
  const root = categories.find((c) => c.id === openRoot) ?? null
  const unavailable = !!value && !selected // kayıtlı kategori pasife alınmış

  if (!editing && selected) {
    return (
      <div className="flex items-center gap-4">
        <CategoryRound name={selected.root.name} className="size-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{selected.root.name}</p>
          <p className="truncate text-lg font-semibold tracking-tight">{selected.child.name}</p>
        </div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-[0.92rem] font-semibold underline decoration-1 underline-offset-[.28em] hover:text-primary hover:decoration-2"
        >
          Değiştir
        </button>
      </div>
    )
  }

  return (
    <div>
      {unavailable && (
        <p className="mb-5 flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-sm text-warning-strong ring-1 ring-warning/20">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            Kayıtlı kategori ({saved?.parentName} › {saved?.name}) artık kullanılmıyor. Lütfen yeni bir kategori seçin.
          </span>
        </p>
      )}
      {/* Ana kategoriler: telefonda yana kayan sıra, geniş ekranda ızgara */}
      <div
        role="group"
        aria-label="Ana kategori"
        className={cn(
          '-mx-4 flex gap-4 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] sm:overflow-visible sm:px-0',
          error && !root && 'rounded-md ring-2 ring-destructive/40 ring-offset-4',
        )}
      >
        {categories.map((c) => {
          const active = c.id === openRoot
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={active}
              onClick={() => setOpenRoot(c.id)}
              className="group w-20 shrink-0 rounded-md text-center text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:w-auto"
            >
              <CategoryRound
                name={c.name}
                className={cn(
                  'mx-auto mb-2.5 w-full max-w-24 outline-2 outline-offset-3 outline-transparent transition-[outline-color]',
                  active && 'outline-foreground',
                )}
              />
              <span className={cn('block leading-tight', active && 'font-semibold')}>{c.name}</span>
            </button>
          )
        })}
      </div>

      {root && (
        <div key={root.id} className="mt-7 animate-in border-t pt-6 duration-300 fade-in slide-in-from-top-1">
          <p className="mb-3 text-sm font-semibold">{root.name} içinde</p>
          <div role="group" aria-label={`${root.name} alt kategorileri`} className={cn('flex flex-wrap gap-2.5', error && 'rounded-md ring-2 ring-destructive/40 ring-offset-4')}>
            {root.children.map((child) => {
              const active = child.id === value
              return (
                <button
                  key={child.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onChange(child.id)
                    setEditing(false)
                  }}
                  className={cn(
                    'h-11 rounded-md border border-input bg-card px-4 font-medium transition-[border-color,box-shadow] outline-none hover:border-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
                    active && 'border-foreground font-semibold shadow-[inset_0_0_0_1px_var(--color-foreground)]',
                  )}
                >
                  {child.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {selected && (
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="mt-5 text-sm font-semibold underline decoration-1 underline-offset-[.28em] hover:text-primary"
        >
          Vazgeç, {selected.child.name} kalsın
        </button>
      )}
    </div>
  )
}
