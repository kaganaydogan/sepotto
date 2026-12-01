import { useEffect } from 'react'

/**
 * Klavye: J / ↓ sonraki satır, K / ↑ önceki satır, Enter açar (satır bağlantının kendisi, `data-row`). Yazı kutusundayken ve
 * pencere / açılır menü açıkken çalışmaz (menünün kendi harfle gezinmesini bozmasın).
 */
export function useRowKeys(list: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      const down = e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown'
      const up = e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp'
      if (!down && !up) return
      const rows = [...(list.current?.querySelectorAll<HTMLAnchorElement>('a[data-row]') ?? [])]
      if (rows.length === 0) return
      // Ok tuşları yalnız listede bir satır seçiliyken satır değiştirir; sayfa kaydırmasını bozmaz
      const at = rows.indexOf(document.activeElement as HTMLAnchorElement)
      if (at === -1 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return
      e.preventDefault()
      const next = at === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (down ? 1 : -1)))
      rows[next].focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [list])
}
