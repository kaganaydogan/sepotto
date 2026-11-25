import { useEffect, useId, useState } from 'react'
import { BRAND } from '@/lib/brand'
import { cn } from '@/lib/utils'
import './brand-logo.css'

/** "sepotto" yazısının harfleri (logo dosyasındaki çizim, harf harf): açılışta sırayla düşerler */
const LETTERS = [
  'M148.56 67.36H162.08Q162.32 69.68 164.24 71.12Q166.16 72.56 168.96 72.56Q171.52 72.56 172.92 71.56Q174.32 70.56 174.32 68.96Q174.32 67.04 172.32 66.12Q170.32 65.2 165.84 64.08Q161.04 62.96 157.84 61.72Q154.64 60.48 152.32 57.8Q150 55.12 150 50.56Q150 46.72 152.12 43.56Q154.24 40.4 158.36 38.56Q162.48 36.72 168.16 36.72Q176.56 36.72 181.4 40.88Q186.24 45.04 186.96 51.92H174.32Q174 49.6 172.28 48.24Q170.56 46.88 167.76 46.88Q165.36 46.88 164.08 47.8Q162.8 48.72 162.8 50.32Q162.8 52.24 164.84 53.2Q166.88 54.16 171.2 55.12Q176.16 56.4 179.28 57.64Q182.4 58.88 184.76 61.64Q187.12 64.4 187.2 69.04Q187.2 72.96 185 76.04Q182.8 79.12 178.68 80.88Q174.56 82.64 169.12 82.64Q163.28 82.64 158.72 80.64Q154.16 78.64 151.52 75.16Q148.88 71.68 148.56 67.36Z',
  'M236.64 62.96H205.68Q206 67.12 208.36 69.32Q210.72 71.52 214.16 71.52Q219.28 71.52 221.28 67.2H235.84Q234.72 71.6 231.8 75.12Q228.88 78.64 224.48 80.64Q220.08 82.64 214.64 82.64Q208.08 82.64 202.96 79.84Q197.84 77.04 194.96 71.84Q192.08 66.64 192.08 59.68Q192.08 52.72 194.92 47.52Q197.76 42.32 202.88 39.52Q208 36.72 214.64 36.72Q221.12 36.72 226.16 39.44Q231.2 42.16 234.04 47.2Q236.88 52.24 236.88 58.96Q236.88 60.88 236.64 62.96ZM222.88 55.36Q222.88 51.84 220.48 49.76Q218.08 47.68 214.48 47.68Q211.04 47.68 208.68 49.68Q206.32 51.68 205.76 55.36Z',
  'M270.72 36.72Q276.24 36.72 280.72 39.52Q285.2 42.32 287.8 47.52Q290.4 52.72 290.4 59.6Q290.4 66.48 287.8 71.72Q285.2 76.96 280.72 79.8Q276.24 82.64 270.72 82.64Q266.08 82.64 262.52 80.72Q258.96 78.8 256.96 75.76V103.28H243.28V37.36H256.96V43.68Q258.96 40.56 262.48 38.64Q266 36.72 270.72 36.72ZM266.64 48.64Q262.56 48.64 259.72 51.6Q256.88 54.56 256.88 59.68Q256.88 64.8 259.72 67.76Q262.56 70.72 266.64 70.72Q270.72 70.72 273.6 67.72Q276.48 64.72 276.48 59.6Q276.48 54.48 273.64 51.56Q270.8 48.64 266.64 48.64Z',
  'M294.08 59.68Q294.08 52.8 297.12 47.56Q300.16 42.32 305.44 39.52Q310.72 36.72 317.28 36.72Q323.84 36.72 329.12 39.52Q334.4 42.32 337.44 47.56Q340.48 52.8 340.48 59.68Q340.48 66.56 337.4 71.8Q334.32 77.04 329 79.84Q323.68 82.64 317.12 82.64Q310.56 82.64 305.32 79.84Q300.08 77.04 297.08 71.84Q294.08 66.64 294.08 59.68ZM326.56 59.68Q326.56 54.32 323.88 51.44Q321.2 48.56 317.28 48.56Q313.28 48.56 310.64 51.4Q308 54.24 308 59.68Q308 65.04 310.6 67.92Q313.2 70.8 317.12 70.8Q321.04 70.8 323.8 67.92Q326.56 65.04 326.56 59.68Z',
  'M371.84 70.4V82H364.88Q357.44 82 353.28 78.36Q349.12 74.72 349.12 66.48V48.72H343.68V37.36H349.12V26.48H362.8V37.36H371.76V48.72H362.8V66.64Q362.8 68.64 363.76 69.52Q364.72 70.4 366.96 70.4Z',
  'M403.52 70.4V82H396.56Q389.12 82 384.96 78.36Q380.8 74.72 380.8 66.48V48.72H375.36V37.36H380.8V26.48H394.48V37.36H403.44V48.72H394.48V66.64Q394.48 68.64 395.44 69.52Q396.4 70.4 398.64 70.4Z',
  'M407.6 59.68Q407.6 52.8 410.64 47.56Q413.68 42.32 418.96 39.52Q424.24 36.72 430.8 36.72Q437.36 36.72 442.64 39.52Q447.92 42.32 450.96 47.56Q454 52.8 454 59.68Q454 66.56 450.92 71.8Q447.84 77.04 442.52 79.84Q437.2 82.64 430.64 82.64Q424.08 82.64 418.84 79.84Q413.6 77.04 410.6 71.84Q407.6 66.64 407.6 59.68ZM440.08 59.68Q440.08 54.32 437.4 51.44Q434.72 48.56 430.8 48.56Q426.8 48.56 424.16 51.4Q421.52 54.24 421.52 59.68Q421.52 65.04 424.12 67.92Q426.72 70.8 430.64 70.8Q434.56 70.8 437.32 67.92Q440.08 65.04 440.08 59.68Z',
]
const HANDLE = 'M33 57 a27 24 0 0 1 54 0'
const BASKET =
  'M28 56 H92 Q97 56 96 61 L89 90 Q88 95 83 95 H37 Q32 95 31 90 L24 61 Q23 56 28 56 Z M51 65 a4 4 0 0 1 4 4 v13 a4 4 0 0 1 -8 0 v-13 a4 4 0 0 1 4 -4 Z M69 65 a4 4 0 0 1 4 4 v13 a4 4 0 0 1 -8 0 v-13 a4 4 0 0 1 4 -4 Z'

/** Açılış hareketi sayfa her yüklendiğinde bir kez oynar; site içinde gezerken tekrarlamaz */
let played = false
const PLAY_MS = 1600

/**
 * Logo (karar #66). `full`: simge + yazı; `mark`: yalnız simge. `tone="inverse"`: koyu zemin (sepet delikli beyaz kare).
 * `animate`: sayfa açılınca simge çizilir, harfler sırayla düşer (yalnız CSS: brand-logo.css). Satır içi SVG'dir: ayrı
 * istek yok, yüklenince zıplama yok. Boy sınıfla verilir (`h-9`), genişlik oranla gelir.
 */
export function BrandLogo({
  variant = 'full',
  tone = 'default',
  animate = false,
  className,
}: {
  variant?: 'full' | 'mark'
  tone?: 'default' | 'inverse'
  animate?: boolean
  className?: string
}) {
  const inverse = tone === 'inverse'
  const maskId = useId()
  const [play, setPlay] = useState(() => animate && !played)
  useEffect(() => {
    if (!play) return
    played = true
    // Bitince sınıf kalkar: ekran boyu değişip logo gizlenip görününce hareket baştan oynamasın
    const timer = setTimeout(() => setPlay(false), PLAY_MS)
    return () => clearTimeout(timer)
  }, [play])

  return (
    <svg
      viewBox={variant === 'full' ? '0 0 463 120' : '0 0 120 120'}
      role="img"
      aria-label={BRAND.name}
      className={cn('brand-logo h-9 w-auto shrink-0', className)}
      data-play={play || undefined}
    >
      {inverse ? (
        <>
          <mask id={maskId}>
            <rect width="120" height="120" fill="#fff" />
            <path d={HANDLE} fill="none" stroke="#000" strokeWidth="10" strokeLinecap="round" />
            <path d={BASKET} fill="#000" fillRule="evenodd" />
          </mask>
          <rect className="brand-logo-tile" width="120" height="120" rx="28" fill="#fff" mask={`url(#${maskId})`} />
        </>
      ) : (
        <>
          <rect className="brand-logo-tile" width="120" height="120" rx="28" fill="#0E7C7B" />
          <path className="brand-logo-handle" d={HANDLE} pathLength={1} fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" />
          <path className="brand-logo-basket" d={BASKET} fill="#fff" fillRule="evenodd" />
        </>
      )}
      {variant === 'full' && (
        <g fill={inverse ? '#fff' : '#10302F'}>
          {LETTERS.map((d, i) => (
            <path key={i} className="brand-logo-letter" d={d} style={{ animationDelay: `${520 + i * 60}ms` }} />
          ))}
        </g>
      )}
    </svg>
  )
}
