import type { ConversationsPage } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Karar #88 · Mesajlar, kullanıcının gördüğü hâliyle. Sunucu kuralları (yetki, üçüncü kişi, engel, kapalı ilan, askı, günlük sınır)
 * backend testinde: `apps/backend/test/mesajlar.e2e-spec.ts`. Alıcı "other", satıcı "owner".
 */

test.describe('alıcı ilandan satıcıya yazar', () => {
  test.use({ storageState: sessionFile('other') })

  test('ilk mesaj konuşmayı açar; yanıt ve okundu bilgisi görünür; ilandan yeniden açınca aynı konuşma', async ({
    page,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `Mesaj ürünü ${uniq()}`, price: 320, stock: 2, condition: 'NEW' })

    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('link', { name: 'Satıcıya yaz' }).click()
    await expect(page).toHaveURL(`/mesajlar/ilan/${l.number}`)
    const thread = page.getByRole('region', { name: /ile konuşma$/ })
    await expect(thread.getByRole('link', { name: l.title }).first()).toBeVisible()

    // Hazır cümle alana yazılır (gönderilmez); Enter gönderir
    await thread.getByRole('button', { name: 'Merhaba, ürün hâlâ satışta mı?' }).click()
    await expect(page.getByLabel('Mesaj', { exact: true })).toHaveValue('Merhaba, ürün hâlâ satışta mı?')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/mesajlar\/[0-9a-f-]{36}$/)
    const url = page.url()
    await expect(page.getByRole('log').getByText('Merhaba, ürün hâlâ satışta mı?')).toBeVisible()

    // Satıcı okur ve yanıtlar
    const seller = await api('owner')
    const list = (await (await seller.get('/api/v1/my/conversations?filtre=satarken')).json()) as ConversationsPage
    const id = list.items.find((c) => c.listing.number === l.number)!.id
    expect((await seller.post(`/api/v1/my/conversations/${id}/read`)).status()).toBe(204)
    expect(
      (
        await seller.post(`/api/v1/my/conversations/${id}/messages`, {
          data: { body: 'Evet, satışta.', clientMessageId: crypto.randomUUID() },
        })
      ).status(),
    ).toBe(200)
    await page.reload()
    await expect(page.getByRole('log').getByText('Evet, satışta.').first()).toBeVisible()
    await expect(page.getByRole('log').getByText(/siz, \d{2}:\d{2}, görüldü/)).toHaveCount(1)

    // Site dışı ödeme isteyen mesaj gelince uyarı alan kişiye de çıkar (yalnız o mesajın altında)
    await expect(page.getByText('Ödeme yalnız Sepotto üzerinden yapılır.')).toHaveCount(0)
    for (const body of ['IBAN atayım, havale yapın', 'Evet, satışta.']) {
      const sent = await seller.post(`/api/v1/my/conversations/${id}/messages`, { data: { body, clientMessageId: crypto.randomUUID() } })
      expect(sent.status()).toBe(200)
    }
    await page.reload()
    await expect(page.getByRole('log').getByText('Ödeme yalnız Sepotto üzerinden yapılır.')).toHaveCount(1)

    // Yanıt gelince konuşma listesinde son mesaj olarak görünür
    await expect(page.getByRole('link', { name: new RegExp(`${l.title}.*Evet, satışta`) })).toBeVisible()

    // İlandan yeniden: aynı konuşma
    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('link', { name: 'Satıcıya yaz' }).click()
    await expect(page).toHaveURL(url)
  })

  test('site dışı ödeme yazınca uyarır; engelleyince yazma alanı kapanır, engel kalkınca açılır', async ({ page, createListing }) => {
    const l = await createListing({ title: `Engel ürünü ${uniq()}`, price: 150, stock: 1 })
    await page.goto(`/mesajlar/ilan/${l.number}`)
    const input = page.getByLabel('Mesaj', { exact: true })
    await input.fill('Kargo ücreti ne kadar?')
    await input.press('Enter')
    await expect(page).toHaveURL(/\/mesajlar\/[0-9a-f-]{36}$/)

    await input.fill('IBAN atarsanız havaleyle öderim')
    await expect(page.getByRole('status').filter({ hasText: 'Ödemeyi Sepotto dışında istemeyin ve yapmayın' })).toBeVisible()
    await input.fill('')
    await expect(page.getByText('Ödemeyi Sepotto dışında istemeyin ve yapmayın')).toHaveCount(0)

    await page.getByRole('button', { name: 'Konuşma seçenekleri' }).click()
    await page.getByRole('menuitem', { name: /adlı kişiyi engelle$/ }).click()
    const dialog = page.getByRole('dialog', { name: /engellensin mi\?$/ })
    await dialog.getByRole('button', { name: 'Engelle', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText(/engellendi\.$/)).toBeVisible()
    await expect(input).toHaveCount(0)

    await page.getByRole('button', { name: 'Engeli kaldır' }).click()
    await expect(input).toBeVisible()
  })

  test('arama kutusu yalnız yazılınca adresi değiştirir: boşuna yazarsa açılmakta olan konuşma iptal olur', async ({ page, createListing }) => {
    await page.addInitScript(() => {
      const written: string[] = []
      const replace = history.replaceState.bind(history)
      history.replaceState = (state, unused, url) => {
        if (url) written.push(String(url))
        replace(state, unused, url)
      }
      Object.assign(window, { written })
    })
    const l = await createListing({ title: `Arama ürünü ${uniq()}`, price: 60, stock: 1 })
    await page.goto(`/mesajlar/ilan/${l.number}`)
    const input = page.getByLabel('Mesaj', { exact: true })
    await expect(input).toBeVisible()
    // Kutu 250 ms durunca arar: o süre geçtikten sonra da adres yazılmamış olmalı
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => (window as unknown as { written: string[] }).written)).toEqual([])

    await input.fill('Merhaba')
    await input.press('Enter')
    await expect(page).toHaveURL(/\/mesajlar\/[0-9a-f-]{36}$/)

    const search = page.getByRole('searchbox', { name: 'Konuşmalarda ara' })
    const row = page.getByRole('link', { name: new RegExp(l.title) }).first()
    await search.fill('eşleşmeyen arama')
    await expect(page).toHaveURL(/\?q=/)
    await expect(page.getByText('ile eşleşen konuşma yok.')).toBeVisible()
    await search.fill(l.title)
    await expect(row).toBeVisible()
    await search.fill('')
    await expect(page).toHaveURL(/\/mesajlar\/[0-9a-f-]{36}$/)
  })
})

test.describe('telefonda', () => {
  test.use({ storageState: sessionFile('other'), viewport: { width: 390, height: 844 } })

  test('liste ve yazışma ayrı ekran; yazışma tam ekran, geri düğmesi listeye döner', async ({ page, createListing }) => {
    const l = await createListing({ title: `Telefon mesajı ${uniq()}`, price: 90, stock: 1 })
    await page.goto(`/mesajlar/ilan/${l.number}`)
    await page.getByLabel('Mesaj', { exact: true }).fill('Telefondan merhaba')
    await page.getByRole('button', { name: 'Gönder' }).click()
    await expect(page).toHaveURL(/\/mesajlar\/[0-9a-f-]{36}$/)
    // Yazışma açıkken üst menü ve alt çubuk çekilir
    await expect(page.getByRole('banner')).toBeHidden()
    await expect(page.getByRole('navigation', { name: 'Alt menü' })).toBeHidden()
    await expectNoHorizontalOverflow(page, 'telefonda yazışma')

    await page.getByRole('link', { name: 'Konuşmalara dön' }).click()
    await expect(page).toHaveURL('/mesajlar')
    await expect(page.getByRole('banner')).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(l.title) })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'telefonda konuşma listesi')
  })
})
