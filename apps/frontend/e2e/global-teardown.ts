import { execSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { CACHE_DIR } from './support/run-data.ts'

/**
 * Tur sonu (testler başarısız olsa da çalışır): arayüz testlerinin kurduğu hesap, ilan, fotoğraf ve kategorileri siler,
 * sonra bu tura özel şifre ve oturum dosyalarını da kaldırır (hesaplar silindiği için zaten geçersizdir; diskte durmasın).
 */
export default async function globalTeardown() {
  execSync('pnpm --filter @sepotto/backend -s test:ui-data cleanup', { stdio: 'inherit' })
  await rm(CACHE_DIR, { recursive: true, force: true })
}
