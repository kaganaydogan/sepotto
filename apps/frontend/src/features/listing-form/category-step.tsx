import { useEffect, useId, useState } from 'react'
import { AlertTriangleIcon, ArrowRightIcon, CheckIcon, SearchIcon } from 'lucide-react'
import type { CategoryOption, MyListing } from '@sepotto/shared'
import { CategoryIcon } from '@/features/catalog/category-icon-view'
import { categoryPhoto } from '@/features/home/home-images'
import { cn } from '@/lib/utils'
import { suggestCategories } from './category-suggest'
import { findSubcategory } from './form-model'

interface Props {
  categories: CategoryOption[]
  value: string | null
  onChange: (id: string) => void
  /** Kayıtlı ilanın kategorisi (artık seçilemiyorsa adını göstermek için) */
  saved: MyListing['category']
  error?: string
  /** Aramaya hazır yazılacak metin (ana sayfadaki satış kutusundan gelen ürün adı) */
  startQuery?: string
}

/**
 * 1. adım · Kategori (yeni tasarım). İki yol: ürünün adını yazıp öneriden seçmek ya da fotoğraflı ana kategori
 * karosundan alt kategoriye inmek (ilan alt kategoriye verilir, karar #31). Seçim tek tıkla geçmez; alttaki çubukta
 * "Seçilen: … › …" yazar ve "Devam et" ile onaylanır (yanlış kategori seçimini önler).
 */
export function CategoryStep({ categories, value, onChange, saved, error, startQuery = '' }: Props) {
  const selected = findSubcategory(categories, value)
  const [openRoot, setOpenRoot] = useState<string | null>(selected?.root.id ?? null)
  const [query, setQuery] = useState(startQuery)
  const root = categories.find((c) => c.id === openRoot) ?? null
  const suggestions = suggestCategories(categories, query)
  const unavailable = !!value && !selected // kayıtlı kategori pasife alınmış
  const searchId = useId()

  const choose = (rootId: string, childId: string) => {
    setOpenRoot(rootId)
    onChange(childId)
  }

  return (
    <section id="kategori" aria-labelledby="kategori-baslik" className="scroll-mt-24 rounded-lg bg-card p-4 lf-panel ring-1 ring-border sm:p-6">
      <h2 id="kategori-baslik" className="sr-only">
        Kategori
      </h2>
      {unavailable && (
        <p className="mb-5 flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2.5 text-sm text-warning-strong ring-1 ring-warning/20">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            Kayıtlı kategori ({saved?.parentName} › {saved?.name}) artık kullanılmıyor. Lütfen yeni bir kategori seçin.
          </span>
        </p>
      )}

      <label htmlFor={searchId} className="sr-only">
        Ürününüzün adını yazın, kategoriyi önerelim
      </label>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
          aria-describedby={`${searchId}-sonuc`}
          className="peer h-14 w-full rounded-lg border border-input bg-card pr-4 pl-12 text-base transition-[border-color,box-shadow] outline-none hover:border-foreground/60 focus:border-primary focus:ring-4 focus:ring-primary/15 sm:h-15 sm:text-[1.05rem]"
        />
        <Typewriter hidden={query.length > 0} />
      </div>
      <p id={`${searchId}-sonuc`} className="sr-only" aria-live="polite">
        {query.trim().length >= 2 ? (suggestions.length ? `${suggestions.length} kategori önerisi` : 'Öneri bulunamadı') : ''}
      </p>
      {query.trim().length >= 2 && (
        <div className="mt-2 overflow-hidden rounded-lg ring-1 ring-border">
          {suggestions.length ? (
            <ul aria-label="Kategori önerileri">
              {suggestions.map((s, i) => {
                const active = s.childId === value
                return (
                  <li key={s.childId} className="border-b last:border-b-0">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        const r = categories.find((c) => c.children.some((ch) => ch.id === s.childId))
                        if (r) choose(r.id, s.childId)
                      }}
                      style={{ '--lf-n': i } as React.CSSProperties}
                      className={cn(
                        'lf-in group flex w-full items-center justify-between gap-4 px-4 py-3 text-left outline-none hover:bg-primary/[0.05] focus-visible:bg-primary/[0.07]',
                        active && 'bg-primary/[0.07]',
                      )}
                    >
                      <span>
                        <span className="text-muted-foreground">{s.rootName} › </span>
                        <b className="font-semibold">{s.childName}</b>
                      </span>
                      {active ? (
                        <CheckIcon className="size-4 text-primary" aria-hidden />
                      ) : (
                        <ArrowRightIcon className="size-4 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="px-4 py-3 text-sm text-muted-foreground">“{query.trim()}” için öneri yok. Aşağıdan seçin.</p>
          )}
        </div>
      )}

      <p className="mt-6 mb-3.5 flex items-center gap-4 text-[0.72rem] font-semibold tracking-[0.12em] text-muted-foreground uppercase after:h-px after:flex-1 after:bg-border">
        ya da kategoriden seçin
      </p>

      {/* Ana kategoriler: telefonda yana kayar, geniş ekranda ızgara */}
      <div
        role="group"
        aria-label="Ana kategori"
        className={cn(
          '-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] sm:overflow-visible sm:px-0 sm:pb-0',
          error && !root && 'rounded-md ring-2 ring-destructive/40 ring-offset-4',
        )}
      >
        {categories.map((c, i) => {
          const active = c.id === openRoot
          const photo = categoryPhoto(c.name)
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={active}
              onClick={() => setOpenRoot(c.id)}
              style={{ '--lf-n': i, '--lf-delay': '120ms' } as React.CSSProperties}
              className={cn(
                'lf-in group relative isolate aspect-[4/5] w-32 shrink-0 snap-start overflow-hidden rounded-lg text-left text-white outline-none sm:w-auto',
                'lf-tile transition-[transform,box-shadow] duration-500 ease-[cubic-bezier(.22,1,.36,1)] hover:-translate-y-1 focus-visible:ring-4 focus-visible:ring-primary/40',
              )}
            >
              {photo ? (
                <img
                  src={photo}
                  alt=""
                  className={cn(
                    'absolute inset-0 -z-20 size-full object-cover transition-[transform,filter] duration-700 group-hover:scale-[1.07]',
                    openRoot && !active && 'brightness-80 saturate-50',
                  )}
                />
              ) : (
                <span className="absolute inset-0 -z-20 grid place-items-center bg-brand-green">
                  <CategoryIcon name={c.name} className="size-10 text-white/60" />
                </span>
              )}
              <span className="absolute inset-0 -z-10 bg-linear-to-b from-transparent from-35% to-brand-deep/85" aria-hidden />
              <span className="absolute inset-x-3 bottom-3 text-[0.95rem] leading-tight font-semibold">{c.name}</span>
              <span
                className={cn(
                  'absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-primary transition-transform duration-400 ease-[cubic-bezier(.22,1,.36,1)]',
                  active ? 'scale-100' : 'scale-0',
                )}
                aria-hidden
              >
                <CheckIcon className="size-3.5" strokeWidth={3} />
              </span>
            </button>
          )
        })}
      </div>

      {/* Alt kategoriler yumuşakça açılır */}
      <div className={cn('grid transition-[grid-template-rows] duration-500 ease-[cubic-bezier(.22,1,.36,1)]', root ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="overflow-hidden">
          {root && (
            <div
              key={root.id}
              role="group"
              aria-label={`${root.name} alt kategorileri`}
              className={cn('grid grid-cols-2 gap-2 pt-4 sm:grid-cols-3', error && 'rounded-md ring-2 ring-destructive/40 ring-offset-4')}
            >
              {root.children.map((child, i) => {
                const active = child.id === value
                return (
                  <button
                    key={child.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => choose(root.id, child.id)}
                    style={{ '--lf-n': i } as React.CSSProperties}
                    className={cn(
                      'lf-in flex min-h-12 min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-card px-3.5 py-2 text-left leading-tight font-medium transition-colors outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-4',
                      active && 'border-primary bg-primary text-primary-foreground hover:border-primary',
                    )}
                  >
                    <span className="min-w-0 break-words">{child.name}</span>
                    <CheckIcon className={cn('size-4 shrink-0 transition-[opacity,transform] duration-300', active ? 'opacity-100' : 'scale-50 opacity-0')} aria-hidden />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive-strong">
          {error}
        </p>
      )}
    </section>
  )
}

const EXAMPLES = ['iPhone 13 128 GB', 'köşe koltuk', 'dağ bisikleti', 'kamp çadırı', 'deri ceket', 'çamaşır makinesi']

/**
 * Boş arama kutusunda örnekler kendiliğinden yazılıp silinir. Yalnız görünüş içindir (ekran okuyucuya okunmaz);
 * kutunun erişilebilir adı etikettedir. Kutuya odaklanınca kaybolur.
 */
function Typewriter({ hidden }: { hidden: boolean }) {
  const [text, setText] = useState('')
  useEffect(() => {
    if (hidden) return
    let word = 0
    let chars = 0
    let deleting = false
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      if (!deleting && chars === EXAMPLES[word].length) {
        deleting = true
        timer = setTimeout(tick, 1500)
        return
      }
      if (deleting && chars === 0) {
        deleting = false
        word = (word + 1) % EXAMPLES.length
      }
      chars += deleting ? -1 : 1
      // Kelime yukarıda değişmiş olabilir: güncel kelimeden okunur (öncekinin ilk harfi bir an görünmesin)
      setText(EXAMPLES[word].slice(0, chars))
      timer = setTimeout(tick, deleting ? 28 : 65)
    }
    timer = setTimeout(tick, 400)
    return () => clearTimeout(timer)
  }, [hidden])
  if (hidden) return null
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute top-1/2 left-12 -translate-y-1/2 truncate text-base whitespace-nowrap text-muted-foreground peer-focus:hidden sm:text-[1.05rem]"
    >
      Örn. {text}
      <i className="ml-0.5 inline-block h-[1.1em] w-px animate-pulse bg-muted-foreground align-[-0.15em]" />
    </span>
  )
}
