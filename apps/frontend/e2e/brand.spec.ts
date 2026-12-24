import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { sessionFile } from './support/run-data.ts'

/** Marka (karar #66, #85): ad, logo ve açılış hareketi; hiçbir ekranda yarım kalmış metin yok. */

const logo = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Sepotto – Ana Sayfa' })
/** Üst menüdeki görünen logo çizimi */
const drawing = (page: Page) => logo(page).locator('svg').filter({ visible: true })

test('başlık, sekme simgesi ve logo; logo ana sayfaya götürür', async ({ page, request }) => {
  await page.goto('/ilanlar')
  await expect(page).toHaveTitle('Tüm ilanlar · Sepotto')
  for (const href of ['/sepotto-simge.svg', '/favicon.svg', '/favicon.png', '/apple-touch-icon.png', '/paylasim.png']) {
    const res = await request.get(href)
    expect(res.headers()['content-type'], href).toMatch(/^image\//)
  }
  await logo(page).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Güvenle al')
})

test('logo sayfa açılınca bir kez oynar ("animasyonları azalt" ayarında da), site içinde gezerken tekrarlamaz', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/ilanlar')
  const letter = drawing(page).locator('.brand-logo-letter').first()
  const animation = () => letter.evaluate((el) => getComputedStyle(el).animationName)
  // Sayfa sakinleşene kadar ilk karede bekleyebilir (page-quiet.ts); hareketin adı o arada da harfin üstündedir
  expect(await animation()).toBe('brand-logo-rise')
  // Hareket bitince logo tam yerinde ve görünür
  await expect.poll(animation).toBe('none')
  await expect(letter).toHaveCSS('opacity', '1')

  await page.getByRole('contentinfo').getByRole('link', { name: 'Kullanım Koşulları' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kullanım Koşulları')
  expect(await animation()).toBe('none')
  // Boy değişince (logo ↔ simge) de baştan oynamaz
  await page.setViewportSize({ width: 360, height: 740 })
  await page.setViewportSize({ width: 1366, height: 768 })
  expect(await animation()).toBe('none')
})

test.describe('yarım kalmış metin yok', () => {
  const clean = async (page: Page, path: string) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    // Deneme verisi (ilan başlığı, e-posta) değil, sitenin kendi yazıları ölçülür
    const text = await page.evaluate(() => {
      const copy = document.body.cloneNode(true) as HTMLElement
      for (const el of copy.querySelectorAll('article, [data-suggestion], .category-panel, main li, main tbody, main .dk-items')) el.remove()
      return `${document.title} ${copy.textContent} ${[...document.querySelectorAll('img')].map((i) => i.src + i.alt).join(' ')}`
    })
    expect(text.replace(/\S+@\S+/g, ''), path).not.toMatch(/lorem ipsum|undefined|\[object Object\]/i)
  }

  test('misafir ekranları', async ({ page }) => {
    const paths = ['/', '/ilanlar', '/giris', '/kayit', '/sifremi-unuttum', '/eposta-dogrula']
    const legal = ['/kullanim-kosullari', '/aydinlatma-metni', '/cerez-politikasi', '/satis-ve-iade']
    for (const path of [...paths, ...legal]) await clean(page, path)
  })

  test.describe('üye', () => {
    test.use({ storageState: sessionFile('owner') })
    test('üye ekranları', async ({ page }) => {
      for (const path of ['/ilanlarim', '/ilan-ver', '/hesabim']) await clean(page, path)
    })
  })

  test.describe('yönetici', () => {
    test.use({ storageState: sessionFile('admin') })
    test('yönetim ekranları', async ({ page }) => {
      for (const path of ['/yonetim', '/yonetim/ilanlar?durum=tumu', '/yonetim/kategoriler', '/yonetim/roller', '/yonetim/yetkilerim', '/yonetim/ayarlar'])
        await clean(page, path)
    })
  })
})
