import { execSync } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { CACHE_DIR } from './support/run-data.ts'

/**
 * Tur sonu (testler başarısız olsa da çalışır): YALNIZ bu turun kurduğu ve bu turun hesaplarının açtığı hesap, ilan, fotoğraf
 * ve kategorileri siler (kimlikler turun `manifest.json` dosyasından), sonra bu turun klasörünü (şifre, oturum dosyaları) kaldırır.
 */
export default async function globalTeardown() {
  execSync(`pnpm --filter @sepotto/backend -s test:ui-data cleanup "${CACHE_DIR}"`, { stdio: 'inherit' })
  await rm(CACHE_DIR, { recursive: true, force: true })
}
