import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Kullanım Koşulları ve Aydınlatma Metni (karar #15, #59): oturumsuz açılır, iki metin arasında geçilir, sayfa kaydırmasızdır
 * (yalnız seçilen bölüm görünür), bölüm bağlantısı paylaşılabilir. Telefonda taşma: mobile.spec.
 */
const list = (page: Page) => page.getByRole('navigation', { name: 'Bölümler', exact: true })
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Yasal metin seçimi' })
const heading = (page: Page) => page.getByRole('heading', { level: 2 })
const step = (page: Page) => page.getByRole('navigation', { name: 'Bölümler arası' })

const TERMS = ['1. Kapsam', '2. Hesap', '3. Yasaklı ilanlar', '4. Onay ve denetim', '5. Mesajlaşma ve davranış', '6. Sorumluluk']
const PRIVACY = ['Giriş', 'İşlenen veriler', 'İşleme amaçları', 'Kimler görebilir?', 'Aktarım ve saklama', 'Haklarınız']

const expectNoScroll = async (page: Page) => {
  const extra = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
  expect(extra, 'sayfa aşağı kaymamalı').toBeLessThanOrEqual(0)
  await expect(page.getByRole('contentinfo')).toBeInViewport({ ratio: 1 }) // alt bilgi de aynı ekranda
}

test('oturumsuz açılır; iki metnin bütün bölümleri tek ekranda, kaydırmadan okunur', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 657 }) // tarayıcı çubukları düşülmüş dizüstü
  await page.goto('/kullanim-kosullari')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kullanım Koşulları')
  await expect(list(page).getByRole('link')).toHaveText(TERMS)
  for (const title of TERMS) {
    await list(page).getByRole('link', { name: title }).click()
    await expect(heading(page)).toHaveText(title) // yalnız seçilen bölüm
    await expect(list(page).getByRole('link', { name: title })).toHaveAttribute('aria-current', 'location')
    await expectNoScroll(page)
  }

  await tabs(page).getByRole('link', { name: 'Aydınlatma Metni' }).click()
  await expect(page).toHaveURL('/aydinlatma-metni')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aydınlatma Metni')
  await expect(page.getByText('6698 sayılı Kişisel Verilerin Korunması Kanunu')).toBeVisible()
  await expect(list(page).getByRole('link')).toHaveText(PRIVACY)
  for (const title of PRIVACY) {
    await list(page).getByRole('link', { name: title }).click()
    await expect(heading(page)).toHaveText(title)
    await expectNoScroll(page)
  }
})

test.describe('girişli üye, ana sayfadan', () => {
  test.use({ storageState: sessionFile('owner') })

  // Kategori çubuğu ve tarayıcının yer imleri çubuğu yükseklik yer: alçak ekranda da kaymaz, hiçbir şey kesilmez
  for (const [width, height] of [[1366, 657], [1366, 580], [1093, 500]] as const) {
    test(`alt bilgiden açılır, ${width}x${height} ekranda kaymaz ve kesilmez`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await page.getByRole('contentinfo').getByRole('link', { name: 'Kullanım Koşulları' }).click()
      for (const title of TERMS) {
        await list(page).getByRole('link', { name: title }).click()
        await expect(heading(page)).toHaveText(title)
        await expectNoScroll(page)
        await expect(step(page)).toBeInViewport({ ratio: 1 })
        const hidden = await page
          .getByRole('region', { name: title })
          .evaluate((el) =>
            Math.max(...[...el.querySelectorAll('div')].filter((d) => getComputedStyle(d).overflowY === 'auto').map((d) => d.scrollHeight - d.clientHeight)),
          )
        expect(hidden, `${title}: kartın içinde de kaydırma yok`).toBeLessThanOrEqual(0)
      }
    })
  }
})

test('Sonraki ve Önceki bölümleri sırayla gezer, sonda öteki metne geçilir; geri tuşu bölüm bölüm dönmez', async ({ page }) => {
  await page.goto('/kayit')
  await page.getByRole('navigation', { name: 'Yasal metinler' }).getByRole('link', { name: 'Kullanım Koşulları' }).click()
  await expect(heading(page)).toHaveText('1. Kapsam')
  await expect(step(page).getByRole('link', { name: 'Önceki' })).toHaveCount(0)
  for (const title of TERMS.slice(1)) {
    await step(page).getByRole('link', { name: 'Sonraki' }).click()
    await expect(heading(page)).toHaveText(title)
  }
  await expect(page).toHaveURL('/kullanim-kosullari#sorumluluk')
  await step(page).getByRole('link', { name: 'Önceki' }).click()
  await expect(heading(page)).toHaveText('5. Mesajlaşma ve davranış')

  await page.goBack()
  await expect(page).toHaveURL('/kayit')
  await page.goto('/kullanim-kosullari#sorumluluk')
  await step(page).getByRole('link', { name: 'Aydınlatma Metni' }).click()
  await expect(page).toHaveURL('/aydinlatma-metni')
  await expect(heading(page)).toHaveText('Giriş')
})

test('çok küçük telefonda sayfa yine kaymaz; sığmayan bölüm kartın içinde kayar, hiçbir madde ulaşılmaz kalmaz', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/kullanim-kosullari#yasakli-ilanlar')
  await expect(heading(page)).toHaveText('3. Yasaklı ilanlar')
  await expectNoScroll(page)
  await expect(step(page)).toBeInViewport({ ratio: 1 })

  const last = page.getByRole('region', { name: '3. Yasaklı ilanlar' }).getByRole('listitem').last()
  await last.scrollIntoViewIfNeeded()
  const [item, buttons] = [await last.boundingBox(), await step(page).boundingBox()]
  expect((item?.y ?? 0) + (item?.height ?? 0), 'son madde düğmelerin altında kalmaz').toBeLessThanOrEqual((buttons?.y ?? 0) + 1)
  await expectNoScroll(page)
})

test('klavyeyle gezerken odak kaybolmaz; yeni bölüm ekran okuyucuya bildirilir', async ({ page }) => {
  await page.goto('/kullanim-kosullari#hesap')
  const next = step(page).getByRole('link', { name: 'Sonraki' })
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('3. Yasaklı ilanlar')
  await expect(next).toBeFocused() // art arda Enter ile ilerlenebilir
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('4. Onay ve denetim')
  await expect(next).toBeFocused()
  await expect(page.locator('[aria-live="polite"]').filter({ has: heading(page) })).toHaveCount(1)

  // İlk bölümde "Önceki" kaybolur: odak sayfanın başına düşmez, bölüm başlığına geçer
  await page.goto('/kullanim-kosullari#hesap')
  await step(page).getByRole('link', { name: 'Önceki' }).focus()
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('1. Kapsam')
  await expect(heading(page)).toBeFocused()
})

test('paylaşılan bölüm bağlantısı o bölümü açar; bilinmeyen bölümde ilk bölüm gelir', async ({ page }) => {
  await page.goto('/kullanim-kosullari#yasakli-ilanlar')
  await expect(heading(page)).toHaveText('3. Yasaklı ilanlar')
  await expect(page.getByRole('region', { name: '3. Yasaklı ilanlar' }).getByRole('listitem')).toHaveCount(5)

  await page.goto('about:blank')
  await page.goto('/kullanim-kosullari#boyle-bir-bolum-yok')
  await expect(heading(page)).toHaveText('1. Kapsam')
})
