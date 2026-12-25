import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createLogger, defineConfig } from 'vite'
import { homePreload } from './home-preload.ts'
import { SITE_HEADERS, contentSecurity, socialCard } from './security-headers.ts'

/**
 * Backend henüz açılmadıysa (pnpm dev'in ilk saniyeleri) veya kod değişince yeniden derleniyorsa, Vite her /api
 * isteği için uzun bir kırmızı hata yığını basar. Bu durum geçicidir ve beklenir: yığın yerine 5 sn'de en fazla bir
 * kez tek satırlık açıklama yazılır. Başka her hata olduğu gibi gösterilir.
 */
const logger = createLogger()
const logError = logger.error.bind(logger)
let lastApiDownNotice = 0
logger.error = (msg, options) => {
  const code = (options?.error as { code?: string } | undefined)?.code
  if (msg.includes('http proxy error') && code === 'ECONNREFUSED') {
    if (Date.now() - lastApiDownNotice > 5_000) {
      lastApiDownNotice = Date.now()
      logger.warn('API henüz hazır değil (backend başlıyor veya yeniden derleniyor); birkaç saniye içinde düzelir.', {
        timestamp: true,
      })
    }
    return
  }
  logError(msg, options)
}

/**
 * /api isteklerinin gideceği backend. Geliştirmede 3000; arayüz testleri (Playwright) kendi backend'ini ayrı portta
 * açar ve bunu `API_PROXY_TARGET` ile verir (açık duran `pnpm dev`'e dokunmadan, temiz istek sınırıyla çalışsın).
 */
const apiProxy = { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:3000' }

export default defineConfig({
  customLogger: logger,
  plugins: [react(), tailwindcss(), socialCard(), homePreload(), contentSecurity()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    // Siteye giren paketlerin lisans metinleri: /lisanslar sayfası bu dosyayı okur (karar #111)
    license: { fileName: 'lisanslar.json' },
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        // Tanıtım filmi kendi çerçevesinde ayrı sayfadır (karar #99): kodu ve görselleri sitenin paketine girmez
        tanitim: fileURLToPath(new URL('./tanitim.html', import.meta.url)),
      },
    },
  },
  server: {
    // Backend gibi yalnız bu bilgisayar (karar #57), IPv4 adresinde: varsayılan "localhost" Node'da yalnız [::1]'e bağlanıyordu,
    // http://127.0.0.1:5173 kullanan araçlar (denetim betikleri, curl) bağlanamıyordu. Tarayıcı http://localhost:5173'te de açar.
    host: '127.0.0.1',
    port: 5173,
    // Port doluysa (ör. başka bir "pnpm dev" açık kalmış) sessizce 5174'e GEÇME, hata ver: backend yalnız
    // WEB_URL'deki adresten gelen istekleri kabul eder (CSRF koruması), başka portta giriş 403 alır.
    strictPort: true,
    // /api isteklerini backend'e aktar: tarayıcı için frontend ve backend aynı adreste görünür
    // (CORS ayarı gerekmez, oturum cookie'si sorunsuz çalışır).
    proxy: apiProxy,
  },
  // `vite preview` (derlenmiş uygulama): arayüz testleri bunun üzerinde çalışır, aynı proxy gerekir
  preview: {
    headers: SITE_HEADERS,
    strictPort: true,
    proxy: apiProxy,
  },
})
