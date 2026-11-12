import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createLogger, defineConfig } from 'vite'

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

export default defineConfig({
  customLogger: logger,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // Port doluysa (ör. başka bir "pnpm dev" açık kalmış) sessizce 5174'e GEÇME, hata ver: backend yalnız
    // WEB_URL'deki adresten gelen istekleri kabul eder (CSRF koruması), başka portta giriş 403 alır.
    strictPort: true,
    // /api isteklerini backend'e aktar: tarayıcı için frontend ve backend aynı adreste görünür
    // (CORS ayarı gerekmez, oturum cookie'si sorunsuz çalışır).
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
