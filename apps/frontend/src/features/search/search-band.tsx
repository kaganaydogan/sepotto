import { Fragment, useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { ChevronLeftIcon } from 'lucide-react'
import type { CategoryOption } from '@sepotto/shared'
import { useMenuBand } from '@/app/layouts/menu-band'
import { cn } from '@/lib/utils'
import { findCategory, searchPageHref, withFilter, type SearchFilters } from './search-params'
import { useCountUp } from './search-motion'

/**
 * İlan Ara'nın başı (karar #71): açık nane → krem vitrin bandı. Konum, kelime kelime yükselen başlık, "● 21 ilan yayında" / "● 3 sonuç"
 * (sayı sayarak değişir). Telefonda altında kategori kısa yolu (masaüstünde kategoriler sol sütunda).
 */
export function SearchBand({
  filters,
  title,
  total,
  categories,
  counts,
}: {
  filters: SearchFilters
  title: string
  total: number | undefined
  categories: CategoryOption[] | undefined
  /** Kategori → ilan sayısı (kategori süzgeci dışındakilere göre); yüklenirken yok */
  counts: Record<string, number> | undefined
}) {
  const shown = useCountUp(total)
  // Kelime aranınca (ya da hiç ilan çıkmayınca) sayı sonuç sayısıdır, vitrindeki ilan sayısı değil
  const unit = filters.q || total === 0 ? 'sonuç' : 'ilan yayında'
  const ref = useRef<HTMLElement>(null)
  useMenuBand(ref)
  const selected = findCategory(categories, filters.kategori)
  const href = (kategori: string | undefined) => searchPageHref(withFilter(filters, { kategori }))

  return (
    <section ref={ref} aria-label="Arama başlığı" className="search-band">
      <Glow />
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-7">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
          <div className="min-w-0">
            <nav aria-label="Konum" className="mb-1.5 hidden text-[0.8rem] text-muted-foreground sm:block">
              <ol className="flex flex-wrap gap-1.5">
                <li>
                  <Link to="/" className="hover:text-foreground hover:underline">
                    Ana sayfa
                  </Link>
                </li>
                <li aria-hidden>›</li>
                {selected ? (
                  <>
                    <li>
                      <Link to={href(undefined)} preventScrollReset className="hover:text-foreground hover:underline">
                        İlanlar
                      </Link>
                    </li>
                    <li aria-hidden>›</li>
                    {selected.child && (
                      <>
                        <li>
                          <Link to={href(selected.main.id)} preventScrollReset className="hover:text-foreground hover:underline">
                            {selected.main.name}
                          </Link>
                        </li>
                        <li aria-hidden>›</li>
                      </>
                    )}
                    <li aria-current="page">{selected.child?.name ?? selected.main.name}</li>
                  </>
                ) : (
                  <li aria-current="page">{filters.q ? 'Arama' : 'İlanlar'}</li>
                )}
              </ol>
            </nav>
            {/* Başlık değişince kelimeler yeniden yükselir (key) */}
            <h1 key={title} className="text-[1.75rem] leading-[1.08] font-semibold tracking-[-0.032em] break-words sm:text-[2.4rem]">
              {/* Boşluk kelime kutusunun DIŞINDA: kutunun içinde kalırsa satır sonu gibi yutulur ("Tümilanlar") */}
              {title.split(' ').map((word, i) => (
                <Fragment key={i}>
                  {i > 0 && ' '}
                  <span className="search-word">
                    <span style={{ animationDelay: `${i * 80}ms` }}>{word}</span>
                  </span>
                </Fragment>
              ))}
            </h1>
          </div>
          {/* Ekran okuyucu yalnız son sayıyı duyar (sayarken her ara değeri okumasın); gözle görülen sayı sayarak gelir */}
          <p className="flex items-center gap-2 text-sm whitespace-nowrap text-muted-foreground sm:text-[0.95rem]">
            <span aria-hidden className="search-live" />
            <span aria-live="polite" className="sr-only">
              {total === undefined ? 'Aranıyor…' : `${total.toLocaleString('tr-TR')} ${unit}`}
            </span>
            <span aria-hidden className="flex items-center gap-2">
              {shown === undefined ? (
                'Aranıyor…'
              ) : (
                <>
                  <b className="text-[1.35rem] font-semibold tracking-tight text-primary tabular-nums sm:text-[1.6rem]">
                    {shown.toLocaleString('tr-TR')}
                  </b>{' '}
                  {unit}
                </>
              )}
            </span>
          </p>
        </div>

        {/* Telefon/tablet: kategori kısa yolu (çekmeceyi açmadan alt kategoriye geçilir) */}
        {categories && counts && (
          <nav aria-label="Kategori kısa yolu" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:hidden">
            {selected ? (
              <>
                <Chip to={href(undefined)}>
                  <ChevronLeftIcon className="-ml-1 size-4" aria-hidden />
                  Tümü
                </Chip>
                <Chip to={href(selected.main.id)} active={!selected.child} count={counts[selected.main.id]}>
                  {selected.main.name}
                </Chip>
                {selected.main.children
                  .filter((c) => counts[c.id] || selected.child?.id === c.id)
                  .map((c) => (
                    <Chip key={c.id} to={href(c.id)} active={selected.child?.id === c.id} count={counts[c.id]}>
                      {c.name}
                    </Chip>
                  ))}
              </>
            ) : (
              categories
                .filter((c) => counts[c.id])
                .map((c) => (
                  <Chip key={c.id} to={href(c.id)} count={counts[c.id]}>
                    {c.name}
                  </Chip>
                ))
            )}
          </nav>
        )}
      </div>
    </section>
  )
}

function Chip({ to, active, count, children }: { to: string; active?: boolean; count?: number; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      preventScrollReset
      aria-current={active ? 'true' : undefined}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
        active ? 'bg-foreground text-background' : 'bg-card/75 ring-1 ring-primary/15 hover:bg-card',
      )}
    >
      {children}
      {count !== undefined && <span className="text-xs opacity-60 tabular-nums">{count}</span>}
    </Link>
  )
}

/** İmleci yumuşakça izleyen parıltı; dokunmatikte kendi kendine dolaşır. Bant görünmezken durur (pil ve hız). */
function Glow() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const glow = ref.current
    const band = glow?.parentElement
    if (!glow || !band) return
    let x = 0.8
    let y = 0.3
    let goal: { x: number; y: number } | null = null
    let frame = 0
    const loop = (t: number) => {
      const gx = goal?.x ?? 0.65 + Math.sin(t / 5200) * 0.3
      const gy = goal?.y ?? 0.5 + Math.cos(t / 4100) * 0.5
      x += (gx - x) * 0.06
      y += (gy - y) * 0.06
      glow.style.transform = `translate(${x * band.clientWidth}px, ${y * band.clientHeight}px)`
      frame = requestAnimationFrame(loop)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const r = band.getBoundingClientRect()
      goal = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
    }
    const leave = () => (goal = null)
    band.addEventListener('pointermove', move)
    band.addEventListener('pointerleave', leave)
    const seen = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(frame)
      if (e.isIntersecting) frame = requestAnimationFrame(loop)
    })
    seen.observe(band)
    return () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
      band.removeEventListener('pointermove', move)
      band.removeEventListener('pointerleave', leave)
    }
  }, [])
  return <span ref={ref} aria-hidden className="search-glow" />
}
