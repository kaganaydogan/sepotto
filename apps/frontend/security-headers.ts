import { createHash } from 'node:crypto'
import type { Plugin } from 'vite'

/**
 * Tarayıcı güvenliği (karar #109), tek yerden. İki parça vardır:
 *
 * 1. İçerik kuralı (CSP), derlemede her HTML dosyasının başına yazılır; dosyayı hangi sunucu verirse versin geçerlidir. Sayfada yalnız
 *    sitenin kendi dosyaları çalışır: araya sokulmuş betik, dış adresten kod, dışarıya istek, `eval` engellenir. index.html'deki tek
 *    satır içi betik (home-preload.ts) özetiyle tanınır; metni değişirse özet de derlemede değişir.
 * 2. `SITE_HEADERS`: dosyaları veren sunucunun eklemesi gereken başlıklar (HTML'in içine yazılamayanlar). `vite preview` buradan
 *    alır; yayın sunucusunun ayarı da bunlarla aynı olmalı. API'nin başlıkları: apps/backend/src/app.setup.ts.
 *
 * Kural yalnız derlenmiş sitededir: geliştirme sunucusu sayfaya kendi satır içi betiğini ekler. Arayüz testleri derlenmiş siteyi açar ve
 * bir ihlal olursa başarısız olur (e2e/support/fixtures.ts).
 */
export const SITE_HEADERS = {
  // Tanıtım filmi ve yönetimdeki telefon önizlemesi siteyi kendi içinde açar; başka site açamaz (tıklama tuzağı)
  'Content-Security-Policy': "frame-ancestors 'self'",
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
}

/** Stil: Tailwind dosyadan gelir, ama bileşenler ve hareketler öğeye satır içi stil yazar. `blob:` / `data:`: yüklenecek fotoğrafın önizlemesi */
const contentPolicy = (scriptHashes: string[]) =>
  [
    "default-src 'self'",
    ["script-src 'self'", ...scriptHashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')

const CHARSET = '<meta charset="UTF-8" />'

export function withContentPolicy(html: string): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
  )
  if (!html.includes(CHARSET)) throw new Error(`İçerik kuralı: sayfada ${CHARSET} yok`)
  // İlk sırada: kural yalnız kendinden sonra gelene uygulanır, karakter kümesi de ilk 1024 baytta aranır
  const meta = `${CHARSET}\n    <meta http-equiv="Content-Security-Policy" content="${contentPolicy(hashes)}" />`
  return html.replace(CHARSET, '').replace('<head>', `<head>\n    ${meta}`)
}

/** Eklentilerin SONUNCUSU olmalı: özet, sayfaya başka eklentilerin yazdığı betikler üzerinden hesaplanır */
export function contentSecurity(): Plugin {
  return { name: 'content-security', apply: 'build', transformIndexHtml: { order: 'post', handler: withContentPolicy } }
}

/** Paylaşım kartı görselinin adresi tam olmalı (mesaj uygulamaları göreli adresi açmaz): derlemede `SITE_URL` verilirse başına eklenir */
export function socialCard(siteUrl = process.env.SITE_URL): Plugin {
  const origin = siteUrl ? new URL(siteUrl).origin : ''
  return {
    name: 'social-card',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('content="/paylasim.png"', `content="${origin}/paylasim.png"`),
  }
}
