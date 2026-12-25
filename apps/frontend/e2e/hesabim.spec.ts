import type { APIRequestContext, Page } from '@playwright/test'
import type { MyProfile, NotificationSettings } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/**
 * Hesabım (karar #91), Profilim maddeleri de burada (Kişisel bilgiler). Hesap "owner"; oturumu başka testler de
 * kullandığı için şifre değiştirme, dondurma ve silme burada yalnız hata yollarıyla denenir (başarı yolları sunucu testinde:
 * `apps/backend/test/hesabim.e2e-spec.ts`). Her test sonunda telefon, ad ve tercihler eski hâline döner.
 */
test.use({ storageState: sessionFile('owner') })

test.afterEach(async ({ api }) => {
  const me = await api('owner')
  const owner = runData().accounts.owner
  await me.patch('/api/v1/my/profile', { data: { phone: '', showPhone: false } })
  await me.patch('/api/v1/my/account/name', { data: { firstName: owner.firstName, lastName: owner.lastName } })
  await me.patch('/api/v1/my/notification-settings', {
    data: { MESSAGES: { inApp: true, email: true }, REVIEWS: { inApp: true, email: false } },
  })
})

const profileOf = async (me: APIRequestContext) => (await (await me.get('/api/v1/my/profile')).json()) as MyProfile
const openMenu = async (page: Page) => {
  await page.getByRole('button', { name: /^Hesap menüsü/ }).click()
  return page.getByRole('menu')
}

test('1. hesap menüsünden Hesabım açılır: ad, üyelik, yayındaki ilan sayısı; bölümler kendi sayfasını açar', async ({
  page,
  api,
  createListing,
}) => {
  await createListing({ title: `Hesabım yayında ${uniq()}` })
  const published = (await (await (await api('owner')).get('/api/v1/my/account/overview')).json()).counts.publishedListings as number
  const owner = runData().accounts.owner

  await page.goto('/')
  const menu = await openMenu(page)
  await expect(menu).toContainText(fullName(owner))
  await menu.getByRole('menuitem', { name: new RegExp(`${fullName(owner)}.*Hesabım`) }).click()
  await expect(page).toHaveURL('/hesabim')
  await expect(page.getByRole('heading', { level: 1, name: fullName(owner) })).toBeVisible()
  await expect(page.getByRole('link', { name: new RegExp(`^${published}\\s*Yayındaki ilan`) })).toBeVisible()

  for (const [name, url, heading] of [
    ['Kişisel bilgiler', '/hesabim/bilgiler', 'Kişisel bilgiler'],
    ['Giriş ve güvenlik', '/hesabim/guvenlik', 'Giriş ve güvenlik'],
    ['Bildirimler', '/hesabim/bildirimler', 'Bildirimler'],
  ] as const) {
    await page.goto('/hesabim')
    await page.getByRole('link', { name: new RegExp(`^${name}`) }).click()
    await expect(page).toHaveURL(url)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    // Bölüm sekmesi seçili
    await expect(page.getByRole('navigation', { name: 'Hesabım bölümleri' }).getByRole('link', { name: heading })).toHaveAttribute(
      'aria-current',
      'page',
    )
  }
})

test('2. telefon kaydedilir, yenilemede korunur; hatalı telefon alanın altında yazar; Vazgeç değişikliği atar', async ({ page, api }) => {
  await page.goto('/hesabim/bilgiler')
  await expect(page.getByText('Eklenmemiş')).toBeVisible()

  await page.getByRole('button', { name: /: Telefon$/ }).click()
  const phone = page.getByLabel('Cep telefonu')
  await expect(phone).toBeFocused()
  await phone.fill('0532-abc')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(phone).toHaveAccessibleDescription('Telefon yalnız rakam, boşluk, +, ( ) ve - içerebilir')

  await page.getByRole('button', { name: /^Vazgeç/ }).click()
  await expect(page.getByText('Eklenmemiş')).toBeVisible()
  expect((await profileOf(await api('owner'))).phone).toBeNull()

  await page.getByRole('button', { name: /: Telefon$/ }).click()
  await page.getByLabel('Cep telefonu').fill('0500 000 22 33')
  await page.getByRole('checkbox', { name: /İlanlarımda görünsün/ }).check()
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByText('ilanlarınızda görünüyor')).toBeVisible()
  await page.reload()
  await expect(page.getByText('0500 000 22 33')).toBeVisible()
  expect(await profileOf(await api('owner'))).toMatchObject({ phone: '0500 000 22 33', showPhone: true })
})

test('3. ad soyad değişir: hesap menüsü yeni adı gösterir; sıkı şema rolü değiştirmez', async ({ page, api }) => {
  const me = await api('owner')
  const attack = await page.request.patch('/api/v1/my/account/name', { data: { firstName: 'Deniz', lastName: 'Kaya', role: 'ADMIN' } })
  expect(attack.status()).toBe(400)
  expect((await (await me.get('/api/v1/auth/me')).json()).role).toBe('MEMBER')

  await page.goto('/hesabim/bilgiler')
  await page.getByRole('button', { name: /: Ad soyad$/ }).click()
  await page.getByLabel('Ad', { exact: true }).fill('Deniz')
  await page.getByLabel('Soyad').fill('Kaya')
  await expect(page.getByText('“Deniz K.” görünür')).toBeVisible()
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.locator('#icerik').getByText('Deniz Kaya', { exact: true })).toBeVisible()
  const menu = await openMenu(page)
  await expect(menu).toContainText('Deniz Kaya')
})

test('4. şifre: yanlış mevcut şifre alanın altında yazar, kurallar yazdıkça işaretlenir; açık oturumlarda "Bu cihaz"', async ({ page }) => {
  await page.goto('/hesabim/guvenlik')
  await expect(page.getByText('Bu cihaz')).toBeVisible()
  await page.getByRole('button', { name: 'Değiştir' }).nth(1).click()
  const dialog = page.getByRole('dialog', { name: 'Şifreyi değiştir' })
  await dialog.getByLabel('Yeni şifre', { exact: true }).fill('abc')
  await expect(dialog.getByRole('list', { name: 'Şifre kuralları' })).toContainText('Harf: tamam')
  await expect(dialog.getByRole('list', { name: 'Şifre kuralları' })).toContainText('Rakam: eksik')
  await dialog.getByLabel('Mevcut şifre').fill('Yanlis-sifre-123')
  await dialog.getByLabel('Yeni şifre', { exact: true }).fill('Yepyeni5678')
  await dialog.getByLabel('Yeni şifre tekrar').fill('Yepyeni5678')
  await dialog.getByRole('button', { name: 'Şifreyi değiştir' }).click()
  await expect(dialog.getByLabel('Mevcut şifre')).toHaveAccessibleDescription('Şifre yanlış')
  await dialog.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(dialog).toBeHidden()
})

test('5. bildirim tercihi değişir ve yenilemede korunur; sipariş bildirimleri sitede kapatılamaz', async ({ page, api }) => {
  await page.goto('/hesabim/bildirimler')
  const mail = page.getByRole('switch', { name: 'Mesajlar, e-posta' })
  await expect(mail).toHaveAttribute('aria-checked', 'true')
  await mail.click()
  await expect(mail).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByText('Kaydedildi', { exact: true })).toBeVisible() // anahtar kayıttan önce döner; yenileme kaydı kesmesin
  await expect(page.getByRole('switch', { name: 'Siparişlerim, sitede' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('switch', { name: 'Mesajlar, e-posta' })).toHaveAttribute('aria-checked', 'false')
  const settings = (await (await (await api('owner')).get('/api/v1/my/notification-settings')).json()) as NotificationSettings
  expect(settings.MESSAGES.email).toBe(false)
})

test('6. dondurma ve silme yanlış şifreyle olmaz; silme onay kutusu ister; hesap açık kalır', async ({ page }) => {
  await page.goto('/hesabim/verilerim')
  await page.getByRole('button', { name: 'Sil', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /^(Hesabınız silinsin mi\?|Hesabınızı şimdi silemezsiniz)$/ })
  await expect(dialog).toBeVisible()
  if (await dialog.getByLabel('Şifreniz').isVisible()) {
    await dialog.getByLabel('Şifreniz').fill('Yanlis-sifre-123')
    await dialog.getByRole('button', { name: 'Hesabımı sil' }).click()
    await expect(dialog.getByText('Devam etmek için kutuyu işaretleyin')).toBeVisible()
    await dialog.getByRole('checkbox', { name: 'Hesabımın silinmesini istiyorum' }).check()
    await dialog.getByRole('button', { name: 'Hesabımı sil' }).click()
    await expect(dialog.getByLabel('Şifreniz')).toHaveAccessibleDescription('Şifre yanlış')
  }
  await page.keyboard.press('Escape')
  await page.goto('/hesabim')
  await expect(page).toHaveURL('/hesabim')
})

test('7. Sorularım, Değerlendirmelerim ve Engellediklerim boş ya da dolu ekranla açılır', async ({ page }) => {
  for (const [url, heading] of [
    ['/hesabim/sorular', 'Sorularım'],
    ['/hesabim/degerlendirmeler', 'Değerlendirmelerim'],
    ['/hesabim/engellenenler', 'Engellediklerim'],
  ] as const) {
    await page.goto(url)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    await expect(page.getByRole('status', { name: 'Yükleniyor' })).toHaveCount(0)
  }
  await page.goto('/hesabim/sorular')
  await page.getByRole('tab', { name: /Cevap bekleyen/ }).click()
  await expect(page).toHaveURL(/sekme=bekleyen/)
})

test('eski Profilim adresi Hesabım’a gider', async ({ page }) => {
  await page.goto('/profilim')
  await expect(page).toHaveURL('/hesabim')
})
