import { useState } from 'react'
import { HeartIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useFavorite } from './queries'
import './favorites.css'

/**
 * Favori kalbi (karar #79). İki biçim:
 * - `icon`: ilan kartında fiyat satırının sağında (fotoğrafın üstünü kapatmaz). Adı ilan başlığıyla birlikte okunur
 *   ("Favorilere ekle: Yol bisikleti"); durum `aria-pressed` ile.
 * - `labeled`: İlan Detay'da "Sepete ekle"nin yanında, yazılı ("Favorilere ekle" / "Favorilerinde"; telefonda yalnız kalp).
 * Kartın bağlantısının üstünde durur (`relative z-10`): basınca ilana gidilmez.
 */
export function FavoriteButton({
  number,
  title,
  variant = 'icon',
  className,
}: {
  number: number
  title: string
  variant?: 'icon' | 'labeled'
  className?: string
}) {
  const { on, toggle } = useFavorite(number)
  // Eklenince kalp bir kez büyüyüp oturur; `key` her eklemede animasyonu baştan başlatır
  const [pops, setPops] = useState(0)
  const hint = on ? 'Favorilerden çıkar' : 'Favorilere ekle'

  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={variant === 'icon' ? `Favorilere ekle: ${title}` : undefined}
      title={hint}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (!on) setPops((p) => p + 1)
        toggle()
      }}
      className={cn(
        'relative z-10 inline-flex shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50',
        variant === 'icon'
          ? '-mr-2 size-9 text-foreground/70 hover:bg-favorite-soft hover:text-favorite aria-pressed:text-favorite max-md:-mr-2.5 max-md:size-10'
          : 'h-12 gap-2 border border-input bg-card px-4 text-[0.94rem] font-semibold hover:border-favorite hover:text-favorite-strong aria-pressed:border-favorite/40 aria-pressed:bg-favorite-soft aria-pressed:text-favorite-strong max-sm:w-12 max-sm:px-0',
        className,
      )}
    >
      <HeartIcon
        key={pops}
        aria-hidden
        className={cn(
          'size-5 transition-colors',
          on && 'fill-current',
          variant === 'labeled' && on && 'text-favorite',
          on && pops > 0 && 'favorite-pop',
        )}
      />
      {variant === 'labeled' && (
        <span className="max-sm:sr-only">{on ? 'Favorilerinde' : 'Favorilere ekle'}</span>
      )}
    </button>
  )
}
