import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { expectNoHorizontalOverflow, wheelFar } from './support/layout.ts'

/**
 * Yasal bilgiler (karar #77; #15): Kullanım Koşulları, Aydınlatma Metni, Çerez Politikası, Satış ve İade Koşulları. Oturumsuz
 * açılır; tam metin baştan sona okunur; belge listesinden geçilir; "Bu sayfada" bölüme götürür ve okunan bölümü işaretler; bölüm
 * adresi paylaşılabilir; yazdırırken yalnız belge çıkar. Kayıt Ol penceresi aynı metni gösterir. Telefon: mobile.spec,
 * taşma: responsive.spec.
 */
const DOCS = [
  ['/kullanim-kosullari', 'Kullanım Koşulları'],
  ['/aydinlatma-metni', 'Aydınlatma Metni'],
  ['/cerez-politikasi', 'Çerez Politikası'],
  ['/satis-ve-iade', 'Satış ve İade Koşulları'],
  ['/on-bilgilendirme-formu', 'Ön Bilgilendirme Formu'],
  ['/mesafeli-satis-sozlesmesi', 'Mesafeli Satış Sözleşmesi'],
] as const

const docNav = (page: Page) => page.getByRole('navigation', { name: 'Yasal bilgiler' })
const toc = (page: Page) => page.getByRole('navigation', { name: 'Bu sayfada' })
/** Numaralı bölüm başlıkları ("Kısaca" kutusu hariç) */
const sectionHeadings = (page: Page) => page.locator('article section[id]').getByRole('heading', { level: 2 })

test.use({ viewport: { width: 1440, height: 900 } })

test('dört belge oturumsuz açılır; her birinde başlık, son güncelleme, Kısaca ve numaralı bölümler; liste ile belgeler arasında geçilir', async ({
  page,
}) => {
  await page.goto('/kullanim-kosullari')
  await expect(docNav(page).getByRole('link')).toHaveText(DOCS.map(([, title]) => new RegExp(`^${title}`)))
  for (const [path, title] of DOCS) {
    await docNav(page)
      .getByRole('link', { name: new RegExp(`^${title}`) })
      .click()
    await expect(page).toHaveURL(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    await expect(docNav(page).getByRole('link', { name: new RegExp(`^${title}`) })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText(/^Son güncelleme: \d{1,2} \S+ \d{4}$/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Kısaca' })).toBeVisible()
    // "Bu sayfada" ile metnin bölümleri bire bir aynı ve aynı sırada
    const titles = await toc(page).getByRole('link').allTextContents()
    expect(titles.length, title).toBeGreaterThanOrEqual(5)
    await expect(sectionHeadings(page)).toHaveText(titles.map((t, i) => `${i + 1}.${t}`))
    await expect(page).toHaveTitle(`${title} · Sepotto`)
  }
})

test('adres sonda "/" ile ya da büyük harfle yazılsa da doğru belge açılır', async ({ page }) => {
  for (const [path, title] of [
    ['/cerez-politikasi/', 'Çerez Politikası'],
    ['/Satis-ve-Iade', 'Satış ve İade Koşulları'],
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
    await expect(docNav(page).getByRole('link', { name: new RegExp(`^${title}`) })).toHaveAttribute('aria-current', 'page')
  }
})

test('Kullanım Koşulları: ilan kuralları (fotoğraf ürünün kendisi, iletişim bilgisi yok) ve yasaklı ürünler yazılı; aracı rolü belirtilir', async ({
  page,
}) => {
  await page.goto('/kullanim-kosullari')
  const rules = page.getByRole('region', { name: /İlan verme kuralları/ })
  await expect(rules).toContainText('Fotoğraflar satılan ürünün kendisine ait olmalıdır')
  await expect(rules).toContainText('telefon numarası, e-posta, adres')
  await expect(page.getByRole('region', { name: /Yasaklı ürünler/ }).getByRole('listitem')).toHaveCount(8)
  await expect(page.getByRole('region', { name: /rolü/ })).toContainText('aracı hizmet sağlayıcı')
})

test("Satış ve İade: sıfırda cayma 14 gün, ikinci elde 3 gün iade (karar #86), geri gönderme onaydan sonra 14 gün, olağan deneme hakkı düşürmez; Aydınlatma: KVKK md. 11'in dokuz hakkı", async ({
  page,
}) => {
  await page.goto('/satis-ve-iade')
  const withdrawal = page.getByRole('region', { name: /^Cayma hakkı$/ })
  await expect(withdrawal).toContainText('Sıfır ürünlerde, ürünü teslim aldığınız günden itibaren 14 gün içinde')
  await expect(page.getByRole('region', { name: /^İkinci el ürünlerde iade$/ })).toContainText('teslimden itibaren 3 gün içinde')
  await expect(withdrawal).toContainText('İadeniz onaylanınca ürünü 14 gün içinde satıcıya geri gönderirsiniz')
  await expect(withdrawal).toContainText('cayma hakkınızı ortadan kaldırmaz')
  await expect(withdrawal).not.toContainText('10 gün')
  await expect(page.getByRole('region', { name: /^İade nasıl yapılır/ })).toContainText('iade edeceğiniz ürünleri, adetlerini ve iade nedenini seçin')
  await expect(page.locator('article')).not.toContainText('kullanılmamış')

  await page.goto('/aydinlatma-metni')
  const rights = page.getByRole('region', { name: /^Haklarınız$/ }).getByRole('listitem')
  await expect(rights).toHaveCount(9)
  await expect(rights.filter({ hasText: 'silinmesini veya yok edilmesini isteme' })).toHaveCount(1)
  await expect(rights.filter({ hasText: 'aktarıldığı üçüncü kişilere bildirilmesini isteme' })).toHaveCount(1)
})

test('"Bu sayfada" bölüme götürür, adres paylaşılabilir olur, okunan bölüm işaretlenir; geri tuşu bölüm bölüm dönmez', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('contentinfo').getByRole('link', { name: 'Kullanım Koşulları' }).click()
  await expect(page).toHaveURL('/kullanim-kosullari')
  const first = toc(page).getByRole('link').first()
  await expect(first).toHaveAttribute('aria-current', 'location')

  for (const name of ['Yasaklı ürünler', 'Fikri mülkiyet']) {
    await toc(page).getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 2, name: new RegExp(name) })).toBeInViewport()
    await expect(toc(page).getByRole('link', { name })).toHaveAttribute('aria-current', 'location')
    await expect(first).not.toHaveAttribute('aria-current')
  }
  await expect(page).toHaveURL('/kullanim-kosullari#fikri-mulkiyet')

  // Kullanıcı gibi tekerlekle başa dönünce işaret de ilk bölüme döner
  await page.mouse.move(700, 500)
  await wheelFar(page, -1)
  await expect(first).toHaveAttribute('aria-current', 'location')
  // Sonuna inince son bölüm işaretlenir (kısa son bölüm ekranın üstüne hiç çıkamaz)
  await wheelFar(page, 1)
  await expect(toc(page).getByRole('link').last()).toHaveAttribute('aria-current', 'location')

  await page.goBack()
  await expect(page).toHaveURL('/')
})

test('paylaşılan bölüm adresi o bölümü açar; bilinmeyen bölümde sayfa baştan açılır', async ({ page }) => {
  await page.goto('/aydinlatma-metni#haklariniz')
  const rights = page.getByRole('heading', { level: 2, name: /Haklarınız/ })
  await expect(rights).toBeInViewport()
  // Üst menünün altında kalmaz
  const menuBottom = await page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().bottom)
  expect((await rights.boundingBox())!.y).toBeGreaterThan(menuBottom)

  for (const hash of ['#boyle-bir-bolum-yok', '#%E0%A4%A']) {
    // Bozuk kodlanmış adres de sayfayı çökertmez
    await page.goto('about:blank')
    await page.goto(`/aydinlatma-metni${hash}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
  }
})

test('sonda önceki / sonraki belgeye geçilir; metindeki bağlantılar öteki belgeyi, destek adresi e-postayı açar', async ({ page }) => {
  await page.goto('/aydinlatma-metni')
  const pager = page.getByRole('navigation', { name: 'Diğer belgeler' })
  await expect(pager.getByRole('link')).toHaveText([/Önceki\s*Kullanım Koşulları/, /Sonraki\s*Çerez Politikası/])
  await pager.getByRole('link', { name: /Sonraki/ }).click()
  await expect(page).toHaveURL('/cerez-politikasi')
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport() // yeni belge baştan açılır
  await page.goto('/satis-ve-iade')
  await expect(page.getByRole('navigation', { name: 'Diğer belgeler' }).getByRole('link')).toHaveText([/Önceki\s*Çerez Politikası/, /Sonraki\s*Ön Bilgilendirme Formu/])

  await page.goto('/kullanim-kosullari')
  await page.locator('article').getByRole('link', { name: 'Satış ve İade Koşulları' }).first().click()
  await expect(page).toHaveURL('/satis-ve-iade')
  for (const link of await page.getByRole('link', { name: 'destek.sepotto@gmail.com' }).all()) {
    await expect(link).toHaveAttribute('href', 'mailto:destek.sepotto@gmail.com')
  }
})

test('Çerez Politikası kullanılan iki çerezi (sid, did) ve sürelerini yazar; telefonda tablo yerine alt alta gösterilir', async ({ page }) => {
  await page.goto('/cerez-politikasi')
  const table = page.getByRole('table', { name: 'Sitede kullanılan çerezler' })
  await expect(table.getByRole('row')).toHaveCount(3) // başlık + sid + did
  await expect(table.getByRole('row').nth(1)).toContainText('sid')
  await expect(table.getByRole('row').nth(2)).toContainText('did')
  await expect(table.getByRole('row').nth(1)).toContainText('7 gün')

  await page.setViewportSize({ width: 360, height: 740 })
  await expect(table).toBeHidden()
  const list = page.getByRole('region', { name: /Kullandığımız çerezler/ }).locator('dl')
  await expect(list).toBeVisible()
  await expect(list).toContainText('sid')
  await expectNoHorizontalOverflow(page, 'Çerez Politikası @ 360 px')
})

test('dar ekranda belgeler yana kayan sekmeler, "Bu sayfada" açılır liste olur', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/satis-ve-iade')
  await expect(docNav(page).getByRole('link', { name: /^Satış ve İade Koşulları/ })).toHaveAttribute('aria-current', 'page')
  await expect(toc(page)).toBeHidden()
  const menu = page.locator('article details')
  await menu.getByText('Bu sayfada').click()
  await menu.getByRole('link', { name: 'İade nasıl yapılır?' }).click()
  await expect(page).toHaveURL('/satis-ve-iade#iade-nasil-yapilir')
  await expect(page.getByRole('heading', { level: 2, name: /İade nasıl yapılır/ })).toBeInViewport()
  await expectNoHorizontalOverflow(page, 'Satış ve İade @ 390 px')
})

test('yazdırınca yalnız belge çıkar: menü, alt bilgi, listeler ve Yazdır düğmesi basılmaz', async ({ page }) => {
  await page.goto('/kullanim-kosullari')
  await page.emulateMedia({ media: 'print' })
  for (const hidden of [
    page.getByRole('banner'),
    page.getByRole('contentinfo'),
    docNav(page),
    toc(page),
    page.getByRole('button', { name: 'Yazdır' }),
  ]) {
    await expect(hidden).toBeHidden()
  }
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /Uygulanacak hukuk/ })).toBeAttached()
})

test.describe('Kayıt Ol penceresi', () => {
  const dialog = (page: Page) => page.getByRole('dialog')
  const consent = (page: Page) => page.getByRole('checkbox')
  const button = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })
  const openDoc = (page: Page, name: string) => page.locator('form').getByRole('button', { name, exact: true }).click()
  const text = (page: Page) => dialog(page).getByRole('region', { name: / metni$/ })

  for (const [width, height] of [
    [1366, 657],
    [1093, 500],
    [1920, 950],
    [740, 360],
  ] as const) {
    test(`${width}x${height}: tam metin pencerenin içinde kayar; başlık ve düğmeler ekranda kalır`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/kayit')
      for (const name of ['Kullanım Koşulları', 'Aydınlatma Metni']) {
        await openDoc(page, name)
        await expect(dialog(page)).toHaveAccessibleName(name)
        await expect(dialog(page)).toBeInViewport({ ratio: 1 })
        const pageY = await page.evaluate(() => scrollY) // düğmeye basarken sayfa kaymış olabilir (alçak ekran)
        await text(page).hover()
        await wheelFar(page, 1)
        await expect.poll(() => text(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1) // sona ulaşıldı
        await expect(dialog(page).getByRole('heading', { level: 3 }).last()).toBeInViewport()
        await expect(dialog(page).getByRole('heading', { level: 2, name })).toBeInViewport({ ratio: 1 })
        await expect(dialog(page).getByRole('button', { name: /^Okudum/ })).toBeInViewport({ ratio: 1 })
        expect(await page.evaluate(() => scrollY), 'arkadaki sayfa kaymaz').toBe(pageY)
        await button(page, 'Pencereyi kapat').click()
        await expect(dialog(page)).toHaveCount(0)
      }
    })
  }

  test('yalnız "Okudum, kabul ediyorum" kutuyu işaretler; metindeki bağlantılar yeni sekmede açılır, form yerinde kalır', async ({
    page,
  }) => {
    await page.goto('/kayit')
    await page.getByLabel('Ad', { exact: true }).fill('Ayşe')

    // Aydınlatma metni kabul edilmez, yalnız okunur
    await openDoc(page, 'Aydınlatma Metni')
    await button(page, 'Okudum, anladım').click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(consent(page)).not.toBeChecked()

    // Kapat, çarpı ve Esc kabul sayılmaz; her açılışta metin baştan başlar
    for (const close of ['Kapat', 'Pencereyi kapat', 'Esc']) {
      await openDoc(page, 'Kullanım Koşulları')
      await expect.poll(() => text(page).evaluate((el) => el.scrollTop)).toBe(0)
      await text(page).hover()
      await page.mouse.wheel(0, 3000)
      if (close === 'Esc') await page.keyboard.press('Escape')
      else await button(page, close).click()
      await expect(dialog(page)).toHaveCount(0)
      await expect(consent(page)).not.toBeChecked()
    }

    await openDoc(page, 'Kullanım Koşulları')
    for (const link of await text(page).getByRole('link', { name: 'Satış ve İade Koşulları' }).all()) {
      await expect(link).toHaveAttribute('target', '_blank')
    }
    const [tab] = await Promise.all([page.waitForEvent('popup'), dialog(page).getByRole('link', { name: 'Sayfada aç' }).click()])
    await expect(tab).toHaveURL(/\/kullanim-kosullari$/)
    await tab.close()

    await button(page, 'Okudum, kabul ediyorum').click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(consent(page)).toBeChecked()
    await expect(page).toHaveURL('/kayit')
    await expect(page.getByLabel('Ad', { exact: true })).toHaveValue('Ayşe')
  })

  test('klavyeyle: metin ok tuşlarıyla kayar, odak pencerede kalır, kapanınca basılan bağlantıya döner', async ({ page }) => {
    await page.goto('/kayit')
    const link = page.locator('form').getByRole('button', { name: 'Kullanım Koşulları', exact: true })
    await link.focus()
    await page.keyboard.press('Enter')
    await text(page).focus()
    await page.keyboard.press('PageDown')
    await page.keyboard.press('PageDown')
    await expect.poll(() => text(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(100)
    for (let i = 0; i < 12; i++) await page.keyboard.press('Tab')
    await expect(dialog(page).locator(':focus')).toHaveCount(1) // odak pencerenin dışına çıkmaz
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toHaveCount(0)
    await expect(link).toBeFocused()
  })
})
