import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { land } from './landing'
import { COVER, slideIn, slideOut } from './opening'
import './intro.css'

/** Filmin kendi sayfası (Vite'ın ikinci girişi: tanitim.html). Tıklanana kadar hiçbir dosyası istenmez. */
const FILM_URL = '/tanitim.html'
/** Filmin sayfası bu sürede hiç açılmazsa vazgeçilir (ms); açıldıktan sonra yüklemeyi film kendisi izler */
const OPEN_LIMIT = 20_000
/** Çerçeve yüklenip bittiği hâlde film haber vermediyse sayfası ya da kodu inmemiştir: bu kadar sonra vazgeçilir (ms) */
const SILENT_LIMIT = 500

/** Filmden gelen mesajın adı; başka bir pencereden ya da adresten geleni yok sayılır */
function filmMessage(e: MessageEvent, frame: HTMLIFrameElement | null) {
  if (!frame || e.source !== frame.contentWindow || e.origin !== window.location.origin) return null
  const type = (e.data as { type?: unknown } | null)?.type
  return typeof type === 'string' && type.startsWith('tanitim:') ? type.slice('tanitim:'.length) : null
}

/**
 * Tanıtım filmi (karar #99): vitrinin ilk slaytından açılır. Filmin odası alttan kayarak ekrana oturur, film hazır olunca
 * aynı kareden, kaydırdıkça ilerleyerek başlar. Film bitince logosu üst menüdeki yerine uçar, sayfa kaldığı yerden sürer.
 */
export function IntroFilm({
  opener,
  onClose,
}: {
  /** Kapanınca odağın döneceği düğme */
  opener: React.RefObject<HTMLElement | null>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  /** Oda yerine oturdu: film yüklenmeye başlar */
  const [arrived, setArrived] = useState(false)
  /** Film ilk karesini çizdi: ancak şimdi görünür (yarım yüklenmiş logosu ve yazısı ekrana gelmesin) */
  const [ready, setReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [opened, setOpened] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const el = dialog.current!
    if (!el.open) el.showModal()
    const back = opener.current
    let unlock: (() => void) | undefined
    const stop = slideIn(el, () => {
      // Kaydırma çubuğu ekran tamamen kaplanınca gider: sayfa hareket sırasında yeniden yerleşmez
      unlock = lockScroll()
      setArrived(true)
    })
    return () => {
      stop()
      unlock?.()
      el.close()
      back?.focus({ preventScroll: true })
    }
  }, [opener])

  useEffect(() => {
    if (!leaving) return
    return slideOut(dialog.current!, () => close.current())
  }, [leaving])

  useEffect(() => {
    if (opened) return
    const timer = setTimeout(() => {
      toast.error('Film açılamadı')
      close.current()
    }, loaded ? SILENT_LIMIT : OPEN_LIMIT)
    return () => clearTimeout(timer)
  }, [opened, loaded])

  useEffect(() => {
    let live = true
    let landing: ReturnType<typeof land> | undefined
    const onMessage = (e: MessageEvent) => {
      const type = filmMessage(e, frame.current)
      if (!type || landing) return
      if (type === 'opened') {
        setOpened(true)
        // Ok tuşları doğrudan filme gitsin
        frame.current!.focus()
      } else if (type === 'ready') {
        setReady(true)
      } else if (type === 'continue') {
        landing = land(dialog.current!, frame.current!)
        if (landing) void landing.finished.then(() => live && close.current())
        else setLeaving(true)
      } else if (type === 'skip') {
        setLeaving(true)
      } else if (type === 'error') {
        toast.error('Film açılamadı')
        close.current()
      }
    }
    window.addEventListener('message', onMessage)
    return () => {
      live = false
      landing?.cancel()
      window.removeEventListener('message', onMessage)
    }
  }, [])

  return createPortal(
    <dialog
      ref={dialog}
      aria-label="Bir hayattan diğerine"
      className="intro-film"
      onCancel={(e) => {
        e.preventDefault()
        setLeaving(true)
      }}
    >
      {/* Filmin ilk karesi */}
      <div className="intro-film-room">
        <picture>
          <source media={COVER.portrait} srcSet={COVER.sm} />
          <img src={COVER.lg} alt="" />
        </picture>
        <canvas hidden />
        <canvas hidden />
      </div>
      {arrived && (
        <iframe ref={frame} src={FILM_URL} title="Bir hayattan diğerine" data-ready={ready || undefined} onLoad={() => setLoaded(true)} />
      )}
      {/* Çizginin doluluğunu film yazar (film.js › --done) */}
      {arrived && <div role="status" aria-label="Yükleniyor" className="intro-film-loading" data-done={ready || undefined} />}
      <button type="button" aria-label="Kapat" onClick={() => setLeaving(true)}>
        <XIcon className="size-6" strokeWidth={1.5} aria-hidden />
      </button>
    </dialog>,
    document.body,
  )
}

/** Arkadaki sayfa kaymaz; kaydırma çubuğunun yeri boş bırakılır ki logo ve içerik yana oynamasın */
function lockScroll() {
  const root = document.documentElement
  const { body } = document
  const gap = window.innerWidth - root.clientWidth
  const before = [root.style.overflow, body.style.paddingRight]
  root.style.overflow = 'hidden'
  if (gap > 0) body.style.paddingRight = `${gap}px`
  return () => {
    root.style.overflow = before[0]
    body.style.paddingRight = before[1]
  }
}
