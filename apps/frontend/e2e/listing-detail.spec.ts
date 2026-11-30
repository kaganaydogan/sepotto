import type { Page } from '@playwright/test'
import type { ListingDetail } from '@sepotto/shared'
import { expect, REMOVE_REASON, test, uniq } from './support/fixtures.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * İlan Detay — temel akış kullanıcının gördüğü hâliyle (karar #53); ürün
 * bilgisi, stok ve "Tükendi" (karar #69, #74).
 * İlanı "owner" (Ayla Sınar) verir, "other" (Kerem Öztürk) bakar. Görünürlük kurallarının bütün durumları
 * (taslak, bekleyen, pasif, askıdaki sahip...) backend testinde: `apps/backend/test/listing-detail.e2e-spec.ts`.
 */

test.use({ storageState: sessionFile('other') })

const summary = (page: Page) => page.getByRole('complementary', { name: 'İlan özeti' })
const facts = (page: Page) => page.getByRole('region', { name: 'Ürün bilgileri' })
/** Bilgi tablosundaki bir satırın değeri ("Hafıza" → "128 GB") */
const fact = (page: Page, label: string) =>
  facts(page).locator('div').filter({ has: page.getByRole('term').getByText(label, { exact: true }) }).getByRole('definition')
/** Kapak (geniş ekranda alt alta fotoğrafların ilki, telefonda şeridin ilki: hangisi görünüyorsa) */
const mainPhoto = (page: Page) => page.getByRole('button', { name: '1. fotoğrafı tam ekran aç' }).getByRole('img')
const addToCart = (page: Page) => summary(page).getByRole('button', { name: /^Sepete ekle/ })

/** Görselin tarayıcıda gerçekten çizildiği (kırık resim değil) */
async function expectLoaded(img: ReturnType<Page['locator']>) {
  await expect(img).toBeVisible()
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true)
}

const phone = { category: 'telefon' as const, attributes: { hafiza: '128 GB', garanti: true } }

test('1. aramadan kart açılır: başlık, fiyat ve özellikler aynı ilana ait', async ({ page, createListing }) => {
  const tag = `detay${uniq()}${uniq()}`
  const listing = await createListing({ title: `${tag} iPhone 13 kılıflı`, price: 4500, photos: 2, ...phone })
  await createListing({ title: `${tag} başka telefon`, price: 9000, ...phone })
  const { children } = runData().category

  await page.goto(`/ilanlar?q=${tag} iphone`)
  const results = page.getByRole('region', { name: 'Arama sonuçları' })
  await expect(results.getByRole('article').getByRole('heading')).toHaveText([listing.title])
  await results.getByRole('link', { name: listing.title }).click()

  await expect(page).toHaveURL(`/ilan/${listing.number}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(listing.title)
  await expect(summary(page)).toContainText('4.500 TL')
  await expect(summary(page)).toContainText('Moderatör onaylı')
  // Sekme başlığı ilanın adı; konum çubuğundaki kategoriler aramaya bağlanır
  await expect(page).toHaveTitle(new RegExp(`^${listing.title} · `))
  const crumbs = page.getByRole('navigation', { name: 'Sayfa konumu' })
  await expect(crumbs.getByRole('listitem').filter({ hasText: /\S/ })).toHaveText([
    'Ana sayfa',
    'İlanlar',
    runData().category.parentName,
    children.telefon.name,
  ])
  await expect(crumbs.getByRole('link', { name: children.telefon.name })).toHaveAttribute(
    'href',
    `/ilanlar?kategori=${children.telefon.id}`,
  )
  await expect(fact(page, 'İlan no')).toHaveText(String(listing.number))
  await expect(fact(page, 'Kategori')).toHaveText(children.telefon.name)
  await expect(fact(page, 'Hafıza')).toHaveText('128 GB')
  await expect(fact(page, 'Garantisi var')).toHaveText('Evet')
  await expect(page.getByRole('region', { name: 'Açıklama' })).toContainText('Az kullanıldı, temiz durumda.')

  // Satıcı özeti: ad + soyadın baş harfi (karar #12); e-posta görünmez
  const seller = page.getByRole('region', { name: 'Satıcı' })
  await expect(seller).toContainText('Ayla S.')
  await expect(seller).toContainText('Üyelik tarihi:')
  await expect(page.getByText(runData().accounts.owner.email)).toHaveCount(0)

  // Başkasının ilanı: sepet ve şikâyet düğmeleri var (o görevlere kadar pasif, nedeni yazılı), "sizin ilanınız" yok
  await expect(addToCart(page)).toBeDisabled()
  await expect(addToCart(page)).toHaveAccessibleDescription(/çok yakında/)
  await expect(summary(page).getByRole('button', { name: 'Şikâyet et' })).toBeDisabled()
  await expect(summary(page).getByText('Bu sizin ilanınız')).toHaveCount(0)

  // Benzer ilanlar: aynı alt kategoriden diğer ilan, bu ilan değil
  const similar = page.getByRole('region', { name: 'Benzer ilanlar' })
  await expect(similar.getByRole('link', { name: `${tag} başka telefon` })).toBeVisible()
  await expect(similar.getByRole('link', { name: listing.title })).toHaveCount(0)
})

test('2. fotoğraflar alt alta açılır; büyüteç çalışır; büyütme penceresi açılıp kapanır', async ({ page, createListing }) => {
  const listing = await createListing({ title: `Galerili ilan ${uniq()}`, photos: 2 })
  await page.goto(`/ilan/${listing.number}`)

  // İki fotoğraf da sayfada, kendi oranında; altyazıda sıra ve kapak
  const photos = page.getByRole('list', { name: 'Fotoğraflar' })
  await expect(photos.getByRole('img')).toHaveCount(2)
  for (const img of await photos.getByRole('img').all()) await expectLoaded(img)
  await expect(mainPhoto(page)).toHaveAccessibleName(`${listing.title} — 1. fotoğraf`)
  await expect(photos.getByRole('listitem').first()).toContainText('01 / 02 · Kapak')
  await expect(photos.getByRole('listitem').nth(1)).toContainText('02 / 02')

  // Büyüteç: fare fotoğrafın üstündeyken resim büyür, çıkınca eski boyuna döner
  const first = page.getByRole('button', { name: '1. fotoğrafı tam ekran aç' })
  const lens = first.locator('span').first()
  await first.hover()
  await expect(lens).toHaveAttribute('style', /scale\(2\.1\)/)
  await page.mouse.move(0, 0)
  await expect(lens).not.toHaveAttribute('style', /scale/)

  // Büyütme penceresi: tıklayınca açılır, ok tuşuyla geçilir, Kapat ve Esc ile kapanır
  await page.getByRole('button', { name: '2. fotoğrafı tam ekran aç' }).click()
  const viewer = page.getByRole('dialog', { name: `${listing.title} — fotoğraflar` })
  await expect(viewer).toBeVisible()
  await expectLoaded(viewer.getByRole('img', { name: `${listing.title} — 2. fotoğraf` }))
  await page.keyboard.press('ArrowRight')
  await expect(viewer.getByText('1 / 2')).toBeVisible()
  await viewer.getByRole('button', { name: 'Kapat' }).click()
  await expect(viewer).toBeHidden()

  await first.click()
  await expect(viewer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
})

test.describe('3. bağlantı paylaşılır', () => {
  test.use({ storageState: sessionFile('owner') })

  test('sahibi bağlantıyı kopyalar, ikinci aktif hesap aynı ilanı açar', async ({ page, context, browser, createListing }) => {
    const listing = await createListing({ title: `Paylaşılan ilan ${uniq()}`, price: 750 })
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])

    // Sahibi kendi ilanında: düğmeler yerine "Bu sizin ilanınız" ve Düzenle
    await page.goto(`/ilan/${listing.number}?kaynak=arama`)
    await expect(summary(page).getByText('Bu sizin ilanınız')).toBeVisible()
    await expect(addToCart(page)).toHaveCount(0)
    await expect(summary(page).getByRole('button', { name: 'Şikâyet et' })).toHaveCount(0)
    await expect(summary(page).getByRole('link', { name: 'Düzenle' })).toHaveAttribute('href', `/ilanlarim/${listing.id}/duzenle`)
    await expect(page.getByRole('region', { name: 'Satıcı özetiniz' })).toContainText('Ayla S.')

    await summary(page).getByRole('button', { name: 'Bağlantıyı kopyala' }).click()
    await expect(summary(page).getByRole('button', { name: 'Bağlantı kopyalandı' })).toBeVisible()
    // Kopyalanan: ilanın kısa adresi (adresteki ek parametre atılır)
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toBe(new URL(`/ilan/${listing.number}`, page.url()).href)

    // İkinci hesap (ayrı tarayıcı oturumu) aynı bağlantıyı açar
    const otherContext = await browser.newContext({ storageState: sessionFile('other') })
    const other = await otherContext.newPage()
    await other.goto(copied)
    await expect(other.getByRole('heading', { level: 1 })).toHaveText(listing.title)
    await expect(summary(other)).toContainText('750 TL')
    await expect(summary(other).getByText('Bu sizin ilanınız')).toHaveCount(0)
    await expect(addToCart(other)).toBeVisible()
    await expectLoaded(mainPhoto(other))
    await otherContext.close()
  })

  test('İlanlarım kartından yayındaki ilanın sayfası açılır', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Kartten açılan ilan ${uniq()}` })
    await page.goto(`/ilanlarim?ara=${encodeURIComponent(listing.title)}`)
    const card = page.getByRole('article').filter({ hasText: listing.title })
    await card.getByRole('link', { name: listing.title }).click()
    await expect(page).toHaveURL(`/ilan/${listing.number}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(listing.title)

    // "⋯" menüsünde de "İlanı gör"
    await page.goBack()
    await card.getByRole('button', { name: /Diğer işlemler/ }).click()
    await page.getByRole('menuitem', { name: 'İlanı gör' }).click()
    await expect(page).toHaveURL(`/ilan/${listing.number}`)
  })
})

test('4. ilan kaldırılınca eski ilan ve fotoğraf bağlantıları ikinci hesaba kapanır', async ({ page, api, createListing }) => {
  const listing = await createListing({ title: `Kaldırılacak ilan ${uniq()}`, photos: 2 })
  const detail = (await (await (await api('other')).get(`/api/v1/listings/${listing.number}`)).json()) as ListingDetail
  const photoUrls = detail.photos.flatMap((p) => [p.url, p.thumbUrl])

  // İkinci hesap ilanı açar: fotoğraflar tarayıcının önbelleğine girer
  await page.goto(`/ilan/${listing.number}`)
  await expectLoaded(mainPhoto(page))
  for (const url of photoUrls) expect((await page.request.get(url)).status()).toBe(200)

  // Moderatör ilanı yayından kaldırır
  const mod = await api('moderator')
  const { updatedAt: version } = await (await mod.get(`/api/v1/admin/listings/${listing.id}`)).json()
  expect((await mod.post(`/api/v1/admin/listings/${listing.id}/remove`, { data: { version, reason: REMOVE_REASON } })).ok()).toBe(true)

  // Sayfa yenilenince "İlan bulunamadı"
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('İlan bulunamadı')
  await expect(page.getByText(listing.title)).toHaveCount(0)

  // Fotoğraf bağlantıları tarayıcıda doğrudan açılınca da kapalı (önbellekteki kopya gösterilmez)
  for (const url of photoUrls) {
    const res = await page.goto(url)
    expect(res?.status(), url).toBe(404)
  }
})

test('5. ürün bilgisi: durum, marka, şehir ve stok görünür, aramaya bağlanır; stok bitince "Tükendi"', async ({
  page,
  api,
  browser,
  createListing,
}) => {
  const listing = await createListing({ title: `Ürün bilgili ilan ${uniq()}`, condition: 'NEW', brand: 'Bianchi', city: 'İzmir', stock: 3 })
  await page.goto(`/ilan/${listing.number}`)

  // Satın alma alanı: "● Sıfır · Bianchi", az kalan stok, şehir; marka ve şehir o süzgeçle aramayı açar
  await expect(summary(page).getByRole('link', { name: 'Sıfır' })).toHaveAttribute('href', '/ilanlar?durum=sifir')
  await expect(summary(page).getByRole('link', { name: 'Bianchi' })).toHaveAttribute('href', '/ilanlar?marka=bianchi')
  await expect(summary(page).getByRole('link', { name: 'İzmir' })).toHaveAttribute('href', '/ilanlar?sehir=35')
  await expect(summary(page)).toContainText('Son 3 adet')
  await expect(fact(page, 'Durum')).toHaveText('Sıfır')
  await expect(fact(page, 'Marka')).toHaveText('Bianchi')
  await expect(fact(page, 'Şehir')).toHaveText('İzmir')
  await expect(fact(page, 'Stok')).toHaveText('3 adet')
  await expect(addToCart(page)).toBeDisabled()

  // Satıcı stoğu 0'a indirir: sayfa açık kalır (paylaşılmış bağlantı ölmez), "Tükendi" yazar, ana eylem benzer ilanlar
  const owner = await api('owner')
  expect((await owner.patch(`/api/v1/my/listings/${listing.id}/stock`, { data: { stock: 0 } })).ok()).toBe(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(listing.title)
  await expect(summary(page)).toContainText('Tükendi')
  await expect(summary(page)).toContainText('Satıcı stok eklerse yeniden satışa çıkar')
  await expect(summary(page).getByRole('link', { name: 'Benzer ilanları gör' })).toBeVisible()
  await expect(addToCart(page)).toHaveCount(0)
  await expect(fact(page, 'Stok')).toHaveText('Tükendi')
  await expect(page.getByText('Tükendi', { exact: true }).first()).toBeVisible()

  // Sahibi kendi ilanında: stok bitti notu ve stok ekleme yolu (yeniden onay gerekmez)
  const ownerContext = await browser.newContext({ storageState: sessionFile('owner') })
  const mine = await ownerContext.newPage()
  await mine.goto(`/ilan/${listing.number}`)
  await expect(summary(mine)).toContainText('Stoğunuz bitti')
  await expect(summary(mine)).toContainText('yeniden onay gerekmez')
  await expect(summary(mine).getByRole('link', { name: 'Stok ekle' })).toHaveAttribute('href', '/ilanlarim?durum=yayinda')
  await ownerContext.close()
})

test('bozuk veya olmayan ilan adresi "İlan bulunamadı" der', async ({ page }) => {
  for (const path of ['/ilan/abc', '/ilan/012', '/ilan/2147483647']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('İlan bulunamadı')
    await expect(page.getByRole('link', { name: 'İlan Ara' }).last()).toBeVisible()
  }
})

test('beklenmeyen yanıt biçimi sayfayı çökertmez: kontrollü hata ekranı çıkar, yenileyince düzelir', async ({ page, createListing }) => {
  // Gerileme testi: 200 ile gelen ama beklenen biçimde olmayan gövde ({}), sayfa çizilirken hata atıp uygulamayı boş ekrana
  // (React Router'ın geliştirici sayfasına) düşürüyordu
  const listing = await createListing({ title: `Bozuk yanıt ${uniq()}` })
  const detail = `**/api/v1/listings/${listing.number}`
  await page.route(detail, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))
  await page.goto(`/ilan/${listing.number}`)
  const alert = page.getByRole('alert')
  await expect(alert.getByRole('heading', { level: 1 })).toHaveText('Bu sayfa şu an açılamadı')
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0)

  await page.unroute(detail)
  await page.getByRole('button', { name: 'Sayfayı yenile' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(listing.title)
})
