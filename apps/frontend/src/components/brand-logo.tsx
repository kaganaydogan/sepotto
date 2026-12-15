import { useEffect, useState } from 'react'
import { BRAND } from '@/lib/brand'
import { whenPageQuiet } from '@/lib/page-quiet'
import { cn } from '@/lib/utils'
import './brand-logo.css'

/*
 * Logo çizimi marka paketindeki `sepotto-logo.svg` / `sepotto-simge.svg` dosyalarından olduğu gibi alındı (yol verileri aynen).
 * Dosyada tek yol olan parçalar burada ayrı öğelere bölündü: açılışta her biri kendi yerinden gelip birleşsin. Bölmek çizimi
 * değiştirmez (parçalar üst üste binmiyor). Logo değişirse yollar yeniden paketten kopyalanır, elle çizilmez.
 */

/** Simgenin iki halkası (koyu) ve üstlerindeki iki açık yeşil parıltı */
const RING_LEFT =
  'M390 285 C378 283 369 282 358 282 C263 282 186 359 186 454 C186 549 263 626 358 626 C450 626 526 554 530 463 C451 448 385 374 390 285 Z M433 454 A75 75 0 1 0 283 454 A75 75 0 1 0 433 454 Z'
const RING_RIGHT =
  'M390 285 C396 195 469 125 561 125 C655 125 731 201 731 296 C731 390 655 466 561 466 Q545 466 530 463 C535 378 473 301 390 285 Z M636 296 A75 75 0 1 0 486 296 A75 75 0 1 0 636 296 Z'
const GLOW_LEFT = 'M186 454 C186 359 263 282 358 282 C369 282 378 283 390 285 C388 331 404 373 431 404 C365 355 207 368 186 472 Q186 464 186 454 Z'
const GLOW_RIGHT = 'M731 296 C731 390 655 466 561 466 Q545 466 530 463 C533 417 516 374 488 341 C558 401 706 364 730 280 Q731 288 731 296 Z'

const O = 'M48 -86.85 A100 99 0 1 0 57 -81.34 L22 -42 A47 47 0 1 1 12 -45.44 Z'
const T = 'M0 297 H27 V244 H83 V297 H127 V343 H83 V406 Q83 439 133 428 V483 C72 495 27 477 27 417 V343 H0 Z'
/** "sepotto" harfleri; `at`: dosyadaki yerleştirme (transform), `o`: dönerek gelen halkalı harf */
const LETTERS: { d: string; at?: string; o?: boolean }[] = [
  {
    d: 'M943 338 L899 354 C893 339 882 331 866 331 C853 331 845 337 845 346 C845 356 855 360 883 366 C926 374 947 391 947 424 C947 463 914 486 870 486 C827 486 797 464 786 428 L833 413 C839 432 852 441 871 441 C885 441 895 435 895 425 C895 415 884 411 857 405 C816 397 793 381 793 348 C793 313 823 291 866 291 C904 291 932 308 943 338 Z',
  },
  {
    d: 'M1145 400 H1010 C1014 424 1031 439 1055 439 C1072 439 1085 432 1094 418 L1139 436 C1121 469 1092 486 1053 486 C996 486 956 445 956 389 C956 333 997 291 1052 291 C1111 291 1151 335 1145 400 Z M1012 364 H1093 C1088 344 1074 333 1053 333 C1033 333 1018 344 1012 364 Z',
  },
  {
    d: 'M1157 550 V297 H1209 V317 C1221 301 1242 292 1266 292 C1317 292 1355 334 1355 389 C1355 445 1317 487 1266 487 C1243 487 1222 478 1210 462 V550 Z M1206 389 C1206 416 1226 435 1253 435 C1280 435 1299 416 1299 389 C1299 361 1280 340 1253 340 C1226 340 1206 361 1206 389 Z',
  },
  { d: O, at: 'translate(1463 391)', o: true },
  { d: T, at: 'translate(1559 0)' },
  { d: T, at: 'translate(1691 0)' },
  { d: O, at: 'translate(1932 391)', o: true },
]

/** Logo paketin çizimiyle, renkleri sitenin turkuazıyla: --primary (#0C7271) ve koyu temadaki açık turkuaz (#61BDB3) */
const INK = '#0C7271'
const MINT = '#61BDB3'

/** Açılış hareketi sayfa her yüklendiğinde bir kez oynar; site içinde gezerken tekrarlamaz */
let played = false
const PLAY_MS = 1800

/**
 * Logo (karar #66, #85). `full`: simge + yazı; `mark`: yalnız simge. `tone="inverse"`: koyu zemin (paketin beyaz sürümü: düz
 * beyaz, parıltısız). `animate`: halkalar iki yandan gelip birbirine geçer, parıltı oturur, harfler sırayla yükselir (yalnız
 * CSS: brand-logo.css); sayfa başına bir kez. `animate="always"`: her görünüşte oynar (boş sepet çizimi). Satır içi SVG'dir:
 * ayrı istek yok, yüklenince zıplama yok. Boy sınıfla verilir (`h-9`), genişlik oranla gelir.
 */
export function BrandLogo({
  variant = 'full',
  tone = 'default',
  animate = false,
  className,
}: {
  variant?: 'full' | 'mark'
  tone?: 'default' | 'inverse'
  animate?: boolean | 'always'
  className?: string
}) {
  const inverse = tone === 'inverse'
  const [play, setPlay] = useState(() => animate === 'always' || (animate && !played))
  // Sayfa açılışındaki hareket sayfa sakinleşene kadar ilk karede (parçalar görünmez) bekler: F5'te veri gelip sayfa çizilirken
  // oynarsa takılıyordu (page-quiet.ts). Boş sepet çizimi ("always") beklemez: o ekran açılırken sayfa zaten boşta.
  const [hold, setHold] = useState(() => animate === true && !played)
  useEffect(() => {
    if (!hold) return
    return whenPageQuiet(() => setHold(false))
  }, [hold])
  useEffect(() => {
    if (!play || hold) return
    played = true
    // Bitince sınıf kalkar: ekran boyu değişip logo gizlenip görününce hareket baştan oynamasın
    const timer = setTimeout(() => setPlay(false), PLAY_MS)
    return () => clearTimeout(timer)
  }, [play, hold])

  const full = variant === 'full'
  return (
    <svg
      viewBox={full ? '0 0 463 120' : '0 0 120 120'}
      role="img"
      aria-label={BRAND.name}
      className={cn('brand-logo h-9 w-auto shrink-0', className)}
      data-play={play || undefined}
      data-hold={(play && hold) || undefined}
    >
      <g
        transform={full ? 'translate(231.5 60) scale(.238) translate(-1109 -375.5)' : 'translate(60 60) scale(.218) translate(-458.5 -375.5)'}
        fill={inverse ? '#FFFFFF' : INK}
        fillRule="evenodd"
      >
        <g className="brand-logo-mark">
          <path className="brand-logo-ring-l" d={RING_LEFT} />
          <path className="brand-logo-ring-r" d={RING_RIGHT} />
          {!inverse && (
            <g fill={MINT}>
              <path className="brand-logo-glow-l" d={GLOW_LEFT} />
              <path className="brand-logo-glow-r" d={GLOW_RIGHT} />
            </g>
          )}
        </g>
        {full &&
          LETTERS.map((l, i) => (
            // Yerleştirme dış grupta: CSS hareketi (transform) dosyadaki konumu ezmesin
            <g key={i} transform={l.at}>
              <path className={l.o ? 'brand-logo-o' : 'brand-logo-letter'} d={l.d} style={{ animationDelay: `${600 + i * 55}ms` }} />
            </g>
          ))}
      </g>
    </svg>
  )
}

/**
 * Logonun yazısı tek başına, büyük süs olarak (alt bilginin altındaki marka yazısı). Harfler paketteki çizimin aynısı; her
 * harf ayrı öğe (`letterClassName`): üzerine gelince kalkma gibi harf harf hareket verilebilir. Renk `fill` ile (currentColor).
 */
export function BrandWordmark({ className, letterClassName }: { className?: string; letterClassName?: string }) {
  return (
    <svg viewBox="784 242 1250 310" aria-hidden className={className} fill="currentColor" fillRule="evenodd">
      {LETTERS.map((l, i) => (
        <g key={i} transform={l.at}>
          <path className={letterClassName} d={l.d} />
        </g>
      ))}
    </svg>
  )
}
