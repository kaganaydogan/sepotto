import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Kullanım Koşulları ve Aydınlatma Metni (karar #15, #59): oturumsuz açılır, iki metin arasında geçilir, sayfa kaydırmasızdır
 * (yalnız seçilen bölüm görünür), bölüm bağlantısı paylaşılabilir. Kayıt Ol'daki pencere aynı düzendedir. Telefon: mobile.spec.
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

/**
 * Küçük telefonda sığmayan bölüm: son maddeye kullanıcı gibi (fare tekerleği) ulaşılır. scrollIntoView kullanılmaz: o,
 * kullanıcının kaydıramadığı (overflow: hidden) alanı da kaydırır ve kesilmiş içeriği gizler.
 */
const expectLastItemReachable = async (page: Page) => {
  const region = page.getByRole('region', { name: '3. Yasaklı ilanlar' })
  const last = region.getByRole('listitem').last()
  const bottomGap = async () => {
    const [item, buttons] = [await last.boundingBox(), await step(page).boundingBox()]
    return (buttons?.y ?? 0) - ((item?.y ?? 0) + (item?.height ?? 0))
  }
  expect(await bottomGap(), 'deneme anlamlı: bölüm gerçekten sığmıyor').toBeLessThan(0)
  await region.getByRole('listitem').first().hover()
  await page.mouse.wheel(0, 2000)
  await expect.poll(bottomGap, { message: 'son madde düğmelerin altında kalmaz' }).toBeGreaterThanOrEqual(-1)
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

  await expectLastItemReachable(page)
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

test.describe('Kayıt Ol penceresi', () => {
  const dialog = (page: Page) => page.getByRole('dialog')
  const consent = (page: Page) => page.getByRole('checkbox')
  const sectionTitle = (page: Page) => dialog(page).getByRole('heading', { level: 3 })
  const button = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })
  const openDoc = (page: Page, name: string) => page.locator('form').getByRole('button', { name, exact: true }).click()

  /** Pencerenin hiçbir yeri kaymaz (bölüm, liste, pencerenin kendisi) ve düğmeler ekrandadır */
  const expectDialogFits = async (page: Page, where: string) => {
    await expect
      .poll(
        () =>
          dialog(page).evaluate((el) =>
            Math.max(
              ...[el, ...el.querySelectorAll('*')]
                .filter((e) => e.matches('[aria-live] > div') || ['auto', 'scroll'].includes(getComputedStyle(e).overflowY))
                .map((e) => e.scrollHeight - e.clientHeight),
            ),
          ),
        { message: `${where}: kaydırma ve kesilme yok` },
      )
      .toBeLessThanOrEqual(0)
    await expect(dialog(page)).toBeInViewport({ ratio: 1 })
    await expect(dialog(page).getByRole('button', { name: /^Okudum/ })).toBeInViewport({ ratio: 1 })
    await expect(step(page)).toBeInViewport({ ratio: 1 })
  }

  for (const [width, height] of [[1366, 657], [1366, 580], [1093, 500], [1920, 950], [820, 1180], [740, 360], [640, 360]] as const) {
    test(`${width}x${height}: iki metnin bütün bölümleri kaydırmadan okunur`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/kayit')
      for (const [name, titles] of [['Kullanım Koşulları', TERMS], ['Aydınlatma Metni', PRIVACY]] as const) {
        await openDoc(page, name)
        await expect(dialog(page)).toHaveAccessibleName(name)
        for (const [i, title] of titles.entries()) {
          if (i) await button(page, 'Sonraki').click()
          await expect(sectionTitle(page)).toHaveText(title) // yalnız seçilen bölüm
          await expectDialogFits(page, `${name} › ${title}`)
        }
        await expect(button(page, 'Sonraki')).toHaveCount(0) // son bölüm
        await button(page, 'Pencereyi kapat').click()
        await expect(dialog(page)).toHaveCount(0)
      }
    })
  }

  test('bölüm seçmek formu ve adresi değiştirmez; yalnız "Okudum, kabul ediyorum" kutuyu işaretler', async ({ page }) => {
    await page.goto('/kayit')
    await page.getByLabel('Ad', { exact: true }).fill('Ayşe')

    // Aydınlatma metni kabul edilmez, yalnız okunur
    await openDoc(page, 'Aydınlatma Metni')
    await button(page, 'Haklarınız').click()
    await expect(sectionTitle(page)).toHaveText('Haklarınız')
    await expect(button(page, 'Haklarınız')).toHaveAttribute('aria-current', 'location')
    await button(page, 'Okudum, anladım').click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(consent(page)).not.toBeChecked()

    // Kapat, çarpı ve Esc kabul sayılmaz
    for (const close of ['Kapat', 'Pencereyi kapat', 'Esc']) {
      await openDoc(page, 'Kullanım Koşulları')
      await expect(sectionTitle(page)).toHaveText('1. Kapsam') // her açılışta ilk bölüm
      await button(page, '3. Yasaklı ilanlar').click()
      await expect(dialog(page).getByRole('region', { name: '3. Yasaklı ilanlar' }).getByRole('listitem')).toHaveCount(5)
      if (close === 'Esc') await page.keyboard.press('Escape')
      else await button(page, close).click()
      await expect(dialog(page)).toHaveCount(0)
      await expect(consent(page)).not.toBeChecked()
    }

    await openDoc(page, 'Kullanım Koşulları')
    await button(page, 'Okudum, kabul ediyorum').click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(consent(page)).toBeChecked()
    await expect(page).toHaveURL('/kayit')
    await expect(page.getByLabel('Ad', { exact: true })).toHaveValue('Ayşe')
  })

  test('klavyeyle: odak pencerede kalır, son bölümde başlığa geçer, kapanınca basılan bağlantıya döner', async ({ page }) => {
    await page.goto('/kayit')
    const link = page.locator('form').getByRole('button', { name: 'Kullanım Koşulları', exact: true })
    await link.focus()
    await page.keyboard.press('Enter')
    const next = button(page, 'Sonraki')
    await next.focus()
    for (const title of TERMS.slice(1, -1)) {
      await page.keyboard.press('Enter')
      await expect(sectionTitle(page)).toHaveText(title)
      await expect(next).toBeFocused()
    }
    await page.keyboard.press('Enter')
    await expect(sectionTitle(page)).toHaveText('6. Sorumluluk')
    await expect(sectionTitle(page)).toBeFocused() // "Sonraki" kayboldu
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    await expect(link).toBeFocused()
  })

  test('çok küçük telefonda sığmayan bölüm pencerenin içinde kayar, hiçbir madde ulaşılmaz kalmaz', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 460 })
    await page.goto('/kayit')
    await openDoc(page, 'Kullanım Koşulları')
    await button(page, 'Sonraki').click()
    await button(page, 'Sonraki').click()
    await expect(sectionTitle(page)).toHaveText('3. Yasaklı ilanlar')
    await expectLastItemReachable(page)
    await expect(button(page, 'Okudum, kabul ediyorum')).toBeInViewport({ ratio: 1 })
  })
})
