import type { APIRequestContext, Page } from '@playwright/test'
import type { CartResponse } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { NO_SESSION, runData, sessionFile } from './support/run-data.ts'

/**
 * Karar #83 · Sepet, kullanıcının gördüğü hâliyle. Sunucu kuralları (stok, tutar, yetki, yarış, sızıntı) backend testinde:
 * `apps/backend/test/sepet.e2e-spec.ts`. Alıcı "other", satıcı "owner"; her test başında alıcının sepeti boşaltılır.
 */
test.use({ storageState: sessionFile('other') })

async function clearCart(api: APIRequestContext) {
  const cart = (await (await api.get('/api/v1/my/cart')).json()) as CartResponse
  for (const n of [...cart.lines.map((l) => l.number), ...cart.unavailable.map((u) => u.number)])
    await api.delete(`/api/v1/my/cart/items/${n}`)
}
const panel = (page: Page) => page.getByRole('dialog', { name: 'Sepete eklendi' })
const badge = (page: Page) => page.locator('[data-cart-badge]').filter({ visible: true })

test.beforeEach(async ({ api }) => {
  await clearCart(await api('other'))
})

test('İlan Detay: adetle eklenir, yan panel açılır, rozet artar; panelde adet değişir, stok sınırında + kapanır; Esc kapatır', async ({
  page,
  createListing,
}) => {
  const l = await createListing({ title: `Sepet detay ${uniq()}`, stock: 3, price: 650 })
  await page.goto(`/ilan/${l.number}`)
  await page.getByRole('button', { name: `Adedi artır: ${l.title}` }).click()
  await page.getByRole('button', { name: 'Sepete ekle' }).click()

  await expect(panel(page)).toBeVisible()
  await expect(badge(page)).toHaveText('2')
  await expect(panel(page)).toContainText(l.title)
  await expect(panel(page).locator('dd').last()).toHaveText('1.300 TL')
  // Panelde adet: 3'e çıkınca stok sınırı; odak kaybolmaz, "−"ye geçer
  await panel(page)
    .getByRole('button', { name: `Adedi artır: ${l.title}` })
    .click()
  await expect(panel(page).locator('dd').last()).toHaveText('1.950 TL')
  await expect(badge(page)).toHaveText('3')
  await expect(panel(page).getByRole('button', { name: `Adedi artır: ${l.title}` })).toBeDisabled()
  await expect(panel(page).getByRole('button', { name: `Adedi azalt: ${l.title}` })).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(panel(page)).toBeHidden()
  // Stoğun tamamı sepette: düğme bunu söyler, altında "Sepete git"
  await expect(page.getByRole('button', { name: 'Stoktaki tümü sepetinizde' })).toBeDisabled()
  await expect(page.getByText('Sepetinizde 3 adet')).toBeVisible()
  await page.getByRole('link', { name: 'Sepete git' }).click()
  await expect(page).toHaveURL(/\/sepetim$/)
})

test('Sepetim: satıcıya göre gruplu, sunucunun toplamı; adet değişir, kaldırınca yerinde "Geri al", favorilere taşı', async ({
  page,
  api,
  createListing,
}) => {
  const a = await createListing({ title: `Sepet A ${uniq()}`, price: 100, stock: 4 })
  const b = await createListing({ title: `Sepet B ${uniq()}`, price: 250, stock: 1, shippingFee: 49.9 })
  const buyer = await api('other')
  for (const [l, q] of [
    [a, 2],
    [b, 1],
  ] as const)
    expect((await buyer.post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: q } })).ok()).toBe(true)

  await page.goto('/sepetim')
  const owner = runData().accounts.owner
  await expect(page.getByRole('region', { name: `${owner.firstName} ${owner.lastName.charAt(0)}. tarafından gönderilenler` })).toBeVisible()
  const summary = page.getByRole('complementary', { name: 'Sipariş özeti' })
  // 2 × 100 + 250 = 450; kargo 49,90 (yalnız B) → 499,90
  await expect(summary).toContainText('Ürünler (3)')
  await expect(summary).toContainText('499,90 TL')
  // Karar #126: kargo ücreti ürün satırında değil, satıcının altında bir kez yazar
  await expect(page.getByRole('region', { name: `${owner.firstName} ${owner.lastName.charAt(0)}. tarafından gönderilenler` })).toContainText('49,90 TL')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('3 ürün')

  await page.getByRole('button', { name: `Adedi artır: ${a.title}` }).click()
  await expect(summary).toContainText('599,90 TL')
  await expect(badge(page)).toHaveText('4')

  // Kaldır → satırın yerinde iz, odak "Geri al"da; geri alınca satır döner
  await page.getByRole('article', { name: b.title }).getByRole('button', { name: 'Kaldır' }).click()
  const undo = page.getByRole('button', { name: 'Geri al' })
  await expect(undo).toBeFocused()
  await expect(page.getByText(`${b.title} sepetten çıkarıldı.`)).toBeVisible()
  await expect(summary).toContainText('300 TL')
  await undo.click()
  await expect(page.getByRole('article', { name: b.title })).toBeVisible()
  await expect(summary).toContainText('599,90 TL')

  // Favorilere taşı: sepetten çıkar, favorilere girer
  await page.getByRole('article', { name: b.title }).getByRole('button', { name: 'Favorilere taşı' }).click()
  await expect(page.getByText(`${b.title} favorilerinize taşındı.`)).toBeVisible()
  const favs = (await (await buyer.get('/api/v1/my/favorites/numbers')).json()) as { numbers: number[] }
  expect(favs.numbers).toContain(b.number)
})

test('tükenen ürün "Satın alınamayanlar"da, toplama girmez; "Hepsini kaldır"', async ({ page, api, createListing, myListing }) => {
  const ok = await createListing({ title: `Sepet kalan ${uniq()}`, price: 80 })
  const sold = await createListing({ title: `Sepet tükenen ${uniq()}`, price: 90 })
  const buyer = await api('other')
  for (const l of [ok, sold]) await buyer.post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  const seller = await api('owner')
  expect((await seller.patch(`/api/v1/my/listings/${sold.id}/stock`, { data: { stock: 0 } })).ok()).toBe(true)
  expect((await myListing(sold.id)).stock).toBe(0)

  await page.goto('/sepetim')
  const gone = page.getByRole('region', { name: 'Satın alınamayanlar (1)' })
  await expect(gone).toContainText(sold.title)
  await expect(gone).toContainText('Tükendi')
  await expect(page.getByRole('complementary', { name: 'Sipariş özeti' })).toContainText('Ürünler (1)')
  await gone.getByRole('button', { name: 'Hepsini kaldır' }).click()
  await expect(gone).toBeHidden()
  await expect(page.getByRole('article', { name: ok.title })).toBeVisible()
})

test('Favorilerim: "Sepete ekle" → yan panel; satır "Sepette (1)" olur', async ({ page, api, createListing }) => {
  const l = await createListing({ title: `Sepet favori ${uniq()}`, price: 120, stock: 2 })
  expect((await (await api('other')).put(`/api/v1/my/favorites/${l.number}`)).ok()).toBe(true)
  await page.goto('/favorilerim')
  await page
    .getByRole('button', { name: `Sepete ekle: ${l.title}` })
    .filter({ visible: true })
    .click()
  await expect(panel(page)).toContainText(l.title)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('link', { name: `Sepette, 1 adet: ${l.title}. Sepete git` }).filter({ visible: true })).toBeVisible()
})

test('boş sepet; telefonda altta toplam çubuğu, sitenin alt çubuğu gizli; 320 px taşmaz', async ({ page, api, createListing }) => {
  await page.goto('/sepetim')
  await expect(page.getByText('Sepetiniz şimdilik boş.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Göz at' })).toHaveAttribute('href', '/ilanlar')

  const l = await createListing({ title: `Sepet telefon ${uniq()}`, price: 1250 })
  await (await api('other')).post(`/api/v1/my/cart/items/${l.number}`, { data: { quantity: 1 } })
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/sepetim')
  const checkout = page.getByRole('button', { name: 'Ödemeye geç' }).filter({ visible: true })
  await expect(page.getByRole('navigation', { name: 'Alt menü' })).toBeHidden()
  await expectNoHorizontalOverflow(page, 'Sepetim 320 px')
  // İki onay da işaretlenmeden ilerlemez: alt çubuktaki düğme eksiklerin altına hata yazar, odağı ilk eksik kutuya taşır
  const consents = page.getByRole('group', { name: 'Sipariş onayları' }).getByRole('checkbox')
  await expect(consents).toHaveCount(2)
  await consents.nth(1).check()
  await checkout.click()
  await expect(page.getByText('Devam etmek için onaylayın.')).toHaveCount(1)
  await expect(consents.nth(0)).toBeFocused()
  await expect(page).toHaveURL(/\/sepetim$/)
  await consents.nth(0).check()
  await expect(page.getByText('Devam etmek için onaylayın.')).toHaveCount(0)
  // İki onay verilince ödeme sayfası açılır (karar #84); onay bu sekmede taşınır
  await checkout.click()
  await expect(page).toHaveURL(/\/odeme$/)
  await expect(page.getByRole('heading', { name: 'Ödeme', level: 1 })).toBeVisible()
  // Başka sayfaya geçince alt çubuk geri gelir
  await page.goto('/ilanlar')
  await expect(page.getByRole('navigation', { name: 'Alt menü' })).toBeVisible()
})

test('boş sepette favoriden eklenince panel açılmaz, sayfa dolu sepete döner; son ürün kalkınca doğrudan boş sepet, "Geri al" yok (#85)', async ({
  page,
  api,
  createListing,
}) => {
  const l = await createListing({ title: `Sepet boştan ${uniq()}`, price: 75, stock: 2 })
  expect((await (await api('other')).put(`/api/v1/my/favorites/${l.number}`)).ok()).toBe(true)
  await page.goto('/sepetim')
  await expect(page.getByText('Sepetiniz şimdilik boş.')).toBeVisible()
  // Tek bölüm "Keşfet": önce favoriler (en son eklenen favori ilk kart), sonra en yeni ilanlar
  const discover = page.getByRole('region', { name: 'Keşfet' })
  await expect(discover.getByRole('listitem').first()).toContainText(l.title)
  // Aşağı inilip eklenince dolu sepet en üstten açılır (alt bilgide kalınmaz; kullanıcı fark etti, 2026-12-15)
  await discover.getByRole('button', { name: `Sepete ekle: ${l.title}` }).scrollIntoViewIfNeeded()
  await page.mouse.wheel(0, 2000)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200)
  await discover.getByRole('button', { name: `Sepete ekle: ${l.title}` }).click()
  await expect(page.getByRole('article', { name: l.title })).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await expect(page.getByRole('heading', { name: 'Sepetim', level: 1 })).toBeInViewport()

  // Son ürün kalkınca: doğrudan boş sepet, üstünde "Geri al" izi yok (karar #85); odak boşa düşmez, "Göz at"ta
  await page.getByRole('article', { name: l.title }).getByRole('button', { name: 'Kaldır' }).click()
  await expect(page.getByText('Sepetiniz şimdilik boş.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Geri al' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Göz at' })).toBeFocused()
})

test.describe('misafir', () => {
  test.use({ storageState: NO_SESSION })

  test('misafir de ekler (sepet tarayıcıda, tutar sunucudan); ödemeye geçerken girişe gider; girişte sepet hesaba aktarılır', async ({
    page,
    createListing,
  }) => {
    // Sepeti boş misafir: boş sepet ve ilanlara dönüş, yanda giriş formu
    await page.goto('/sepetim')
    await expect(page.getByText('Sepetiniz şimdilik boş.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Göz at' })).toHaveAttribute('href', '/ilanlar')
    await expect(page.getByRole('heading', { name: 'Giriş yap' })).toBeVisible()

    const l = await createListing({ title: `Sepet misafir ${uniq()}`, price: 320, stock: 3 })
    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('button', { name: 'Sepete ekle' }).click()
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Sepetim, 1 ürün' }).first()).toBeVisible()

    // Dolu misafir sepeti: sunucunun toplamı; favoriye taşıma ve onay kutuları yok (giriş ister)
    await page.goto('/sepetim')
    await expect(page.getByRole('article', { name: l.title })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Sipariş özeti' })).toContainText('320')
    await expect(page.getByRole('button', { name: 'Favorilere taşı' })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'Sipariş onayları' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Ödemeye geç' }).filter({ visible: true }).first().click()
    await expect(page).toHaveURL(/\/giris$/)

    // Aktarma sürerken okunan sepet gecikirse de ürün görünür (ilk okuma eski, boş sepeti getirir)
    let first = true
    await page.route('**/api/v1/my/cart', async (route) => {
      if (!first) return route.continue()
      first = false
      const old = await route.fetch()
      await new Promise((r) => setTimeout(r, 1500))
      await route.fulfill({ response: old }).catch(() => undefined) // iptal edildiyse yanıt beklenmez
    })

    const { accounts, password } = runData()
    await page.getByLabel('E-posta').fill(accounts.other.email)
    await page.getByLabel('Şifre', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
    await expect(page).toHaveURL(/\/sepetim$/)
    // Hesaba aktarıldı: ürün hesaptaki sepette, tarayıcıdaki kopya silindi
    await expect(page.getByRole('article', { name: l.title })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Favorilere taşı' }).first()).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('sepotto-guest-cart'))).toBeNull()
  })
})
