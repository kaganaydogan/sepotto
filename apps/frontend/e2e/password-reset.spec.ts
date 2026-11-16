import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { CHANGED_SUBJECT, RESET_SUBJECT, expireResetLinks, mailsTo, resetLinkIn, waitForMail } from './support/mailbox.ts'
import { NO_SESSION, fullName, runData } from './support/run-data.ts'

/**
 * Şifremi Unuttum ve Yeni Şifre: temel akış tarayıcıda.
 * Bağlantı, kullanıcının e-postasından okunur: test sunucusu e-postaları posta kutusu klasörüne yazar (karar #54).
 * Sunucu kuralları (token özeti, eş zamanlı kullanım, 60 sn bekleme, askıdaki hesap) backend e2e testlerinde.
 */

const NEW_PASSWORD = 'YeniSifre2026'

async function requestLink(page: Page, email: string) {
  await page.getByLabel('E-posta').fill(email)
  await page.getByRole('button', { name: 'Bağlantı Gönder' }).click()
}

/** Talep sonrası ekran; e-posta adresi çıkarılmış metni (iki ekranı karşılaştırmak için) */
async function sentScreenText(page: Page, email: string) {
  const status = page.getByRole('status').filter({ hasText: 'E-postanızı kontrol edin' })
  await expect(status).toBeVisible()
  await expect(status).toContainText(email)
  return (await status.innerText()).replace(email, '<e-posta>')
}

async function login(page: Page, email: string, password: string) {
  await page.getByLabel('E-posta').fill(email)
  await page.getByLabel('Şifre', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
}

test('kayıtlı ve kayıtlı olmayan e-postada ekrandaki yanıt aynı; e-posta yalnız kayıtlı adrese gider', async ({ page }) => {
  const { accounts, runId } = runData()
  const unknown = `ui-test-${runId}-kayitsiz@sepotto.test`
  const known = accounts.other.email

  await page.goto('/sifremi-unuttum')
  await requestLink(page, unknown)
  const forUnknown = await sentScreenText(page, unknown)

  await page.getByRole('button', { name: 'Başka bir e-posta dene' }).click()
  await requestLink(page, known)
  const forKnown = await sentScreenText(page, known)

  expect(forKnown).toBe(forUnknown)
  // Farkı yalnız gerçek posta kutusu bilir: kayıtlı adrese bağlantı geldi, kayıtlı olmayana hiçbir şey gelmedi
  await waitForMail(known, RESET_SUBJECT)
  expect(mailsTo(unknown)).toEqual([])
})

test('e-postadaki bağlantıyla yeni şifre: eski şifre ve eski oturum geçersiz, yeni şifre çalışır; bağlantı ikinci kez kullanılamaz', async ({
  page,
  browser,
  baseURL,
}) => {
  const { accounts, password } = runData()
  const user = accounts.reset

  // Kullanıcının başka bir cihazda açık oturumu var (şifreyi bilen biri de olabilir)
  const otherDevice = await browser.newContext({ baseURL, storageState: NO_SESSION })
  const otherLogin = await otherDevice.request.post('/api/v1/auth/login', { data: { email: user.email, password } })
  expect(otherLogin.status()).toBe(200)

  let link = ''
  await test.step('Giriş Yap → Şifremi Unuttum: yazılan e-posta taşınır, bağlantı istenir', async () => {
    await page.goto('/giris')
    await page.getByLabel('E-posta').fill(user.email)
    await page.getByRole('link', { name: 'Şifremi Unuttum' }).click()
    await expect(page).toHaveURL('/sifremi-unuttum')
    await expect(page.getByLabel('E-posta')).toHaveValue(user.email)
    await page.getByRole('button', { name: 'Bağlantı Gönder' }).click()
    await sentScreenText(page, user.email)

    const mail = await waitForMail(user.email, RESET_SUBJECT)
    link = resetLinkIn(mail)
    // Bağlantı bu sitenin Yeni Şifre sayfasına gider; token adresin # kısmında (sunucuya gönderilmez)
    expect(link.startsWith(new URL('/yeni-sifre#', page.url()).href)).toBe(true)
  })

  await test.step('bağlantıyı aç, yeni şifreyi belirle → Giriş Yap ekranı, başarı mesajı', async () => {
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'Yeni Şifre' })).toBeVisible()
    await expect(page.getByText(`${user.email} hesabı için yeni şifrenizi belirleyin.`)).toBeVisible()

    // Tekrar uyuşmazsa sunucuya gidilmez, hata tekrar alanında
    await page.getByLabel('Yeni şifre', { exact: true }).fill(NEW_PASSWORD)
    await page.getByLabel('Yeni şifre tekrarı').fill('BaskaSifre2026')
    await page.getByRole('button', { name: 'Şifreyi Kaydet' }).click()
    await expect(page.getByLabel('Yeni şifre tekrarı')).toHaveAccessibleDescription('Şifreler eşleşmiyor')

    await page.getByLabel('Yeni şifre tekrarı').fill(NEW_PASSWORD)
    await page.getByRole('button', { name: 'Şifreyi Kaydet' }).click()
    await expect(page).toHaveURL('/giris')
    await expect(page.getByRole('status').filter({ hasText: 'Şifreniz güncellendi.' })).toBeVisible()
  })

  await test.step('diğer cihazdaki oturum kapandı; hesabın sahibine "şifreniz değiştirildi" e-postası gitti', async () => {
    expect((await otherDevice.request.get('/api/v1/auth/me')).status()).toBe(401)
    await otherDevice.close()

    const notice = await waitForMail(user.email, CHANGED_SUBJECT)
    // Bilgilendirme e-postasında bağlantı/token yok
    expect(notice.text).not.toContain('/yeni-sifre')
  })

  await test.step('eski şifre reddedilir, yeni şifreyle giriş yapılır', async () => {
    await login(page, user.email, password)
    await expect(page.getByRole('alert')).toHaveText('E-posta veya şifre hatalı')

    await login(page, user.email, NEW_PASSWORD)
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('button', { name: `Hesap menüsü: ${fullName(user)}` })).toBeVisible()
  })

  await test.step('kullanılmış bağlantı: nedeni söylenir, yeni bağlantı istenebilir; şifre değişmez', async () => {
    await page.goto(link)
    const problem = page.getByRole('alert')
    await expect(problem.getByRole('heading', { name: 'Bu bağlantı kullanıldı' })).toBeVisible()
    await expect(problem).toContainText('daha önce kullanıldı')
    await expect(page.getByLabel('Yeni şifre', { exact: true })).toHaveCount(0)

    // Form gizlense de sunucu da reddeder: bağlantıyla doğrudan istek şifreyi değiştirmez
    const token = new URL(link).hash.slice(1)
    const reuse = await page.request.post('/api/v1/auth/reset-password', {
      data: { token, password: 'BaskaSifre2026', passwordConfirm: 'BaskaSifre2026' },
    })
    expect(reuse.status()).toBe(400)
    expect(((await reuse.json()) as { code: string }).code).toBe('RESET_LINK_USED')

    await problem.getByRole('link', { name: 'Yeni bağlantı iste' }).click()
    await expect(page).toHaveURL('/sifremi-unuttum')
  })

  // Son adım: şifre gerçekten değişmedi (hâlâ ikinci denemedeki yeni şifre geçerli)
  const check = await browser.newContext({ baseURL, storageState: NO_SESSION })
  expect((await check.request.post('/api/v1/auth/login', { data: { email: user.email, password: NEW_PASSWORD } })).status()).toBe(200)
  await check.close()
})

test('süresi geçmiş bağlantı: nedeni söylenir, form açılmaz; şifre değişmez', async ({ page, browser, baseURL }) => {
  const { accounts, password } = runData()
  const user = accounts.resetExpired

  await page.goto('/sifremi-unuttum')
  await requestLink(page, user.email)
  await sentScreenText(page, user.email)
  const link = resetLinkIn(await waitForMail(user.email, RESET_SUBJECT))

  // 30 dakika beklemek yerine bağlantının bitiş zamanı geçmişe çekilir
  expireResetLinks(user.email)

  await page.goto(link)
  const problem = page.getByRole('alert')
  await expect(problem.getByRole('heading', { name: 'Bağlantının süresi doldu' })).toBeVisible()
  await expect(problem).toContainText('30 dakika geçerlidir')
  await expect(page.getByLabel('Yeni şifre', { exact: true })).toHaveCount(0)

  const token = new URL(link).hash.slice(1)
  const late = await page.request.post('/api/v1/auth/reset-password', {
    data: { token, password: NEW_PASSWORD, passwordConfirm: NEW_PASSWORD },
  })
  expect(late.status()).toBe(400)
  expect(((await late.json()) as { code: string }).code).toBe('RESET_LINK_EXPIRED')

  // Eski şifre hâlâ geçerli, yenisi değil
  const check = await browser.newContext({ baseURL, storageState: NO_SESSION })
  const login = (pw: string) => check.request.post('/api/v1/auth/login', { data: { email: user.email, password: pw } })
  expect((await login(NEW_PASSWORD)).status()).toBe(401)
  expect((await login(password)).status()).toBe(200)
  await check.close()

  await problem.getByRole('link', { name: 'Yeni bağlantı iste' }).click()
  await expect(page).toHaveURL('/sifremi-unuttum')
})

test('eksik veya uydurma bağlantı: "Bağlantı geçersiz"', async ({ page }) => {
  for (const path of ['/yeni-sifre', '/yeni-sifre#uydurma-token-degeri-1234567890abcdefghijklmnop']) {
    await page.goto(path)
    await expect(page.getByRole('alert').getByRole('heading', { name: 'Bağlantı geçersiz' })).toBeVisible()
    await expect(page.getByLabel('Yeni şifre', { exact: true })).toHaveCount(0)
  }
})
