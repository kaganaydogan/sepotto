import { matchRoutes, type DataRouter, type RouteObject } from 'react-router'
import { queryClient } from '@/lib/query-client'
import { canViewTransition } from '@/lib/view-transition'

/**
 * Yönetim panelinde sayfadan sayfaya geçiş (karar #105, önizlemedeki geçişin aynısı): tarayıcının View Transitions özelliği. Eski içerik
 * hemen söner, yenisi yükselerek (aynı kaydın bölümünde yandan) gelir; menü, sekme çizgisi ve listedeki işaret yerine kayar. Görünüşü ve
 * adlar `admin-motion.css`'te. Bütün gezinmeler tek yerden geçer: bağlantı, düğme, klavye ve tarayıcının geri / ileri düğmesi.
 */

type Move = 'sayfa' | 'sekme' | null
interface Place {
  pathname: string
  search: string
  hash: string
}

const inPanel = (p: string) => p === '/yonetim' || p.startsWith('/yonetim/')

/** Adres değişikliğinin türü: başka ekran / aynı kaydın başka bölümü / yalnız süzgeç, sıralama, arama (geçiş yok) */
export function moveKind(from: Place, to: Place): Move {
  if (!inPanel(from.pathname) || !inPanel(to.pathname)) return null
  if (from.pathname !== to.pathname) return 'sayfa'
  const [a, b] = [new URLSearchParams(from.search), new URLSearchParams(to.search)]
  const changed = (k: string) => a.get(k) !== b.get(k)
  // Listelerin sekmeleri (siparişte aşama, işlem geçmişinde alan) ve seçili ana kategori
  if (['durum', 'asama', 'alan', 'ana'].some(changed)) return 'sayfa'
  if (changed('gorunum')) return ['/yonetim/raporlar', '/yonetim/roller'].includes(to.pathname) ? 'sayfa' : 'sekme'
  return changed('bolum') || from.hash !== to.hash ? 'sekme' : null
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** Açık pencere, çekmece, menü geçişte içeriğin altında kalırdı */
const OVERLAY = ':is([role=dialog], [role=menu])[data-state]'
const LOADING = '.admin-shell main :is([aria-busy=true], [data-stale])'
/** Yeni ekranın verisi bu sürede gelmezse geçiş onu beklemez */
const WAIT = 300
/** İlk kez istenen veri yolda mı (bellekteki verinin sessizce tazelenmesi sayılmaz) */
const fetching = () => queryClient.isFetching({ predicate: (q) => q.state.data === undefined }) > 0

/** Ekrana çizilmiş adres (iskelet bildirir). Yönlendirici ilk kez açılan ekranı kendi adresinden bir süre sonra çizer. */
let drawn = ''
export const pageDrawn = (locationKey: string) => {
  drawn = locationKey
}

let run = 0
function play(router: DataRouter, kind: Move & string, go: () => Promise<void> | void, drawnNew?: () => void) {
  const root = document.documentElement
  const from = router.state.location
  const id = ++run
  // Ekran değişmeden yazılır: `desk-motion.ts` içeriği ayrıca oynatmasın (iki hareket üst üste biner)
  root.dataset.gecis = kind
  const transition = document.startViewTransition(async () => {
    await go()
    // Kaydedilmemiş değişiklik uyarısı çıktı: gösterilecek yeni hâl yok
    if (router.state.location === from) return transition.skipTransition()
    const start = performance.now()
    // Yeni ekran çizilmeden geçiş başlarsa eskisi kayar, yenisi sonradan "oturur"
    while (drawn !== router.state.location.key && document.querySelector('.admin-shell') && performance.now() - start < 1000) await sleep(0)
    while ((fetching() || document.querySelector(LOADING)) && performance.now() - start < WAIT) await sleep(4)
    await sleep(0)
  })
  if (drawnNew) transition.updateCallbackDone.finally(drawnNew).catch(() => {})
  transition.ready.catch(() => {}) // yeni geçiş eskisini atladı ya da sekme gizli
  void transition.finished.finally(() => {
    if (id === run) delete root.dataset.gecis
  })
}

// ───────────── Ekranın kodu ─────────────

/** Yüklenen ekranlar; geçiş yalnız kodu hazır ekrana oynar */
const loaded = new Map<RouteObject, Promise<unknown> | true>()
function load(route: RouteObject): Promise<unknown> | true {
  const known = loaded.get(route)
  if (known) return known
  if (typeof route.lazy !== 'function') return true
  const work = route.lazy().then(
    () => loaded.set(route, true),
    () => loaded.delete(route), // yönlendirici yeniden dener, hatayı o gösterir
  )
  loaded.set(route, work)
  return work
}
/** Kod hazırsa null: hiç beklenmez */
function missing(routes: RouteObject[], to: Place) {
  const work = (matchRoutes(routes, to) ?? []).map((m) => load(m.route)).filter((w) => w !== true)
  return work.length > 0 ? Promise.all(work) : null
}

/** Kod inerken üst çubuktaki ince çizgi (eski ekran bu sırada canlı kalır) */
let loading = false
const listeners = new Set<() => void>()
const setLoading = (v: boolean) => {
  loading = v
  listeners.forEach((f) => f())
}
export const pageLoading = {
  subscribe: (f: () => void) => {
    listeners.add(f)
    return () => void listeners.delete(f)
  },
  get: () => loading,
}

const canPlay = () => canViewTransition && document.visibilityState === 'visible' && !document.querySelector(OVERLAY)

export function withPanelTransitions(routes: RouteObject[], create: () => DataRouter): DataRouter {
  // Geri / ileri: adres değişmiştir, ekran geçişin içinde değişsin diye olay yönlendiriciye orada verilir.
  // Dinleyici yönlendiriciden önce kurulmalı: tarayıcı popstate'te kayıt sırasına uyar
  let handed = false
  window.addEventListener('popstate', (e) => {
    if (handed) return
    asked++
    leaving = null // geri dönülen ekran artık çıkılan ekran değil: araması yine yazılabilmeli
    if (loading) setLoading(false)
    if (!canPlay()) return
    const kind = moveKind(router.state.location, window.location)
    if (!kind || missing(routes, window.location)) return
    e.stopImmediatePropagation()
    play(router, kind, () => {
      handed = true
      window.dispatchEvent(new PopStateEvent('popstate', { state: e.state }))
      handed = false
      return sleep(0)
    })
  })

  const router = create()
  const navigate = router.navigate.bind(router) as (to: unknown, opts?: object) => Promise<void>
  /** Son istenen gezinme: kodu beklerken başka yere basılırsa önceki düşer */
  let asked = 0
  /** Çıkılmakta olan ekran: yeni ekran çizilene kadar */
  let leaving: { id: number; pathname: string } | null = null
  router.navigate = (async (to: unknown, opts?: object) => {
    const here = router.state.location
    const target = typeof to === 'number' || to === null ? null : typeof to === 'string' ? new URL(to, window.location.href) : { ...here, search: '', hash: '', ...(to as Partial<Place>) }
    // Çıkılan ekranın gecikmeli yazdığı arama ya da süzgeç, açılmakta olan ekranı iptal etmesin
    if (leaving && opts && 'replace' in opts && opts.replace && target?.pathname === leaving.pathname) return
    const id = ++asked
    leaving = null
    // Kodu beklenen önceki gezinme düştü: çizgisi de kalksın
    if (loading) setLoading(false)
    if (!target) return navigate(to, opts)
    const kind = moveKind(here, target)
    if (!kind) return navigate(to, opts)
    if (here.pathname !== target.pathname) leaving = { id, pathname: here.pathname }
    const stay = () => {
      if (leaving?.id === id) leaving = null
    }
    const code = missing(routes, target)
    if (code) {
      setLoading(true)
      await code
      if (id !== asked) return // `leaving`'i araya giren gezinme değiştirdi
    }
    if (loading) setLoading(false)
    if (!canPlay()) return navigate(to, opts).finally(stay)
    play(router, kind, () => navigate(to, { ...opts, flushSync: true }), stay)
  }) as DataRouter['navigate']
  return router
}

/** Panel açılınca öteki ekranların kodu boş anda sırayla iner: tıklayınca beklenmez */
export function preloadPanel(routes: RouteObject[]) {
  const all = (list: RouteObject[]): RouteObject[] => list.flatMap((r) => [r, ...all(r.children ?? [])])
  const run = async () => {
    for (const r of all(routes)) {
      // Geçiş oynarken araya girmez
      while (document.documentElement.dataset.gecis !== undefined) await sleep(100)
      await load(r)
    }
  }
  if ('requestIdleCallback' in window) window.requestIdleCallback(() => void run(), { timeout: 800 })
  else setTimeout(() => void run(), 300)
}
