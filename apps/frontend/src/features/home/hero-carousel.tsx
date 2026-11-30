import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { PauseIcon, PlayIcon } from 'lucide-react'
import type { CategoryOption } from '@sepotto/shared'
import { searchHref } from '@/features/catalog/queries'
import { useMenuBand } from '@/app/layouts/menu-band'
import { Button } from '@/components/ui/button'
import { BRAND } from '@/lib/brand'
import sofaLg from './images/vitrin-koltuk-lg.webp'
import sofaSm from './images/vitrin-koltuk-sm.webp'
import laptopLg from './images/vitrin-laptop-lg.webp'
import laptopSm from './images/vitrin-laptop-sm.webp'
import bikeLg from './images/vitrin-bisiklet-lg.webp'
import bikeSm from './images/vitrin-bisiklet-sm.webp'

/** Açılışta ilk fotoğraf en çok bu kadar beklenir (ms); yüklenemese de vitrin çalışır */
const OPENING_LIMIT = 2500
/** Bir slaytın ekranda kalma süresi (ms); kayma süresi home.css'te */
const STAY = 6000

interface Slide {
  title: string
  text: string
  image: { lg: string; sm: string; alt: string }
  /** Yalnız bu kategoride yayında ilan varsa gösterilir (ana ya da alt kategori adı) */
  category?: string
  label: string
}

const SLIDES: Slide[] = [
  {
    title: `${BRAND.slogan}.`,
    text: 'Doğrulanmış üyelerden, incelenmiş ilanlar.',
    image: { lg: sofaLg, sm: sofaSm, alt: 'Aydınlık odada yeşil kadife koltuk' },
    label: 'Ürünleri incele',
  },
  {
    title: 'Masanı kurmanın daha akıllı yolu.',
    text: 'Bilgisayar, telefon ve aksesuarlarda yeni ilanlar.',
    image: { lg: laptopLg, sm: laptopSm, alt: 'Ahşap masada dizüstü bilgisayar' },
    category: 'Elektronik',
    label: 'Elektroniğe git',
  },
  {
    title: 'Yola bugün çık.',
    text: 'Şehir ve yol bisikletlerinde yeni ilanlar.',
    image: { lg: bikeLg, sm: bikeSm, alt: 'Duvara yaslı yol bisikleti' },
    category: 'Bisiklet',
    label: 'Bisikletlere git',
  },
]

/**
 * Ana sayfanın vitrini (karar #67; zemin açık vitrin bandı, karar #76): yazı düz zeminde, fotoğraf yanında. Açılışta (`opening`) ilk fotoğraf yüklenince sağdan
 * kayarak girer. Sonra fotoğraflar kendiliğinden kayar; fare yazının
 * üstündeyken, odak içindeyken, sekme arkadayken ya da vitrin ekranda değilken durur. Kayan içerik durdurulabilmelidir
 * (erişilebilirlik): fotoğrafın köşesindeki küçük düğme. Windows'un "animasyon" ayarına bakmaz (karar #60).
 */
export function HeroCarousel({
  categories,
  counts,
  opening,
}: {
  categories: CategoryOption[]
  counts: Record<string, number>
  opening: boolean
}) {
  const all = categories.flatMap((c) => [c, ...c.children])
  const slides = SLIDES.flatMap((s) => {
    if (!s.category) return [{ ...s, to: '/ilanlar' }]
    const found = all.find((c) => c.name === s.category && counts[c.id])
    return found ? [{ ...s, to: searchHref({ kategori: found.id }) }] : []
  })
  const ref = useRef<HTMLElement>(null)
  const [{ at, from }, move] = useState({ at: 0, from: -1 })
  const [stopped, setStopped] = useState(false)
  const [held, setHeld] = useState(false)
  const onScreen = useOnScreen(ref)
  useMenuBand(ref)
  const firstPhoto = useRef<HTMLImageElement>(null)
  const entered = useEntered(firstPhoto, opening)
  const many = slides.length > 1
  const current = at % slides.length

  useEffect(() => {
    if (!many || stopped || held || !onScreen || !entered) return
    const timer = setTimeout(() => move({ at: (current + 1) % slides.length, from: current }), STAY)
    return () => clearTimeout(timer)
  }, [current, many, stopped, held, onScreen, entered, slides.length])

  return (
    <section ref={ref} aria-label="Öne çıkanlar" className="home-hero text-foreground">
      <div className="home-hero-grid">
        <div
          className="home-hero-text home-rise"
          onPointerEnter={(e) => e.pointerType === 'mouse' && setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          {slides.map((s, i) => (
            <div key={s.title} className="home-hero-slide" data-on={i === current || undefined} inert={i !== current}>
              <h2 className="text-[clamp(2rem,3.2vw,3.1rem)] leading-[1.06] font-semibold tracking-tight text-balance">{s.title}</h2>
              <p className="mt-4 mb-7 max-w-[30ch] text-[1.06rem] text-muted-foreground">{s.text}</p>
              <div className="flex flex-wrap gap-3">
                <Button asChild variant="cta" className="h-12 px-6 text-[0.94rem] font-semibold">
                  <Link to={s.to}>{s.label}</Link>
                </Button>
                {i === 0 && (
                  <Button
                    asChild
                    variant="outline"
                    className="h-12 border-foreground/25 bg-transparent px-6 text-[0.94rem] font-semibold text-foreground hover:border-foreground hover:bg-white/50 hover:text-foreground"
                  >
                    <Link to="/ilan-ver">Satış yap</Link>
                  </Button>
                )}
              </div>
            </div>
          ))}
          {/* Yer tutucu: henüz gösterilmeyen slaytlar da yazı alanının yüksekliğine katılır. Kategori sayıları gelip yeni slayt
              eklenince (telefonda başlığı iki satır olan) alan uzamaz, aşağıdaki içerik itilmez (CLS). Görünmez ve odaklanamaz. */}
          {SLIDES.filter((s) => !slides.some((x) => x.title === s.title)).map((s) => (
            <div key={s.title} className="home-hero-slide" aria-hidden inert>
              <p className="text-[clamp(2rem,3.2vw,3.1rem)] leading-[1.06] font-semibold tracking-tight text-balance">{s.title}</p>
              <p className="mt-4 mb-7 max-w-[30ch] text-[1.06rem]">{s.text}</p>
              <div className="h-12" />
            </div>
          ))}
        </div>

        <div className="home-hero-photos">
          {slides.map((s, i) => (
            <img
              key={s.title}
              ref={i === 0 ? firstPhoto : undefined}
              src={s.image.lg}
              srcSet={`${s.image.sm} 800w, ${s.image.lg} 1600w`}
              sizes="(min-width: 48rem) 62vw, 100vw"
              width={1600}
              height={992}
              alt={s.image.alt}
              aria-hidden={i !== current || undefined}
              loading={i === 0 ? 'eager' : 'lazy'}
              fetchPriority={i === 0 ? 'high' : 'auto'}
              decoding="async"
              data-state={i === current && entered ? 'on' : i === from ? 'out' : 'next'}
            />
          ))}
          {many && (
            <button
              type="button"
              aria-label={stopped ? 'Kaymayı sürdür' : 'Kaymayı duraklat'}
              onClick={() => setStopped((v) => !v)}
              className="absolute right-4 bottom-4 grid size-9 place-items-center rounded-full bg-black/45 text-white transition-colors outline-none hover:bg-black/65 focus-visible:ring-3 focus-visible:ring-white"
            >
              {stopped ? <PlayIcon className="size-4" aria-hidden /> : <PauseIcon className="size-4" aria-hidden />}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

/** Açılış kayması başlasın mı? Fotoğraf yüklenip bir kez sağda çizildikten sonra (yoksa hareket boş alanda oynar) */
function useEntered(photo: React.RefObject<HTMLImageElement | null>, opening: boolean) {
  const [entered, setEntered] = useState(!opening)
  useEffect(() => {
    const img = photo.current
    if (entered || !img) return
    let frame = 0
    const start = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setEntered(true))))
    }
    if (img.complete) start()
    img.addEventListener('load', start)
    img.addEventListener('error', start)
    const timer = setTimeout(start, OPENING_LIMIT)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      img.removeEventListener('load', start)
      img.removeEventListener('error', start)
    }
  }, [photo, entered])
  return entered
}

/** Öğe ekranda ve sekme önde mi? */
function useOnScreen(ref: React.RefObject<HTMLElement | null>) {
  const [inView, setInView] = useState(true)
  const [front, setFront] = useState(() => !document.hidden)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
    observer.observe(el)
    const onVisibility = () => setFront(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [ref])
  return inView && front
}
