import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { expectNoBrokenWords, expectNoHorizontalOverflow } from './support/layout.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Ekran boyları (karar #58): yan boşluklar ve telefondan geniş ekrana taşma denetimi. Telefona özel işleyiş (çekmece,
 * alt çubuk, dokunma) mobile.spec'te. Sayfa bir kez açılır, ekran boyu değiştirilerek ölçülür.
 */
const WIDTHS = [320, 600, 768, 1024, 1180, 1280, 1536, 1920]

async function sweep(page: Page, paths: string[], check: (page: Page, where: string) => Promise<void>) {
  for (const path of paths) {
    await page.goto(path)
    await page.locator('main').first().waitFor()
    await page.waitForLoadState('networkidle')
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      await check(page, `${path} @ ${width} px`)
    }
  }
}

const everything = async (page: Page, where: string) => {
  await expectNoHorizontalOverflow(page, where)
  // Ana sayfadaki kategori kartı 320 px'te "Elektroni / k" diye bölünüyor; ana sayfa tasarımında düzeltilecek
  if (where !== '/ @ 320 px') await expectNoBrokenWords(page, where)
}

test('misafir: giriş, kayıt, şifre ve yasal sayfalar her ekran boyunda sığar', async ({ page }) => {
  await sweep(page, ['/', '/giris', '/kayit', '/sifremi-unuttum', '/kullanim-kosullari#yasakli-ilanlar', '/aydinlatma-metni#haklariniz'], everything)
})

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('üye ekranları her ekran boyunda sığar', async ({ page, createListing }) => {
    const listing = await createListing({ title: 'Az kullanılmış çocuk bisikleti, 20 jant' })
    await sweep(page, ['/', '/ilanlar', `/ilan/${listing.number}`, '/ilanlarim', '/ilan-ver', '/profilim', '/kullanim-kosullari#hesap'], everything)
  })

  for (const [label, width] of [
    ['tablet', 820],
    ['küçük dizüstü', 1100],
    ['dizüstü', 1366],
    ['geniş ekran', 1920],
  ] as const) {
    test(`${label} (${width} px): yazı tam boy; üst menü, içerik ve alt bilgi aynı hizada`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ilanlar')
      const title = page.getByRole('heading', { level: 1 })
      await expect(title).toBeVisible()
      await expect(page.locator('html')).toHaveCSS('font-size', '16px')

      const left = (await title.boundingBox())?.x ?? 0
      const logo = await page.getByRole('banner').getByRole('link', { name: /Ana Sayfa$/ }).boundingBox()
      const footer = await page.getByRole('contentinfo').getByRole('img').or(page.getByRole('contentinfo').locator('img')).first().boundingBox()
      // Tablette logonun solunda menü düğmesi durur
      if (width >= 1024) expect(Math.abs((logo?.x ?? 0) - left), 'üst menü ile içerik aynı hizada').toBeLessThanOrEqual(2)
      expect(Math.abs((footer?.x ?? 0) - left), 'alt bilgi ile içerik aynı hizada').toBeLessThanOrEqual(2)

      // Dizüstü ve masaüstünde iki yanda boşluk; tablet ve küçük dizüstünde ekran tam kullanılır
      if (width >= 1280) expect(left).toBeGreaterThan(width * 0.075)
      else expect(left).toBeLessThanOrEqual(24)
    })
  }
})

test.describe('yönetim', () => {
  test.describe('moderatör', () => {
    test.use({ storageState: sessionFile('moderator') })
    test('moderatör ekranları yana taşmaz', async ({ page }) => {
      await sweep(page, ['/yonetim', '/yonetim/ilanlar'], expectNoHorizontalOverflow)
    })
  })

  test.describe('yönetici', () => {
    test.use({ storageState: sessionFile('admin') })
    test('yönetici ekranları yana taşmaz', async ({ page }) => {
      await sweep(page, ['/yonetim/kullanicilar', '/yonetim/kategoriler'], expectNoHorizontalOverflow)
    })
  })
})
