import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'

/**
 * Yönetim panelinin görünüm tercihleri (karar #78): tema (açık / koyu / cihaza göre) ve yan menünün dar ya da geniş olması.
 * Kişisel veri değil, cihazın görünüm ayarıdır; bu yüzden tarayıcıda tutulur (GELISTIRME-KURALLARI.md'deki "kişiye özel veriyi localStorage'da
 * saklama" kuralı sunucu verisi içindir). Depolama kapalıysa (gizli pencere, engellenmiş site verisi) varsayılanla çalışır.
 */

export type ThemePref = 'light' | 'dark' | 'system'
export const THEME_LABELS: Record<ThemePref, string> = { light: 'Açık', dark: 'Koyu', system: 'Cihaza göre' }

const THEME_KEY = 'sepotto-panel-tema'
const MENU_KEY = 'sepotto-panel-menu'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Depolama kapalı: tercih yalnız bu sayfa açıkken geçerli
  }
}

const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)')
const subscribeSystem = (onChange: () => void) => {
  const q = darkQuery()
  q.addEventListener('change', onChange)
  return () => q.removeEventListener('change', onChange)
}
const systemIsDark = () => darkQuery().matches

/**
 * Panelin teması. Koyu tema yalnız yönetim alanında uygulanır: bileşen kaldırılınca (siteye dönünce) `dark` sınıfı silinir,
 * site her zaman açık kalır. Sınıf <html>'e konur: pencere ve açılır menüler (body'ye taşınan katmanlar) da koyu olsun.
 * İlk çizimden önce uygulanır (useLayoutEffect): sayfa bir an açık görünüp kararmaz.
 */
export function usePanelTheme() {
  const [pref, setPrefState] = useState<ThemePref>(() => {
    const saved = read(THEME_KEY)
    return saved === 'dark' || saved === 'system' ? saved : 'light'
  })
  const systemDark = useSyncExternalStore(subscribeSystem, systemIsDark, () => false)
  const dark = pref === 'dark' || (pref === 'system' && systemDark)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    return () => root.classList.remove('dark')
  }, [dark])

  const setPref = useCallback((next: ThemePref) => {
    setPrefState(next)
    write(THEME_KEY, next)
  }, [])

  return { pref, setPref, dark }
}

/**
 * Yan menünün dar hâli (AdminLTE'deki hamburger davranışı): yalnız geniş ekranda; telefon ve tablette menü zaten çekmecedir.
 * "[" tuşu da değiştirir (yazı alanında ya da açık pencerede değil).
 */
export function usePanelMenu() {
  const [collapsed, setCollapsed] = useState(() => read(MENU_KEY) === 'dar')

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      write(MENU_KEY, c ? 'genis' : 'dar')
      return !c
    })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])

  return { collapsed, toggle }
}
