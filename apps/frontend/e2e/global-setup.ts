import { execSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { CACHE_DIR, OUTBOX_DIR } from './support/run-data.ts'

/**
 * Tur başı: bu turun klasöründe hesapları ve kategoriyi kurar (bkz. ui-test-data.ts). Sahibi kapanmış eski turların artıklarını
 * da o betik siler. Sahip süreç = bu Playwright süreci: çalıştığı sürece başka tur bu turun verisine dokunmaz.
 * Veri TEST veritabanına yazılır (`apps/backend/test/test-target.ts`); test sunucusu açılırken hazırlanıp doğrulanmıştır.
 */
export default function globalSetup() {
  rmSync(OUTBOX_DIR, { recursive: true, force: true })
  execSync(`pnpm --filter @sepotto/backend -s test:ui-data setup "${CACHE_DIR}" ${process.pid}`, { stdio: 'inherit' })
}
