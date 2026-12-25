import { createHmac } from 'node:crypto'
import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { waitForMail } from './support/mailbox.ts'
import { NO_SESSION, runData, sessionFile } from './support/run-data.ts'

/**
 * Karar #110 · Ekip hesabında iki adımlı giriş, tarayıcıda baştan sona. Hesap "guarded" (moderatör), yalnız bu testin. Kilit, yarış ve
 * uç taraması sunucu testinde: `apps/backend/test/iki-adimli-giris.e2e-spec.ts`.
 */
test.use({ storageState: NO_SESSION })

/** Doğrulama uygulamasının gösterdiği kod */
function appCode(secret: string): string {
  let bits = ''
  for (const c of secret) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const mac = createHmac('sha1', key).update(counter).digest()
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** Kullanılmış kod ikinci kez geçmez: uygulamadaki sıradaki kod */
const nextStep = (page: Page) => page.waitForTimeout(30_200 - (Date.now() % 30_000))

/** Sekmeye geri dönülmüş gibi */
const focusTab = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))

const noScroll = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight]))
    .toEqual([0, 0])

test('kurulum, kodla giriş, yedek kod ve sıfırlama', async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000)
  const { accounts, password } = runData()
  const user = accounts.guarded
  const login = async () => {
    await page.getByLabel('E-posta').fill(user.email)
    await page.getByLabel('Şifre', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
  }
  const logout = async () => {
    expect((await page.request.post('/api/v1/auth/logout', { headers: { Origin: baseURL! } })).status()).toBe(204)
  }

  await page.goto('/giris')
  await login()
  await expect(page).toHaveURL('/yonetim')
  await page.goto('/hesabim/guvenlik')
  await page.getByRole('link', { name: 'Kur', exact: true }).click()

  // 1. adım: e-postadaki kod
  await expect(page.getByRole('heading', { name: 'İki adımlı girişi kurun' })).toBeVisible()
  await noScroll(page)
  const mail = await waitForMail(user.email, 'İki adımlı giriş kurulum kodunuz')
  await page.getByLabel('E-postadaki kod').fill(mail.text.match(/^\d{6}$/m)![0])

  // 2. adım: uygulama. Karekod sayfada çizilir
  await expect(page.getByRole('heading', { name: 'Uygulamayı bağlayın' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Karekod' })).toBeVisible()
  await noScroll(page)
  const secret = (await page.locator('.tf-key').innerText()).replace(/\s/g, '')
  await page.getByLabel('Uygulamadaki kod').last().fill(appCode(secret))

  // 3. adım: yedek kodlar; kaydettiğini söylemeden geçilmez, sekmeye dönünce kaybolmaz
  await expect(page.getByRole('heading', { name: 'Yedek kodlarınız' })).toBeVisible()
  const codes = await page.getByRole('list', { name: 'Yedek kodlar' }).getByRole('listitem').allInnerTexts()
  expect(codes).toHaveLength(10)
  // Bu arada oturum kapanmış olsa bile kodlar ekranda kalır
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Oturum açmanız gerekiyor' } }))
  const asked = page.waitForResponse('**/api/v1/auth/me')
  await focusTab(page)
  await asked
  await page.waitForTimeout(300)
  await expect(page.getByRole('heading', { name: 'Yedek kodlarınız' })).toBeVisible()
  await page.unroute('**/api/v1/auth/me')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'İndir' }).click()
  expect((await download).suggestedFilename()).toBe('sepotto-yedek-kodlar.txt')
  await expect(page.getByRole('button', { name: 'Bitir' })).toBeDisabled()
  await page.getByText('Kodları güvenli bir yere kaydettim').click()
  await page.getByRole('button', { name: 'Bitir' }).click()
  await expect(page).toHaveURL('/hesabim/guvenlik')
  await expect(page.getByText('10 kod kaldı')).toBeVisible()

  // Kodla giriş: yanlış kod uyarır; kod girilene kadar site misafir gibi, yönetim kapalı
  await logout()
  await page.goto('/giris')
  await login()
  await expect(page).toHaveURL('/giris/dogrulama')
  await noScroll(page)
  const now = appCode(secret)
  await page.getByLabel('Doğrulama kodu').fill(now === '000000' ? '111111' : '000000')
  await expect(page.getByRole('alert')).toHaveText('Kod yanlış ya da süresi doldu.')
  // Beklerken yarım oturumun süresi dolduysa giriş ekranına döner
  await page.route('**/api/v1/auth/two-factor/verify', (route) => route.fulfill({ status: 401, json: { code: 'UNAUTHENTICATED', message: 'Oturum açmanız gerekiyor' } }))
  await page.getByLabel('Doğrulama kodu').fill('222222')
  await expect(page).toHaveURL('/giris')
  await page.unroute('**/api/v1/auth/two-factor/verify')
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Giriş Yap' }).first()).toBeVisible()
  await page.goto('/yonetim/ilanlar')
  await expect(page).toHaveURL('/giris/dogrulama')
  await nextStep(page)
  await page.getByLabel('Doğrulama kodu').fill(appCode(secret))
  // Geldiği sayfaya döner
  await expect(page).toHaveURL('/yonetim/ilanlar')

  // Yedek kod
  await logout()
  await page.goto('/giris')
  await login()
  await page.getByRole('button', { name: 'Yedek kod kullan' }).click()
  await page.getByLabel('Yedek kod').fill(codes[0].toLowerCase())
  await page.getByRole('button', { name: 'Doğrula' }).click()
  await expect(page).toHaveURL('/yonetim')

  // Sistem Yöneticisi görür ve sıfırlar; kişinin oturumu kapanır
  const context = await browser.newContext({ baseURL, storageState: sessionFile('admin') })
  try {
    const admin = await context.newPage()
    // Yönetici oturumu ortak: şifre penceresinin açılıp açılmayacağı önceki testlere bağlı kalmasın
    expect((await admin.request.post('/api/v1/my/account/confirm-password', { data: { password } })).status()).toBe(200)
    await admin.goto(`/yonetim/kullanicilar?durum=ekip&ara=${encodeURIComponent(user.email)}`)
    const row = admin.getByRole('row', { name: new RegExp(user.email) })
    await expect(row).toContainText('Açık')
    await row.getByRole('link').first().click()
    await admin.getByRole('link', { name: /^Güvenlik/ }).click()
    await expect(admin.getByText('9 yedek kod duruyor')).toBeVisible()
    await admin.getByRole('button', { name: 'Sıfırla' }).click()
    const dialog = admin.getByRole('dialog', { name: 'İki adımlı giriş sıfırlansın mı?' })
    await dialog.getByRole('button', { name: 'Sıfırla' }).click()
    await expect(dialog.getByText('Gerekçe zorunlu')).toBeVisible()
    await dialog.getByLabel('Gerekçe').fill('Telefonunu kaybetti')
    // Şifre penceresi açıkken kodun 12 saati dolar: kod penceresi onun yerine geçmez, ardından açılır; işlem yarım kalmaz
    await admin.route('**/two-factor/reset', (route) => route.fulfill({ status: 403, json: { code: 'REAUTH_REQUIRED', message: 'Şifre gerekli' } }), { times: 1 })
    await dialog.getByRole('button', { name: 'Sıfırla' }).click()
    const reauth = admin.getByRole('dialog', { name: 'Şifrenizi doğrulayın' })
    await expect(reauth).toBeVisible()
    const inbox = /\/api\/v1\/admin\/inbox/
    await admin.route(inbox, (route) => route.fulfill({ status: 403, json: { code: 'TWO_FACTOR_REQUIRED', message: 'Kod gerekli' } }))
    const expired = admin.waitForResponse(inbox, { timeout: 45_000 })
    await focusTab(admin)
    await expired
    await admin.unroute(inbox)
    await admin.waitForTimeout(300)
    await reauth.getByLabel('Şifreniz').fill(password)
    await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
    const codeAsk = admin.getByRole('dialog', { name: 'Doğrulama kodu' })
    await expect(codeAsk).toBeVisible()
    await admin.route('**/api/v1/auth/two-factor/verify', (route) => route.fulfill({ status: 200, json: {} }))
    await codeAsk.getByLabel('Doğrulama kodu').fill('123456')
    await expect(codeAsk).toBeHidden()
    await expect(admin.getByText('Henüz kurulmadı')).toBeVisible()
  } finally {
    await context.close()
  }
  await page.goto('/yonetim')
  await expect(page).toHaveURL('/giris')
})
