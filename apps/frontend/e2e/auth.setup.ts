import { expect, test as setup } from '@playwright/test'
import { runData, sessionFile, type Who } from './support/run-data.ts'

/**
 * Rol başına bir kez giriş: oturum çerezi dosyaya yazılır, testler girişi tekrarlamaz (istek sınırına takılmaz,
 * tur hızlı biter). Arayüzden giriş ayrıca `auth.spec.ts`'te test edilir.
 */
for (const who of ['owner', 'other', 'moderator', 'admin'] as const satisfies Who[]) {
  setup(`oturum aç: ${who}`, async ({ request }) => {
    const { accounts, password } = runData()
    const res = await request.post('/api/v1/auth/login', { data: { email: accounts[who].email, password } })
    expect(res.status(), await res.text()).toBe(200)
    await request.storageState({ path: sessionFile(who) })
  })
}
