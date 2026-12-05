import type { Page } from '@playwright/test'
import type { ListingDetail } from '@sepotto/shared'
import { expect, REMOVE_REASON, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * İlan Detay — temel akış kullanıcının gördüğü hâliyle (karar #53); ürün
 * bilgisi, stok ve "Tükendi" (karar #69, #74); galeri (sahne, küçük resimler, klavye, yakınlaştırma) karar #79.
 * İlanı "owner" (Ayla Sınar) verir, "other" (Kerem Öztürk) bakar. Görünürlük kurallarının bütün durumları
 * (taslak, bekleyen, pasif, askıdaki sahip...) backend testinde: `apps/backend/test/listing-detail.e2e-spec.ts`.
 */

test.use({ storageState: sessionFile('other') })

const summary = (page: Page) => page.getByRole('complementary', { name: 'İlan özeti' })
const facts = (page: Page) => page.getByRole('region', { name: 'Ürün özellikleri' })
/** Bilgi tablosundaki bir satırın değeri ("Hafıza" → "128 GB") */
const fact = (page: Page, label: string) =>
  facts(page)
    .locator('div')
    .filter({ has: page.getByRole('term').getByText(label, { exact: true }) })
    .getByRole('definition')
/** Kapak (geniş ekranda sahnedeki, telefonda şeridin ilki: hangisi görünüyorsa) */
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
  const seller = page.getByRole('region', { name: 'Satıcı özeti' })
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

test('2. galeri: sahne ilk ekrana sığar; küçük resim ve ok tuşuyla geçilir; tam ekran açılır, yakınlaşır, kapanır', async ({
  page,
  createListing,
}) => {
  const listing = await createListing({ title: `Galerili ilan ${uniq()}`, photos: 2 })
  // Tarayıcı çubukları düşülünce dizüstünün görünen alanı: sahne kısalır, küçük resimler yine ilk ekranda
  await page.setViewportSize({ width: 1366, height: 657 })
  await page.goto(`/ilan/${listing.number}`)

  const gallery = page.getByRole('region', { name: 'Fotoğraflar' })
  const stage = (n: number) => gallery.getByRole('button', { name: `${n}. fotoğrafı tam ekran aç` })
  const thumbs = gallery.getByRole('list', { name: 'Fotoğraf seçimi' })
  await expectLoaded(stage(1).getByRole('img', { name: `${listing.title} — 1. fotoğraf` }))
  await expect(gallery).toHaveAccessibleDescription(/ok tuşlarıyla/)
  // Fotoğrafın altında konum/tarih yazısı yok; sayaç ve küçük resimler var, küçük resim şeridi ilk ekranda
  await expect(gallery).not.toContainText('Kapak')
  await expect(gallery.getByText('1 / 2')).toBeVisible()
  await expect(thumbs.getByRole('button')).toHaveCount(2)
  await expect(thumbs.getByRole('button', { name: '1. fotoğrafı göster' })).toHaveAttribute('aria-current', 'true')
  const box = (await thumbs.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)

  // Küçük resim sahneyi değiştirir; ok tuşu başa sarar
  await thumbs.getByRole('button', { name: '2. fotoğrafı göster' }).click()
  await expectLoaded(stage(2).getByRole('img', { name: `${listing.title} — 2. fotoğraf` }))
  await expect(gallery.getByText('2 / 2')).toBeVisible()
  await stage(2).focus()
  await page.keyboard.press('ArrowRight')
  await expectLoaded(stage(1).getByRole('img', { name: `${listing.title} — 1. fotoğraf` }))
  await expect(thumbs.getByRole('button', { name: '1. fotoğrafı göster' })).toHaveAttribute('aria-current', 'true')

  // Enter tam ekranı açar; ok tuşuyla geçilir, tıklayınca yakınlaşır, fotoğraf değişince normal boya döner
  await page.keyboard.press('Enter')
  const viewer = page.getByRole('dialog', { name: `${listing.title} — fotoğraflar` })
  await expect(viewer).toBeVisible()
  await page.keyboard.press('ArrowRight')
  const big = viewer.getByRole('img', { name: `${listing.title} — 2. fotoğraf` })
  await expectLoaded(big)
  await big.click()
  await expect(big).toHaveAttribute('style', /scale\(2\)/)
  await big.click()
  await expect(big).not.toHaveAttribute('style', /scale/)
  await big.click()
  await page.keyboard.press('ArrowLeft')
  await expect(viewer.getByRole('img', { name: `${listing.title} — 1. fotoğraf` })).not.toHaveAttribute('style', /scale/)
  await page.keyboard.press('ArrowRight')
  await expect(big).not.toHaveAttribute('style', /scale/)

  // Yakınlaştırma klavyeyle de yapılır (WCAG 2.1.1): adlandırılmış düğme, Enter ortadan yakınlaştırır, durum okunur
  await viewer.getByRole('button', { name: `${listing.title}, 2. fotoğraf: yakınlaştır` }).focus()
  await page.keyboard.press('Enter')
  await expect(big).toHaveAttribute('style', /scale\(2\)/)
  await expect(viewer.getByRole('button', { name: `${listing.title}, 2. fotoğraf: uzaklaştır` })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Enter')
  await expect(big).not.toHaveAttribute('style', /scale/)

  // Esc kapatır (yakınken kapatılan pencere normal boyda açılır); tam ekranda gelinen fotoğraf sahnede kalır, odak sahneye döner
  await big.click()
  await expect(big).toHaveAttribute('style', /scale\(2\)/)
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
  await expect(stage(2)).toBeFocused()
  await stage(2).click()
  await expect(viewer.getByRole('img', { name: `${listing.title} — 2. fotoğraf` })).not.toHaveAttribute('style', /scale/)
  await viewer.getByRole('button', { name: 'Kapat' }).click()
  await expect(viewer).toBeHidden()
})

test('açık ilan daha az fotoğrafla yenilenirse galeri bozulmaz; seçim kalan fotoğrafa iner', async ({ page, createListing }) => {
  const listing = await createListing({ title: `Fotoğrafı azalan ilan ${uniq()}`, photos: 2 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  // İlk okuma gerçek (2 fotoğraf); sonraki okumada satıcı bir fotoğrafı çıkarmış gibi tek fotoğraf
  let reads = 0
  await page.route(`**/api/v1/listings/${listing.number}`, async (route) => {
    if (++reads === 1) return route.continue()
    const response = await route.fetch()
    const body = (await response.json()) as { photos: unknown[] }
    await route.fulfill({ response, json: { ...body, photos: body.photos.slice(0, 1) } })
  })
  await page.clock.install()
  await page.goto(`/ilan/${listing.number}`)
  const gallery = page.getByRole('region', { name: 'Fotoğraflar' })
  await gallery.getByRole('button', { name: '2. fotoğrafı göster' }).click()
  await expect(gallery.getByRole('button', { name: '2. fotoğrafı tam ekran aç' })).toBeVisible()

  // Önbellek bayatlar (30 sn), sekmeye dönülünce ilan yeniden okunur
  await page.clock.fastForward('00:31')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })))
  await expect(gallery.getByRole('button', { name: '1. fotoğrafı tam ekran aç' })).toBeVisible()
  await expect(gallery.getByRole('list', { name: 'Fotoğraf seçimi' })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('tek fotoğraflı ilanda küçük resim, sayaç ve ok yok', async ({ page, createListing }) => {
  const listing = await createListing({ title: `Tek fotoğraflı ilan ${uniq()}`, photos: 1 })
  await page.goto(`/ilan/${listing.number}`)
  const gallery = page.getByRole('region', { name: 'Fotoğraflar' })
  await expectLoaded(mainPhoto(page))
  await expect(gallery.getByRole('list', { name: 'Fotoğraf seçimi' })).toHaveCount(0)
  await expect(gallery.getByRole('button', { name: 'Sonraki fotoğraf' })).toHaveCount(0)
  await expect(gallery).not.toHaveAccessibleDescription(/ok tuşlarıyla/)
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

test('taksit ve kargo (karar #81): ikinci elde kampanya, sıfırda tablo, telefonda taksit yok; kargo, fatura, garanti; tükenende kargo günü yok', async ({
  page,
  api,
  createListing,
}) => {
  const tag = `taksit${uniq()}`
  const payment = () => page.getByRole('region', { name: 'Taksit ve kargo' })

  // İkinci el, alıcı öder: fiyatın altında kargo ücreti ve en geç kargo günü; yalnız peşin fiyatına 3 taksit
  const used = await createListing({ title: `${tag} ikinci el`, price: 1000, shippingFee: 120, hasInvoice: true, warranty: 'ACTIVE' })
  await page.goto(`/ilan/${used.number}`)
  await expect(summary(page)).toContainText('Kargo 120 TL')
  await expect(summary(page)).toContainText(/En geç \d{1,2} \S+ \S+ kargoda/)
  await expect(summary(page)).toContainText('Peşin fiyatına 3 taksit · Sepotto kampanyası')
  // 1.000 / 3: aylık kuruşa aşağı yuvarlı, artan kuruş son taksitte yazılı (taksitlerin toplamı fiyata eşit)
  await expect(payment()).toContainText('Aylık 333,33 TL (son taksit 333,34 TL), vade farkı yok.')
  await expect(payment()).toContainText('Kargo ücreti 120 TL')
  // Satıcının ticari mi bireysel mi olduğu veride yok: ikinci elde iki hak birlikte yazılır (Satış ve İade Koşulları)
  await expect(payment()).toContainText('İade ve cayma hakkı')
  await expect(payment()).toContainText('Bireysel satıcıdan: ürün ilandaki tanıma uymazsa teslimden itibaren 3 gün içinde iade talebi.')
  await expect(payment()).toContainText('Ticari satıcıdan: 14 gün içinde gerekçe göstermeden cayma hakkı.')
  await expect(payment().getByRole('link', { name: 'Satış ve İade Koşulları' })).toHaveAttribute('href', '/satis-ve-iade')
  // Fiyatın altındaki "Ayrıntı" bölüm çubuğuyla aynı davranır: bölüme kayar, odak başlıkta, geçmişe yeni kayıt eklemez
  const historyLength = await page.evaluate(() => history.length)
  await summary(page).getByRole('link', { name: 'Ayrıntı' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Taksit ve kargo' })).toBeFocused()
  expect(await page.evaluate(() => history.length)).toBe(historyLength)
  await expect(fact(page, 'Fatura')).toHaveText('Var')
  await expect(fact(page, 'Garanti')).toHaveText('Devam ediyor')

  // Sıfır, ücretsiz kargo: taksit tablosu (önce 4 satır, "Tüm taksitleri göster" ile 12'ye kadar); 14 gün cayma; fatura/garanti boş → yok
  const fresh = await createListing({ title: `${tag} sıfır`, price: 1200, condition: 'NEW' })
  await page.goto(`/ilan/${fresh.number}`)
  await expect(summary(page)).toContainText('Ücretsiz kargo')
  await expect(summary(page)).toContainText('Peşin fiyatına 3 taksit, 12 taksite varan seçenek')
  const table = payment().getByRole('table')
  await expect(table.getByRole('row')).toHaveCount(5) // başlık + 4
  await payment().getByRole('button', { name: 'Tüm taksitleri göster' }).click()
  await expect(table.getByRole('row', { name: /^12 taksit/ })).toContainText('112,50 TL')
  await expect(table.getByRole('row', { name: /^12 taksit/ })).toContainText('1.350,00 TL')
  await expect(payment().getByRole('button', { name: 'Daha az göster' })).toHaveAttribute('aria-expanded', 'true')
  await expect(payment()).toContainText('14 gün içinde cayma hakkı')
  await expect(facts(page).getByRole('term').getByText('Fatura', { exact: true })).toHaveCount(0)
  await expect(facts(page).getByRole('term').getByText('Garanti', { exact: true })).toHaveCount(0)

  // Kategori sınırı (BDDK: mobilya 9, elektronik eşya 4): özet ve tablo sınırı aşan seçeneği göstermez. Sınır sunucudan gelir
  // (kategori ayarı); burada yanıtta değiştirilir, kuralın kendisi birim ve sunucu testlerinde.
  const detailApi = `**/api/v1/listings/${fresh.number}`
  for (const [max, summaryText, counts] of [
    [
      9,
      'Peşin fiyatına 3 taksit, 9 taksite varan seçenek Taksit seçenekleri',
      ['Tek çekim', '2 taksit', '3 taksit', '6 taksit', '9 taksit'],
    ],
    [4, 'Peşin fiyatına 3 taksit Taksit seçenekleri', ['Tek çekim', '2 taksit', '3 taksit']],
  ] as const) {
    await page.route(detailApi, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), maxInstallments: max } })
    })
    await page.goto(`/ilan/${fresh.number}`)
    await expect(summary(page).getByRole('listitem').filter({ hasText: 'taksit' })).toHaveText(summaryText)
    const button = payment().getByRole('button', { name: 'Tüm taksitleri göster' })
    if (await button.isVisible()) await button.click()
    await expect(table.getByRole('rowheader')).toHaveText([...counts])
    await expect(payment()).toContainText(`Yasal sınır (BDDK) nedeniyle bu kategoride en çok ${counts.length === 3 ? 3 : max} taksit.`)
    await page.unroute(detailApi)
  }

  // Telefon (kategoride taksit yasak, BDDK): sıfırda da taksit yok, nedeni yazılı
  const mobile = await createListing({ title: `${tag} telefon`, price: 20_000, condition: 'NEW', ...phone })
  await page.goto(`/ilan/${mobile.number}`)
  await expect(summary(page)).toContainText('Bu üründe taksit yapılamaz')
  await expect(payment()).toContainText('yasal düzenleme (BDDK) gereği')
  await expect(payment().getByRole('table')).toHaveCount(0)

  // Tükenen ilan: sipariş verilemez, kargo günü yazılmaz (kargo ücreti ve iade bilgisi kalır)
  await (await api('owner')).patch(`/api/v1/my/listings/${used.id}/stock`, { data: { stock: 0 } })
  await page.goto(`/ilan/${used.number}`)
  await expect(summary(page)).toContainText('Tükendi')
  await expect(page.getByText(/kargoda/)).toHaveCount(0)
  await expect(page.getByText(/Tahmini teslim/)).toHaveCount(0)
  await expect(payment()).toContainText('Kargo ücreti 120 TL')
})

test('bölüm çubuğu (karar #81): açılışta sayfa kaymaz; üst menünün altına yapışır, bulunulan bölüm vurgulanır; basınca bölüme kayar, odak başlıkta', async ({
  page,
  createListing,
}) => {
  const listing = await createListing({ title: `Bölüm çubuğu ${uniq()}`, price: 800 })
  const bar = page.getByRole('navigation', { name: 'Bu sayfada' })
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`/ilan/${listing.number}`)
    await expect(bar.getByRole('link')).toHaveText(['Açıklama', 'Özellikler', 'Taksit ve kargo', 'Satıcı'])
    // Gerileme: etkin kutuyu görünür tutmak sayfayı dikeyde çubuğa kaydırıyordu
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await expect(bar.getByRole('link', { name: 'Açıklama' })).toHaveAttribute('aria-current', 'true')

    await bar.getByRole('link', { name: 'Taksit ve kargo' }).click()
    const heading = page.getByRole('heading', { level: 2, name: 'Taksit ve kargo' })
    await expect(heading).toBeFocused()
    await expect(page).toHaveURL(/#taksit-ve-kargo$/)
    await expect(bar.getByRole('link', { name: 'Taksit ve kargo' })).toHaveAttribute('aria-current', 'true')
    await expect(bar.getByRole('link', { name: 'Açıklama' })).not.toHaveAttribute('aria-current', 'true')
    // Kaydırma bitince: çubuk görünür ve üst menünün altında, başlık çubuğun altında (üstüne binmez)
    await expect
      .poll(async () => {
        const b = (await bar.boundingBox())!
        const h = (await heading.boundingBox())!
        const menu = await page.locator('.site-header').evaluate((e) => e.getBoundingClientRect().bottom)
        return b.y >= Math.max(0, menu) - 1 && h.y >= b.y + b.height && h.y < 400
      })
      .toBe(true)
    // Daha da aşağı kayınca çubuk ekranın üstünde kalır (yapışkan)
    await page.mouse.wheel(0, 700)
    await expect.poll(async () => (await bar.boundingBox())!.y).toBeGreaterThanOrEqual(0)
    await expect.poll(async () => (await bar.boundingBox())!.y).toBeLessThan(140)
  }
})

test('bölüm çubuğu büyük yazıda ve Yüksek Karşıtlıkta (#81 denetimi): başlık çubuğun altında kalmaz, sayfa yana taşmaz, odak görünür', async ({
  page,
  api,
  createListing,
}) => {
  const listing = await createListing({ title: `Büyük yazı ${uniq()}`, price: 14_900, condition: 'NEW' })
  // "Satıcının diğer ilanları" rafında uzun fiyatlı kart: büyük yazıda fiyat ile favori düğmesi dar sütuna sığmalı
  await createListing({ title: `Büyük yazı raf ${uniq()}`, price: 1_249_900 })
  const handle = ((await (await (await api('owner')).get(`/api/v1/listings/${listing.number}`)).json()) as ListingDetail).seller.handle
  const bar = page.getByRole('navigation', { name: 'Bu sayfada' })
  const cdp = await page.context().newCDPSession(page)
  // %150'de bütün sayfa sığar. %200'de ana içerik sığar (alt bilginin bu boyuttaki taşması bu işin dışında, ayrıca ele alınacak).
  const expectMainFits = async (standard: number) => {
    const where = `${page.url()} @ 320 px, yazı ${standard}px`
    if (standard <= 24) return expectNoHorizontalOverflow(page, where)
    const offenders = await page.locator('main').evaluate((main) => {
      const vw = document.documentElement.clientWidth
      const scroller = (el: Element | null): boolean =>
        !!el && el !== main && (['auto', 'scroll'].includes(getComputedStyle(el).overflowX) || scroller(el.parentElement))
      return Array.from(main.querySelectorAll('*'))
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && (r.right > vw + 1 || r.left < -1) && !scroller(el.parentElement) && !el.closest('[aria-hidden="true"]')
        })
        .map((el) => `<${el.tagName.toLowerCase()}> ${(el.textContent ?? '').trim().slice(0, 40)}`)
    })
    expect(offenders, `${where}: ana içerikte ekran dışına taşan öğeler`).toEqual([])
  }
  for (const [standard, fixed] of [
    [24, 20],
    [32, 26],
  ]) {
    // Tarayıcının yazı boyutu %150 ve %200; en dar telefon
    await cdp.send('Page.setFontSizes', { fontSizes: { standard, fixed } })
    await page.setViewportSize({ width: 320, height: 800 })
    await page.goto(`/ilan/${listing.number}`)
    await expect(page.locator('html')).toHaveCSS('font-size', `${standard}px`) // deneme anlamlı: yazı gerçekten büyüdü
    await page.waitForLoadState('networkidle')
    await expectMainFits(standard)
    // İki yönde geçiş: aşağı (üst menü gizlenir) ve geri yukarı (üst menü görünür); odaklanan başlık çubuğun altında tam görünür
    for (const [name, title] of [
      ['Taksit ve kargo', 'Taksit ve kargo'],
      ['Özellikler', 'Ürün özellikleri'],
      ['Satıcı', 'Satıcı'],
      ['Açıklama', 'Ürün açıklaması'],
    ]) {
      await bar.getByRole('link', { name, exact: true }).click()
      const heading = page.getByRole('heading', { level: 2, name: title, exact: true })
      await expect(heading).toBeFocused()
      await expect
        .poll(
          async () => {
            const b = (await bar.boundingBox())!
            const h = (await heading.boundingBox())!
            return h.y >= b.y + b.height - 1 && h.y + h.height <= 800
          },
          { message: `${name} @ yazı ${standard}px` },
        )
        .toBe(true)
    }
    // "Daha fazla göster" de ölçülsün: satıcının tek sayfadan çok ilanı varmış gibi (toplam büyütülür)
    await page.route(`**/api/v1/sellers/${handle}*`, async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      await route.fulfill({ response, json: { ...body, listings: { ...body.listings, total: 100 } } })
    })
    await page.goto(`/satici/${handle}`)
    await expect(page.getByRole('button', { name: 'Daha fazla göster' })).toBeVisible()
    await page.locator('main').first().waitFor()
    await page.waitForLoadState('networkidle')
    await expectMainFits(standard)
    await page.unroute(`**/api/v1/sellers/${handle}*`)
  }
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } })

  // Windows Yüksek Karşıtlık gölgeleri siler: bölüm çubuğunda gerçek Tab ile gelinen bağlantı (seçili ya da değil) çizgiyle görünür
  await page.setViewportSize({ width: 1366, height: 800 })
  await page.emulateMedia({ forcedColors: 'active' })
  await page.goto(`/ilan/${listing.number}`)
  const outline = (name: string) =>
    bar.getByRole('link', { name, exact: true }).evaluate((n) => [getComputedStyle(n).outlineStyle, getComputedStyle(n).outlineWidth])
  await bar.getByRole('link', { name: 'Açıklama' }).focus()
  await page.keyboard.press('Tab') // klavye kipi: odak "Özellikler"e gerçek Tab ile geçer
  await expect(bar.getByRole('link', { name: 'Özellikler' })).toBeFocused()
  await expect.poll(() => outline('Özellikler')).toEqual(['solid', '2px'])
  await page.keyboard.press('Shift+Tab')
  await expect(bar.getByRole('link', { name: 'Açıklama' })).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => outline('Açıklama')).toEqual(['solid', '2px'])
})

test('satıcı (karar #81): bölümde ve kartta satıcı sayfasına bağlantı; "Satıcının diğer ilanları"; sayfada yalnız ad, üyelik ve ilanlar', async ({
  page,
  createListing,
}) => {
  const tag = `satici${uniq()}`
  const owner = runData().accounts.owner
  const other = await createListing({ title: `${tag} ikinci ilan`, price: 700 })
  const shown = await createListing({ title: `${tag} gösterilen ilan`, price: 900 })
  await page.goto(`/ilan/${shown.number}`)

  // Bölüm: ad + soyadın baş harfi, ilan sayısı; çubukta "Satıcı"
  const section = page.getByRole('region', { name: 'Satıcı', exact: true })
  await expect(section).toContainText(`${owner.firstName} ${owner.lastName.charAt(0)}.`)
  await expect(section).toContainText(/\d+ ilan yayında/)
  await expect(page.getByRole('navigation', { name: 'Bu sayfada' }).getByRole('link', { name: 'Satıcı' })).toBeVisible()
  // Raf: bu ilan yok, satıcının öteki ilanı var
  const shelf = page.getByRole('region', { name: 'Satıcının diğer ilanları' })
  await expect(shelf.getByRole('link', { name: new RegExp(`${tag} ikinci ilan`) })).toBeVisible()
  await expect(shelf.getByText(`${tag} gösterilen ilan`)).toHaveCount(0)
  // Sağdaki karttaki ad da satıcı sayfasına götürür
  const href = await section.getByRole('link', { name: 'Satıcının sayfasına git' }).getAttribute('href')
  expect(href).toMatch(/^\/satici\/[0-9a-f]{12}$/)
  await expect(summary(page).getByRole('link', { name: `${owner.firstName} ${owner.lastName.charAt(0)}.` })).toHaveAttribute('href', href!)

  await section.getByRole('link', { name: 'Satıcının sayfasına git' }).click()
  await expect(page).toHaveURL(href!)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${owner.firstName} ${owner.lastName.charAt(0)}.`)
  await expect(page).toHaveTitle(`${owner.firstName} ${owner.lastName.charAt(0)}. · Satıcı · Sepotto`)
  const listings = page.getByRole('region', { name: 'Yayındaki ilanları' })
  await expect(listings.getByRole('link', { name: new RegExp(`${tag} gösterilen ilan`) })).toBeVisible()
  await expect(listings.getByRole('link', { name: new RegExp(`${tag} ikinci ilan`) })).toBeVisible()
  // E-posta, soyadın tamamı ve telefon sayfada yok
  const text = await page.locator('main').innerText()
  expect(text).not.toContain(owner.email)
  expect(text).not.toContain(owner.lastName)
  expect(other.number).toBeGreaterThan(0)

  // Bozuk ya da olmayan satıcı adresi
  for (const bad of ['/satici/000000000000', '/satici/olmayan']) {
    await page.goto(bad)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Satıcı bulunamadı')
  }
})

test.describe('satıcı sayfası önbelleği ve yanıt denetimi (#81 denetimi)', () => {
  test.use({ storageState: sessionFile('owner') })

  test('aynı oturumda ilan pasife alınınca satıcı sayfasına dönüşte ilan ve sayaç güncel', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: `Önbellek satıcı ${uniq()}`, price: 650 })
    const handle = ((await (await (await api('owner')).get(`/api/v1/listings/${listing.number}`)).json()) as ListingDetail).seller.handle
    const listings = page.getByRole('region', { name: 'Yayındaki ilanları' })
    const count = async () =>
      Number(
        (
          await page
            .locator('main')
            .getByText(/^\d+ ilan yayında$/)
            .innerText()
        ).split(' ')[0],
      )
    await page.goto(`/satici/${handle}`)
    await expect(listings.getByRole('link', { name: new RegExp(listing.title) })).toBeVisible()
    const before = await count()

    // Sayfa yeniden yüklenmeden (önbellek 30 sn taze) İlanlarım'a geçilir, ilan pasife alınır, geri dönülür
    await page.evaluate(() => {
      history.pushState(null, '', '/ilanlarim?durum=yayinda')
      dispatchEvent(new PopStateEvent('popstate'))
    })
    const row = page.getByRole('article').filter({ has: page.getByRole('heading', { name: listing.title, exact: true }) })
    await row.getByRole('button', { name: 'Pasife al', exact: true }).click()
    await page.getByRole('dialog', { name: 'İlan pasife alınsın mı?' }).getByRole('button', { name: 'Pasife al', exact: true }).click()
    await expect(page.getByText('İlan pasife alındı. Artık listelerde görünmüyor.')).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`/satici/${handle}$`))
    await expect(listings.getByRole('link', { name: new RegExp(listing.title) })).toHaveCount(0)
    await expect.poll(count).toBe(before - 1)
  })

  test('bozuk satıcı yanıtı sayfayı çökertmez: kontrollü hata, yeniden denemeyle düzelir', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: `Bozuk satıcı ${uniq()}` })
    const handle = ((await (await (await api('owner')).get(`/api/v1/listings/${listing.number}`)).json()) as ListingDetail).seller.handle
    const route = `**/api/v1/sellers/${handle}*`
    for (const body of [
      '{"seller":{},"listings":{}}',
      '{"seller":{"handle":"x"},"listings":{"items":[],"total":0,"page":1,"pageSize":24}}',
    ]) {
      await page.route(route, (r) => r.fulfill({ status: 200, contentType: 'application/json', body }))
      await page.goto(`/satici/${handle}`)
      await expect(page.getByText('Sunucudan gelen yanıt okunamadı.')).toBeVisible()
      await expect(page.getByText('Bu sayfa şu an açılamadı')).toHaveCount(0)
      await page.unroute(route)
    }
    await page.getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(
      page.getByRole('region', { name: 'Yayındaki ilanları' }).getByRole('link', { name: new RegExp(listing.title) }),
    ).toBeVisible()
  })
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
