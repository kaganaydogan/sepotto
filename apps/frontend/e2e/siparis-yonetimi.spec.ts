import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { LEGAL_VERSION, type Address, type CartResponse, type OrderDetail } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * Karar #92 · Yönetim › Siparişler ve iade itirazı, kullanıcının ve yöneticinin gördüğü hâliyle. Sunucu kuralları (yetki, stok, itiraz
 * süresi ve tek sefer, kendiliğinden iptal ve karar, askı, yarış) backend testinde: `apps/backend/test/siparis-yonetimi.e2e-spec.ts`.
 * Alıcı "other", satıcı "owner".
 */

async function ensureAddress(a: APIRequestContext): Promise<string> {
  const list = (await (await a.get('/api/v1/my/addresses')).json()) as Address[]
  if (list[0]) return list[0].id
  const r = await a.post('/api/v1/my/addresses', {
    data: {
      title: 'Ev',
      fullName: 'Deneme Alıcı',
      phone: '05000002747',
      city: 'İzmir',
      district: 'Konak',
      neighborhood: 'Alsancak Mah.',
      line: 'Kıbrıs Şehitleri Cad. No: 1',
    },
  })
  return ((await r.json()) as Address).id
}

/**
 * Karar #93: hassas işlemde şifre penceresi açılırsa doldurur. Oturum son 15 dakikada doğrulandıysa (aynı oturumu kullanan önceki test)
 * pencere açılmaz, işlem penceresi doğrudan kapanır.
 */
async function confirmPassword(page: Page, action: Locator) {
  const reauth = page.getByRole('dialog', { name: 'Şifrenizi doğrulayın' })
  await expect.poll(async () => (await reauth.count()) > 0 || (await action.count()) === 0).toBe(true)
  if ((await reauth.count()) === 0) return
  await reauth.getByLabel('Şifreniz').fill(runData().password)
  await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
  await expect(reauth).toBeHidden()
}

/** "other" ilanı API'den satın alır; sipariş numarası ve paket kimliği döner */
async function buy(a: APIRequestContext, listingNo: number): Promise<{ number: string; packageId: string }> {
  const cart = (await (await a.get('/api/v1/my/cart')).json()) as CartResponse
  for (const n of [...cart.lines.map((l) => l.number), ...cart.unavailable.map((u) => u.number)])
    await a.delete(`/api/v1/my/cart/items/${n}`)
  await a.post(`/api/v1/my/cart/items/${listingNo}`, { data: { quantity: 1 } })
  const { total, contentKey } = ((await (await a.get('/api/v1/my/cart')).json()) as CartResponse).summary
  const r = await a.post('/api/v1/my/orders', {
    data: {
      idempotencyKey: crypto.randomUUID(),
      addressId: await ensureAddress(a),
      installments: 1,
      card: { brand: 'VISA', bank: null, last4: '4242' },
      legalVersion: LEGAL_VERSION,
      acceptPreInfo: true,
      acceptContract: true,
      expectedTotal: total,
      cartKey: contentKey,
    },
  })
  expect(r.status()).toBe(201)
  const number = ((await r.json()) as { number: string }).number
  const detail = (await (await a.get(`/api/v1/my/orders/${number}`)).json()) as { packages: { id: string }[] }
  return { number, packageId: detail.packages[0]!.id }
}

test.describe('yönetici', () => {
  test.use({ storageState: sessionFile('admin') })

  test('siparişi bulur, iç not ekler, paketi gerekçeyle iptal eder; alıcı "Sepotto iptal etti"yi görür', async ({
    page,
    browser,
    baseURL,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `Yönetim siparişi ${uniq()}`, price: 260, stock: 3, condition: 'NEW' })
    const { number } = await buy(await api('other'), l.number)

    await page.goto('/yonetim/siparisler')
    await expect(page.getByRole('heading', { name: 'Siparişler', level: 1 })).toBeVisible()
    await page.getByLabel(/Sipariş numarası/).fill(number)
    // Yazınca süzülür (karar #105)
    await expect(page).toHaveURL(new RegExp(`ara=${number}`))
    await page.getByRole('link', { name: `${number}, ${l.title}` }).click()
    await expect(page.getByRole('heading', { name: number, level: 1 })).toBeVisible()
    await expect(page.getByText('•••• 4242')).toBeVisible()

    // Kısa ekranda yalnız bölmeler kayar; sayfanın kendisi uzayıp altta boşluk bırakmaz
    const size = page.viewportSize()!
    await page.setViewportSize({ width: 1366, height: 650 })
    await expect
      .poll(() => page.locator('.dk-side-body').evaluate((e) => e.scrollHeight - e.clientHeight))
      .toBeGreaterThan(100)
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)
    await page.setViewportSize(size)

    // İç not: yalnız yönetimde
    await page.getByLabel('Not', { exact: true }).fill('Satıcıyı aradım, bugün kargolayacak.')
    // Başka görünüme bakıp dönünce yazılan not durur
    const views = page.getByRole('navigation', { name: 'Görünüm' })
    await views.getByRole('link', { name: 'Satıcının ekranı' }).click()
    await expect(page.getByLabel('Not', { exact: true })).toHaveCount(0)
    await views.getByRole('link', { name: 'Paket', exact: true }).click()
    await expect(page.getByLabel('Not', { exact: true })).toHaveValue('Satıcıyı aradım, bugün kargolayacak.')
    await page.getByRole('button', { name: 'Not ekle' }).click()
    await expect(page.getByRole('listitem').getByText('Satıcıyı aradım, bugün kargolayacak.')).toBeVisible()
    await expect(page.getByLabel('Not', { exact: true })).toHaveValue('')

    // İptal: gerekçe ve açıklama zorunlu
    await page.getByRole('button', { name: 'Paketi iptal et' }).click()
    const dialog = page.getByRole('dialog', { name: 'Paketi iptal et' })
    await dialog.getByRole('button', { name: 'Paketi iptal et' }).click()
    await expect(dialog.getByText('Bir gerekçe seçin')).toBeVisible()
    await expect(dialog.getByText('Gerekçeyi en az 5 karakterle yazın')).toBeVisible()
    await dialog.getByRole('radio', { name: 'Alıcının talebi' }).check()
    await dialog.getByLabel(/Açıklama/).fill('Alıcı destek hattından iptal istedi.')
    await dialog.getByRole('button', { name: 'Paketi iptal et' }).click()
    await confirmPassword(page, dialog)
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('İptal edildi').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Paketi iptal et' })).toHaveCount(0)
    await expectNoHorizontalOverflow(page, 'sipariş detayı')

    // Alıcı: Sepotto'nun iptali ve açıklaması; iç not görünmez
    const buyer = await browser.newContext({ baseURL, storageState: sessionFile('other') })
    const buyerPage = await buyer.newPage()
    await buyerPage.goto(`/siparislerim/${number}`)
    await expect(buyerPage.getByText(/Sepotto iptal etti/).first()).toBeVisible()
    await expect(buyerPage.getByText(/Alıcı destek hattından iptal istedi/).first()).toBeVisible()
    await expect(buyerPage.getByText('Satıcıyı aradım')).toHaveCount(0)
    await buyer.close()
  })

  test('özet sayılar listeyi süzer, seçili olan işaretlidir, yeniden basınca süzgeç kalkar', async ({ page }) => {
    await page.goto('/yonetim/siparisler')
    const late = page.getByRole('group', { name: 'Özet' }).getByRole('link', { name: /^Kargo süresi geçen/ })
    await expect(late).not.toHaveAttribute('aria-current')
    await late.click()
    await expect(page).toHaveURL(/\/yonetim\/siparisler\?dikkat=gecikme$/)
    await expect(late).toHaveAttribute('aria-current', 'true')
    await expect(page.getByRole('link', { name: 'Kargo süresi geçen Süzgeci kaldır' })).toBeVisible()
    await late.click()
    await expect(page).toHaveURL('/yonetim/siparisler')
    await expect(late).not.toHaveAttribute('aria-current')
  })
})

test.describe('iade itirazı', () => {
  test.use({ storageState: sessionFile('other') })

  test('alıcı reddedilen iadeye itiraz eder; yönetici satıcıyı haklı bulur; iki taraf sonucu görür', async ({
    page,
    browser,
    baseURL,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `İtiraz ürünü ${uniq()}`, price: 410, stock: 2, condition: 'NEW' })
    const buyerApi = await api('other')
    const sellerApi = await api('owner')
    const { number, packageId } = await buy(buyerApi, l.number)
    const bought = (await (await buyerApi.get(`/api/v1/my/orders/${number}`)).json()) as OrderDetail
    const items = [{ itemId: bought.packages[0]!.items[0]!.id, quantity: 1 }]
    expect((await sellerApi.post(`/api/v1/my/sales/${packageId}/ship`, { data: { carrier: 'ARAS', trackingNo: 'AR-1' } })).status()).toBe(
      204,
    )
    expect((await buyerApi.post(`/api/v1/my/orders/packages/${packageId}/deliver`)).status()).toBe(204)
    expect(
      (
        await buyerApi.post(`/api/v1/my/orders/packages/${packageId}/return`, { data: { items, reason: 'DEFECTIVE', note: 'Kapak kırık.' } })
      ).status(),
    ).toBe(204)
    expect(
      (
        await sellerApi.post(`/api/v1/my/sales/${packageId}/return/reject`, { data: { reason: 'Gönderirken sağlamdı, videosu var.' } })
      ).status(),
    ).toBe(204)

    await page.goto(`/siparislerim/${number}`)
    await page.getByRole('button', { name: "Sepotto'ya itiraz et" }).click()
    const dialog = page.getByRole('dialog', { name: "Sepotto'ya itiraz et" })
    await expect(dialog.getByText('Gönderirken sağlamdı, videosu var.')).toBeVisible()
    await dialog.getByLabel(/Açıklamanız/).fill('Kutu açılır açılmaz kırık çıktı, fotoğrafı var.')
    await dialog.getByRole('button', { name: 'İtiraz et' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Sepotto inceliyor' })).toBeVisible()
    await expect(page.getByRole('button', { name: "Sepotto'ya itiraz et" })).toHaveCount(0)

    // Yönetici: itiraz süzgecinde, karar penceresinde iki tarafın sözü
    const admin = await browser.newContext({ baseURL, storageState: sessionFile('admin') })
    const adminPage = await admin.newPage()
    await adminPage.goto('/yonetim/siparisler?dikkat=itiraz')
    // Sıralama kutusu listenin gerçek sırasını söyler; öteki seçenek de seçili kalır
    const sort = adminPage.getByLabel('Sırala')
    await expect(sort).toHaveValue('eski')
    await sort.selectOption('yeni')
    await expect(adminPage).toHaveURL(/sirala=yeni/)
    await expect(sort).toHaveValue('yeni')
    await adminPage.getByRole('link', { name: `${number}, ${l.title}` }).click()
    await adminPage.getByRole('button', { name: 'Karara bağla' }).click()
    const decide = adminPage.getByRole('dialog', { name: 'Karara bağla' })
    await expect(decide.getByText('Kutu açılır açılmaz kırık çıktı, fotoğrafı var.')).toBeVisible()
    await decide.getByRole('radio', { name: /^Satıcı haklı/ }).check()
    await decide.getByLabel(/Açıklama/).fill('Gönderim videosu ürünü sağlam gösteriyor.')
    await decide.getByRole('button', { name: 'Kararı kaydet' }).click()
    await confirmPassword(adminPage, decide)
    await expect(decide).toHaveCount(0)
    await expect(adminPage.getByRole('button', { name: 'Karara bağla' })).toHaveCount(0)
    await expect(adminPage.getByText('Satıcı haklı bulundu')).toBeVisible()
    await admin.close()

    await page.reload()
    await expect(page.getByRole('heading', { name: 'İade kabul edilmedi' })).toBeVisible()
    await expect(page.getByText(/Gönderim videosu ürünü sağlam gösteriyor/)).toBeVisible()
  })
})
