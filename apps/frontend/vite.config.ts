import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // /api isteklerini backend'e aktar: tarayıcı için frontend ve backend aynı adreste görünür
    // (CORS ayarı gerekmez, oturum cookie'si sorunsuz çalışır).
    proxy: {
      '/api': 'http://localhost:3000',
    },
  },
})
