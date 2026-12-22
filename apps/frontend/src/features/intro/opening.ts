import coverLg from './images/kapak-lg.webp'
import coverSm from './images/kapak-sm.webp'
import { drawEdges } from './edges'

/** Filmin açılış karesi (film.js › COVER); dik ekranda ayrı kadraj */
export const COVER = { lg: coverLg, sm: coverSm, portrait: '(orientation: portrait)' }

let warmed: HTMLImageElement | undefined
/** Bağlantının üstüne gelince yalnız açılış karesi iner: tıklanınca beklenmesin */
export function warmCover() {
  if (warmed) return
  warmed = new Image()
  warmed.src = window.matchMedia(COVER.portrait).matches ? COVER.sm : COVER.lg
}

/** Kareler yeniden düzenli gelince (ekran kartının sırası boşalınca) döner; en çok `limit` ms bekler */
async function calm(limit: number) {
  const frame = () => new Promise<number>((done) => requestAnimationFrame(done))
  const start = performance.now()
  let last = await frame()
  for (let n = 0; n < 2 && last - start < limit; ) {
    const now = await frame()
    n = now - last < 30 ? n + 1 : 0
    last = now
  }
}

/** Kapanış: süren hazırlık adımı bitince oda aşağı kayar (intro.css) */
export function slideOut(dialog: HTMLDialogElement, done: () => void) {
  let live = true
  let timer: ReturnType<typeof setTimeout> | undefined
  dialog.dataset.closing = ''
  void calm(400).then(() => {
    if (!live) return
    dialog.dataset.leaving = ''
    timer = setTimeout(done, LEAVE)
  })
  return () => {
    live = false
    clearTimeout(timer)
    delete dialog.dataset.closing
    delete dialog.dataset.leaving
  }
}

/** Açılış karesi inmediyse en çok bu kadar beklenir (ms); sonra koyu zeminle açılır */
const COVER_WAIT = 600
/** Kapanırken aşağı kayma (ms, intro.css ile aynı) */
const LEAVE = 600

/**
 * Açılış (karar #99): filmin odası alttan yukarı kayıp ekranı kaplar (intro.css). Yalnız konum oynar, onu da tarayıcının
 * birleştiricisi yürütür. Film ancak oda yerine oturunca (`arrived`) yüklenir, yoksa hareket sırasında ana iş parçacığını kilitler.
 */
export function slideIn(dialog: HTMLDialogElement, arrived: () => void) {
  const room = dialog.querySelector<HTMLElement>('.intro-film-room')!
  const still = room.querySelector('img')!
  const [left, right] = room.querySelectorAll('canvas')
  let live = true
  void Promise.race([still.decode().catch(() => undefined), new Promise((done) => setTimeout(done, COVER_WAIT))])
    .then(() => {
      const portrait = window.matchMedia(COVER.portrait).matches
      if (still.complete && still.naturalWidth && !portrait) drawEdges(still, room.offsetWidth, [left, right])
    })
    // Ekran dışındaki oda bir kez çizilsin: hareketin ilk karesi takılmaz
    .then(() => calm(500))
    .then(() => {
      if (!live || 'closing' in dialog.dataset) return undefined
      dialog.dataset.open = ''
      // Geçiş yarıda kesilse de (hemen kapatılırsa) biter
      return Promise.allSettled(dialog.getAnimations().map((a) => a.finished))
    })
    .then(() => {
      if (live && !('closing' in dialog.dataset)) arrived()
    })
  return () => {
    live = false
    delete dialog.dataset.open
  }
}
