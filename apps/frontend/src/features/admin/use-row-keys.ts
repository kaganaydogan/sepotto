import { useEffect } from 'react'

/**
 * Klavye: J / ↓ sonraki satır, K / ↑ önceki satır, Enter açar (satır bağlantının kendisi, `data-row`). Yalnız odak listenin
 * İÇİNDEYKEN çalışır (Tab ile bir satıra gelinir): tek harfli kısayol sayfanın başka yerinde odağı taşımaz (WCAG 2.1.4).
 */
export function useRowKeys(list: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const down = e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown'
      const up = e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp'
      if (!down && !up) return
      const rows = [...(list.current?.querySelectorAll<HTMLAnchorElement>('a[data-row]') ?? [])]
      if (rows.length === 0) return
      // Odak bir satırda değilse (üst şerit, form, başka bileşen) hiçbir şey yapılmaz
      const at = rows.indexOf(e.target as HTMLAnchorElement)
      if (at === -1) return
      e.preventDefault()
      const next = Math.min(rows.length - 1, Math.max(0, at + (down ? 1 : -1)))
      rows[next].focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [list])
}
