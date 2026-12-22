import type { Page } from '@playwright/test'
import type { ListingDetail } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoBrokenWords, expectNoHorizontalOverflow } from './support/layout.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/**
 * Ekran boyları (karar #58): yan boşluklar ve telefondan geniş ekrana taşma denetimi. Telefona özel işleyiş (çekmece,
 * alt çubuk, dokunma) mobile.spec'te. Sayfa bir kez açılır, ekran boyu değiştirilerek ölçülür.
 */
const WIDTHS = [320, 600, 768, 1024, 1180, 1280, 1536, 1920]

async function sweep(page: Page, paths: string[], check: (page: Page, where: string) => Promise<void>) {
  for (const path of paths) {
    await page.goto(path)
    await page.locator('main').first().waitFor()
    await page.waitForLoadState('networkidle')
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 })
      await check(page, `${path} @ ${width} px`)
    }
  }
}

const everything = async (page: Page, where: string) => {
  await expectNoHorizontalOverflow(page, where)
  await expectNoBrokenWords(page, where)
}

test('misafir: giriş, kayıt, şifre ve yasal sayfalar her ekran boyunda sığar', async ({ page }) => {
  await sweep(page, ['/', '/giris', '/kayit', '/sifremi-unuttum', '/eposta-dogrula', '/kullanim-kosullari#yasakli-urunler', '/aydinlatma-metni#haklariniz', '/cerez-politikasi#kullandigimiz-cerezler', '/satis-ve-iade'], everything)
})

test('misafir, tarayıcıda yazıyı %150 büyütünce dar telefonda üst menü yine sığar', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 20 } })
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 })
    await page.goto('/kullanim-kosullari')
    await expect(page.locator('html')).toHaveCSS('font-size', '24px') // deneme anlamlı: yazı gerçekten büyüdü
    // Üst menü (logo, sepet) ve alt çubuktaki Hesabım (misafirin giriş yolu, karar #68) tam görünür
    await expect(page.getByRole('banner').getByRole('link').first()).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('navigation', { name: 'Alt menü' }).getByRole('button', { name: /^Hesabım/ })).toBeInViewport({ ratio: 1 })
    await expectNoHorizontalOverflow(page, `/kullanim-kosullari @ ${width} px, yazı %150`)
  }
})

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('üye ekranları her ekran boyunda sığar', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: 'Az kullanılmış çocuk bisikleti, 20 jant' })
    // Favorilerim'de en az bir satır olsun (başkasının ilanı; kendi ilanı favoriye eklenemez)
    const favorite = await createListing({ title: `Uzun başlıklı favori ilan, katlanır kamp sandalyesi ${uniq()}`, owner: 'other' })
    expect((await (await api('owner')).put(`/api/v1/my/favorites/${favorite.number}`)).status()).toBe(204)
    // Satıcı sayfası (karar #81): adresi ilan sayfasının satıcı özetinden
    const seller = ((await (await (await api('owner')).get(`/api/v1/listings/${listing.number}`)).json()) as ListingDetail).seller.handle
    await sweep(
      page,
      [
        '/',
        '/ilanlar',
        `/ilan/${listing.number}`,
        `/satici/${seller}`,
        '/ilanlarim',
        '/ilan-ver',
        '/hesabim',
        '/hesabim/bilgiler',
        '/hesabim/guvenlik',
        '/hesabim/bildirimler',
        '/favorilerim',
        '/siparislerim?donem=tumu',
        '/satislarim?sekme=tumu',
        '/kullanim-kosullari#uyelik-ve-hesap',
      ],
      everything,
    )
  })

  test('İlanlarım: tablet ve üstünde bütün durum sekmeleri görünür', async ({ page, createListing }) => {
    await createListing({ title: `Kaldırılan ilan ${uniq()}`, to: 'REMOVED' }) // "Kaldırılan" sekmesi ancak böyle görünür
    await page.goto('/ilanlarim')
    const tabs = page.getByRole('navigation', { name: 'İlan durumu' })
    await expect(tabs.getByRole('link', { name: 'Kaldırılan' })).toBeAttached()
    for (const width of [768, 820, 900, 1024, 1100, 1366]) {
      await page.setViewportSize({ width, height: 800 })
      for (const name of ['Tamamlanan', 'Kaldırılan']) {
        await expect.soft(tabs.getByRole('link', { name }), `${width} px: ${name}`).toBeInViewport({ ratio: 1 })
      }
    }
  })

  for (const [label, width] of [
    ['tablet', 820],
    ['küçük dizüstü', 1100],
    ['dizüstü', 1366],
    ['geniş ekran', 1920],
  ] as const) {
    test(`${label} (${width} px): yazı tam boy; içerik ve alt bilgi aynı hizada, üst menü (geniş ekranda ortalı kapsül) doğru yerde`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ilanlar')
      const title = page.getByRole('heading', { level: 1 })
      await expect(title).toBeVisible()
      await expect(page.locator('html')).toHaveCSS('font-size', '16px')

      const left = (await title.boundingBox())?.x ?? 0
      const logo = await page.getByRole('banner').getByRole('link', { name: /Ana Sayfa$/ }).boundingBox()
      const footer = await page.getByRole('contentinfo').getByRole('img').or(page.getByRole('contentinfo').locator('img')).first().boundingBox()
      // Tablette üst menü tam genişlikte, logonun solunda menü düğmesi var (karar #61). Geniş ekranda iki katlı kapsül sayfanın
      // ortasında, kenarlardan içeride (karar #76): iki yandaki boşluk eşit, logo kapsülün içinde
      if (width >= 1024) {
        const capsule = (await page.locator('.site-capsule').boundingBox())!
        const page_ = await page.evaluate(() => document.documentElement.clientWidth)
        expect(Math.abs(capsule.x - (page_ - capsule.x - capsule.width)), 'kapsül ortalı').toBeLessThanOrEqual(2)
        expect(capsule.x, 'kapsül kenardan içeride').toBeGreaterThanOrEqual(39)
        expect(logo!.x, 'logo kapsülün içinde').toBeGreaterThan(capsule.x)
      }
      expect(Math.abs((footer?.x ?? 0) - left), 'alt bilgi ile içerik aynı hizada').toBeLessThanOrEqual(2)

      // Dizüstü ve masaüstünde iki yanda boşluk; tablet ve küçük dizüstünde ekran tam kullanılır
      if (width >= 1280) expect(left).toBeGreaterThan(width * 0.075)
      else expect(left).toBeLessThanOrEqual(24)
    })
  }
})

test.describe('yönetim', () => {
  test.describe('moderatör', () => {
    test.use({ storageState: sessionFile('moderator') })
    test('moderatör ekranları yana taşmaz', async ({ page }) => {
      await sweep(page, ['/yonetim'], expectNoHorizontalOverflow)
      await sweep(page, ['/yonetim/ilanlar?durum=tumu'], everything)
    })

    test('ilan inceleme: her genişlikte bilgiler okunur, hiçbir kelime ortadan bölünmez', async ({ page, createListing }) => {
      const listing = await createListing({
        title: `Az kullanılmış telefon ${uniq()}`,
        to: 'PENDING_REVIEW',
        category: 'telefon',
        attributes: { hafiza: '128 GB', garanti: true },
      })
      // Uzun etiket ve değer de sığmalı (gerçek kategoriye alan eklemeden, yalnız bu sayfanın yanıtında)
      await page.route(`**/api/v1/admin/listings/${listing.id}`, async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as { attributes: object[] }
        body.attributes.push({ key: 'uzun', label: 'Garanti kapsamındaki aksesuarlar', value: 'Kulaklık, şarj aleti, koruyucu kılıf' })
        await route.fulfill({ response, json: body })
      })
      await page.goto(`/yonetim/ilanlar/${listing.id}`)
      const info = page.locator('section').filter({ has: page.getByRole('heading', { name: 'İlan bilgileri', level: 2 }) })
      await expect(info.getByText('Kulaklık, şarj aleti, koruyucu kılıf')).toBeVisible()
      for (const width of [...WIDTHS, 360, 1060, 1100]) {
        await page.setViewportSize({ width, height: 900 })
        await everything(page, `İlan inceleme @ ${width} px`)
        // Değer en az bir kelimelik yer bulur: dar sütunda harf harf alt alta dizilmez
        const tallest = await info.locator('dd').evaluateAll((all) => Math.max(...all.map((dd) => dd.getBoundingClientRect().height)))
        expect.soft(tallest, `${width} px: değer en çok iki satır`).toBeLessThanOrEqual(45)
        // İki sütun yalnız yer varsa: hücreler sıkışmaz
        const narrowest = await info.locator('dl > div').evaluateAll((all) => Math.min(...all.map((cell) => cell.getBoundingClientRect().width)))
        expect.soft(narrowest, `${width} px: hücre en az 200 px`).toBeGreaterThanOrEqual(200)
      }
    })

    test('ilan listesi: tablet ve üstünde bütün durum sekmeleri görünür', async ({ page }) => {
      await page.goto('/yonetim/ilanlar')
      const tabs = page.getByRole('navigation', { name: 'İlan durumu' })
      await expect(tabs.getByRole('link')).toHaveCount(7)
      for (const width of [768, 820, 1024, 1100, 1180, 1280, 1920]) {
        await page.setViewportSize({ width, height: 800 })
        for (const name of ['Tamamlanan', 'Tümü']) {
          await expect.soft(tabs.getByRole('link', { name }), `${width} px: ${name}`).toBeInViewport({ ratio: 1 })
        }
      }
      await page.setViewportSize({ width: 768, height: 800 })
      await tabs.getByRole('link', { name: 'Tümü' }).click()
      await expect(page).toHaveURL(/durum=tumu/)
    })

    // Yan menü 1024 px'te açılır, listeye 700 px kalır: düzen ekrana değil listenin genişliğine göre değişir
    test('ilan listesi: her genişlikte ad tam okunur, fiyat satıcıya binmez, satıcı ve durum görünür', async ({ page, createListing }) => {
      const listing = await createListing({ title: `Az kullanılmış 26 jant dağ bisikleti ${uniq()}`, price: 1234567 })
      const owner = fullName(runData().accounts.owner)
      // Sahibinin hesabı askıda görünsün (gerçek hesaba dokunmadan, yalnız bu sayfanın yanıtında)
      await page.route('**/api/v1/admin/listings?*', async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as { items: { owner: { status: string } }[] }
        for (const item of body.items) item.owner.status = 'SUSPENDED'
        await route.fulfill({ response, json: body })
      })
      await page.goto(`/yonetim/ilanlar?durum=yayinda&ara=${encodeURIComponent(listing.title)}`)
      // Bağlantı yalnız başlık (karar #93); satıcı, fiyat ve durum satırda
      const row = page
        .getByRole('region', { name: 'İlan listesi' })
        .getByRole('listitem')
        .filter({ has: page.getByRole('link', { name: new RegExp(listing.title) }) })
      const title = row.getByText(listing.title, { exact: true })
      await expect(title).toBeVisible()

      for (const width of [320, 360, 768, 820, 900, 1024, 1100, 1180, 1280, 1366, 1920]) {
        await page.setViewportSize({ width, height: 800 })
        // Kap sorgusu (@container) düzeni yeni genişliğe bir sonraki karede geçer: ölçmeden önce iki kare bekle (yük altında tur yavaş)
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
        const where = `${width} px`
        const hidden = await title.evaluate((el) => Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth))
        // 360 px altında en uzun adlar iki satırdan sonra kısalabilir
        if (width >= 360) expect.soft(hidden, `${where}: ad kesilmez`).toBeLessThanOrEqual(1)
        // Fiyat dar düzende başlığın altında, geniş tabloda kendi sütununda: görünen hangisiyse
        const price = row.getByText('1.234.567 TL').filter({ visible: true })
        const name = row.getByText(owner).filter({ visible: true })
        await expect(name, where).toHaveCount(1)
        await expect(row.getByText('Hesabı askıda').filter({ visible: true }), where).toHaveCount(1)
        await expect(row.getByText('Yayında', { exact: true }), where).toBeVisible()
        // Fiyat kutusu: yazının kendisi (blok değil)
        const textBox = (el: Element) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const { left, right, top, bottom } = range.getBoundingClientRect()
          return { left, right, top, bottom, lines: range.getClientRects().length }
        }
        const [p, n] = [await price.evaluate(textBox), await name.evaluate(textBox)]
        expect.soft(p.lines, `${where}: fiyat tek satır`).toBe(1)
        const overlap = Math.min(p.right, n.right) > Math.max(p.left, n.left) && Math.min(p.bottom, n.bottom) > Math.max(p.top, n.top)
        expect.soft(overlap, `${where}: fiyat satıcının üstüne binmez`).toBe(false)
        // Dört sütun yalnız sığdığında: satıcı simgesi de fiyattan ayrı durur
        if (n.left > p.left + 100) expect.soft(n.left - p.right, `${where}: fiyat ile satıcı arasında simge kadar yer`).toBeGreaterThan(40)
      }
    })
  })

  test.describe('yönetici', () => {
    test.use({ storageState: sessionFile('admin') })
    test('yönetici ekranları yana taşmaz', async ({ page }) => {
      await sweep(page, ['/yonetim/kullanicilar', '/yonetim/kategoriler', '/yonetim/raporlar?onceki=1'], expectNoHorizontalOverflow)
    })
  })
})
