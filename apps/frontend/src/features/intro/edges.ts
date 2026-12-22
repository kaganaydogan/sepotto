/**
 * Film ve açılış karesi 16:9'dur; tarayıcı penceresi çoğu zaman daha basıktır. Kare ekrana neredeyse kırpılmadan sığar, kalan eni
 * iki dış kenarın kademeli genişletilmesi doldurur: içeride oran aynen korunur, genişleme dışa doğru yavaşça artar (dikiş yok, bant yok).
 * Ölçüler intro.css ve film/film.css ile aynıdır.
 */

/** Genişleyen kenarın, karenin enine oranı */
const STRIP = 0.22
/** Kenarın kaç dilimde çizildiği */
const SLICES = 24

/** `source` karesinin iki kenarını `left` ve `right` yüzeylerine çizer. `frameWidth`: karenin ekrandaki eni (CSS pikseli) */
export function drawEdges(
  source: HTMLCanvasElement | HTMLImageElement,
  frameWidth: number,
  [left, right]: [HTMLCanvasElement, HTMLCanvasElement],
) {
  const gap = (window.innerWidth - frameWidth) / 2
  const shown = gap >= 0.5
  left.hidden = right.hidden = !shown
  if (!shown) return
  const w = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const h = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  const strip = STRIP * w
  const extra = (gap / frameWidth) * w
  const width = Math.round(strip + extra)
  /** İç sınırdan `d` piksel dışarısı, karede nereye düşer */
  const at = (d: number) => d - extra * (d / width) ** 2
  for (const canvas of [left, right]) {
    if (canvas.width !== width || canvas.height !== h) {
      canvas.width = width
      canvas.height = h
    }
    const c = canvas.getContext('2d', { alpha: false })
    if (!c) continue
    for (let i = 0; i < SLICES; i++) {
      const from = Math.round((width * i) / SLICES)
      const to = Math.round((width * (i + 1)) / SLICES)
      const a = at(from)
      const b = Math.min(strip, at(to))
      if (canvas === left) c.drawImage(source, strip - b, 0, b - a, h, width - to, 0, to - from, h)
      else c.drawImage(source, w - strip + a, 0, b - a, h, from, 0, to - from, h)
    }
  }
}
