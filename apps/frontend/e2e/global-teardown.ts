import { execSync } from 'node:child_process'
import { CACHE_DIR } from './support/run-data.ts'

/**
 * Tur sonu (testler başarısız olsa da çalışır): YALNIZ bu turun kurduğu ve bu turun hesaplarının açtığı hesap, ilan, fotoğraf
 * ve kategorileri siler (kimlikler turun `manifest.json` dosyasından, sahiplikleri doğrulanarak). Turun klasörünü (şifre, oturum
 * dosyaları) da o betik, ancak temizlik başarıyla bitince kaldırır: kayıt dosyası yoksa, bozuksa ya da başka kayda ait kimlik
 * içeriyorsa klasör incelenmek üzere yerinde kalır (burada ayrıca silinmez).
 */
export default function globalTeardown() {
  execSync(`pnpm --filter @sepotto/backend -s test:ui-data cleanup "${CACHE_DIR}"`, { stdio: 'inherit' })
}
