/** Filmin son karesindeki logonun ekrandaki yeri; `tag`: logonun altındaki cümle, ayrı yüzeyde (film.js › filmLanding) */
interface Shot {
  left: number
  top: number
  width: number
  tag: HTMLElement
}

const EASING = 'cubic-bezier(.42, 0, .2, 1)'
/** Yazılı logo (463×120) içinde simgenin karesi: ortası (76,7; 60), kenarı 131 (brand-logo.tsx'teki iki yerleştirmenin oranı) */
const MARK = { x: 76.7, size: 131 }
const FULL_WIDTH = 463

/**
 * Kapanış (karar #99): filmin beyaz logosu üst menüdeki yerine uçarken sitenin renklerine döner, film arkada açılır. Geniş ekranda
 * yazılı logo, telefonda yalnız simge uçar (harfler yerinde söner). Logo ekranda değilse `undefined`: film düz söner.
 */
export function land(dialog: HTMLDialogElement, frame: HTMLIFrameElement) {
  const logos = [...document.querySelectorAll<SVGSVGElement>('[data-site-logo] svg')]
  const logo = logos.find((el) => el.getClientRects().length > 0)
  const target = logo?.getBoundingClientRect()
  if (!logo || !target || target.top < 0 || target.bottom > window.innerHeight) return undefined
  const shot = (frame.contentWindow as (Window & { filmLanding?: () => Shot | null }) | null)?.filmLanding?.()
  if (!shot) return undefined

  const unit = shot.width / FULL_WIDTH
  const markOnly = target.width < target.height * 1.5
  const size = MARK.size * unit
  const from = markOnly
    ? { left: shot.left + MARK.x * unit - size / 2, top: shot.top + 60 * unit - size / 2, width: size }
    : { left: shot.left, top: shot.top, width: shot.width }
  const duration = markOnly ? 840 : 920
  const animations: Animation[] = []
  const animate = (el: Element, keys: Keyframe[], options: KeyframeAnimationOptions) => {
    const a = el.animate(keys, { fill: 'forwards', ...options })
    animations.push(a)
    return a
  }

  const color = copyOf(logo)
  const white = whiteOf(copyOf(logo))
  dialog.append(shot.tag)
  if (markOnly) {
    const full = logos.find((el) => el !== logo)
    if (full) {
      const letters = whiteOf(copyOf(full))
      letters.querySelector('.brand-logo-mark')?.remove()
      place(letters, shot)
      dialog.append(letters)
      animate(letters, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 })
    }
  }
  for (const el of [white, color]) place(el, from)
  dialog.append(white, color)

  // Hafif kavisli yol: düz çizgide mekanik duruyor
  const dx = target.left - from.left
  const dy = target.top - from.top
  const scale = target.width / from.width
  const path = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40
    const bend = t * (1 - t)
    return { transform: `translate3d(${dx * (t - 0.22 * bend)}px, ${dy * (t + 0.44 * bend)}px, 0) scale(${1 + (scale - 1) * t})` }
  })
  dialog.dataset.landing = ''
  // Uçuş bitene kadar menüde ikinci logo görünmez
  animate(logo, [{ opacity: 0 }, { opacity: 0 }], { duration, fill: 'none' })
  animate(shot.tag, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 })
  animate(frame, [{ opacity: 1 }, { opacity: 1, offset: 0.04 }, { opacity: 0, offset: 0.94 }, { opacity: 0 }], { duration, easing: EASING })
  animate(white, [{ opacity: 1 }, { opacity: 1, offset: 0.33 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }], { duration })
  animate(color, [{ opacity: 0 }, { opacity: 0, offset: 0.16 }, { opacity: 1, offset: 0.49 }, { opacity: 1 }], { duration })
  animate(white, path, { duration, easing: EASING })
  const flight = animate(color, path, { duration, easing: EASING })

  const cancel = () => animations.forEach((a) => a.cancel())
  // Ekran döner ya da boyu değişirse hedef kayar: beklemeden bitir
  window.addEventListener('resize', cancel, { once: true })
  const finished = flight.finished
    .catch(() => undefined)
    .then(() => window.removeEventListener('resize', cancel))
  return { finished, cancel }
}

function copyOf(logo: SVGSVGElement) {
  const copy = logo.cloneNode(true) as SVGSVGElement
  // Boy sınıfları ve yarım kalmış açılış hareketi kopyaya geçmesin
  copy.setAttribute('class', 'intro-film-logo')
  for (const name of ['data-play', 'data-hold', 'role', 'aria-label']) copy.removeAttribute(name)
  copy.setAttribute('aria-hidden', 'true')
  return copy
}

function whiteOf(copy: SVGSVGElement) {
  copy.querySelectorAll('.brand-logo-glow-l, .brand-logo-glow-r').forEach((el) => el.remove())
  copy.querySelectorAll('[fill]').forEach((el) => el.setAttribute('fill', '#FFFFFF'))
  return copy
}

function place(el: SVGSVGElement, at: { left: number; top: number; width: number }) {
  Object.assign(el.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px` })
}
