import { execSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { CACHE_DIR, OUTBOX_DIR } from './support/run-data.ts'

/**
 * Tur başı: önceki turun artıklarını siler (veritabanı ve posta kutusu), bu tur için hesapları ve kategoriyi kurar
 * (bkz. ui-test-data.ts).
 */
export default function globalSetup() {
  rmSync(OUTBOX_DIR, { recursive: true, force: true })
  execSync(`pnpm --filter @sepotto/backend -s test:ui-data setup "${CACHE_DIR}"`, { stdio: 'inherit' })
}
