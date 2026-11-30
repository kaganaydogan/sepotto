import { Fragment, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { ArrowRightIcon, CameraIcon, CheckIcon, SearchIcon } from 'lucide-react'
import { ITEM_CONDITION_LABELS, LISTING_TITLE_MAX, formatPrice, type CategoryOption, type SearchListingItem } from '@sepotto/shared'
import { suggestCategories } from '@/features/listing-form/category-suggest'
import { useMenuBand } from '@/app/layouts/menu-band'
import { useLatestListings } from '@/features/search/queries'

/** Kutuda sırayla yazılan örnekler (yer tutucu); kullanıcı yazmaya başlayınca durur */
const EXAMPLES = ['iPhone 13 128 GB', 'çalışma masası', 'dağ bisikleti', 'kamp çadırı', 'deri ceket']
const TITLE_WORDS = [
  ['Kullanmadığın', 'şeyin'],
  ['bir', 'değeri', 'var.'],
]
const STEPS = ['Kategoriyi seç', 'Bilgileri yaz', 'Onaya gönder']

/**
 * Satış şeridi (karar #76): ürünün adı yazılınca önde "ilan taslağı" kartı dolar ve İlan Ver'in kendi öneri motoruyla
 * (`suggestCategories`) kategori önerilir; gönderince İlan Ver aynı başlıkla açılır (`/ilan-ver?baslik=`, misafir girişten sonra
 * aynı yere döner). Arkadaki iki kart sitedeki GERÇEK son ilanlardır (Yeni eklenenler ile aynı sorgu, ek istek yok); yoksa çıkmaz.
 * Hareketler yalnız şerit ekrandayken çalışır (yazıcı, kaydırma ve fare eğimi); hepsi transform/opacity, sayfa yeniden yerleşmez.
 */
export function SellStrip({ categories }: { categories: CategoryOption[] }) {
  const navigate = useNavigate()
  const ref = useRef<HTMLElement>(null)
  const typed = useRef<HTMLSpanElement>(null)
  const [text, setText] = useState('')
  const [focused, setFocused] = useState(false)
  const { seen, visible } = useInView(ref)
  useMenuBand(ref)
  const title = text.trim()
  const hint = suggestCategories(categories, title, 1)[0]
  const latest = useLatestListings()
  const behind = (latest.data?.items ?? []).filter((l) => l.coverThumbUrl && l.price !== null).slice(0, 2)
  const quiet = text !== '' || focused

  // Yer tutucu yazıcı: React'i her harfte yeniden çizdirmez, yalnız bir yazı düğümünü değiştirir
  useEffect(() => {
    const el = typed.current
    if (!el || !visible || quiet) return
    let word = 0
    let length = 0
    let erasing = false
    let timer = 0
    const tick = () => {
      const w = EXAMPLES[word]
      if (!erasing && length === w.length) {
        erasing = true
        timer = window.setTimeout(tick, 1500)
        return
      }
      length += erasing ? -1 : 1
      if (erasing && length === 0) {
        erasing = false
        word = (word + 1) % EXAMPLES.length
      }
      el.textContent = `Örn. ${w.slice(0, length)}`
      timer = window.setTimeout(tick, erasing ? 28 : 65)
    }
    tick()
    return () => clearTimeout(timer)
  }, [visible, quiet])

  // Kaydırınca arka kartlar hafifçe ters yönde kayar; fare şeridin üstündeyken öndeki kart ona doğru eğilir
  useEffect(() => {
    const el = ref.current
    if (!el || !visible) return
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const r = el.getBoundingClientRect()
        const offset = (r.top + r.height / 2 - innerHeight / 2) / innerHeight
        el.style.setProperty('--sell-py', `${(offset * 40).toFixed(1)}px`)
      })
    }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const r = el.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width - 0.5
      const y = (e.clientY - r.top) / r.height - 0.5
      el.style.setProperty('--sell-ry', `${(-10 + x * 10).toFixed(2)}deg`)
      el.style.setProperty('--sell-rx', `${(6 - y * 8).toFixed(2)}deg`)
    }
    const onLeave = () => {
      el.style.removeProperty('--sell-ry')
      el.style.removeProperty('--sell-rx')
    }
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('scroll', onScroll)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerleave', onLeave)
    }
  }, [visible])

  return (
    <section ref={ref} aria-labelledby="satis" className="sell-strip" data-seen={seen || undefined} data-paused={!visible || undefined}>
      <div className="sell-light" aria-hidden />
      <div className="sell-light sell-light-warm" aria-hidden />
      <div className="sell-inner">
        <div className="min-w-0">
          <h2 id="satis" className="sell-title">
            {TITLE_WORDS.map((line, i) => (
              <span key={i} className="block">
                {line.map((w, j) => (
                  // Boşluk kelimenin kutusunun DIŞINDA: inline-block içindeki sondaki boşluk tarayıcıda silinir
                  <Fragment key={w}>
                    {j > 0 && ' '}
                    <span className="sell-word">
                      {/* Sıra: önceki satırların kelimeleri + bu satırdaki yeri */}
                      <span style={{ '--n': TITLE_WORDS.slice(0, i).flat().length + j } as React.CSSProperties}>{w}</span>
                    </span>
                  </Fragment>
                ))}
              </span>
            ))}
          </h2>
          <p className="sell-lead">
            Ne sattığını yaz; kategoriyi biz önerelim. Bilgileri tamamla, moderatör onayından sonra ilanın herkese açılsın. İlan vermek
            ücretsiz.
          </p>
          <form
            aria-label="Satışa başla"
            className="sell-form"
            onSubmit={(e) => {
              e.preventDefault()
              void navigate(title ? `/ilan-ver?baslik=${encodeURIComponent(title)}` : '/ilan-ver')
            }}
          >
            <label htmlFor="ne-satiyorsun" className="sr-only">
              Ne satmak istiyorsun?
            </label>
            <div className="sell-field">
              <SearchIcon className="sell-field-icon" aria-hidden />
              <input
                id="ne-satiyorsun"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                maxLength={LISTING_TITLE_MAX}
                autoComplete="off"
                aria-describedby="satis-oneri"
              />
              {!quiet && <span ref={typed} className="sell-typed" aria-hidden />}
            </div>
            <button type="submit" className="sell-button">
              İlanı başlat
              <ArrowRightIcon aria-hidden />
            </button>
          </form>
          <p id="satis-oneri" role="status" className="sell-hint">
            {hint && (
              <>
                <CheckIcon aria-hidden />
                Kategori önerisi: {hint.rootName} › {hint.childName}
              </>
            )}
          </p>
          <ol className="sell-steps">
            {STEPS.map((s, i) => (
              <li key={s} style={{ '--n': i } as React.CSSProperties}>
                <b>{String(i + 1).padStart(2, '0')}</b>
                {s}
                <i aria-hidden />
              </li>
            ))}
          </ol>
        </div>

        {/* Yalnız göz için: taslak kartının bilgisi yukarıdaki öneri satırında ekran okuyucuya da söylenir */}
        <div className="sell-stack" aria-hidden>
          {behind.map((l, i) => (
            <BehindCard key={l.id} listing={l} side={i === 0 ? 'left' : 'right'} />
          ))}
          <div className="sell-card sell-card-front">
            <div className="sell-face">
              <div className="sell-photo sell-photo-empty">
                <span className="sell-camera">
                  <CameraIcon aria-hidden />
                  Fotoğrafın burada
                </span>
                <span className="sell-badge sell-badge-draft">Taslak</span>
              </div>
              <div className="sell-body">
                <small className="sell-eyebrow">İlan taslağın</small>
                <span className="sell-skeleton" />
                <p key={title} className="sell-draft-title">
                  {title || 'Ürün adı'}
                </p>
                <small>{hint ? `${hint.rootName} › ${hint.childName}` : 'Kategori seçilecek'}</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function BehindCard({ listing: l, side }: { listing: SearchListingItem; side: 'left' | 'right' }) {
  return (
    <div className={`sell-card sell-card-${side}`}>
      <div className="sell-face">
        <div className="sell-photo">
          <img src={l.coverThumbUrl!} alt="" loading="lazy" decoding="async" />
          {l.condition && <span className="sell-badge">{ITEM_CONDITION_LABELS[l.condition]}</span>}
        </div>
        <div className="sell-body">
          <b>{formatPrice(l.price, l.currency)}</b>
        </div>
      </div>
    </div>
  )
}

/** `seen`: şerit bir kez ekrana girdi (giriş hareketi bir kez oynar); `visible`: şu an ekranda ve sekme önde (sürekli hareketler) */
function useInView(ref: React.RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(() => !('IntersectionObserver' in window))
  const [inView, setInView] = useState(false)
  const [front, setFront] = useState(() => !document.hidden)
  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        setInView(entry.isIntersecting)
        if (entry.isIntersecting && entry.intersectionRatio > 0.08) setSeen(true)
      },
      { threshold: [0, 0.1] },
    )
    observer.observe(el)
    const onVisibility = () => setFront(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [ref])
  return { seen, visible: inView && front }
}
