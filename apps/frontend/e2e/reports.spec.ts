import type { StartConversationResult } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Karar #89 · Şikâyetler, kullanıcının ve yetkilinin gördüğü hâliyle. Sunucu kuralları (tek açık şikâyet, yetki, sürüm, askı,
 * kendiliğinden kapanma, günlük sınır) backend testinde: `apps/backend/test/sikayet.e2e-spec.ts`. Şikâyet eden "other", satıcı "owner".
 */

test.describe('üye şikâyet eder', () => {
  test.use({ storageState: sessionFile('other') })

  test('ilanı neden seçip şikâyet eder; düğme "Şikâyet ettiniz" olur; kendi ilanında düğme yok', async ({
    page,
    browser,
    baseURL,
    createListing,
  }) => {
    const l = await createListing({ title: `Şikâyet ürünü ${uniq()}`, price: 210, stock: 2, condition: 'NEW' })
    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('button', { name: 'Şikâyet et' }).click()
    const dialog = page.getByRole('dialog', { name: 'İlanı şikâyet et' })
    await expect(dialog.getByText(l.title)).toBeVisible()

    // Neden seçmeden gönderilmez; "Diğer"de açıklama zorunlu
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(dialog.getByText('Bir neden seçin.')).toBeVisible()
    await dialog.getByText('Diğer', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(dialog.getByText(/Kısaca anlat/)).toBeVisible()

    await dialog.getByText('Dolandırıcılık şüphesi').click()
    await dialog.getByLabel(/Açıklama/).fill('Kapora isteyip site dışında ödeme yapmamı istedi.')
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(page.getByRole('dialog', { name: 'Şikâyetiniz alındı' })).toBeVisible()
    await page.getByRole('button', { name: 'Tamam' }).click()
    await expect(page.getByText('Şikâyet ettiniz')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Şikâyet et' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByText('Şikâyet ettiniz')).toBeVisible()

    // Sahibi kendi ilanında şikâyet düğmesini görmez
    const owner = await browser.newContext({ baseURL, storageState: sessionFile('owner') })
    const ownerPage = await owner.newPage()
    await ownerPage.goto(`/ilan/${l.number}`)
    await expect(ownerPage.getByText('Bu sizin ilanınız')).toBeVisible()
    await expect(ownerPage.getByRole('button', { name: 'Şikâyet et' })).toHaveCount(0)
    await owner.close()
  })

  test('konuşmada karşı tarafı şikâyet eder ve engeller', async ({ page, api, createListing }) => {
    const l = await createListing({ title: `Mesaj şikâyeti ${uniq()}`, price: 90, stock: 1 })
    const buyer = await api('other')
    const started = (await (
      await buyer.post('/api/v1/my/conversations', {
        data: { listingNo: l.number, body: 'Merhaba, satışta mı?', clientMessageId: crypto.randomUUID() },
      })
    ).json()) as StartConversationResult
    const seller = await api('owner')
    expect(
      (
        await seller.post(`/api/v1/my/conversations/${started.conversationId}/messages`, {
          data: { body: 'Kapora için IBAN gönderiyorum.', clientMessageId: crypto.randomUUID() },
        })
      ).status(),
    ).toBe(200)

    await page.goto(`/mesajlar/${started.conversationId}`)
    await page.getByRole('button', { name: 'Konuşma seçenekleri' }).click()
    await page.getByRole('menuitem', { name: 'Şikâyet et' }).click()
    const dialog = page.getByRole('dialog', { name: 'Kişiyi şikâyet et' })
    await dialog.getByText('Site dışında ödeme istiyor').click()
    await dialog.getByLabel('Bu kişiyi de engelle').check()
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(page.getByRole('dialog', { name: 'Şikâyetiniz alındı' })).toBeVisible()
    await page.getByRole('button', { name: 'Tamam' }).click()
    // Engellendi: yazma alanı kapanır; menüde "Şikâyet ettiniz"
    await expect(page.getByLabel('Mesaj', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Konuşma seçenekleri' }).click()
    await expect(page.getByRole('menuitem', { name: 'Şikâyet ettiniz' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await buyer.delete(`/api/v1/my/conversations/${started.conversationId}/block`)
  })

  test('telefonda pencere ekrana sığar, düğmeler görünür', async ({ page, createListing }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    const l = await createListing({ title: `Telefon şikâyeti ${uniq()}`, price: 50 })
    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('button', { name: 'Şikâyet et' }).click()
    const dialog = page.getByRole('dialog', { name: 'İlanı şikâyet et' })
    await expect(dialog.getByRole('button', { name: 'Vazgeç' })).toBeInViewport()
    await expect(dialog.getByRole('button', { name: 'Gönder' })).toBeInViewport()
    await expectNoHorizontalOverflow(page, 'telefonda şikâyet penceresi')
    await dialog.getByRole('button', { name: 'Vazgeç' }).click()
    await expect(dialog).toBeHidden()
  })
})

test.describe('misafir', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('"Şikâyet et" girişe götürür', async ({ page, createListing }) => {
    const l = await createListing({ title: `Misafir şikâyeti ${uniq()}`, price: 75 })
    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('button', { name: 'Şikâyet et' }).click()
    await expect(page).toHaveURL('/giris')
  })
})

test.describe('moderatör karar verir', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('kuyrukta tek kayıt; gerekçeyle kapatır; başka şikâyette yayından kaldırır, ilan aramadan ve bağlantıdan kalkar', async ({
    page,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `Kuyruk ürünü ${uniq()}`, price: 410, stock: 3 })
    const member = await api('other')
    const send = async () =>
      expect(
        (await member.post('/api/v1/reports', { data: { type: 'LISTING', listingNo: l.number, reason: 'COUNTERFEIT' } })).status(),
      ).toBe(200)
    await send()
    await send() // aynı açık şikâyet: yeni kayıt yok

    await page.goto(`/yonetim/sikayetler?ara=${l.number}`)
    const rows = page
      .getByRole('region', { name: 'Şikâyetler listesi' })
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name: l.title }) })
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Sahte ürün')
    await expect(rows).toContainText('1 kişi')
    await rows.getByRole('link', { name: l.title }).click()
    await expect(page.getByRole('heading', { level: 1, name: l.title })).toBeVisible()

    // Gerekçeyle kapat: hazır gerekçe kutuya yazılır; bu dosyada kalınsın (kuyrukta başka testlerin şikâyeti olabilir)
    const head = page.getByRole('region', { name: 'Şikâyet dosyası' }).locator('header')
    const decision = page.getByRole('form', { name: 'Karar' })
    await decision.getByRole('checkbox', { name: 'Sonrakine geç' }).uncheck()
    await decision.getByRole('radio', { name: /^Gerekçeyle kapat/ }).check()
    await decision.getByRole('button', { name: 'Kurallara uygun' }).click()
    await expect(decision.getByRole('textbox', { name: 'Gerekçe' })).toHaveValue('İlan kurallara uygun.')
    await decision.getByRole('button', { name: 'Gerekçeyle kapat' }).click()
    await expect(page.getByText('Şikâyetler kapatıldı.')).toBeVisible()
    await expect(head.getByText('Kapatıldı', { exact: true })).toBeVisible()
    await expect(decision).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Geçmiş kararlar' })).toContainText('İlan kurallara uygun.')

    // Yeni şikâyet: bu kez yayından kaldırılır
    await send()
    await page.reload()
    await decision.getByRole('radio', { name: /^Yayından kaldır/ }).check()
    await decision.getByRole('button', { name: 'Taklit ürün' }).click()
    await decision.getByRole('button', { name: 'Yayından kaldır' }).click()
    await expect(page.getByText('İlan yayından kaldırıldı.')).toBeVisible()
    await expect(head.getByText('İşlem yapıldı', { exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Geçmiş kararlar' })).toContainText('İşlem yapıldı')

    await page.goto(`/ilan/${l.number}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('İlan bulunamadı')
  })

  test('telefonda kuyruk ve karar paneli', async ({ page, api, createListing }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const l = await createListing({ title: `Telefon kuyruğu ${uniq()}`, price: 60 })
    const member = await api('other')
    expect((await member.post('/api/v1/reports', { data: { type: 'LISTING', listingNo: l.number, reason: 'MISLEADING' } })).status()).toBe(
      200,
    )
    await page.goto(`/yonetim/sikayetler?ara=${l.number}`)
    await expectNoHorizontalOverflow(page, 'telefonda şikâyet kuyruğu')
    await page.getByRole('link', { name: new RegExp(l.title) }).click()
    await expect(page.getByRole('heading', { level: 1, name: l.title })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'telefonda şikâyet vakası')
    // Karar bölmesi alttaki çubuktan açılan levhadır; Escape kapatır, odak düğmeye döner
    const opener = page.getByRole('button', { name: 'Karar ver' })
    const sheet = page.getByRole('complementary', { name: 'Karar ve kişi' })
    await expect(sheet).toBeHidden()
    await opener.click()
    await sheet.getByRole('radio', { name: /^Gerekçeyle kapat/ }).check()
    await expect(sheet.getByRole('textbox', { name: 'Gerekçe' })).toBeFocused()
    await expectNoHorizontalOverflow(page, 'telefonda karar levhası')
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(opener).toBeFocused()
  })
})
