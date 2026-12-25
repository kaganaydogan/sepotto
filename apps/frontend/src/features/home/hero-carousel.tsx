import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from 'lucide-react'
import type { CategoryOption } from '@sepotto/shared'
import { searchHref } from '@/features/catalog/queries'
import { useMenuBand } from '@/app/layouts/menu-band'
import { Button } from '@/components/ui/button'
import { IntroFilm } from '@/features/intro/intro-film'
import { warmCover } from '@/features/intro/opening'
import { BRAND } from '@/lib/brand'
import roomLg from './images/vitrin-oda-lg.webp'
import roomSm from './images/vitrin-oda-sm.webp'
import laptopLg from './images/vitrin-laptop-lg.webp'
import laptopSm from './images/vitrin-laptop-sm.webp'
import bikeLg from './images/vitrin-bisiklet-lg.webp'
import bikeSm from './images/vitrin-bisiklet-sm.webp'
import filmThumb from './images/kesfet-kulaklik.webp'
import filmRoom from './images/kesfet-oda.webp'

/** Açılışta ilk fotoğraf en çok bu kadar beklenir (ms); yüklenemese de vitrin çalışır */
const OPENING_LIMIT = 2500
/** Bir slaytın ekranda kalma süresi (ms) */
const STAY = 7000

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
    image: { lg: roomLg, sm: roomSm, alt: 'Gün ışığı alan odada okuma koltuğu' },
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
    image: { lg: bikeLg, sm: bikeSm, alt: 'Beyaz duvarın önünde bakır rengi bisiklet' },
    category: 'Bisiklet',
    label: 'Bisikletlere git',
  },
]

/**
 * Ana sayfanın vitrini (karar #67, #76; yeni görünüm #99): büyük fotoğraf, yazı tarafında sitenin açık
 * bandına erir (telefonda altı). Slaytlar yerinde yumuşakça değişir, gelen fotoğraf hafif yakından yerine
 * oturur. Fare yazının üstündeyken, odak içindeyken, sekme arkadayken ya da vitrin ekranda değilken durur; kendiliğinden değişen
 * içerik durdurulabilmelidir (erişilebilirlik): kapsüldeki düğme. Windows'un "animasyon" ayarına bakmaz (karar #60).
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
  const [at, move] = useState(0)
  const [stopped, setStopped] = useState(false)
  const [held, setHeld] = useState(false)
  const [film, setFilm] = useState(false)
  const filmButton = useRef<HTMLButtonElement>(null)
  const onScreen = useOnScreen(ref)
  useMenuBand(ref)
  const firstPhoto = useRef<HTMLImageElement>(null)
  const entered = useEntered(firstPhoto, opening)
  const [loaded, setLoaded] = useState(!opening)
  const many = slides.length > 1
  const current = at % slides.length

  useEffect(() => {
    if (!many || stopped || held || film || !onScreen || !entered) return
    const timer = setTimeout(() => move((current + 1) % slides.length), STAY)
    return () => clearTimeout(timer)
  }, [current, many, stopped, held, film, onScreen, entered, slides.length])

  return (
    <section ref={ref} aria-label="Öne çıkanlar" className="home-hero">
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
              <h2 className="home-hero-title">{s.title}</h2>
              <p className="mt-4 mb-7 max-w-[32ch] text-[1.06rem] text-muted-foreground">{s.text}</p>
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
              {/* Tanıtım filmi (karar #99). WebGL 2 ile çizilir; tarayıcıda yoksa bağlantısı da yoktur. */}
              {i === 0 && 'WebGL2RenderingContext' in window && (
                <button
                  ref={filmButton}
                  type="button"
                  onClick={() => setFilm(true)}
                  onPointerEnter={warmCover}
                  onFocus={warmCover}
                  className="home-film"
                  data-open={film || undefined}
                  data-still={stopped || !onScreen || film || undefined}
                >
                  <img src={filmRoom} alt="" width={640} height={153} className="home-film-room" />
                  <span className="home-film-thumb">
                    <img src={filmThumb} alt="" width={144} height={144} />
                  </span>
                  <span>{BRAND.name}’yu keşfet</span>
                  <ArrowRightIcon aria-hidden />
                </button>
              )}
            </div>
          ))}
          {/* Yer tutucu: henüz gösterilmeyen slaytlar da yazı alanının yüksekliğine katılır. Kategori sayıları gelip yeni slayt
              eklenince (telefonda başlığı iki satır olan) alan uzamaz, aşağıdaki içerik itilmez (CLS). Görünmez ve odaklanamaz. */}
          {SLIDES.filter((s) => !slides.some((x) => x.title === s.title)).map((s) => (
            <div key={s.title} className="home-hero-slide" aria-hidden inert>
              <p className="home-hero-title">{s.title}</p>
              <p className="mt-4 mb-7 max-w-[32ch] text-[1.06rem]">{s.text}</p>
              <div className="h-12" />
            </div>
          ))}
        </div>

        {/* İlk fotoğraf inene kadar yerinde onun minik, bulanık hâli durur (home.css; boş alan görünmez) */}
        <div className="home-hero-photos" data-loaded={loaded || undefined}>
          {slides.map((s, i) => (
            <img
              key={s.title}
              ref={i === 0 ? firstPhoto : undefined}
              onLoad={i === 0 ? () => setLoaded(true) : undefined}
              src={s.image.lg}
              // Değişirse home-preload.ts'teki ön yükleme de değişmeli
              srcSet={`${s.image.sm} 800w, ${s.image.lg} 1600w`}
              sizes="(min-width: 48rem) 70vw, 125vw"
              width={1600}
              height={992}
              alt={s.image.alt}
              aria-hidden={i !== current || undefined}
              loading={i === 0 ? 'eager' : 'lazy'}
              fetchPriority={i === 0 ? 'high' : 'low'}
              decoding={i === 0 ? 'sync' : 'async'}
              data-state={i === current && entered ? 'on' : 'off'}
            />
          ))}
        </div>
        <div className="home-hero-shade" aria-hidden />

        {many && (
          <div className="home-hero-nav home-rise">
            <button type="button" aria-label="Önceki" onClick={() => move((current - 1 + slides.length) % slides.length)}>
              <ChevronLeftIcon aria-hidden />
            </button>
            <button type="button" aria-label={stopped ? 'Kaymayı sürdür' : 'Kaymayı duraklat'} onClick={() => setStopped((v) => !v)}>
              {stopped ? <PlayIcon aria-hidden /> : <PauseIcon aria-hidden />}
            </button>
            <button type="button" aria-label="Sonraki" onClick={() => move((current + 1) % slides.length)}>
              <ChevronRightIcon aria-hidden />
            </button>
          </div>
        )}
      </div>
      {film && <IntroFilm opener={filmButton} onClose={() => setFilm(false)} />}
    </section>
  )
}

/** Açılış hareketi başlasın mı? Fotoğraf yüklenip bir kez çizildikten sonra (yoksa hareket boş alanda oynar) */
function useEntered(photo: React.RefObject<HTMLImageElement | null>, opening: boolean) {
  const [entered, setEntered] = useState(!opening)
  // Önceden inmiş fotoğraf (home-preload.ts, tarayıcı belleği) ilk karede doğrudan görünür, bulanık hâli hiç çıkmaz
  useLayoutEffect(() => {
    const img = photo.current
    if (!img?.complete || img.naturalWidth === 0) return
    img.setAttribute('data-instant', '')
    // oxlint-disable-next-line react/set-state-in-effect -- fotoğrafın inip inmediği ancak ekrana kurulunca bilinir; ilk çizimden önce
    setEntered(true)
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => img.removeAttribute('data-instant')))
    return () => {
      cancelAnimationFrame(frame)
      img.removeAttribute('data-instant')
    }
  }, [photo])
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
