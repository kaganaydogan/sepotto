import { execSync } from 'node:child_process'
import { CACHE_DIR } from './support/run-data.ts'

/** Tur başı: önceki turun artıklarını siler, bu tur için hesapları ve kategoriyi kurar (bkz. ui-test-data.ts). */
export default function globalSetup() {
  execSync(`pnpm --filter @sepotto/backend -s test:ui-data setup "${CACHE_DIR}"`, { stdio: 'inherit' })
}
