import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/*
 * İlan Ara'nın hareketleri (karar #71). Hepsi yalnız transform/opacity ile ve kütüphanesiz: telefonu yormaz.
 * Kullanıcının Windows'unda animasyonlar kapalı olduğundan reduced-motion'a bakılmaz (karar #60).
 */

const EASE = 'cubic-bezier(.22,1,.36,1)'

/** Sayı eski değerinden yenisine sayarak gelir ("21 → 5"): süzgecin sonucu ne kadar daralttığı görünür. */
export function useCountUp(value: number | undefined, duration = 450): number | undefined {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    if (value === undefined) return
    const start = from.current ?? value
    from.current = value
    if (start === value) {
      setShown(value)
      return
    }
    const t0 = performance.now()
    let frame = 0
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration)
      setShown(Math.round(start + (value - start) * (1 - (1 - k) ** 3)))
      if (k < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value, duration])
  return shown
}

/**
 * Izgaradaki kartlar (`data-flip="<kimlik>"`) süzgeç değişince yeni yerlerine kayar, ilk kez görünenler aşağıdan yükselir
 * (FLIP: önceki konum ölçülür, yeni konumdan oraya ters çevrilip bırakılır). Konum ızgaraya göredir: sayfa kaydırması karışmaz.
 * `ul` `relative` olmalı (offsetLeft/offsetTop onu esas alır).
 */
export function useFlipGrid(list: React.RefObject<HTMLElement | null>, ids: string) {
  const prev = useRef<Map<string, { x: number; y: number }> | null>(null)
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const next = new Map<string, { x: number; y: number }>()
    let entering = 0
    for (const item of el.querySelectorAll<HTMLElement>('[data-flip]')) {
      const id = item.dataset.flip as string
      const pos = { x: item.offsetLeft, y: item.offsetTop }
      next.set(id, pos)
      const old = prev.current?.get(id)
      if (!old) {
        item.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], {
          duration: 600,
          delay: Math.min(entering++ * 45, 500),
          easing: EASE,
          fill: 'backwards',
        })
      } else if (old.x !== pos.x || old.y !== pos.y) {
        item.animate([{ transform: `translate(${old.x - pos.x}px, ${old.y - pos.y}px)` }, { transform: 'none' }], {
          duration: 560,
          easing: EASE,
        })
      }
    }
    prev.current = next
  }, [list, ids])
}

/**
 * Sitenin üst menüsü (`.site-header`) aşağı kayarken gizlenir, yukarı kayınca gelir. Arama sayfasındaki yapışan parçalar
 * onun altına oturur: menü görünürken yüksekliği kadar aşağıda, gizliyken en üstte.
 */
export function useSiteHeader() {
  const [state, setState] = useState({ height: 0, hidden: false })
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('.site-header')
    if (!header) return
    const update = () => setState({ height: header.offsetHeight, hidden: header.hasAttribute('data-hidden') })
    update()
    const size = new ResizeObserver(update)
    size.observe(header)
    const attr = new MutationObserver(update)
    attr.observe(header, { attributes: true, attributeFilter: ['data-hidden'] })
    return () => {
      size.disconnect()
      attr.disconnect()
    }
  }, [])
  return state
}
