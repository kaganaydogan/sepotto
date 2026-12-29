import type { APIRequestContext } from '@playwright/test'
import { LEGAL_VERSION, type Address, type CartResponse, type OrderDetail } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { NO_SESSION, sessionFile } from './support/run-data.ts'

/**
 * Karar #86 · Siparişlerim ve Satışlarım, kullanıcının gördüğü hâliyle. Sunucu kuralları (durum makinesi, yetki, iade süreleri,
 * kendiliğinden geçişler, yarış) backend testinde: `apps/backend/test/siparis-takibi.e2e-spec.ts` ve `iade-ve-teslimat.e2e-spec.ts`. Alıcı "other", satıcı "owner".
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

/** "other" ilanı API'den satın alır (sepet → sipariş); sipariş numarası döner */
async function buy(a: APIRequestContext, ...listingNos: number[]): Promise<string> {
  const cart = (await (await a.get('/api/v1/my/cart')).json()) as CartResponse
  for (const n of [...cart.lines.map((l) => l.number), ...cart.unavailable.map((u) => u.number)])
    await a.delete(`/api/v1/my/cart/items/${n}`)
  for (const n of listingNos) await a.post(`/api/v1/my/cart/items/${n}`, { data: { quantity: 1 } })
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
  return ((await r.json()) as { number: string }).number
}

test.describe('alıcı ve satıcı aynı siparişi sırayla ilerletir', () => {
  test.use({ storageState: sessionFile('owner') })

  test('hazırla → kargoya ver → teslim aldım; iki tarafta aynı durum', async ({ page, browser, api, createListing }) => {
    // Sıfır ürün: iade süresi 14 gün (ikinci elde 3)
    const l = await createListing({ title: `Takip ürünü ${uniq()}`, price: 320, stock: 2, condition: 'NEW' })
    const number = await buy(await api('other'), l.number)

    // Satıcı (owner): Satışlarım'da yeni sipariş, alıcının adresi ve (teslimata kadar) telefonu var
    // "Tümü": paket ilerledikçe bekleyenler sekmesinden çıkar, kutu ekranda kalsın
    await page.goto(`/satislarim?sekme=tumu&q=${number}`)
    const box = page.getByRole('article').filter({ hasText: number })
    await expect(box.getByRole('heading', { name: 'Yeni sipariş' })).toBeVisible()
    await expect(box.getByText('Deneme Alıcı')).toBeVisible()
    await expect(box.getByRole('link', { name: '0500 000 27 47' })).toBeVisible()
    await box.getByRole('button', { name: 'Hazırlamaya başla' }).click()
    await expect(box.getByRole('heading', { name: 'Hazırlanıyor' })).toBeVisible()

    await box.getByRole('button', { name: 'Kargoya verdim' }).click()
    const dialog = page.getByRole('dialog', { name: 'Kargoya verdim' })
    await dialog.getByRole('button', { name: 'Kaydet' }).click()
    await expect(dialog.getByLabel('Kargo firması')).toHaveAccessibleDescription('Kargo firmasını seçin')
    await dialog.getByLabel('Kargo firması').selectOption({ label: 'Aras Kargo' })
    await dialog.getByLabel('Takip numarası').fill('4021 9937 118')
    await dialog.getByRole('button', { name: 'Kaydet' }).click()
    await expect(dialog).toBeHidden()
    await expect(box.getByRole('heading', { name: 'Kargoda' })).toBeVisible()
    await expect(box).toContainText('Aras Kargo · takip no 4021 9937 118')

    // Alıcı (other): Siparişlerim'de kargoda; kargo takibi dış bağlantı, yeni sekme
    const ctx = await browser.newContext({ storageState: sessionFile('other') })
    const buyer = await ctx.newPage()
    await buyer.goto(`/siparislerim?q=${number}`)
    const order = buyer.getByRole('article').filter({ hasText: number })
    await expect(order.getByRole('heading', { name: 'Kargoda' })).toBeVisible()
    await expect(order.getByRole('link', { name: /Kargo takibi/ })).toHaveAttribute('target', '_blank')
    await order.getByRole('button', { name: 'Teslim aldım' }).click()
    await buyer.getByRole('dialog').getByRole('button', { name: 'Teslim aldım' }).click()
    await expect(order.getByRole('heading', { name: 'Teslim edildi' })).toBeVisible()
    await expect(order.getByRole('button', { name: 'İade iste' })).toBeVisible()
    await expect(order).toContainText('İade için 14 gün kaldı')

    // Ayrıntı: geçmiş dört adım
    await order.getByRole('link', { name: /Ayrıntılar/ }).click()
    await expect(buyer).toHaveURL(new RegExp(`/siparislerim/${number}$`))
    await expect(buyer.getByRole('list', { name: 'Sipariş geçmişi' }).getByRole('listitem')).toHaveCount(4)
    await ctx.close()

    await page.reload()
    await expect(page.getByRole('article').filter({ hasText: number }).getByRole('heading', { name: 'Teslim edildi' })).toBeVisible()
    await expect(page.getByRole('article').filter({ hasText: number }).locator('a[href^="tel:"]')).toHaveCount(0)
  })
})

test.describe('alıcı', () => {
  test.use({ storageState: sessionFile('other') })

  test('kargoya verilmeden iptal: gerekçe seçilir, stok ilana geri döner', async ({ page, api, createListing }) => {
    const l = await createListing({ title: `İptal ürünü ${uniq()}`, price: 150, stock: 1 })
    const a = await api('other')
    const number = await buy(a, l.number)
    expect(((await (await a.get(`/api/v1/listings/${l.number}`)).json()) as { stock: number }).stock).toBe(0)

    await page.goto(`/siparislerim?q=${number}`)
    const order = page.getByRole('article').filter({ hasText: number })
    await order.getByRole('button', { name: 'Siparişi iptal et' }).click()
    const dialog = page.getByRole('dialog', { name: 'Siparişi iptal et' })
    // Satıcının süresi geçmediği için "Satıcı zamanında kargoya vermedi" seçeneği yok
    await expect(dialog.getByRole('radio', { name: 'Satıcı zamanında kargoya vermedi' })).toHaveCount(0)
    await dialog.getByRole('radio', { name: 'Daha uygun fiyat buldum' }).check()
    await dialog.getByRole('button', { name: 'İptal et' }).click()
    await expect(order.getByRole('heading', { name: 'İptal edildi' })).toBeVisible()
    await expect(order).toContainText('Daha uygun fiyat buldum')
    expect(((await (await a.get(`/api/v1/listings/${l.number}`)).json()) as { stock: number }).stock).toBe(1)
  })

  test('başkasının siparişi açılmaz; dar ekranda sayfa yana kaymaz', async ({ page, browser, api, createListing }) => {
    const l = await createListing({ title: `Gizli sipariş ${uniq()}`, price: 90 })
    const number = await buy(await api('other'), l.number)
    // Satıcı bile alıcının ayrıntı sayfasını açamaz
    const ctx = await browser.newContext({ storageState: sessionFile('owner') })
    const seller = await ctx.newPage()
    await seller.goto(`/siparislerim/${number}`)
    await expect(seller.getByRole('heading', { name: 'Sipariş bulunamadı', level: 1 })).toBeVisible()
    await ctx.close()
    // Misafir girişe yönlenir
    const guest = await browser.newContext({ storageState: NO_SESSION })
    const g = await guest.newPage()
    await g.goto('/siparislerim')
    await expect(g).toHaveURL(/\/giris/)
    await guest.close()

    await page.setViewportSize({ width: 360, height: 780 })
    for (const path of ['/siparislerim?donem=tumu', `/siparislerim/${number}`, '/satislarim?sekme=tumu']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectNoHorizontalOverflow(page, path)
    }
  })
})

test.describe('iade ve ulaşmayan paket (karar #124, #125)', () => {
  test.use({ storageState: sessionFile('other') })

  /** Satıcısı "owner" olan kargodaki paket; istenirse teslim alınmış */
  async function shippedOrder(api: (who: 'other' | 'owner') => Promise<APIRequestContext>, listingNos: number[], deliver: boolean) {
    const buyer = await api('other')
    const seller = await api('owner')
    const number = await buy(buyer, ...listingNos)
    const { packages } = (await (await buyer.get(`/api/v1/my/orders/${number}`)).json()) as OrderDetail
    const id = packages[0]!.id
    expect((await seller.post(`/api/v1/my/sales/${id}/ship`, { data: { carrier: 'ARAS', trackingNo: 'AR-1' } })).status()).toBe(204)
    if (deliver) expect((await buyer.post(`/api/v1/my/orders/packages/${id}/deliver`)).status()).toBe(204)
    return number
  }

  test('ürün seçilerek iade: istek → onay → kargo → teslim; öbür ürün alıcıda kalır', async ({ page, browser, api, createListing }) => {
    const keep = await createListing({ title: `Kalan ürün ${uniq()}`, price: 200, stock: 1, condition: 'NEW' })
    const back = await createListing({ title: `İade ürünü ${uniq()}`, price: 130, stock: 1, condition: 'NEW' })
    const number = await shippedOrder(api, [keep.number, back.number], true)

    await page.goto(`/siparislerim?q=${number}`)
    const order = page.getByRole('article').filter({ hasText: number })
    await order.getByRole('button', { name: 'İade iste' }).click()
    const ask = page.getByRole('dialog', { name: 'İade iste' })
    await ask.getByRole('button', { name: 'İade iste' }).click()
    await expect(ask.getByText('İade edeceğiniz ürünü seçin')).toBeVisible()
    await ask.getByRole('checkbox', { name: new RegExp(back.title) }).check()
    await expect(ask.getByText('İade edeceğiniz ürünü seçin')).toHaveCount(0)
    await expect(ask).toContainText(/İade tutarı\s*130 TL/)
    await ask.getByRole('button', { name: 'İade iste' }).click()
    await expect(order.getByRole('heading', { name: 'İade istendi' })).toBeVisible()
    await expect(order.getByRole('heading', { name: 'Teslim edildi' })).toBeVisible()

    // Satıcı onaylar: kayıtlı adresi yoksa pencerede eklenir
    const ctx = await browser.newContext({ storageState: sessionFile('owner') })
    const seller = await ctx.newPage()
    await ensureAddress(await api('owner'))
    await seller.goto(`/satislarim?sekme=tumu&q=${number}`)
    const box = seller.getByRole('article').filter({ hasText: number })
    await box.getByRole('button', { name: 'İadeyi onayla' }).click()
    const approve = seller.getByRole('dialog', { name: 'İadeyi onayla' })
    await expect(approve.getByLabel('İade adresi')).toContainText('Alsancak')
    await approve.getByRole('button', { name: 'Onayla' }).click()
    await expect(box.getByRole('heading', { name: 'İade onaylandı' })).toBeVisible()

    await page.reload()
    await expect(order).toContainText('Kıbrıs Şehitleri Cad. No: 1')
    await order.getByRole('button', { name: 'Kargoya verdim' }).click()
    const ship = page.getByRole('dialog', { name: 'Kargoya verdim' })
    await ship.getByLabel('Takip numarası').fill('IADE-77')
    await ship.getByRole('button', { name: 'Kaydet' }).click()
    await expect(order.getByRole('heading', { name: 'İade kargoda' })).toBeVisible()

    await seller.reload()
    await box.getByRole('button', { name: 'Teslim aldım' }).click()
    const receive = seller.getByRole('dialog', { name: 'İade ürünü teslim aldınız mı?' })
    await expect(receive).toContainText('130 TL')
    await receive.getByRole('button', { name: 'Teslim aldım' }).click()
    await expect(receive).toBeHidden()
    await ctx.close()

    await page.reload()
    await expect(order.getByRole('heading', { name: 'İade edildi' })).toBeVisible()
    await expect(order.getByRole('heading', { name: 'Teslim edildi' })).toBeVisible()
    await page.setViewportSize({ width: 360, height: 780 })
    await expectNoHorizontalOverflow(page, 'iadeli sipariş')
  })

  test('paket ulaşmadı: satıcı yeniden gönderir, alıcı yeni takip numarasını görür', async ({ page, browser, api, createListing }) => {
    const l = await createListing({ title: `Kayıp paket ${uniq()}`, price: 90, stock: 1 })
    const number = await shippedOrder(api, [l.number], false)
    await page.goto(`/siparislerim?q=${number}`)
    const order = page.getByRole('article').filter({ hasText: number })
    await order.getByRole('button', { name: 'Paket ulaşmadı' }).click()
    const missing = page.getByRole('dialog', { name: 'Paket ulaşmadı' })
    await missing.getByRole('radio', { name: 'Teslim edildi görünüyor, almadım' }).check()
    await missing.getByRole('button', { name: 'Bildir' }).click()
    await expect(order.getByRole('heading', { name: 'Paketiniz araştırılıyor' })).toBeVisible()

    const ctx = await browser.newContext({ storageState: sessionFile('owner') })
    const seller = await ctx.newPage()
    await seller.goto(`/satislarim?q=${number}`)
    const box = seller.getByRole('article').filter({ hasText: number })
    await expect(box.getByRole('heading', { name: 'Paket alıcıya ulaşmadı' })).toBeVisible()
    await box.getByRole('button', { name: 'Yeniden gönder' }).click()
    const resend = seller.getByRole('dialog', { name: 'Yeniden gönder' })
    await resend.getByLabel('Yeni takip numarası').fill('YENI-5')
    await resend.getByRole('button', { name: 'Kaydet' }).click()
    await expect(resend).toBeHidden()
    await ctx.close()

    await page.reload()
    await expect(order.getByRole('heading', { name: 'Kargoda' })).toBeVisible()
    await expect(order).toContainText('YENI-5')
  })
})
