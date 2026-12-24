import type { Locator, Page } from '@playwright/test'
import type { AdminSettings, ListingLimits } from '@sepotto/shared'
import { expect, test } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/*
 * Karar #94 · Yönetim ekranları: Ayarlar, rol penceresi, İşlem geçmişi, kategori taksit sınırı. Kuralların tamamı backend testinde
 * (`apps/backend/test/roller-ayarlar.e2e-spec.ts`); burada ekranın akışı. Ortak test veritabanındaki ayar ve taksit test içinde
 * eski hâline döndürülür.
 */

test.use({ storageState: sessionFile('admin') })

/** Şifre penceresi açılırsa doldurur; oturum son 15 dakikada doğrulandıysa açılmaz (karar #93) */
async function confirmIfAsked(page: Page, done: Locator) {
  const reauth = page.getByRole('dialog', { name: 'Şifrenizi doğrulayın' })
  await expect.poll(async () => (await reauth.count()) > 0 || (await done.count()) > 0).toBe(true)
  if ((await reauth.count()) === 0) return
  await reauth.getByLabel('Şifreniz').fill(runData().password)
  await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
  await expect(reauth).toBeHidden()
}

test('ayarlar: sınır kaydedilir, satıcıya yansır, işlem geçmişinde eski → yeni görünür; sonra geri alınır', async ({ page }) => {
  const before = ((await (await page.request.get('/api/v1/admin/settings')).json()) as AdminSettings).limits.maxPhotos
  const next = before === 9 ? 10 : 9
  await page.goto('/yonetim/ayarlar')
  await expect(page.getByRole('heading', { level: 1, name: 'Ayarlar' })).toBeVisible()
  const field = page.getByRole('textbox', { name: 'İlan başına fotoğraf' })
  await expect(field).toHaveValue(String(before))
  // Kaydet çubuğu yalnız değişiklik varken görünür (karar #105)
  const save = page.getByRole('button', { name: 'Kaydet' })
  const bar = page.locator('.dk-savebar')
  await expect(bar).toHaveJSProperty('inert', true)
  await page.getByRole('button', { name: 'İlan başına fotoğraf: artır' }).click()
  await expect(field).toHaveValue(String(before + 1))
  await expect(page.getByText('1 değişiklik')).toBeVisible()
  await page.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(field).toHaveValue(String(before))
  await expect(bar).toHaveJSProperty('inert', true)

  // Aralık dışı değer kaydedilmez
  await field.fill('31')
  await save.click()
  await expect(page.getByText('Fotoğraf sayısı en fazla 30 olabilir')).toBeVisible()

  await field.fill(String(next))
  await save.click()
  await confirmIfAsked(page, page.getByText('Ayarlar kaydedildi'))
  await expect(page.getByText('Ayarlar kaydedildi')).toBeVisible()
  await expect(bar).toHaveJSProperty('inert', true)
  await expect(page.getByRole('complementary', { name: 'Son değişiklikler' })).toContainText(`Fotoğraf sayısı ${before} → ${next}`)
  const limits = (await (await page.request.get('/api/v1/my/listings/limits')).json()) as ListingLimits
  expect(limits.maxPhotos).toBe(next)

  // İşlem geçmişi: Ayarlar alanında eski → yeni
  await page.goto('/yonetim/islem-gecmisi?alan=ayar')
  const records = page.getByRole('region', { name: 'İşlem geçmişi listesi' })
  await expect(records.getByRole('row').nth(2)).toContainText(`Fotoğraf sayısı ${before} → ${next}`)
  // CSV aynı süzgeçle iner
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV indir' }).click()
  expect((await download).suggestedFilename()).toMatch(/^islem-gecmisi-\d{4}-\d{2}-\d{2}\.csv$/)

  // Geri al
  await page.goto('/yonetim/ayarlar')
  await field.fill(String(before))
  // Ctrl + S da kaydeder
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Ayarlar kaydedildi')).toBeVisible()
  await expectNoHorizontalOverflow(page, 'Ayarlar')
})

test('ekibe alma penceresi: rol ve gerekçe olmadan gönderilmez, vazgeçince hiçbir şey değişmez', async ({ page }) => {
  const { accounts } = runData()
  const res = await page.request.get(`/api/v1/admin/users?q=${encodeURIComponent(accounts.other.email)}`)
  const id = ((await res.json()) as { items: { id: string }[] }).items[0].id
  await page.goto(`/yonetim/kullanicilar/${id}`)
  await expect(page.getByRole('heading', { level: 1, name: fullName(accounts.other) })).toBeVisible()
  await page.getByRole('button', { name: 'Ekibe al' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ekibe al' })
  await dialog.getByRole('radio', { name: /^Moderatör/ }).check()
  await dialog.getByRole('button', { name: 'Ekibe al' }).click()
  await expect(dialog.getByText('Gerekçe zorunlu')).toBeVisible()
  await dialog.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(dialog).toBeHidden()
  const after = (await (await page.request.get(`/api/v1/admin/users/${id}`)).json()) as { role: string }
  expect(after.role).toBe('MEMBER')

  // Kendi sayfasında düğme yok
  await page.goto('/yonetim/kullanicilar')
  const me = await page.request.get(`/api/v1/admin/users?q=${encodeURIComponent(accounts.admin.email)}`)
  await page.goto(`/yonetim/kullanicilar/${((await me.json()) as { items: { id: string }[] }).items[0].id}`)
  await expect(page.getByRole('heading', { level: 1, name: fullName(accounts.admin) })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Rolü değiştir|Ekibe al)$/ })).toHaveCount(0)
})

test('kategori taksit sınırı: BDDK hazır seçeneğiyle kaydedilir, sayfa yeni sınırı söyler; sonra kaldırılır', async ({ page }) => {
  const { category } = runData()
  // Telefon'da taksit yasak (0); sınırı olmayan Kitap'ta denenir, sonunda eski hâline döner
  await page.goto(`/yonetim/kategoriler/${category.children.kitap.id}`)
  const main = page.getByRole('main')
  const openLimit = async () => {
    await main.getByRole('button', { name: / için işlemler$/ }).first().click()
    await page.getByRole('menuitem', { name: 'Taksit sınırı' }).click()
  }
  await expect(main.getByText('taksit sınırı yok')).toBeVisible()
  await openLimit()
  const dialog = page.getByRole('dialog', { name: 'Taksit sınırı' })
  await dialog.getByRole('button', { name: 'Tablet, 6' }).click()
  await expect(dialog.getByRole('radio', { name: '6', exact: true })).toBeChecked()
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect(dialog).toBeHidden()
  await expect(main.getByText('en çok 6 taksit')).toBeVisible()

  await openLimit()
  await dialog.getByText('Sınır yok', { exact: true }).click()
  await expect(dialog.getByRole('radio', { name: 'Sınır yok' })).toBeChecked()
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect(main.getByText('taksit sınırı yok')).toBeVisible()
})
