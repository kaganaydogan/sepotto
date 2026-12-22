import { useEffect, useRef, useState } from 'react'

const DURATION = 480
/** Sütunlar soldan sağa çok küçük gecikmeyle başlar; son sütunun gecikmesi */
const STAGGER = 220

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Sayı dizisini eski değerlerinden yenilerine yumuşakça götürür (grafiğin sütunları). Dizi aynı uzunluktaysa her sütun kendi boyundan
 * devam eder; uzunluk değiştiyse (başka aralık) hepsi sıfırdan yükselir. "Hareketi azalt" açıksa doğrudan son değer.
 */
export function useTween(targets: number[]): number[] {
  const [values, setValues] = useState(() => targets.map(() => 0))
  const shown = useRef(values)
  const signature = targets.join(',')

  useEffect(() => {
    const goal = signature.split(',').map(Number)
    const start = shown.current.length === goal.length ? shown.current : goal.map(() => 0)
    const show = (next: number[]) => {
      shown.current = next
      setValues(next)
    }
    const begin = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      if (reducedMotion() || now - begin >= DURATION + STAGGER) return show(goal)
      show(
        goal.map((to, i) => {
          const delay = (i / goal.length) * STAGGER
          const progress = Math.min(1, Math.max(0, (now - begin - delay) / DURATION))
          return start[i] + (to - start[i]) * (1 - (1 - progress) ** 3)
        }),
      )
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [signature])

  return values.length === targets.length ? values : targets.map(() => 0)
}
