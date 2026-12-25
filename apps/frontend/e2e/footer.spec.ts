import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Alt bilgi (karar #76): dört sütun, hesaba göre değişen Hesap sütunu, İlan Ara kısa yolları, "Başa dön" ve
 * yalnız süs olan büyük marka yazısı.
 */

const footer = (page: Page) => page.getByRole('contentinfo')
const column = (page: Page, name: string) => footer(page).getByRole('list', { name })

test.describe('misafir', () => {
  test('sütunlar ve bağlantılar; Hesap sütununda Giriş Yap ve Kayıt Ol; kısa yollar İlan Ara’yı süzgeçle açar', async ({ page }) => {
    await page.goto('/')
    for (const [name, links] of [
      ['Alışveriş', ['Tüm ilanlar', 'Sıfır ürünler', 'İkinci el']],
      ['Satış', ['İlan Ver', 'İlanlarım', 'Satışlarım']],
      ['Hesap', ['Giriş Yap', 'Kayıt Ol']],
      ['Yasal', ['Kullanım Koşulları', 'Aydınlatma Metni', 'Çerez Politikası', 'Satış ve İade Koşulları', 'Ön Bilgilendirme Formu', 'Mesafeli Satış Sözleşmesi']],
    ] as const) {
      await expect(column(page, name).getByRole('link')).toHaveText([...links])
    }
    await expect(footer(page)).toContainText(/© \d{4} Sepotto/)
    await expect(footer(page).getByRole('link', { name: 'destek.sepotto@gmail.com' })).toHaveAttribute('href', 'mailto:destek.sepotto@gmail.com')
    await column(page, 'Alışveriş').getByRole('link', { name: 'Sıfır ürünler' }).click()
    await expect(page).toHaveURL('/ilanlar?durum=sifir')
    await column(page, 'Alışveriş').getByRole('link', { name: 'İkinci el' }).click()
    await expect(page).toHaveURL('/ilanlar?durum=ikinci-el')
  })

  test('Lisanslar (karar #111): siteye giren paketler lisans metniyle, fotoğrafçılar bağlantıyla listelenir', async ({ page }) => {
    await page.goto('/')
    await footer(page).getByRole('link', { name: 'Lisanslar' }).click()
    await expect(page).toHaveURL('/lisanslar')
    await expect(page.getByRole('heading', { level: 1, name: 'Lisanslar' })).toBeVisible()
    const packages = page.getByRole('region', { name: /Yazılım ve yazı tipi/ })
    // Derlemenin yazdığı liste (lisanslar.json)
    const react = packages.getByRole('listitem').filter({ hasText: /^react \d/ })
    await react.locator('summary').click()
    await expect(react.getByText('Permission is hereby granted', { exact: false })).toBeVisible()
    await expect(packages.getByText('@fontsource-variable/libre-franklin')).toBeVisible()
    await expect(page.getByRole('region', { name: /Fotoğraflar/ }).getByRole('link', { name: 'javaistan' })).toHaveAttribute('href', 'https://unsplash.com/@javaistan')
    await page.setViewportSize({ width: 320, height: 640 })
    await expectNoHorizontalOverflow(page, 'lisanslar @ 320 px')
  })

  test('büyük marka yazısı ekran okuyucuya kapalı; dar telefonda sayfa yana taşmaz', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.goto('/')
    const word = footer(page).locator('.footer-word')
    await expect(word).toHaveAttribute('aria-hidden', 'true')
    await word.scrollIntoViewIfNeeded()
    await expectNoHorizontalOverflow(page, 'alt bilgi @ 320 px')
  })

  test('"Başa dön" sayfanın başına götürür, odak içeriğin başına geçer', async ({ page }) => {
    await page.goto('/')
    const button = footer(page).getByRole('button', { name: 'Başa dön' })
    await button.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
    await button.press('Enter')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await expect(page.locator('#icerik')).toBeFocused()
  })
})

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('Hesap sütununda Hesabım ve Siparişlerim (giriş ve kayıt yok)', async ({ page }) => {
    await page.goto('/ilanlarim')
    await expect(column(page, 'Hesap').getByRole('link')).toHaveText(['Hesabım', 'Siparişlerim'])
    await column(page, 'Hesap').getByRole('link', { name: 'Hesabım' }).click()
    await expect(page).toHaveURL('/hesabim')
  })
})
