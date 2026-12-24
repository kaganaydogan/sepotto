import { readFileSync } from 'node:fs'
import type { BrowserContext, Page } from '@playwright/test'
import type { AdminListingDetail, HomeShelvesResponse, ListingSearchResponse } from '@sepotto/shared'
import { REMOVE_REASON, expect, test, uniq } from './support/fixtures.ts'
import { NO_SESSION, runData, sessionFile, type Who } from './support/run-data.ts'
import { pickCategory } from './support/listing-form.ts'

/**
 * Ana Sayfa — temel akış kullanıcının gördüğü hâliyle (karar #55). Dördüncü madde (telefonda menü ve
 * alt bilgi) `mobile.spec.ts` içinde. Görünürlük kuralının ayrıntıları: `apps/backend/test/home.e2e-spec.ts`.
 * Testler sırayla çalışır ve az önce onaylanan ilan en yenidir; yine de her test yalnız kendi ilanına bakar.
 */

const latest = (page: Page) => page.getByRole('region', { name: 'Yeni eklenenler' })
const tile = (page: Page, title: string) => latest(page).getByRole('article').filter({ hasText: title })

/** Uygulama içinde (sayfa yenilenmeden) ana sayfaya dönüş: üst menüdeki logo */
/** Üst menü › Hesabım › İlanlarım (karar #61) */
const goMyListings = async (page: Page) => {
  await page.getByRole('banner').getByRole('button', { name: /^Hesap menüsü/ }).click()
  await page.getByRole('menuitem', { name: 'İlanlarım' }).click()
}
const goHome = (page: Page) => page.getByRole('banner').getByRole('link', { name: /Ana Sayfa$/ }).click()

/** Ana sayfanın yeni düzeni (karar #67) */
test.describe('vitrin ve bölümler', () => {
  test.use({ storageState: NO_SESSION })

  const hero = (page: Page) => page.getByRole('region', { name: 'Öne çıkanlar' })
  const slide = (page: Page) => hero(page).locator('.home-hero-slide[data-on] h2')
  /** Bütün kategorilerde ilan varmış gibi: slaytlar ve bölümler veriye bağlı kalmasın */
  async function fullHome(page: Page, change: (body: HomeShelvesResponse) => HomeShelvesResponse = (b) => b) {
    const categories = (await (await page.request.get('/api/v1/categories')).json()) as { id: string; children: { id: string }[] }[]
    const counts = Object.fromEntries(categories.flatMap((c) => [c.id, ...c.children.map((x) => x.id)]).map((id) => [id, 12]))
    const search = (await (await page.request.get('/api/v1/listings?sort=newest&page=1')).json()) as ListingSearchResponse
    const items = Array.from({ length: 5 }, (_, i) => ({ ...search.items[0], id: `kopya-${i}` }))
    const shelves = categories.map((c) => ({ categoryId: c.id, total: 12, items }))
    await page.route('**/api/v1/listings/home', (route) => route.fulfill({ json: change({ shelves, counts, covers: {} }) }))
  }

  test('vitrin kendiliğinden kayar (“animasyonları azalt” ayarında da), yazının üstünde bekler, düğmeyle durur', async ({ page, createListing }) => {
    test.setTimeout(60_000)
    await createListing({ title: `Vitrin verisi ${uniq()}` })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await fullHome(page)
    await page.goto('/')
    const first = (await slide(page).textContent())!
    expect(first).toContain('Güvenle al')
    await expect(slide(page)).not.toHaveText(first, { timeout: 10_000 })
    const second = (await slide(page).textContent())!
    // Görünmeyen slaytın bağlantısına klavyeyle gidilmez
    await expect(hero(page).getByRole('link', { name: 'Ürünleri incele' })).toHaveCount(0)
    // Gelen fotoğraf tam görünür, giden kaybolur
    await expect.poll(() => hero(page).locator('.home-hero-photos img').evaluateAll((all) => all.map((el) => getComputedStyle(el).opacity).sort())).toEqual(['0', '0', '1'])

    await slide(page).hover()
    await page.waitForTimeout(7500)
    await expect(slide(page)).toHaveText(second)

    await hero(page).getByRole('button', { name: 'Kaymayı duraklat' }).click()
    await page.mouse.move(640, 620)
    await page.waitForTimeout(7500)
    await expect(slide(page)).toHaveText(second)
    await hero(page).getByRole('button', { name: 'Kaymayı sürdür' }).click()
    await page.mouse.move(640, 620)
    await expect(slide(page)).not.toHaveText(second, { timeout: 10_000 })
  })

  test('açılışta fotoğraf inene kadar yeri boş kalmaz, inince yumuşakça belirir; ana sayfaya dönünce hazırdır', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    // Yavaş fotoğraf: hareket boş alanda oynayıp bitmemeli
    await page.route(/vitrin-oda.*\.webp$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700))
      await route.continue()
    })
    // Her karede ilk fotoğrafın saydamlığı (1: hiç görünmez) ve yüklenip yüklenmediği
    await page.addInitScript(() => {
      const w = window as unknown as { frames: { x: number; loaded: boolean; rise: string }[] }
      w.frames = []
      const tick = () => {
        const img = document.querySelector<HTMLImageElement>('.home-hero-photos img')
        if (img) {
          const x = 1 - Number(getComputedStyle(img).opacity)
          w.frames.push({ x, loaded: img.complete && img.naturalWidth > 0, rise: getComputedStyle(document.querySelector('.home-hero-text')!).animationName })
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const frames = () => page.evaluate(() => (window as unknown as { frames: { x: number; loaded: boolean; rise: string }[] }).frames)
    const restart = () => page.evaluate(() => void ((window as unknown as { frames: unknown[] }).frames = []))
    const settled = async () => expect.poll(async () => (await frames()).at(-1)?.x, { timeout: 10_000 }).toBe(0)
    /** Belirme gerçekten görüldü mü: ara değerler var ve hepsi yüklü fotoğrafla */
    const slid = async () => (await frames()).filter((f) => f.x > 0.02 && f.x < 0.98)

    await page.goto('/')
    // Boş alan yok: fotoğrafın minik, bulanık hâli yerinde
    const waiting = () => hero(page).locator('.home-hero-photos').evaluate((el) => getComputedStyle(el, '::before').visibility)
    expect(await waiting()).toBe('visible')
    await settled()
    await expect.poll(waiting).toBe('hidden')
    expect((await frames())[0].x).toBeCloseTo(1, 1)
    expect((await slid()).length).toBeGreaterThan(3)
    expect((await slid()).every((f) => f.loaded)).toBe(true)
    expect((await frames())[0].rise).toBe('home-rise')

    await page.getByRole('contentinfo').getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tüm ilanlar')
    await restart()
    await goHome(page)
    await settled()

    await page.getByRole('contentinfo').getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tüm ilanlar')
    await restart()
    await page.goBack()
    await settled()
    expect(await slid()).toEqual([])
  })

  test('önden istenen dosyalar ikinci kez inmez', async ({ page }) => {
    const asked: string[] = []
    page.on('request', (r) => asked.push(new URL(r.url()).pathname))
    await page.goto('/')
    await expect(hero(page).locator('.home-hero-photos')).toHaveAttribute('data-loaded')
    await page.waitForLoadState('networkidle')
    const assets = asked.filter((p) => p.startsWith('/assets/'))
    expect(assets.some((p) => /home-page-.*\.css$/.test(p))).toBe(true)
    expect(assets.filter((p, i) => assets.indexOf(p) !== i)).toEqual([])
  })

  test('fotoğraf yüklenemese de vitrin yazısı ve bağlantıları çalışır', async ({ page }) => {
    await page.route(/vitrin-oda.*\.webp$/, (route) => route.abort())
    await page.goto('/')
    await expect(hero(page).locator('.home-hero-photos img').first()).toHaveAttribute('data-state', 'on')
    await hero(page).getByRole('link', { name: 'Ürünleri incele' }).click()
    await expect(page).toHaveURL('/ilanlar')
  })

  test('ilanı olmayan bölüm ve slayt gösterilmez; hepsi varken gösterilir', async ({ page, createListing }) => {
    await createListing({ title: `Bölüm verisi ${uniq()}` })
    const parts = (p: Page) => [p.getByRole('region', { name: 'Derlemeler' }), p.getByRole('region', { name: 'Bütçene göre' }), p.getByRole('region', { name: 'Kategoride son ilanlar' })]
    await fullHome(page)
    await page.goto('/')
    for (const part of parts(page)) await expect(part).toBeVisible()
    await expect(hero(page).locator('.home-hero-photos img')).toHaveCount(3)
    await expect(hero(page).getByRole('button', { name: 'Kaymayı duraklat' })).toBeVisible()
    // Kapsüldeki oklar: ileri, geri, baştan sona sarar
    await hero(page).getByRole('button', { name: 'Sonraki' }).click()
    await expect(slide(page)).toContainText('Masanı kurmanın')
    await hero(page).getByRole('button', { name: 'Önceki' }).click()
    await expect(slide(page)).toContainText('Güvenle al')
    await hero(page).getByRole('button', { name: 'Önceki' }).click()
    await expect(slide(page)).toContainText('Yola bugün çık')

    await page.unroute('**/api/v1/listings/home')
    await fullHome(page, () => ({ shelves: [], counts: {}, covers: {} }))
    await page.reload()
    await expect(latest(page).getByRole('article').first()).toBeVisible()
    await expect(hero(page).locator('.home-hero-photos img')).toHaveCount(1)
    await expect(hero(page).getByRole('button', { name: 'Kaymayı duraklat' })).toHaveCount(0) // tek slayt
    for (const part of parts(page)) await expect(part).toHaveCount(0)
  })

  test('bir satırı doldurmayan kategori rafa çıkmaz; sekme sayfayı değiştirmeden rafı değiştirir', async ({ page, createListing }) => {
    await createListing({ title: `Raf verisi ${uniq()}` })
    const categories = (await (await page.request.get('/api/v1/categories')).json()) as { id: string; name: string }[]
    const [a, b, c] = categories
    await fullHome(page, (body) => ({
      ...body,
      shelves: body.shelves
        .filter((s) => [a.id, b.id, c.id].includes(s.categoryId))
        .map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, title: `${s.categoryId} ürünü` })).slice(0, s.categoryId === c.id ? 4 : 5) })),
    }))
    await page.goto('/')
    const shelf = page.getByRole('region', { name: 'Kategoride son ilanlar' })
    const tabs = shelf.getByRole('group', { name: 'Kategori seç' })
    await expect(tabs.getByRole('button')).toHaveText([a.name, b.name])
    await expect(shelf.getByRole('article').first()).toContainText(`${a.id} ürünü`)
    await tabs.getByRole('button', { name: b.name, exact: true }).click()
    await expect(tabs.getByRole('button', { name: b.name, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(shelf.getByRole('article').first()).toContainText(`${b.id} ürünü`)
    await expect(page).toHaveURL('/')
    await shelf.getByRole('link', { name: 'Kategoriye git' }).click()
    await expect(page).toHaveURL(`/ilanlar?kategori=${b.id}`)
  })

  test('Yeni eklenenler yerinde süzülür; "Tüm ilanlar" seçili süzgeçle açılır; bütçe İlan Ara’yı açar', async ({ page, createListing }) => {
    const tag = uniq()
    const cheap = await createListing({ title: `Ucuz ürün ${tag}`, price: 1000 })
    const dear = await createListing({ title: `Pahalı ürün ${tag}`, price: 1001, condition: 'NEW' })
    // Süzgeçler ancak bir satırdan çok ilan varken çıkar
    await page.route(/\/api\/v1\/listings\?sort=newest&page=1$/, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...((await response.json()) as ListingSearchResponse), total: 40 } })
    })
    await page.goto('/')
    await expect(tile(page, cheap.title)).toBeVisible()
    await expect(tile(page, dear.title)).toBeVisible()
    // Ürün durumu: Sıfır / İkinci el (createListing'in varsayılanı İkinci el)
    await latest(page).getByRole('button', { name: 'Sıfır', exact: true }).click()
    await expect(tile(page, cheap.title)).toHaveCount(0)
    await expect(tile(page, dear.title)).toBeVisible()
    await latest(page).getByRole('button', { name: 'İkinci el', exact: true }).click()
    await expect(tile(page, dear.title)).toHaveCount(0)
    await expect(tile(page, cheap.title)).toBeVisible()
    await latest(page).getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page).toHaveURL('/ilanlar?durum=ikinci-el')
    await page.goBack()
    await latest(page).getByRole('button', { name: '1.000 TL ve altı' }).click()
    await expect(tile(page, dear.title)).toHaveCount(0)
    await expect(tile(page, cheap.title)).toBeVisible()
    await expect(page).toHaveURL('/')
    await latest(page).getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page).toHaveURL('/ilanlar?max=1000')

    await page.goto('/')
    await page.getByRole('region', { name: 'Bütçene göre' }).getByRole('link', { name: /^500 TL/ }).click()
    await expect(page).toHaveURL('/ilanlar?max=500')
  })

  test('açılışta sayfa zıplamaz', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { shift: number }
      w.shift = 0
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.shift += (e as unknown as { value: number }).value
      }).observe({ type: 'layout-shift', buffered: true })
    })
    // Yavaş bağlantı: önce oturum, sonra ilanlar geç gelir
    await page.route(/\/api\/v1\/(auth\/me|listings)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 900))
      await route.continue()
    })
    await page.goto('/')
    await expect(latest(page).getByRole('article').first()).toBeVisible()
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.02)
  })

  test('kaydırınca bütün bölümler görünür hâle gelir', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await page.mouse.move(640, 400)
    for (let i = 0; i < 12; i++) {
      await page.mouse.wheel(0, 500)
      await page.waitForTimeout(120)
    }
    await expect(page.locator('.home-reveal[data-waiting]')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Sepotto’da alışveriş' })).toBeInViewport()
  })

  test('satış alanı: misafir girişten sonra yazdığı başlıkla İlan Ver’e gelir; başlık adreste ve sonraki formda kalmaz', async ({ page }) => {
    const name = `Çalışma masası & <b>${uniq()}</b>`
    await page.goto('/')
    const box = page.getByLabel('Ne satmak istiyorsun?')
    // Kategori önerisi İlan Ver'in öneri motorundan; ekran okuyucuya da söylenir (kutunun açıklaması)
    await box.fill('iphone 13')
    await expect(box).toHaveAccessibleDescription(/^Kategori önerisi: .+ › Telefon$/)
    await box.fill(name)
    // Öndeki taslak kartı yazılanla dolar (yalnız göz için; ekran okuyucu kutunun kendisini okur)
    await expect(page.locator('.sell-draft-title')).toHaveText(name)
    await page.getByRole('button', { name: 'İlanı başlat' }).click()
    await expect(page).toHaveURL('/giris')
    const { accounts, password } = runData()
    await page.getByLabel('E-posta').fill(accounts.owner.email)
    await page.getByLabel('Şifre', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
    await expect(page).toHaveURL('/ilan-ver')
    // Yazılan ürün adı kategori aramasına (öneri için) ve ilan başlığına gelir
    const title = page.getByRole('searchbox', { name: 'Ürününüzün adını yazın, kategoriyi önerelim' })
    await expect(title).toHaveValue(name)
    // Kaydedilmemiş sayılır: ayrılırken uyarır (İlan Ver odak ekranıdır: üst şeritteki "İlanlarıma dön")
    await page.getByRole('link', { name: /^İlanlarım/ }).click()
    const leave = page.getByRole('alertdialog').or(page.getByRole('dialog'))
    await expect(leave).toBeVisible()
    await leave.getByRole('button', { name: 'Kaydetmeden çık' }).click()
    await expect(page).toHaveURL('/ilanlarim')
    await page.getByRole('banner').getByRole('link', { name: 'İlan Ver' }).click()
    await expect(title).toHaveValue('')
  })
})

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('1. yeni onaylanan ilan Yeni eklenenler’in başında; karttan doğru detay açılır', async ({ page, api, createListing }) => {
    const l = await createListing({ title: `Ana sayfa ilanı ${uniq()}`, owner: 'other', to: 'PENDING_REVIEW', price: 1250 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(latest(page).getByRole('article').or(page.getByText('Henüz yayında ilan yok')).first()).toBeVisible()
    await expect(tile(page, l.title)).toHaveCount(0) // onay bekleyen ilan görünmez

    // Moderatör onaylar; üye sayfayı yenilemeden başka sayfaya gidip dönünce de görür
    const mod = await api('moderator')
    const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
    expect((await mod.post(`/api/v1/admin/listings/${l.id}/approve`, { data: { version } })).ok()).toBe(true)
    await goMyListings(page)
    await expect(page).toHaveURL('/ilanlarim')
    await goHome(page)
    const first = latest(page).getByRole('article').first()
    await expect(first.getByRole('heading')).toHaveText(l.title)
    await expect(first).toContainText('1.250 TL')
    // Kartın alt satırı: ürün durumu · şehir (karar #71)
    await expect(first).toContainText('İkinci el·İstanbul')
    await expect(first).not.toContainText('Sizin ilanınız')

    await first.getByRole('link', { name: l.title }).click()
    await expect(page).toHaveURL(`/ilan/${l.number}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title)
  })

  test('2. kategori ve kelime seçilir; İlan Ara bu değerlerle açılır (arama üst menüde, karar #67)', async ({ page, createListing }) => {
    const tag = `ana${uniq()}${uniq()}`
    const { children, parentName } = runData().category
    const match = await createListing({ title: `${tag} telefon`, category: 'telefon', attributes: { hafiza: '64 GB', garanti: true } })
    await createListing({ title: `${tag} kitap` }) // kelime aynı, kategori başka

    const box = page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).filter({ visible: true })
    const search = async () => {
      await box.click()
      await box.fill(`  ${tag} `)
      await page.keyboard.press('Enter')
    }
    await page.goto('/')
    await search()
    await expect(page).toHaveURL(`/ilanlar?q=${tag}`)

    // Kategori yuvarlağı o kategorinin ilanlarını açar; üst menüdeki arama seçili kategoriyi korur
    await page.goto('/')
    await page.getByRole('region', { name: 'Kategoriler' }).getByRole('link', { name: parentName, exact: true }).click()
    await expect(page).toHaveURL(/\/ilanlar\?kategori=[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(parentName)
    await page.goto(`/ilanlar?kategori=${children.telefon.id}`)
    await search()
    await expect(page).toHaveURL(`/ilanlar?kategori=${children.telefon.id}&q=${tag}`)
    const results = page.getByRole('region', { name: 'Arama sonuçları' })
    await expect(results.getByRole('article').getByRole('heading')).toHaveText([match.title])
    await expect(box).toHaveValue(tag)
    await expect(page.getByRole('group', { name: 'Uygulanan filtreler' })).toContainText(children.telefon.name)
  })

  test('3. kaldırılan ilan ana sayfada görünmez (yenileyince ve uygulama içinde dönünce)', async ({ page, api, createListing }) => {
    const [a, b] = [
      await createListing({ title: `Kaldırılacak ilk ${uniq()}`, owner: 'other' }),
      await createListing({ title: `Kaldırılacak ikinci ${uniq()}`, owner: 'other' }),
    ]
    const mod = await api('moderator')
    const remove = async (id: string) => {
      const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${id}`)).json()) as AdminListingDetail
      const res = await mod.post(`/api/v1/admin/listings/${id}/remove`, { data: { version, reason: REMOVE_REASON } })
      expect(res.ok()).toBe(true)
    }
    await page.goto('/')
    await expect(tile(page, a.title)).toBeVisible()
    await expect(tile(page, b.title)).toBeVisible()

    await remove(a.id)
    await page.reload()
    await expect(tile(page, b.title)).toBeVisible()
    await expect(tile(page, a.title)).toHaveCount(0)

    await goMyListings(page)
    await expect(page).toHaveURL('/ilanlarim')
    await remove(b.id)
    await goHome(page)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Güvenle al')
    await expect(tile(page, b.title)).toHaveCount(0)
  })

  test('kendi ilanını pasife alınca İlan Ara ve ana sayfa hemen güncellenir', async ({ page, createListing }) => {
    const l = await createListing({ title: `Pasife alınacak ${uniq()}` })
    await page.goto('/')
    await expect(tile(page, l.title)).toContainText('Sizin ilanınız')
    // Aynı liste İlan Ara'da da önbellekte (30 sn taze sayılır)
    await latest(page).getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page).toHaveURL('/ilanlar')
    const results = page.getByRole('region', { name: 'Arama sonuçları' })
    await expect(results.getByRole('article').filter({ hasText: l.title })).toBeVisible()

    await goMyListings(page)
    const card = page.getByRole('article').filter({ hasText: l.title })
    await card.getByRole('button', { name: 'Pasife al', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Pasife al', exact: true }).click()
    await expect(page.getByText('İlan pasife alındı.')).toBeVisible()

    await page.getByRole('contentinfo').getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tüm ilanlar')
    await expect(results.getByRole('article').filter({ hasText: l.title })).toHaveCount(0)
    await goHome(page)
    await expect(tile(page, l.title)).toHaveCount(0)
  })

  test('en fazla 10 kart; devamı "Tüm ilanlar" ile İlan Ara’da', async ({ page, createListing }) => {
    await createListing({ title: `Çoğaltılan ilan ${uniq()}` })
    // 24 ilanlık tam sayfa: gerçek yanıttaki ilk ilan çoğaltılır (24 ilanı tek tek kurmak turu uzatır)
    await page.route(/\/api\/v1\/listings\?/, async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as ListingSearchResponse
      const items = Array.from({ length: 24 }, (_, i) => ({ ...body.items[0], id: `kopya-${i}` }))
      await route.fulfill({ response, json: { ...body, items, total: 1234 } })
    })
    await page.goto('/')
    await expect(latest(page).getByRole('article')).toHaveCount(10)
    // Sahte yanıt yalnız ana sayfa için: İlan Ara "1234 ilan"ı görüp sonraki sayfaları kendiliğinden ister (karar #71)
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await latest(page).getByRole('link', { name: 'Tüm ilanlar' }).click()
    await expect(page).toHaveURL('/ilanlar')
  })

  test('ilan yokken açıklama ve İlan Ver', async ({ page }) => {
    await page.route(/\/api\/v1\/listings\?/, (route) => route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 24 } }))
    await page.goto('/')
    await expect(latest(page).getByRole('heading', { name: 'Henüz yayında ilan yok' })).toBeVisible()
    await latest(page).getByRole('link', { name: 'İlan Ver' }).click()
    await expect(page).toHaveURL('/ilan-ver')
  })

  test('ilanlar yüklenemezse hata ve "Tekrar dene"; sayfanın kalanı çalışır', async ({ page, createListing }) => {
    const l = await createListing({ title: `Sonradan yüklenen ${uniq()}` })
    await page.route(/\/api\/v1\/listings\?/, (route) => route.abort())
    await page.goto('/')
    await expect(latest(page).getByRole('alert')).toContainText('Sunucuya ulaşılamadı')
    await expect(page.getByRole('region', { name: 'Kategoriler' }).getByRole('link').first()).toBeVisible()
    await page.unroute(/\/api\/v1\/listings\?/)
    await latest(page).getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(tile(page, l.title)).toBeVisible()
  })

  test('oturum bilgisi alınamazsa misafir ekranı değil "Sunucuya bağlanılamadı" görünür', async ({ page }) => {
    // Gerçek kesintide sayfa 15 sn kendisi dener; burada yeniden denenmeyen bir yanıtla hemen hata durumuna geçilir
    await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'yok' } }))
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Sunucuya bağlanılamadı' })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Kayıt Ol' })).toHaveCount(0)
    await page.unroute('**/api/v1/auth/me')
    await page.getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(latest(page)).toBeVisible()
  })
})

/**
 * Aynı sekmede kullanıcı değişirse (ortak bilgisayar) öncekinin bellekteki verisi görünmez. Giriş/çıkış yapılmaz,
 * tarayıcının çerezi değiştirilir: başka sekmede çıkılıp başka hesapla girilmiş gibi (kayıtlı oturumlar açık kalır).
 */
test.describe('aynı sekmede kullanıcı değişince', () => {
  test.use({ storageState: sessionFile('owner') })

  async function switchSession(context: BrowserContext, page: Page, who: Who | null) {
    await context.clearCookies()
    if (who) await context.addCookies((JSON.parse(readFileSync(sessionFile(who), 'utf8')) as { cookies: [] }).cookies)
    // Sekmeye dönüldü: uygulama oturumu yeniden sorar
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  }

  test('başka hesapla devam edilirse kartlar ve "Sizin ilanınız" yeni kullanıcıya göre gelir', async ({ page, context, createListing }) => {
    const l = await createListing({ title: `Sahibi değişmeyen ${uniq()}` })
    await page.goto('/')
    await expect(tile(page, l.title)).toContainText('Sizin ilanınız')
    await switchSession(context, page, 'other')
    const { firstName, lastName } = runData().accounts.other
    await expect(page.getByRole('banner').getByRole('button', { name: `Hesap menüsü: ${firstName} ${lastName}` })).toBeVisible()
    await expect(tile(page, l.title)).toBeVisible()
    await expect(tile(page, l.title)).not.toContainText('Sizin ilanınız')
  })

  /** İlanlarım yanıtını bekletir: bu sürede ekranda yalnız bellekteki veri görünebilir. Dönen fonksiyon bırakır. */
  async function holdMyListings(page: Page) {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    await page.route(/\/api\/v1\/my\/listings\?/, async (route) => {
      await gate
      await route.continue()
    })
    return () => release()
  }

  test('açık duran İlanlarım’da başka hesaba geçilince öncekinin taslağı bir an bile görünmez', async ({ page, context, createListing }) => {
    const draft = await createListing({ title: `Gizli taslak ${uniq()}`, to: 'DRAFT' })
    await page.goto('/ilanlarim')
    const card = page.getByRole('article').filter({ hasText: draft.title })
    await expect(card).toBeVisible()
    const release = await holdMyListings(page)
    await switchSession(context, page, 'other')
    // Sekme artık yeni kullanıcının: üst menüdeki hesap adı değişti
    const { firstName, lastName } = runData().accounts.other
    await expect(page.getByRole('banner').getByRole('button', { name: /^Hesap menüsü/ })).toContainText(`${firstName} ${lastName}`)
    await expect(card).toHaveCount(0)
    const answered = page.waitForResponse(/\/api\/v1\/my\/listings\?/)
    release()
    await answered
    await expect(page.getByRole('heading', { name: 'İlanlarım', level: 1 })).toBeVisible()
    await expect(card).toHaveCount(0)
  })

  test('İlan Ver’e yazılmış, kaydedilmemiş metin başka hesaba geçilince kalmaz', async ({ page, context }) => {
    await page.goto('/ilan-ver')
    await pickCategory(page, 'kitap')
    await page.getByLabel('İlan başlığı').fill('Kaydedilmemiş başlık')
    // Aynı kullanıcı sekmeye dönünce yazdıkları durur
    const asked = page.waitForResponse('**/api/v1/auth/me')
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await asked
    await expect(page.getByLabel('İlan başlığı')).toHaveValue('Kaydedilmemiş başlık')

    await switchSession(context, page, 'other')
    // İlan Ver odak ekranıdır (üst menü yok): form baştan kurulur, 1. adımdan ve boş açılır
    await expect(page.locator('#kategori')).toBeVisible()
    await expect(page.getByLabel('İlan başlığı')).toHaveCount(0)
    const { firstName, lastName } = runData().accounts.other
    await page.goto('/ilanlarim')
    await expect(page.getByRole('banner').getByRole('button', { name: /^Hesap menüsü/ })).toContainText(`${firstName} ${lastName}`)
  })

  /**
   * Sayfanın verisi anında gelir (ağ beklemesi yok): "yükleniyor" ekranı hiç çizilmez. Form sıfırlanması o ekrana
   * dayanıyordu; hızlı yanıtta öncekinin yazdıkları kalıyordu. Oturum sorgusu (/auth/me) gerçek sunucuya gider.
   */
  async function answerInstantly(page: Page) {
    await page.evaluate(async () => {
      const real = window.fetch.bind(window)
      const urls = performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.pathname.startsWith('/api/v1/') && !u.pathname.endsWith('/auth/me') && !u.pathname.includes('/listing-photos/'))
      const saved = new Map<string, string>()
      for (const u of urls) {
        const res = await real(u)
        if (res.ok && res.headers.get('content-type')?.includes('json')) saved.set(u.pathname + u.search, await res.text())
      }
      window.fetch = (input, init) => {
        const body = (init?.method ?? 'GET') === 'GET' ? saved.get(String(input)) : undefined
        if (body === undefined) return real(input, init)
        // Gerçek Response gövdeyi ayrı bir turda okur; bu sahte yanıt hiç bekletmez. API istemcisi gövdeyi metin olarak
        // okuyup kendisi ayrıştırır (bozuk JSON'u boş/null gövdeden ayırmak için): `text` de verilir
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () => Promise.resolve(body),
          json: () => Promise.resolve(JSON.parse(body) as unknown),
        } as Response)
      }
    })
  }
  /**
   * Menüde yeni kullanıcı: sitede üst menüde, yönetimde yan menünün altında (karar #78). Pencere açıkken menü ekran okuyucuya
   * kapalıdır, o yüzden rolüyle aranmaz.
   */
  const expectUser = (page: Page, who: Who) => {
    const { firstName, lastName } = runData().accounts[who]
    return expect(page.locator('header, #yonetim-menu').getByText(`${firstName} ${lastName}`).first()).toBeAttached()
  }

  for (const [where, path, field] of [
    ['İlan Ver', '/ilan-ver', (page: Page) => page.getByRole('searchbox', { name: 'Ürününüzün adını yazın, kategoriyi önerelim' })],
    ['ana sayfa satış alanı', '/', (page: Page) => page.getByLabel('Ne satmak istiyorsun?')],
    ['üst menü araması', '/ilanlarim', (page: Page) => page.locator('header').getByRole('searchbox').filter({ visible: true })],
  ] as const) {
    test(`${where}: yanıt anında gelse de öncekinin yazdığı kalmaz`, async ({ page, context }) => {
      await page.goto(path)
      const input = field(page)
      await input.fill('Öncekinin yazdığı')
      await page.waitForLoadState('networkidle')
      await answerInstantly(page)
      await switchSession(context, page, 'other')
      // İlan Ver odak ekranıdır, üst menüde kullanıcı adı yok: kutunun boşalması yeterli kanıt
      if (path !== '/ilan-ver') await expectUser(page, 'other')
      await expect(input).toHaveValue('')
    })
  }

  test('Kişisel bilgiler: yanıt anında gelse de öncekinin yazdığı telefon kalmaz', async ({ page, context }) => {
    await page.goto('/hesabim/bilgiler')
    await page.getByRole('button', { name: /: Telefon$/ }).click()
    const phone = page.getByLabel('Cep telefonu')
    await phone.fill('0500 000 88 77')
    await page.waitForLoadState('networkidle')
    await answerInstantly(page)
    await switchSession(context, page, 'other')
    await expectUser(page, 'other')
    await expect(phone).toHaveCount(0) // düzenleme kapanır
  })

  test.describe('yönetim', () => {
    test.use({ storageState: sessionFile('moderator') })

    test('karar paneline yazılmış gerekçe başka yetkiliye geçilince kalmaz', async ({ page, context, createListing }) => {
      const l = await createListing({ title: `Gerekçe denemesi ${uniq()}`, to: 'PENDING_REVIEW' })
      await page.goto(`/yonetim/ilanlar/${l.id}`)
      const panel = page.getByRole('form', { name: 'Karar' })
      await panel.getByRole('radio', { name: /^Düzeltme iste/ }).check()
      await panel.getByRole('textbox', { name: 'Gerekçe' }).fill('Öncekinin yazdığı gerekçe metni')
      await page.waitForLoadState('networkidle')
      await answerInstantly(page)
      await switchSession(context, page, 'admin')
      await expectUser(page, 'admin')
      await expect(page.getByText('Öncekinin yazdığı gerekçe metni')).toHaveCount(0)
      await expect(panel.getByRole('radio', { name: /^Düzeltme iste/ })).not.toBeChecked()
    })
  })

  test('oturum kapanıp başkası girince öncekinin taslağı bir an bile görünmez', async ({ page, context, createListing }) => {
    const draft = await createListing({ title: `Gizli taslak ${uniq()}`, to: 'DRAFT' })
    await page.goto('/ilanlarim')
    const card = page.getByRole('article').filter({ hasText: draft.title })
    await expect(card).toBeVisible()
    await switchSession(context, page, null)
    await expect(page).toHaveURL('/giris')

    const release = await holdMyListings(page)
    await switchSession(context, page, 'other')
    await expect(page).not.toHaveURL('/giris')
    if (!page.url().endsWith('/ilanlarim')) await goMyListings(page)
    await expect(page.getByRole('heading', { name: 'İlanlarım', level: 1 })).toBeVisible()
    await expect(card).toHaveCount(0)
    const answered = page.waitForResponse(/\/api\/v1\/my\/listings\?/)
    release()
    await answered
    await expect(card).toHaveCount(0)
  })
})
