/**
 * Sayfa ilk açılışta (F5) sakinleşince haber verir: tarayıcı yüklemeyi bitirmiş ve ana iş parçacığında bir süredir uzun iş
 * (50 ms+) yok. Açılış hareketleri (logo) bunu bekler: veri gelip sayfa çizilirken başlayan hareket takılarak oynuyordu.
 * En geç `MAX_WAIT_MS` sonra yine haber verir (sayfa hiç sakinleşmese de logo görünür). Uzun işi izleyemeyen tarayıcıda
 * (Safari) yükleme bitince kısa bir aradan sonra.
 *
 * Sakinleşince `<html data-booting>` kalkar: üst menünün renk geçişleri açılışta oynamaz (site-header.css).
 */
const QUIET_MS = 300
const MAX_WAIT_MS = 1800

let settled = false
const waiting: (() => void)[] = []

function settle() {
  if (settled) return
  settled = true
  document.documentElement.removeAttribute('data-booting')
  for (const cb of waiting.splice(0)) cb()
}

function watch() {
  const start = performance.now()
  // Gezinmenin başından sayılır: sayfa zaten uzun süredir açıksa (site içinde gezinme) beklenmez
  setTimeout(settle, Math.max(0, MAX_WAIT_MS - start))
  const afterLoad = () => {
    const supported = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')
    if (!supported) {
      setTimeout(settle, 120)
      return
    }
    let timer = setTimeout(settle, QUIET_MS)
    const observer = new PerformanceObserver((list) => {
      if (!list.getEntries().length) return
      clearTimeout(timer)
      timer = setTimeout(settle, QUIET_MS)
    })
    observer.observe({ type: 'longtask' })
    waiting.push(() => {
      observer.disconnect()
      clearTimeout(timer)
    })
  }
  if (document.readyState === 'complete') afterLoad()
  else window.addEventListener('load', afterLoad, { once: true })
}

if (typeof window !== 'undefined') watch()

/** Sayfa sakinleşince `cb` çalışır (zaten sakinse hemen). Dönen işlev beklemeyi iptal eder. */
export function whenPageQuiet(cb: () => void): () => void {
  if (settled) {
    cb()
    return () => {}
  }
  let live = true
  waiting.push(() => live && cb())
  return () => {
    live = false
  }
}
