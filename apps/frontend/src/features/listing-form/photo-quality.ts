import { useEffect, useState } from 'react'
import type { ListingPhotoView } from '@sepotto/shared'

/**
 * Fotoğraf kalite uyarısı (yeni tasarım): yüklenen fotoğraf karanlık, çok küçük ya da çok dar kırpılmışsa satıcıya
 * önceden söylenir. Yalnız öneridir; ilanı engellemez (asıl karar moderatörün). Ölçüm tarayıcıda yapılır:
 *   - çözünürlük ve oran: sunucunun verdiği boyutlardan (büyük boy en fazla 1600 px; küçük fotoğraf büyütülmez)
 *   - parlaklık: küçük boyun 24×24 örneğinden ortalama ışıklılık (aynı adres: tuval okunabilir)
 */
/** Kısa kenar bunun altındaysa uyarı; metin de aynı sayıyı söyler (800×600'lük fotoğraf ilan için yeterli, uyarılmaz) */
const MIN_SIDE = 600
const MAX_RATIO = 2.2
const DARK = 55
const BRIGHT = 238

export function sizeWarnings(width: number, height: number): string[] {
  const out: string[] = []
  if (Math.min(width, height) < MIN_SIDE) out.push(`düşük çözünürlük (${width}×${height} px); kısa kenar en az ${MIN_SIDE} px önerilir`)
  if (Math.max(width, height) / Math.max(1, Math.min(width, height)) > MAX_RATIO) out.push('çok uzun ya da dar kırpılmış; kartta kesilebilir')
  return out
}

export function brightnessWarning(luminance: number): string | null {
  if (luminance < DARK) return 'karanlık görünüyor; gün ışığında yeniden çekin'
  if (luminance > BRIGHT) return 'çok parlak; ürün zeminde kayboluyor'
  return null
}

/** Fotoğraf kimliği → uyarı metni (uyarısı olmayan fotoğraf listede yok) */
export function usePhotoQuality(photos: readonly ListingPhotoView[]): Record<string, string> {
  const [light, setLight] = useState<Record<string, number | null>>({})
  const key = photos.map((p) => p.id).join(',')

  useEffect(() => {
    let alive = true
    for (const p of photos) {
      if (p.id in light) continue
      const img = new Image()
      img.onload = () => {
        if (alive) setLight((m) => ({ ...m, [p.id]: averageLuminance(img) }))
      }
      img.onerror = () => {
        if (alive) setLight((m) => ({ ...m, [p.id]: null }))
      }
      img.src = p.thumbUrl
    }
    return () => {
      alive = false
    }
    // Yalnız fotoğraf listesi değişince (yeni eklenen ölçülür, ölçülen yeniden ölçülmez)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const result: Record<string, string> = {}
  for (const p of photos) {
    const lum = light[p.id]
    const all = [...sizeWarnings(p.width, p.height), ...(typeof lum === 'number' ? [brightnessWarning(lum)] : [])].filter(
      (w): w is string => !!w,
    )
    if (all.length) result[p.id] = all.join(', ')
  }
  return result
}

/** 0–255 arası ortalama ışıklılık; tuval okunamazsa null */
function averageLuminance(img: HTMLImageElement): number | null {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 24
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, 24, 24)
    const d = ctx.getImageData(0, 0, 24, 24).data
    let total = 0
    for (let i = 0; i < d.length; i += 4) total += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
    return total / (d.length / 4)
  } catch {
    return null
  }
}
