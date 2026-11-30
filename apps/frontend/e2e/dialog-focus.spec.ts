import type { Locator, Page } from '@playwright/test'
import { expect, test, uniq } from './support/fixtures.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Pencere ve çekmece Esc ile kapanınca odak, onu açan öğeye döner (components/ui/use-return-focus.ts): klavye ve ekran
 * okuyucu kullanan sayfanın başına düşmez. Hiçbir işlem gönderilmez. Kayıt Ol penceresi: legal.spec.
 */
async function closeAndExpectFocus(page: Page, opener: Locator) {
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // Menü kapanırken odağı kendisi de verir; o bitmeden (insandan hızlı) kapatılırsa hata görünmez
  await expect(page.locator('[role="menu"]')).toHaveCount(0)
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement)), { message: 'odak pencerede' }).toBe(true)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
}

async function openWithKeyboard(page: Page, opener: Locator) {
  await opener.focus()
  await page.keyboard.press('Enter')
}

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('"⋯" menüsünden açılan pencere menünün düğmesine döner; içinde kendiliğinden odaklanan düğme bunu bozmaz', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Kamp sandalyesi ${uniq()}` })
    await page.goto('/ilanlarim')
    const more = page.getByRole('button', { name: `Diğer işlemler: ${listing.title}` })
    await openWithKeyboard(page, more)
    await openWithKeyboard(page, page.getByRole('menuitem', { name: 'İlanı sil' }))
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' })).toBeFocused()
    await closeAndExpectFocus(page, more)

    // Fareyle açılınca da
    await more.click()
    await page.getByRole('menuitem', { name: 'İlanı sil' }).click()
    await closeAndExpectFocus(page, more)
  })

  // Telefonda alt çubuktaki Kategoriler (karar #68), tablette üstteki hamburger açar
  for (const [width, name] of [
    [360, 'Kategoriler'],
    [820, 'Menüyü aç'],
  ] as const) {
    test(`${width} px: menü (çekmece) açan düğmeye döner (${name})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 })
      await page.goto('/ilanlarim')
      const menu = page.getByRole('button', { name, exact: true })
      await openWithKeyboard(page, menu)
      await closeAndExpectFocus(page, menu)
    })
  }
})

test.describe('moderatör', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('telefonda karar paneli "Karar ver" düğmesine döner (masaüstünde karar yan panelde, pencere yok)', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Masa lambası ${uniq()}`, to: 'PENDING_REVIEW' })
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto(`/yonetim/ilanlar/${listing.id}`)
    const button = page.getByRole('button', { name: 'Karar ver', exact: true })
    for (let i = 0; i < 2; i++) {
      await openWithKeyboard(page, button)
      await closeAndExpectFocus(page, button)
    }
  })
})

test.describe('yönetici', () => {
  test.use({ storageState: sessionFile('admin') })

  test('alanı kendiliğinden odaklanan form penceresi Ekle düğmesine döner', async ({ page }) => {
    await page.goto('/yonetim/kategoriler')
    const add = page.getByRole('region', { name: 'Ana kategoriler' }).getByRole('button', { name: 'Ekle' })
    await openWithKeyboard(page, add)
    await expect(page.getByRole('dialog').getByRole('textbox').first()).toBeFocused()
    await closeAndExpectFocus(page, add)
  })
})
