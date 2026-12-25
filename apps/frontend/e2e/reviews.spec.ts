import type { APIRequestContext } from '@playwright/test'
import { LEGAL_VERSION, type Address, type CartResponse, type MySalesPage } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { photoFile, sessionFile } from './support/run-data.ts'

/**
 * Karar #87 · Değerlendirme, kullanıcının gördüğü hâliyle. Sunucu kuralları (yetki, tek değerlendirme, şema, moderatör, askı)
 * backend testinde: `apps/backend/test/degerlendirme.e2e-spec.ts`. Alıcı "other", satıcı "owner".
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

/** "other" ilanı satın alır, "owner" kargoya verir, "other" teslim alır; sipariş numarası döner */
async function delivered(buyer: APIRequestContext, seller: APIRequestContext, listingNo: number): Promise<string> {
  const cart = (await (await buyer.get('/api/v1/my/cart')).json()) as CartResponse
  for (const n of [...cart.lines.map((l) => l.number), ...cart.unavailable.map((u) => u.number)])
    await buyer.delete(`/api/v1/my/cart/items/${n}`)
  await buyer.post(`/api/v1/my/cart/items/${listingNo}`, { data: { quantity: 1 } })
  const { total, contentKey } = ((await (await buyer.get('/api/v1/my/cart')).json()) as CartResponse).summary
  const r = await buyer.post('/api/v1/my/orders', {
    data: {
      idempotencyKey: crypto.randomUUID(),
      addressId: await ensureAddress(buyer),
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
  const sales = (await (await seller.get(`/api/v1/my/sales?sekme=tumu&q=${number}`)).json()) as MySalesPage
  const pkg = sales.items[0]!
  expect((await seller.post(`/api/v1/my/sales/${pkg.id}/ship`, { data: { carrier: 'ARAS', trackingNo: 'AR-26' } })).status()).toBe(204)
  expect((await buyer.post(`/api/v1/my/orders/packages/${pkg.id}/deliver`)).status()).toBe(204)
  return number
}

test.describe('alıcı teslim aldığı ürünü değerlendirir', () => {
  test.use({ storageState: sessionFile('other') })

  test('puansız gönderilmez; puan + yorum + fotoğraf; ilan sayfasında görünür; satıcı yanıtlar', async ({
    page,
    browser,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `Değerlendirme ürünü ${uniq()}`, price: 240, stock: 3, condition: 'NEW' })
    const number = await delivered(await api('other'), await api('owner'), l.number)

    // Üstteki şerit teslim alınmış, değerlendirilmemiş ürünü gösterir (aramasız sayfada)
    await page.goto('/siparislerim')
    await expect(page.getByRole('region', { name: /Değerlendirmenizi bekleyen ürünler/ })).toContainText(l.title)
    // Çok ürün beklerken şerit kendi içinde kayar, sayfayı taşırmaz (karar #111)
    await page.route('**/api/v1/my/reviews/pending', async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as { items: { item: { id: string } }[]; total: number }
      const items = Array.from({ length: 6 }, (_, i) => ({ ...body.items[0], item: { ...body.items[0].item, id: `${i}` } }))
      await route.fulfill({ response, json: { ...body, items, total: 6 } })
    })
    await page.reload()
    await expect(page.getByRole('region', { name: /Değerlendirmenizi bekleyen ürünler/ }).getByRole('listitem')).toHaveCount(6)
    await expectNoHorizontalOverflow(page, 'Siparişlerim, 6 bekleyen değerlendirme')
    await page.unroute('**/api/v1/my/reviews/pending')
    await page.goto(`/siparislerim?q=${number}`)
    const order = page.getByRole('article').filter({ hasText: number })
    await order.getByRole('button', { name: /^Değerlendir/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Ürünü değerlendir' })
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Bir puan seçin')

    await dialog.getByRole('radio', { name: '4 yıldız, İyi' }).check({ force: true })
    await expect(dialog).toContainText('İyi')
    await dialog.getByLabel(/Yorumunuz/).fill('Kısa')
    await dialog.getByLabel(/Yorumunuz/).blur()
    await expect(dialog.getByRole('alert')).toContainText('en az 10 karakter')
    await dialog.getByLabel(/Yorumunuz/).fill('Paketleme özenliydi, ürün anlatıldığı gibi geldi.')
    await dialog.locator('input[type=file]').setInputFiles(photoFile('foto.jpg'))
    await expect(dialog.getByRole('button', { name: 'Fotoğrafı kaldır' })).toHaveCount(1)
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(dialog).toBeHidden()
    await expect(order).toContainText('Değerlendirdiniz')

    // İlan sayfası: başlığın altında puan, bölüm çubuğunda sayı; yorum, "Satın aldı", fotoğraf büyür
    await page.goto(`/ilan/${l.number}`)
    await expect(page.getByRole('link', { name: '1 değerlendirme' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Bu sayfada' }).getByRole('link', { name: 'Değerlendirmeler (1)' })).toBeVisible()
    await page.getByRole('link', { name: '1 değerlendirme' }).click()
    const section = page.locator('#degerlendirmeler')
    await expect(section).toContainText('Paketleme özenliydi')
    await expect(section).toContainText('Satın aldı')
    await expect(section.getByRole('list', { name: 'Puan dağılımı' })).toBeVisible()
    await section.getByRole('button', { name: /Fotoğrafı büyüt/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(section.getByRole('button', { name: 'Yanıtla' })).toHaveCount(0)

    // Satıcı (owner) bir kez yanıtlar
    const ctx = await browser.newContext({ storageState: sessionFile('owner') })
    const seller = await ctx.newPage()
    await seller.goto(`/ilan/${l.number}#degerlendirmeler`)
    const own = seller.locator('#degerlendirmeler')
    await own.getByRole('button', { name: 'Yanıtla' }).click()
    await own.getByLabel('Yanıtınız').fill('Teşekkür ederiz, iyi günlerde kullanın.')
    await own.getByRole('button', { name: 'Yanıtı gönder' }).click()
    await expect(own).toContainText('Satıcının yanıtı')
    await expect(own.getByRole('button', { name: 'Yanıtla' })).toHaveCount(0)
    await ctx.close()

    // Alıcı düzenler: puan değişir, ilan sayfasındaki ortalama da
    await page.goto(`/siparislerim?q=${number}`)
    await order.getByRole('button', { name: /Düzenle/ }).click()
    const edit = page.getByRole('dialog', { name: 'Değerlendirmenizi düzenle' })
    await edit.getByRole('radio', { name: '5 yıldız, Çok iyi' }).check({ force: true })
    await edit.getByRole('button', { name: 'Kaydet' }).click()
    await expect(edit).toBeHidden()
    await page.goto(`/ilan/${l.number}`)
    await expect(page.getByRole('main')).toContainText('5,0')
  })
})

test.describe('ikinci el ilanda satıcının puanı', () => {
  test.use({ storageState: sessionFile('other') })

  test('başlığın altında "Satıcı puanı", Satıcı bölümünde son değerlendirmeler; telefonda taşma yok', async ({
    page,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `İkinci el değerlendirme ${uniq()}`, price: 90, stock: 2, condition: 'USED' })
    const number = await delivered(await api('other'), await api('owner'), l.number)
    const orderItem = (await (await (await api('other')).get(`/api/v1/my/orders/${number}`)).json()) as {
      packages: { items: { id: string }[] }[]
    }
    const r = await (
      await api('other')
    ).post('/api/v1/my/reviews', {
      multipart: { orderItemId: orderItem.packages[0]!.items[0]!.id, rating: '3', comment: 'Ürün ilandaki gibiydi, kargo biraz gecikti.' },
    })
    expect(r.status()).toBe(201)

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/ilan/${l.number}`)
    await expect(page.getByText('Satıcı puanı')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Bu sayfada' }).getByRole('link', { name: 'Değerlendirmeler' })).toHaveCount(0)
    const seller = page.locator('#satici')
    await expect(seller).toContainText('Ürün ilandaki gibiydi')
    await expect(seller).toContainText(`Aldığı ürün: ${l.title}`)
    await expect(seller.getByRole('link', { name: /Satıcının tüm değerlendirmeleri/ })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'ikinci el ilan, telefon')

    await seller.getByRole('link', { name: /Satıcının tüm değerlendirmeleri/ }).click()
    await expect(page).toHaveURL(/\/satici\/[0-9a-f]{12}#degerlendirmeler$/)
    await expect(page.locator('#degerlendirmeler')).toContainText('Ürün ilandaki gibiydi')
    await expectNoHorizontalOverflow(page, 'satıcı sayfası, telefon')
  })
})
