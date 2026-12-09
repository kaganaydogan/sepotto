import { useSyncExternalStore } from 'react'

/** CSS ortam sorgusu (ör. `(max-width: 767px)`); ekran boyu değişince yeniden çizer */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}
