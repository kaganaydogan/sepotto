import { useEffect, useSyncExternalStore } from 'react'

/*
 * Üst menünün rengi (karar #76): geniş ekrandaki kapsül, altında kenardan kenara RENKLİ bir bant (ana sayfa vitrini,
 * satış şeridi, İlan Ara bandı) varken beyaz, beyaz içeriğin üstündeyken açık nane olur; nane üstüne nane gelmez.
 * Bantlar kendini `useMenuBand(ref)` ile bildirir; İlan Detay'ın satın alma kutusu bant değildir (sayfa içinde dar bir kutu).
 * Her bant için bir IntersectionObserver kapsülün ALT KENARINDAKİ tek piksellik çizgiyi izler: kaydırma dinleyicisi ve her karede
 * ölçüm YOK, tarayıcı yalnız bant çizgiye girip çıkınca haber verir. Kapsül tek kata inince (kategori satırı katlanır) alt kenar
 * yukarı çıkar: üst menü bunu `setMenuCollapsed` ile bildirir, gözlemciler yeni çizgiyle yeniden kurulur.
 */

/** Kapsülün alt kenarı (sayfanın üstünden, rem): üst boşluk + üst kat (+ kategori satırı). index.css `--header-space` ile aynı hesap. */
const TOP_REM = 0.75 + 2.875
const CATEGORY_ROW_REM = 2.125

let collapsed = false
const under = new Set<Element>()
const listeners = new Set<() => void>()
/** Her bandın gözlemcisini yeniden kuran işlevler (çizgi değişince) */
const watchers = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Kapsülün altında renkli bir bant var mı? */
export function useOnMenuBand() {
  return useSyncExternalStore(
    subscribe,
    () => under.size > 0,
    () => false,
  )
}

/** Üst menü kategori satırını katladı / açtı: renk kapsülün GERÇEK alt kenarına göre seçilsin */
export function setMenuCollapsed(value: boolean) {
  if (value === collapsed) return
  collapsed = value
  watchers.forEach((w) => w())
}

/** Bu öğe renkli bir banttır: kapsülün altına girince menü beyaz olur */
export function useMenuBand(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) return
    let observer: IntersectionObserver | undefined
    const watch = () => {
      observer?.disconnect()
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const line = Math.round((TOP_REM + (collapsed ? 0 : CATEGORY_ROW_REM)) * rem)
      // Görünür alan kapsülün alt kenarındaki 1 piksellik yatay çizgiye daraltılır
      const bottom = Math.max(0, window.innerHeight - line - 1)
      observer = new IntersectionObserver(
        ([entry]) => {
          const had = under.has(el)
          if (entry.isIntersecting) under.add(el)
          else under.delete(el)
          if (had !== entry.isIntersecting) notify()
        },
        { rootMargin: `-${line}px 0px -${bottom}px 0px` },
      )
      observer.observe(el)
    }
    watch()
    watchers.add(watch)
    // Pencere boyu ya da yazı boyu değişince çizgi yeniden hesaplanır
    let timer: ReturnType<typeof setTimeout> | undefined
    const onResize = () => {
      clearTimeout(timer)
      timer = setTimeout(watch, 150)
    }
    window.addEventListener('resize', onResize)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', onResize)
      watchers.delete(watch)
      observer?.disconnect()
      if (under.delete(el)) notify()
    }
  }, [ref])
}
