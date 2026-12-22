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
  const field = page.getByLabel('İlan başına fotoğraf')
  await expect(field).toHaveValue(String(before))
  const save = page.getByRole('button', { name: 'Kaydet' })
  await expect(save).toBeDisabled()

  // Aralık dışı değer kaydedilmez
  await field.fill('31')
  await save.click()
  await expect(page.getByText('Fotoğraf sayısı en fazla 30 olabilir')).toBeVisible()

  await field.fill(String(next))
  await save.click()
  await confirmIfAsked(page, page.getByText('Ayarlar kaydedildi'))
  await expect(page.getByText('Ayarlar kaydedildi')).toBeVisible()
  await expect(save).toBeDisabled()
  const limits = (await (await page.request.get('/api/v1/my/listings/limits')).json()) as ListingLimits
  expect(limits.maxPhotos).toBe(next)

  // İşlem geçmişi: Ayarlar alanında eski → yeni
  await page.goto('/yonetim/islem-gecmisi?alan=ayar')
  const records = page.getByRole('region', { name: 'İşlem kayıtları' })
  await expect(records.getByRole('row').nth(2)).toContainText(`Fotoğraf sayısı ${before} → ${next}`)
  // CSV aynı süzgeçle iner
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV indir' }).click()
  expect((await download).suggestedFilename()).toMatch(/^islem-gecmisi-\d{4}-\d{2}-\d{2}\.csv$/)

  // Geri al
  await page.goto('/yonetim/ayarlar')
  await page.getByLabel('İlan başına fotoğraf').fill(String(before))
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByText('Ayarlar kaydedildi')).toBeVisible()
  await expectNoHorizontalOverflow(page, 'Ayarlar')
})

test('rol penceresi: şu anki rol seçilemez, gerekçesiz gönderilmez, vazgeçince hiçbir şey değişmez', async ({ page }) => {
  const { accounts } = runData()
  const res = await page.request.get(`/api/v1/admin/users?q=${encodeURIComponent(accounts.other.email)}`)
  const id = ((await res.json()) as { items: { id: string }[] }).items[0].id
  await page.goto(`/yonetim/kullanicilar/${id}`)
  await expect(page.getByRole('heading', { level: 1, name: fullName(accounts.other) })).toBeVisible()
  await page.getByRole('button', { name: 'Rolü değiştir' }).click()
  const dialog = page.getByRole('dialog', { name: 'Rolü değiştir' })
  await expect(dialog.getByRole('radio', { name: /^Üye/ })).toBeDisabled()
  await dialog.getByRole('radio', { name: /^Moderatör/ }).check()
  await dialog.getByRole('button', { name: 'Rolü değiştir' }).click()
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
  await expect(page.getByRole('button', { name: 'Rolü değiştir' })).toHaveCount(0)
})

test('kategori taksit sınırı: BDDK hazır seçeneğiyle kaydedilir, düğme yeni sınırı söyler; sonra kaldırılır', async ({ page }) => {
  const { category } = runData()
  // Telefon'da taksit yasak (0); sınırı olmayan Kitap'ta denenir, sonunda eski hâline döner
  await page.goto(`/yonetim/kategoriler/${category.children.kitap.id}`)
  const button = page.getByRole('main').getByRole('button', { name: /taksit/i })
  await expect(button).toContainText('Taksit sınırı yok')
  await button.click()
  const dialog = page.getByRole('dialog', { name: /^Taksit sınırı/ })
  await dialog.getByRole('button', { name: 'Tablet 6' }).click()
  await expect(dialog.getByRole('radio', { name: '6' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect(dialog).toBeHidden()
  await expect(button).toContainText('En çok 6 taksit')

  await button.click()
  await dialog.getByRole('radio', { name: 'Sınır yok' }).click()
  await dialog.getByRole('button', { name: 'Kaydet' }).click()
  await expect(button).toContainText('Taksit sınırı yok')
})
