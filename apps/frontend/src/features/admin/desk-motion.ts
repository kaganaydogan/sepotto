import { useEffect, type RefObject } from 'react'

/**
 * Yönetim panelinin geçişleri (karar #105): önizlemedeki hareketlerin sitedeki karşılığı. Tek yerden izlenir, ekranlar hiçbir şey yazmaz:
 *  - seçili sekmenin çizgisi ve soldaki listede seçili satırın işareti eski yerinden yenisine kayar,
 *  - tablo sıralanınca ya da süzülünce kalan satırlar yeni yerine kayar, yeni gelenler belirir,
 *  - değişiklikler kaydedilince ya da vazgeçilince içerik yumuşayarak yenilenir.
 * Sayfadan sayfaya geçiş `page-transition.ts`'te. Yalnız transform ve opacity oynar; "hareketi azalt" ayarına
 * bakılmaz (bilinçli karar).
 */

const EASE = 'cubic-bezier(0.22, 0.8, 0.24, 1)'
/** Seçilinin işareti: sekmede alttaki çizgi (::after), listede soldaki çizgi (::before) */
const MARKS = [
  { navs: '.dk-tabs', pseudo: '::after', axis: 'X' },
  { navs: '.dk-list', pseudo: '::before', axis: 'Y' },
] as const
/** Bundan uzun tabloda satırlar tek tek canlandırılmaz */
const MAX_ROWS = 100

export function useDeskMotion(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current
    if (!el) return
    const marks = new Map<string, { at: number; size: number }>()
    const rows = new WeakMap<Element, number>()
    const tables = new WeakSet<Element>()

    const moveMarks = (animate: boolean) => {
      const seen = new Set<string>()
      for (const { navs, pseudo, axis } of MARKS) {
        for (const nav of el.querySelectorAll(navs)) {
          const on = nav.querySelector<HTMLElement>('a[aria-current]')
          if (!on) continue
          // Sayfa yeniden kurulsa da aynı adlı liste aynı listedir: işaret önceki yerinden kayar
          const key = `${navs}${nav.getAttribute('aria-label')}`
          const now = axis === 'X' ? { at: on.offsetLeft, size: on.offsetWidth } : { at: on.offsetTop, size: on.offsetHeight }
          const was = marks.get(key)
          seen.add(key)
          marks.set(key, now)
          if (!animate || !was || !now.size || (was.at === now.at && was.size === now.size)) continue
          on.animate({ transform: [`translate${axis}(${was.at - now.at}px) scale${axis}(${was.size / now.size})`, 'none'] }, { duration: 300, easing: EASE, pseudoElement: pseudo })
        }
      }
      for (const key of marks.keys()) if (!seen.has(key)) marks.delete(key)
    }

    const moveRows = (animate: boolean) => {
      for (const body of el.querySelectorAll('.dk-table tbody')) {
        const list = [...body.children] as HTMLElement[]
        if (list.length > MAX_ROWS) continue
        // Bütün ölçümler hareketlerden önce: arada yeniden yerleşim hesaplanmaz
        const tops = list.map((r) => r.offsetTop)
        const known = tables.has(body)
        tables.add(body)
        list.forEach((row, i) => {
          const was = rows.get(row)
          rows.set(row, tops[i])
          if (!animate || !known) return
          if (was === undefined) row.animate({ opacity: [0, 1] }, { duration: 240, easing: 'ease-out' })
          else if (was !== tops[i]) row.animate({ transform: [`translateY(${was - tops[i]}px)`, 'none'] }, { duration: 300, easing: EASE })
        })
      }
    }

    const observer = new MutationObserver((records) => {
      const moving = document.documentElement.dataset.gecis !== undefined
      const added = records.flatMap((r) => [...r.addedNodes].filter((n) => n instanceof HTMLElement))
      const removed = records.flatMap((r) => [...r.removedNodes].filter((n) => n instanceof HTMLElement))
      if (added.length + removed.length > 0 || records.some((r) => r.attributeName === 'aria-current')) {
        moveMarks(!moving)
        moveRows(!moving)
      }

      // Sayfa geçişi oynarken içerik zaten geliyor; sonradan gelen (veri, açılan bölüm) burada belirir
      if (moving) return
      for (const n of added) {
        const parts = n.matches(':is(.dk-body, .dk-side, .dk-side form) > *') ? [n] : n.querySelectorAll('.dk-body > *, .dk-side > *')
        for (const part of parts) part.animate({ opacity: [0, 1] }, { duration: 200, easing: 'ease-out' })
      }
      const settled =
        removed.some((n) => n.matches('.dk-side[data-pending]')) ||
        records.some((r) => r.attributeName === 'data-open' && r.target instanceof HTMLElement && r.target.matches('.dk-savebar:not([data-open])'))
      if (settled) for (const body of el.querySelectorAll('.dk-body')) if (!added.some((n) => n.contains(body))) body.animate({ opacity: [0.45, 1] }, { duration: 260, easing: 'ease-out' })
    })
    observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-current', 'data-open'] })
    // Pencere boyu değişince yerler sessizce yenilenir: sonraki hareket doğru yerden başlar
    const resize = new ResizeObserver(() => {
      moveMarks(false)
      moveRows(false)
    })
    resize.observe(el)
    return () => {
      observer.disconnect()
      resize.disconnect()
    }
  }, [root])
}
