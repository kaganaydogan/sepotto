import { useEffect } from 'react'
import { BRAND } from '@/lib/brand'

/** Sekme başlığı sayfanın adı olur (geçmiş, yer imi, sekmeler arasında bulma); sayfadan çıkınca eskisine döner */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (!title) return
    const previous = document.title
    document.title = `${title} · ${BRAND.name}`
    return () => {
      document.title = previous
    }
  }, [title])
}
