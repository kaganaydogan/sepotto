import type { APIRequestContext } from '@playwright/test'
import type { NotificationsPage, StartConversationResult } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { NO_SESSION, sessionFile } from './support/run-data.ts'

/**
 * Karar #90 · Bildirimler, kullanıcının gördüğü hâliyle: zil (rozet, liste, hedefe gitme), Bildirimler sayfası (tek tek ve toplu
 * okundu), kapalı hedefte açıklama, dar ekranda büyük yazı. Sunucu kuralları (kime ne gider, birikme, erişim, temizlik) backend
 * testinde: `apps/backend/test/bildirim.e2e-spec.ts`. Bildirimi alan "owner".
 */

/** Önceki testlerden kalan okunmamışlar okunur: sayılar bu testin bildirimlerinden başlar */
async function readAll(api: APIRequestContext) {
  const page = (await (await api.get('/api/v1/my/notifications')).json()) as NotificationsPage
  expect((await api.post('/api/v1/my/notifications/read-all', { data: { asOf: page.asOf } })).status()).toBe(204)
}

test.describe('üye bildirimleri', () => {
  test.use({ storageState: sessionFile('owner') })

  test('mesaj gelince zilde sayı yanar; bildirime tıklayınca konuşma açılır ve sayı söner', async ({ page, api, createListing }) => {
    const l = await createListing({ title: `Zil mesajı ${uniq()}`, price: 120, stock: 2 })
    // İlanın onayı da bildirimdir: sayım mesajdan başlasın
    await readAll(await api('owner'))
    const started = (await (
      await (
        await api('other')
      ).post('/api/v1/my/conversations', {
        data: { listingNo: l.number, body: 'Merhaba, pazarlık payı var mı?', clientMessageId: crypto.randomUUID() },
      })
    ).json()) as StartConversationResult

    await page.goto('/ilanlar')
    const bell = page.getByRole('banner').getByRole('button', { name: /^Bildirimler/ })
    await expect(bell).toHaveAccessibleName('Bildirimler: 1 okunmamış bildirim')
    await bell.click()
    const item = page.getByRole('menuitem', { name: new RegExp(`Yeni mesajınız var.*${l.title}`) })
    await expect(item).toBeVisible()
    // Mesajın kendisi bildirimde yok
    await expect(page.getByRole('menu')).not.toContainText('pazarlık')
    await item.click()
    await expect(page).toHaveURL(`/mesajlar/${started.conversationId}`)
    await expect(bell).toHaveAccessibleName('Bildirimler')
  })

  test('Bildirimler sayfası: reddedilen ilana gider; tümünü okundu yap; kapalı hedefte açıklama', async ({ page, api, createListing }) => {
    const owner = await api('owner')
    await readAll(owner)
    const rejected = await createListing({ title: `Reddedilen ${uniq()}`, to: 'REJECTED' })
    const approved = await createListing({ title: `Onaylanan ${uniq()}` })

    await page.goto('/bildirimler')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bildirimler')
    await expect(page.getByText('2 okunmamış')).toBeVisible()
    const row = (title: string) => page.getByRole('button', { name: new RegExp(`^(?!Sil: ).*${title}`) })
    await expect(row(rejected.title)).toContainText('İlanınız için düzeltme istendi')
    // Gerekçe bildirimde yok
    await expect(page.locator('main')).not.toContainText('kendisini göstermiyor')
    await row(rejected.title).click()
    await expect(page).toHaveURL('/ilanlarim?durum=reddedilen')

    await page.goBack()
    await expect(page.getByText('1 okunmamış')).toBeVisible()
    await page.getByRole('button', { name: 'Tümünü okundu yap' }).click()
    await expect(page.getByRole('button', { name: 'Tümünü okundu yap' })).toHaveCount(0)
    await expect(row(approved.title)).not.toContainText('Okunmadı')

    // İlan silindi: bildirim açıklama verir, sayfa yerinde kalır
    expect((await owner.delete(`/api/v1/my/listings/${approved.id}`)).status()).toBe(204)
    await row(approved.title).click()
    await expect(page.getByText('Bu ilan artık yok.')).toBeVisible()
    await expect(page).toHaveURL('/bildirimler')
  })

  test('bildirim tek tek silinir; okunmuşlar onayla silinir, okunmamış kalır; hepsi gidince boş ekran', async ({
    page,
    api,
    createListing,
  }) => {
    const owner = await api('owner')
    await readAll(owner)
    // Önceki testlerin bildirimleri temizlensin
    const before = (await (await owner.get('/api/v1/my/notifications')).json()) as NotificationsPage
    expect((await owner.post('/api/v1/my/notifications/delete-read', { data: { asOf: before.asOf } })).status()).toBe(204)
    const a = await createListing({ title: `Silinecek ${uniq()}`, to: 'REJECTED' })
    const b = await createListing({ title: `Okunacak ${uniq()}`, to: 'REJECTED' })
    const c = await createListing({ title: `Kalacak ${uniq()}`, to: 'REJECTED' })

    await page.goto('/bildirimler')
    await page.getByRole('button', { name: new RegExp(`^Sil: .*${a.title}`) }).click()
    await expect(page.getByText(a.title)).toHaveCount(0)

    // b okunur (tıklanır, geri dönülür); "Okunmuşları sil" yalnız onu siler
    await page.getByRole('button', { name: new RegExp(`İlanınız için düzeltme istendi ${b.title}`) }).click()
    await expect(page).toHaveURL('/ilanlarim?durum=reddedilen')
    await page.goBack()
    await page.getByRole('button', { name: 'Okunmuşları sil' }).click()
    const dialog = page.getByRole('dialog', { name: 'Okunmuş bildirimler silinsin mi?' })
    await dialog.getByRole('button', { name: 'Sil' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText(b.title)).toHaveCount(0)
    await expect(page.getByText(c.title)).toBeVisible()

    await page.getByRole('button', { name: new RegExp(`^Sil: .*${c.title}`) }).click()
    await expect(page.getByRole('heading', { name: 'Henüz bildiriminiz yok' })).toBeVisible()
  })

  test('sekmeler listeyi süzer ve adreste kalır; toplu silme yalnız Tümü’nde; güne göre başlık; telefonda taşmaz (karar #100)', async ({
    page,
    api,
    createListing,
  }) => {
    const owner = await api('owner')
    await readAll(owner)
    const before = (await (await owner.get('/api/v1/my/notifications')).json()) as NotificationsPage
    expect((await owner.post('/api/v1/my/notifications/delete-read', { data: { asOf: before.asOf } })).status()).toBe(204)
    const l = await createListing({ title: `Sekmeli ${uniq()}`, price: 90, stock: 2 })
    const other = await api('other')
    const sent = await other.post('/api/v1/my/conversations', {
      data: { listingNo: l.number, body: 'Merhaba', clientMessageId: crypto.randomUUID() },
    })
    expect(sent.ok()).toBe(true)

    await page.goto('/bildirimler')
    const list = page.getByRole('region', { name: 'Bildirimler', exact: true })
    const tabs = page.getByRole('group', { name: 'Göster' })
    await expect(tabs.getByRole('button', { name: /^Tümü/ })).toContainText('2')
    await expect(list.getByRole('heading', { level: 2 })).toHaveText(['Bugün'])
    await expect(list.getByRole('listitem')).toHaveCount(2)

    await tabs.getByRole('button', { name: /^İlanlar/ }).click()
    await expect(page).toHaveURL('/bildirimler?sekme=ilan')
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await expect(list).toContainText('İlanınız yayında')
    await expect(page.getByRole('button', { name: 'Tümünü okundu yap' })).toHaveCount(0)

    await tabs.getByRole('button', { name: /^Siparişlerim/ }).click()
    await expect(page.getByText('Siparişlerinizle ilgili bildirim yok.')).toBeVisible()

    // Yenilemede sekme korunur; hepsi okununca Okunmamış boşalır, bildirimler Tümü'nde durur
    await tabs.getByRole('button', { name: /^Okunmamış/ }).click()
    await expect(page).toHaveURL('/bildirimler?sekme=okunmamis')
    await page.reload()
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await page.getByRole('button', { name: 'Tümünü okundu yap' }).click()
    await expect(page.getByText('Okunmamış bildirim yok.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Okunmuşları sil' })).toHaveCount(0)
    await tabs.getByRole('button', { name: /^Tümü/ }).click()
    await expect(page).toHaveURL('/bildirimler')
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Okunmuşları sil' })).toBeVisible()

    for (const width of [360, 820]) {
      await page.setViewportSize({ width, height: 740 })
      await expectNoHorizontalOverflow(page, `Bildirimler @ ${width} px`)
    }
    await page.getByRole('link', { name: 'Bildirim ayarları' }).click()
    await expect(page).toHaveURL('/hesabim/bildirimler')
  })

  test('320 px ve %200 yazıda zil ve listesi ekrana sığar; Bildirimler sayfası yana taşmaz', async ({ page, api, createListing }) => {
    await readAll(await api('owner'))
    const long = await createListing({ title: `Uzun başlıklı bir ilan ki dar ekranda satırı zorlasın ${uniq()}`, to: 'REJECTED' })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto('/bildirimler')
    await expect(page.locator('html')).toHaveCSS('font-size', '32px')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bildirimler')
    await expectNoHorizontalOverflow(page, 'Bildirimler @ 320 px, yazı %200')

    const bell = page.getByRole('banner').getByRole('button', { name: /^Bildirimler/ })
    await expect(bell).toBeInViewport({ ratio: 1 })
    await bell.click()
    const menu = page.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: new RegExp(`İlanınız için düzeltme istendi.*${long.title}`) })).toBeVisible()
    const box = (await menu.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
    await expectNoHorizontalOverflow(page, 'zil listesi @ 320 px, yazı %200')
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } })
  })
})

test.describe('misafir', () => {
  test.use({ storageState: NO_SESSION })

  test('Bildirimler sayfası girişe götürür', async ({ page }) => {
    await page.goto('/bildirimler')
    await expect(page).toHaveURL(/\/giris/)
  })
})
