import type { APIRequestContext, Page } from '@playwright/test'
import { LEGAL_VERSION, type Address, type CartResponse } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { sessionFile } from './support/run-data.ts'

/**
 * Karar #84 · Ödeme ve Sipariş alındı, kullanıcının gördüğü hâliyle. Sunucu kuralları (tutar, stok, yarış, kart, yetki, sızıntı)
 * backend testinde: `apps/backend/test/siparis.e2e-spec.ts`. Alıcı "other", satıcı "owner". Sepetim'deki onay bu sekmede taşınır:
 * testler onu sayfa açılmadan yazar (Sepetim'deki onay akışı `cart.spec.ts`'te).
 */
test.use({ storageState: sessionFile('other') })

async function clearCart(api: APIRequestContext) {
  const cart = (await (await api.get('/api/v1/my/cart')).json()) as CartResponse
  for (const n of [...cart.lines.map((l) => l.number), ...cart.unavailable.map((u) => u.number)])
    await api.delete(`/api/v1/my/cart/items/${n}`)
}
async function ensureAddress(api: APIRequestContext) {
  const list = (await (await api.get('/api/v1/my/addresses')).json()) as Address[]
  if (list.length) return
  await api.post('/api/v1/my/addresses', {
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
}
/** Sepetim'deki onay bu sekmede, onu veren kullanıcıya bağlı tutulur (`<kullanıcı>|<sürüm>`) */
async function withConsent(page: Page, api: (who: 'owner' | 'other') => Promise<APIRequestContext>, who: 'owner' | 'other' = 'other') {
  const me = (await (await (await api(who)).get('/api/v1/auth/me')).json()) as { id: string }
  await page.addInitScript((v) => sessionStorage.setItem('sepotto:checkout-consent', v), `${me.id}|${LEGAL_VERSION}`)
}
async function fillTestCard(page: Page, label: RegExp) {
  await page.getByRole('button', { name: 'Test kartını doldur' }).click()
  await page.getByRole('menuitem', { name: label }).click()
  await expect(page.locator('#pay-card-cvc')).toHaveValue('123', { timeout: 8000 })
}
const payButton = (page: Page) => page.getByRole('button', { name: /Ödemeyi tamamla|Yeni tutarla öde/ }).filter({ visible: true })

test.beforeEach(async ({ api }) => {
  const a = await api('other')
  await clearCart(a)
  await ensureAddress(a)
})

test("onayı olmadan ödeme sayfası açılmaz, Sepetim'e döner", async ({ page, api, createListing }) => {
  const l = await createListing({ title: `Ödeme onay ${uniq()}`, price: 300 })
  await (await api('other')).post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await page.goto('/odeme')
  await expect(page).toHaveURL(/\/sepetim$/)
})

test('başka hesabın onayı geçmez: aynı sekmede A onayladıysa B ödeme sayfasında yeniden onaya döner', async ({
  page,
  api,
  createListing,
}) => {
  const l = await createListing({ title: `Ödeme onay hesabı ${uniq()}`, price: 210 })
  await (await api('other')).post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await withConsent(page, api, 'owner') // onay owner'ın, oturum other'ın
  await page.goto('/odeme')
  await expect(page).toHaveURL(/\/sepetim$/)
})

test('test kartıyla ödeme: kartın üstüne yazılır, banka adı belirir, sipariş alınır, stok düşer, sepet boşalır', async ({
  page,
  api,
  createListing,
}) => {
  const l = await createListing({ title: `Ödeme ürünü ${uniq()}`, price: 480, stock: 2 })
  const a = await api('other')
  await a.post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await withConsent(page, api)
  await page.goto('/odeme')
  await expect(page.getByRole('heading', { name: 'Ödeme', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Teslimat adresi' })).toBeVisible()
  await expect(page.getByText(l.title)).toBeVisible()

  // Kart: bilgiler kartın üstündeki alanlara yazılır; tarayıcının kayıtlı kart önerisi kapalı
  await expect(page.locator('#pay-card-number')).toHaveAttribute('autocomplete', 'off')
  await fillTestCard(page, /Onaylanan kart \(Visa\)/)
  await expect(page.locator('#pay-card-number')).toHaveValue('4242 4242 4242 4242')
  await expect(page.locator('.pay-card-bank b')).not.toHaveText('sepotto')
  // Güvenlik koduna geçince kart döner, dışarı çıkınca geri döner
  await page.locator('#pay-card-cvc').focus()
  await expect(page.locator('.pay-card')).toHaveClass(/is-flipped/)
  await page.getByRole('heading', { name: 'Ödeme', level: 1 }).click()
  await expect(page.locator('.pay-card')).not.toHaveClass(/is-flipped/)

  await payButton(page).click()
  await expect(page.getByRole('button', { name: 'Bankanızla doğrulanıyor…' }).filter({ visible: true })).toBeVisible()
  await expect(page).toHaveURL(/\/siparis\/SP-\d{8}$/, { timeout: 10_000 })
  await expect(page.getByRole('heading', { name: 'Siparişiniz alındı' })).toBeVisible()
  await expect(page.getByText(l.title)).toBeVisible()
  await expect(page.getByRole('list', { name: 'Sipariş durumu' }).getByRole('listitem')).toHaveCount(4)

  const cart = (await (await a.get('/api/v1/my/cart')).json()) as CartResponse
  expect(cart.lines).toHaveLength(0)
  const detail = await (await a.get(`/api/v1/listings/${l.number}`)).json()
  expect(detail.stock).toBe(1)
})

test('reddedilen test kartı ve gerçek kart numarası: sipariş verilmez, hata kartın altında', async ({ page, api, createListing }) => {
  const l = await createListing({ title: `Ödeme ret ${uniq()}`, price: 200 })
  await (await api('other')).post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await withConsent(page, api)
  await page.goto('/odeme')

  await fillTestCard(page, /Reddedilen kart/)
  await payButton(page).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Kart reddedildi' })).toBeVisible({ timeout: 6000 })
  await expect(page).toHaveURL(/\/odeme$/)

  // Luhn'u tutan ama test kartı olmayan numara: tarayıcıda reddedilir, sunucuya gitmez
  const orders: string[] = []
  page.on('request', (r) => r.url().includes('/api/v1/my/orders') && orders.push(r.method()))
  await page.locator('#pay-card-number').fill('4111111111111111')
  await payButton(page).click()
  await expect(page.getByRole('alert').filter({ hasText: 'yalnız test kartları geçer' })).toBeVisible()
  expect(orders).toEqual([])
})

test('yeni adres: il seçilince ilçeler dolar; boş alanlar işaretlenir; kaydedilen adres seçili olur', async ({
  page,
  api,
  createListing,
}) => {
  const l = await createListing({ title: `Ödeme adres ${uniq()}`, price: 150 })
  await (await api('other')).post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await withConsent(page, api)
  await page.goto('/odeme')
  await page.getByRole('button', { name: 'Teslimat adresini değiştir' }).click()
  await page.getByRole('button', { name: 'Yeni adres ekle' }).click()
  await page.getByRole('button', { name: 'Adresi kaydet' }).click()
  await expect(page.getByLabel('Adres başlığı')).toBeFocused()
  await expect(page.getByText('Adres başlığı yazın')).toBeVisible()

  const title = `İş ${uniq()}`
  await page.getByLabel('Adres başlığı').fill(title)
  await page.getByLabel('Cep telefonu').fill('0500 000 22 33')
  await page.getByLabel('Ad soyad').fill('Deneme Alıcı')
  await expect(page.getByLabel('İlçe')).toBeDisabled()
  await page.getByLabel('İl', { exact: true }).selectOption('Ankara')
  await page.getByLabel('İlçe').selectOption('Çankaya')
  await page.getByLabel('Mahalle').fill('Kızılay Mah.')
  await page.getByLabel(/Açık adres/).fill('Atatürk Bulvarı No: 10')
  await page.getByRole('button', { name: 'Adresi kaydet' }).click()
  await expect(page.getByText('Kızılay Mah. Atatürk Bulvarı No: 10, Çankaya / Ankara')).toBeVisible()
  // Kaydedilen adres silinir (sonraki testlerin varsayılanı değişmesin)
  const a = await api('other')
  const list = (await (await a.get('/api/v1/my/addresses')).json()) as Address[]
  for (const x of list.filter((x) => x.title === title)) await a.delete(`/api/v1/my/addresses/${x.id}`)
})

for (const kind of ['teslimat', 'fatura'] as const) {
  test(`başka sekmede silinen ${kind} adresi: sipariş verilmez, hangi adresin silindiği söylenir, düzeltince devam edilir`, async ({
    page,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `Ödeme silinen adres ${uniq()}`, price: 150 })
    const a = await api('other')
    const addresses = async () => (await (await a.get('/api/v1/my/addresses')).json()) as Address[]
    const { fullName, phone, city, district, neighborhood } = (await addresses())[0]!
    const title = `Geçici ${uniq()}`
    const data = { title, fullName, phone, city, district, neighborhood, line: 'Silinecek Sok. No: 1' }
    expect((await a.post('/api/v1/my/addresses', { data })).ok()).toBe(true)
    const gone = (await addresses()).find((x) => x.title === title)!
    await a.post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
    await withConsent(page, api)
    await page.goto('/odeme')
    const billing = page.getByLabel('Fatura adresi', { exact: true })
    if (kind === 'teslimat') {
      await page.getByRole('button', { name: 'Teslimat adresini değiştir' }).click()
      await page.getByRole('radio', { name: new RegExp(title) }).click()
    } else {
      await page.getByRole('checkbox', { name: 'Fatura adresim aynı' }).click()
      await billing.selectOption(gone.id)
    }
    await fillTestCard(page, /Onaylanan kart \(Mastercard\)/)
    expect((await a.delete(`/api/v1/my/addresses/${gone.id}`)).ok()).toBe(true)

    await payButton(page).click()
    await expect(page.getByText(kind === 'teslimat' ? 'Seçtiğiniz adres silinmiş.' : 'Seçtiğiniz fatura adresi silinmiş.', { exact: false })).toBeVisible()
    await expect(page).toHaveURL('/odeme')
    if (kind === 'fatura') {
      // Fatura kendiliğinden teslimat adresine dönmez: yeniden seçilmeden ödeme gitmez
      await expect(billing).toHaveValue('')
      await payButton(page).click()
      await expect(page.getByText('Fatura adresi seçin.')).toBeVisible()
      await billing.selectOption({ index: 1 })
    }
    await payButton(page).click()
    await expect(page).toHaveURL(/\/siparis\/SP-\d{8}$/, { timeout: 10_000 })
  })
}

test('telefon ve 320 px: altta toplam ve ödeme düğmesi, sayfa yana taşmaz; Sipariş alındı da taşmaz', async ({
  page,
  api,
  createListing,
}) => {
  const l = await createListing({ title: `Ödeme telefon ${uniq()}`, price: 1250 })
  await (await api('other')).post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await withConsent(page, api)
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/odeme')
  await expect(payButton(page)).toBeVisible()
  await expectNoHorizontalOverflow(page, 'Ödeme 320 px')
  await fillTestCard(page, /Onaylanan kart \(Mastercard\)/)
  await payButton(page).click()
  await expect(page).toHaveURL(/\/siparis\/SP-\d{8}$/, { timeout: 10_000 })
  await expect(page.getByRole('heading', { name: 'Siparişiniz alındı' })).toBeVisible()
  await expectNoHorizontalOverflow(page, 'Sipariş alındı 320 px')
})

test('başkasının siparişi açılmaz', async ({ page }) => {
  await page.goto('/siparis/SP-00000000')
  await expect(page.getByText('Sipariş bulunamadı.')).toBeVisible()
})
