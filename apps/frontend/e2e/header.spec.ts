import type { Page } from '@playwright/test'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * Üst menü (karar #61; geniş ekranda iki katlı kapsül, karar #76): her hedefin tek yeri var; kategoriler fareyle, klavyeyle ve
 * dokunarak açılır; arama odak modu ve önerileri; kaydırınca kategori katı katlanır. Telefon çekmecesi ve telefonda arama mobile.spec'te.
 */
const banner = (page: Page) => page.getByRole('banner')
const bar = (page: Page) => page.getByRole('navigation', { name: 'Kategoriler' })
const category = (page: Page) => bar(page).getByRole('link', { name: runData().category.parentName, exact: true })
const child = (page: Page) => bar(page).getByRole('link', { name: runData().category.children.kitap.name, exact: true })
const account = (page: Page) => banner(page).getByRole('button', { name: /^Hesap menüsü/ })
const searchBox = (page: Page) => banner(page).getByRole('searchbox', { name: 'İlanlarda ara' }).filter({ visible: true })
const searchForm = (page: Page) => banner(page).getByRole('search').filter({ visible: true })
const suggestions = (page: Page, name: string) => searchForm(page).getByRole('region', { name })
const panel = (page: Page) => page.locator('.category-panel')
/** Sayfanın boş bir yeri: fare menüden uzaklaşır */
const moveAway = (page: Page) => page.mouse.move(640, 850)
/** Telefon düzeninde (768 px ya da büyük yazıda 48em altı) hesap menüsü ve İlan Ver alt çubuktadır (karar #68) */
const bottomNav = (page: Page) => page.getByRole('navigation', { name: 'Alt menü' })
const accountAnywhere = async (page: Page) =>
  (await bottomNav(page).isVisible()) ? bottomNav(page).getByRole('button', { name: /^Hesabım/ }) : account(page)
const postAdAnywhere = async (page: Page) =>
  ((await bottomNav(page).isVisible()) ? bottomNav(page) : banner(page)).getByRole('link', { name: 'İlan Ver' })
/** Kapsülün alt katının (kategoriler) yüksekliği: kayınca 0'a iner */
const categoryRow = (page: Page) => page.locator('.site-capsule-cats').evaluate((el) => Math.round(el.getBoundingClientRect().height))

test.describe('üye', () => {
  // Geniş ekran: test kategorisi (listede en son) satıra sığsın
  test.use({ storageState: sessionFile('owner'), viewport: { width: 1800, height: 900 } })

  for (const width of [1366, 820, 360]) {
    test(`${width} px: aynı bağlantı iki yerde yok; İlanlarım ve Profilim yalnız hesap menüsünde`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/ilanlar')
      const phone = width < 768
      await expect(bottomNav(page)).toBeVisible({ visible: phone })
      const accountButton = await accountAnywhere(page)
      await expect(accountButton).toBeVisible()
      await expect(await postAdAnywhere(page)).toBeInViewport({ ratio: 1 })

      // Üst menü ve (telefonda) alt çubuk birlikte: ikisinde aynı adres olmaz
      const visible = await page
        .locator('header, nav[aria-label="Alt menü"]')
        .getByRole('link')
        .evaluateAll((links) =>
          links.filter((a) => a.checkVisibility({ visibilityProperty: true })).map((a) => a.getAttribute('href')),
        )
      await accountButton.click()
      const items = page.getByRole('menuitem')
      await expect(items.filter({ hasText: 'İlanlarım' })).toHaveCount(1)
      const inMenu = await items.evaluateAll((links) => links.map((a) => a.getAttribute('href')).filter(Boolean))
      expect(inMenu).toEqual(['/profilim', '/ilanlarim', '/siparislerim', '/satislarim'])
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toBeHidden()

      let inDrawer: (string | null)[] = []
      // Tablette üstteki hamburger, telefonda alt çubuktaki Kategoriler açar; ikisi aynı anda görünmez
      const menuButton = phone
        ? bottomNav(page).getByRole('button', { name: 'Kategoriler' })
        : banner(page).getByRole('button', { name: 'Menüyü aç' })
      if (phone) await expect(banner(page).getByRole('button', { name: 'Menüyü aç' })).toBeHidden()
      if (await menuButton.isVisible()) {
        await menuButton.click()
        const drawer = page.getByRole('dialog', { name: 'Menü' })
        await expect(drawer).toBeVisible()
        inDrawer = await drawer.getByRole('link').evaluateAll((links) => links.map((a) => a.getAttribute('href')))
        expect(inDrawer).toContain('/ilanlar')
      }
      // Ana sayfa yalnız logoda (telefonda bir de alt çubukta); onun dışında hiçbir adres tekrar etmez
      expect(inDrawer).not.toContain('/')
      const all = [...visible, ...inMenu, ...inDrawer].filter((href) => href !== '/')
      expect(all.length, all.join(' ')).toBe(new Set(all).size)
    })
  }

  test('bildirim simgesi "yakında" der, bir yere gitmez; Mesajlar ve Sepetim çalışır', async ({ page }) => {
    for (const name of ['Bildirimler']) {
      // Her simge temiz sayfada: önceki bildirim sağ üstte simgelerin üstünde durmasın
      await page.goto('/ilanlar')
      const button = banner(page).getByRole('button', { name: `${name} (yakında)` })
      await expect(button).toBeVisible()
      await expect(button).toBeDisabled()
      await button.click({ force: true })
      await expect(page).toHaveURL('/ilanlar')
      // Dokunmatik ekranda ipucu çıkmaz: tıklayınca kısa bildirim nedenini söyler
      await expect(page.getByText(`${name} çok yakında açılacak.`)).toBeVisible()
    }
    await banner(page).getByRole('link', { name: /^Mesajlar/ }).click()
    await expect(page).toHaveURL('/mesajlar')
    await expect(banner(page).getByRole('link', { name: /^Mesajlar/ })).toHaveAttribute('aria-current', 'page')
    await banner(page).getByRole('link', { name: /^Sepetim/ }).click()
    await expect(page).toHaveURL('/sepetim')
    await expect(banner(page).getByRole('link', { name: /^Sepetim/ })).toHaveAttribute('aria-current', 'page')
  })

  test('Favorilerim simgesi Favorilerim sayfasına götürür ve orada seçili görünür', async ({ page }) => {
    await page.goto('/ilanlar')
    await banner(page).getByRole('link', { name: 'Favorilerim' }).click()
    await expect(page).toHaveURL('/favorilerim')
    await expect(banner(page).getByRole('link', { name: 'Favorilerim' })).toHaveAttribute('aria-current', 'page')
  })

  test('hesap: fareyle gelince açılır, tıklayınca kapanmaz, uzaklaşınca kapanır; ad menüde yazar', async ({ page }) => {
    await page.goto('/ilanlar')
    const { firstName, lastName } = runData().accounts.owner
    await account(page).hover()
    const menu = page.getByRole('menu')
    await expect(menu).toContainText(`${firstName} ${lastName}`)
    await account(page).click()
    await expect(menu).toBeVisible()
    await menu.getByRole('menuitem', { name: 'Profilim' }).hover()
    await page.waitForTimeout(500) // kapanma beklemesinden uzun
    await expect(menu).toBeVisible()
    await moveAway(page)
    await expect(menu).toBeHidden()

    // Klavyeyle: açılır, Esc odağı geri verir
    await account(page).focus()
    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(account(page)).toBeFocused()
  })

  test('hesap: kullanıcı yazı yazarken fare üstünden geçerse odak çalınmaz', async ({ page, createListing }) => {
    // İlanlarım'ın arama kutusu hiç ilanı olmayanda gizli (boş ekran): bu test tek başına çalışsa da bir ilan olsun
    await createListing({ title: `Odak denemesi ${uniq()}` })
    await page.goto('/ilanlarim')
    const box = page.getByRole('main').getByRole('searchbox', { name: /İlanlarımda ara/ })
    await box.fill('bis')
    await account(page).hover()
    await page.waitForTimeout(400)
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(box).toBeFocused()
  })

  test('kategoriler: üzerine gelince açılır, uzaklaşınca kapanır; ad kategoriye, alt kategori kendi sayfasına gider', async ({ page }) => {
    await page.goto('/ilanlar')
    await expect(bar(page).getByRole('link', { name: 'Tüm ilanlar' })).toHaveAttribute('aria-current', 'page')

    await category(page).hover()
    await expect(child(page)).toBeVisible()
    await expectNoHorizontalOverflow(page, 'açık kategori paneli')
    await moveAway(page)
    await expect(child(page)).toBeHidden()

    const { parentName, children } = runData().category
    await category(page).hover()
    await child(page).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(children.kitap.name) // başlık alt kategori, ana kategori konum yolunda (karar #71)
    await expect(child(page)).toBeHidden()
    await expect(category(page)).toHaveAttribute('aria-current', 'true')

    await moveAway(page)
    await category(page).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(parentName)
    await expect(category(page)).toHaveAttribute('aria-current', 'page')
  })

  test('panel yumuşak açılır ("animasyonları azalt" ayarında da); yandaki kategoriye geçince yeniden açılmaz', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/ilanlarim')
    // Açılışta üst menünün geçişleri sayfa sakinleşene kadar kapalı (karar #85, `html[data-booting]`)
    await expect(page.locator('html')).not.toHaveAttribute('data-booting')
    await category(page).hover()
    await expect(panel(page)).toHaveAttribute('data-state', 'open')
    const durations = await panel(page).evaluate((el) => getComputedStyle(el).transitionDuration)
    expect(parseFloat(durations)).toBeGreaterThan(0.2)
    await page.waitForTimeout(700) // açılış bitsin

    // Geçiş sırasında panelin görünen yüzü hiç küçülmez (her karede ölçülür)
    const clips = panel(page).evaluate(
      (el) =>
        new Promise<string[]>((resolve) => {
          const seen = new Set<string>()
          const start = performance.now()
          const tick = () => {
            seen.add(getComputedStyle(el).clipPath)
            if (performance.now() - start < 600) requestAnimationFrame(tick)
            else resolve([...seen])
          }
          tick()
        }),
    )
    await bar(page).getByRole('link', { name: 'Elektronik', exact: true }).hover()
    await expect(bar(page).getByRole('link', { name: 'Tüm Elektronik ilanları' })).toBeVisible()
    expect(await clips).toHaveLength(1)
  })

  test('panelde kategorinin yayındaki son ilanları; onay bekleyen görünmez, ilan yoksa İlan Ver önerilir', async ({ page, createListing }) => {
    const l = await createListing({ title: `Panel ilanı ${uniq()}`, price: 1750 })
    const pending = await createListing({ title: `Bekleyen panel ilanı ${uniq()}`, to: 'PENDING_REVIEW' })
    await page.goto('/ilanlarim')
    await category(page).hover()
    const card = bar(page).getByRole('link', { name: new RegExp(l.title) })
    await expect(card).toContainText('1.750 TL')
    await expect(bar(page).getByText(pending.title)).toHaveCount(0)
    await card.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title)

    await page.route('**/api/v1/listings/home', (route) => route.fulfill({ json: { shelves: [], counts: {}, covers: {} } }))
    await page.goto('/ilanlarim')
    await moveAway(page)
    await category(page).hover()
    await expect(panel(page).getByText('Bu kategoride henüz ilan yok.')).toBeVisible()
    // Sayı yoksa alt kategoriler soluk ve "—"
    await expect(panel(page).getByRole('link', { name: runData().category.children.kitap.name, exact: true })).toContainText('—')
    await bar(page).getByRole('link', { name: 'İlk ilanı sen ver' }).click()
    await expect(page).toHaveURL('/ilan-ver')
  })

  test('"Bu kategoride" kısa yolları ve satırdaki Sıfır ürünler / İkinci el İlan Ara’yı hazır filtreyle açar', async ({ page }) => {
    await page.goto('/ilanlarim')
    await category(page).hover()
    await panel(page).getByRole('link', { name: 'Sıfır ürünler' }).click()
    await expect(page).toHaveURL(/\/ilanlar\?kategori=[0-9a-f-]+&durum=sifir$/)
    await moveAway(page)
    await category(page).hover()
    await panel(page).getByRole('link', { name: '1.000 TL ve altı' }).click()
    await expect(page).toHaveURL(/\/ilanlar\?kategori=[0-9a-f-]+&max=1000$/)
    // Satırın sonundaki kısa yol: seçiliyken o sayfada olduğu belli
    // Panel de kategori menüsünün içinde (orada da "İkinci el" var): satırın kendisi ilk liste
    const row = bar(page).locator('ul').first()
    const used = row.getByRole('link', { name: 'İkinci el', exact: true })
    await used.click()
    await expect(page).toHaveURL('/ilanlar?durum=ikinci-el')
    await expect(used).toHaveAttribute('aria-current', 'page')
    await expect(row.getByRole('link', { name: 'Tüm ilanlar', exact: true })).not.toHaveAttribute('aria-current')
  })

  test('kategoriler klavyeyle: ok düğmesi açar, odak panele girer, sonra sıradaki öğeye geçer; Esc odağı geri verir', async ({ page }) => {
    await page.goto('/ilanlarim')
    await moveAway(page)
    const firstToggle = bar(page).locator('[data-category] button').first()
    const panelLinks = panel(page).locator('a')
    await bar(page).locator('[data-category] a').first().focus()
    await page.keyboard.press('Tab')
    await expect(firstToggle).toBeFocused()
    await expect(firstToggle).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Enter')
    await expect(firstToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(panelLinks.first()).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(firstToggle).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(panelLinks.first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(firstToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(firstToggle).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(panelLinks.first()).toBeFocused()
    await panelLinks.last().focus()
    await page.keyboard.press('Tab')
    await expect(bar(page).locator('[data-category]').nth(1).locator('a')).toBeFocused()
    await expect(firstToggle).toHaveAttribute('aria-expanded', 'false')
  })

  test('satıra sığmayan kategoriler "Daha fazla" altında; panel taşmaz, alçak ekranda kendi içinde kayar', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 320 })
    await page.goto('/ilanlarim')
    // Kapsülün alt katı geniş: deneme kategorileriyle satır dolmaz. Kategori çoğalınca olacağı gibi satırın yerini daraltırız
    // (sığan sayısı satırın iç boşluğunu da hesaba katar)
    await page.addStyleTag({ content: '.site-cats-clip > ul { padding-inline: 18rem !important; }' })
    await expect(bar(page).getByRole('button', { name: 'Daha fazla' })).toBeVisible()
    await expect(category(page)).toBeHidden()
    await bar(page).getByRole('button', { name: 'Daha fazla' }).hover()
    await expect(panel(page)).toHaveAttribute('data-state', 'open')
    await expectNoHorizontalOverflow(page, 'Daha fazla paneli @ 1024 px')
    // Testin kendi kategorisi (gerçek kategorilerde aynı adlı "Kitap" da var); panelde nerede durduğu kategori sayısına
    // bağlıdır: tekerlekle adım adım aşağı inilir, panel kendi içinde kayarak ona ulaşmalı
    const group = panel(page)
      .locator('.category-panel-content > div')
      .filter({ has: page.getByRole('link', { name: runData().category.parentName, exact: true }) })
    const target = group.getByRole('link', { name: runData().category.children.kitap.name, exact: true })
    await page.mouse.move(400, 200)
    // Alçak ekranda panel kendi içinde kayar: tekerlek paneli kaydırır (sayfa değil), sonra başa dönülür
    const scrollTop = () => panel(page).evaluate((el) => el.scrollTop)
    // Panel açılırken alttan aşağı açılır (clip-path); henüz kırpılmış kısım fareyi almaz, tekerlek sayfaya gider.
    // İnsan da paneli açıldıktan sonra kaydırır: hareketin bitmesi beklenir
    await panel(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
    await page.mouse.wheel(0, 300)
    await expect.poll(scrollTop).toBeGreaterThan(0)
    await page.mouse.wheel(0, -2000)
    await expect.poll(scrollTop).toBe(0)
    await expect(async () => {
      // Önce bak, görünmüyorsa bir adım kaydır: hedef zaten görünürken kaydırıp onu geçmeyelim
      try {
        await expect(target).toBeInViewport({ ratio: 1, timeout: 300 })
      } catch (e) {
        await page.mouse.wheel(0, 120)
        throw e
      }
    }).toPass({ timeout: 10_000 })
    await target.click()
    const { parentName, children } = runData().category
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(children.kitap.name) // başlık alt kategori, ana kategori konum yolunda (karar #71)
    await expect(page.getByRole('navigation', { name: 'Konum' })).toContainText(parentName)
  })

  test('arama: tıklayınca odak modu açılır, Esc ve dışarı tıklama kapatır; dışarı tıklama alttaki bağlantıyı açmaz', async ({ page }) => {
    await page.goto('/')
    await expect(searchBox(page)).toBeVisible()
    const width = async () => (await searchForm(page).first().boundingBox())!.width
    const closed = await width()
    expect(closed, 'kutu açılışta kapsüldeki yerinde (tam genişlikten küçülerek gelmez)').toBeLessThan(400)
    await searchBox(page).click()
    await expect(suggestions(page, 'Kategorilerde gez').getByRole('link').first()).toBeVisible()
    await expect(suggestions(page, 'Yeni eklenenler')).toBeVisible()
    await expect(page.locator('header')).toHaveAttribute('data-searching')
    // Kutu büyür ve sayfanın ortasına gelir
    await expect.poll(width).toBeGreaterThan(closed * 2)
    const centre = async () => {
      const b = (await searchForm(page).first().boundingBox())!
      return Math.abs(b.x + b.width / 2 - 900)
    }
    await expect.poll(centre).toBeLessThan(12)
    await expectNoHorizontalOverflow(page, 'açık arama')

    await searchBox(page).fill('yarım kalan')
    await page.keyboard.press('Escape')
    await expect(page.locator('header')).not.toHaveAttribute('data-searching')
    await expect(searchBox(page)).toHaveValue('')
    await expect(searchBox(page)).toBeFocused()

    await searchBox(page).click()
    await expect(page.locator('header')).toHaveAttribute('data-searching')
    const link = page.getByRole('main').getByRole('link').first()
    const target = (await link.boundingBox())!
    await page.mouse.click(target.x + 4, target.y + target.height / 2)
    await expect(page.locator('header')).not.toHaveAttribute('data-searching')
    await expect(page).toHaveURL('/')
  })

  test('arama önerileri: yazılan kelimenin ilanları ve kategorileri; onay bekleyen ilan önerilmez', async ({ page, createListing }) => {
    const tag = `oneri${uniq()}`
    const l = await createListing({ title: `${tag} bisiklet`, price: 900 })
    const pending = await createListing({ title: `${tag} bekleyen`, to: 'PENDING_REVIEW' })
    await page.goto('/ilanlarim')
    await searchBox(page).click()
    await searchBox(page).fill(tag)
    const row = suggestions(page, 'İlanlar').getByRole('link', { name: new RegExp(l.title) })
    await expect(row).toContainText('900 TL')
    await expect(searchForm(page).getByText(pending.title)).toHaveCount(0)

    // Klavyeyle: aşağı ok öneriye, yukarı ok kutuya
    await page.keyboard.press('ArrowDown')
    await expect(row).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(searchBox(page)).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title)
    await expect(page.locator('header')).not.toHaveAttribute('data-searching')

    const { parentName } = runData().category
    await searchBox(page).click()
    await searchBox(page).fill(parentName.toLocaleLowerCase('tr'))
    await suggestions(page, 'Kategoriler').getByRole('link', { name: new RegExp(parentName) }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(parentName)

    // Ortak bilgisayar: arama geçmişi tutulmaz (karar #55)
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(tag)
  })

  test('arama: "/" kısayolu, sonuç yok, Enter ve bağlantı hatası', async ({ page, createListing }) => {
    await page.goto('/ilanlarim')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(searchBox(page)).toBeVisible()
    await page.keyboard.press('/')
    await expect(searchBox(page)).toBeFocused()
    await expect(searchBox(page)).toHaveValue('')
    const nothing = `yok${uniq()}`
    await searchBox(page).fill(nothing)
    await expect(suggestions(page, 'İlanlar')).toContainText('Bu kelimeyle eşleşen ilan yok.')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(`/ilanlar?q=${nothing}`)
    await expect(searchBox(page)).toHaveValue(nothing)

    // Yazı alanındayken "/" yazı olarak kalır (İlanlarım'ın arama kutusu hiç ilanı olmayanda gizli: bir ilan olsun)
    await createListing({ title: `Kısayol denemesi ${uniq()}` })
    await page.goto('/ilanlarim')
    const box = page.getByRole('main').getByRole('searchbox', { name: /İlanlarımda ara/ })
    await box.pressSequentially('a/b')
    await expect(box).toHaveValue('a/b')

    await page.route('**/api/v1/listings?*', (route) => route.abort())
    await searchBox(page).click()
    await searchBox(page).fill('telefon')
    await expect(suggestions(page, 'İlanlar')).toContainText('Öneriler yüklenemedi', { timeout: 15_000 })
  })

  test('geniş ekran: aşağı kayınca kapsül tek kata iner (arama ve simgeler görünür kalır), yukarı kayınca ve klavyeyle gelince açılır', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 500 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.poll(() => categoryRow(page)).toBeGreaterThan(30)
    await page.mouse.move(683, 350)
    await page.mouse.wheel(0, 700)
    await expect.poll(() => categoryRow(page)).toBeLessThanOrEqual(1)
    await expect(searchBox(page)).toBeInViewport()
    await expect(account(page)).toBeInViewport()
    await page.mouse.wheel(0, -150)
    await expect.poll(() => categoryRow(page)).toBeGreaterThan(30)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => categoryRow(page)).toBeLessThanOrEqual(1)
    // preventScroll: tarayıcı odak için sayfayı kaydırınca menü zaten açılır; burada menünün kendi kuralı ölçülür
    await bar(page).getByRole('link', { name: 'Tüm ilanlar' }).evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }))
    await expect.poll(() => categoryRow(page)).toBeGreaterThan(30)
  })

  test('geniş ekran: kapsülün rengi altındaki zemine göre (renkli bantta beyaz, beyaz içerikte açık nane); sayfa kaymaz', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 700 })
    const capsule = () => page.locator('.site-capsule').evaluate((el) => getComputedStyle(el).backgroundColor)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    // Vitrin (renkli bant) kapsülün altında: beyaz
    await expect.poll(capsule).toBe('oklch(1 0 0)')
    // Beyaz içerik: Yeni eklenenler bölümü kapsülün altında
    await page.getByRole('heading', { name: 'Yeni eklenenler' }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 40))
    await expect.poll(capsule).not.toBe('oklch(1 0 0)')
    // Satış şeridi de renkli bant
    await page.getByRole('heading', { name: /Kullanmadığın/ }).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY))
    await expect.poll(capsule).toBe('oklch(1 0 0)')
    // Kapsül sabit, yerini bir boşluk tutar: kategoriler katlanırken içerik yerinden oynamaz
    await page.goto('/ilanlarim')
    const title = page.getByRole('heading', { level: 1 })
    const top = async () => Math.round((await title.boundingBox())!.y + (await page.evaluate(() => window.scrollY)))
    const before = await top()
    await page.mouse.move(683, 400)
    await page.mouse.wheel(0, 400)
    await expect.poll(() => categoryRow(page)).toBeLessThanOrEqual(1)
    expect(await top()).toBe(before)
  })
})

test.describe('dokunmatik geniş ekran', () => {
  test.use({ storageState: sessionFile('owner'), hasTouch: true, isMobile: true, viewport: { width: 1800, height: 900 } })

  test('ok düğmesine dokununca açılır, dışarı dokununca kapanır; ada dokununca kategori açılır', async ({ page }) => {
    await page.goto('/ilanlarim')
    // Çubuktaki ilk kategori: kaç kategorinin satıra sığdığı gerçek kategori adlarına bağlıdır, ilki her zaman sığar
    const first = bar(page).locator('[data-category]').first()
    const name = (await first.getByRole('link').first().innerText()).trim()
    const firstChild = panel(page).getByRole('link').first()
    await first.getByRole('button', { name: `${name} alt kategorileri` }).tap()
    await expect(firstChild).toBeVisible()
    await page.touchscreen.tap(900, 850)
    await expect(firstChild).toBeHidden()
    await first.getByRole('link', { name, exact: true }).tap()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  })
})

test.describe('yönetici', () => {
  test.use({ storageState: sessionFile('admin') })

  test('zil çalışır; 320 px ve %150 yazıda zil, hesap ve İlan Ver ekrana sığar (telefonda hesap ve İlan Ver alt çubukta)', async ({ page }) => {
    // Fotoğrafsız sayfa: üst menü her sayfada aynı; 8 kez yenilenen ilan listesi fotoğraf istek sınırının (#51) payını tüketirdi
    await page.goto('/profilim')
    await banner(page).getByRole('button', { name: /^Bildirimler/ }).click()
    await expect(page.getByRole('menuitem', { name: 'Yönetim paneline git' })).toBeVisible()
    await page.keyboard.press('Escape')
    const cdp = await page.context().newCDPSession(page)
    for (const standard of [16, 24]) {
      await cdp.send('Page.setFontSizes', { fontSizes: { standard, fixed: 13 } })
      for (const width of [320, 360, 768, 1024]) {
        await page.setViewportSize({ width, height: 640 })
        await page.reload()
        // Zil oturum bilgisiyle gelir: o göründüğünde alt çubuk da kurulmuştur (hangi düzende olduğumuz belli)
        await expect(banner(page).getByRole('button', { name: /^Bildirimler/ })).toBeVisible()
        for (const item of [
          banner(page).getByRole('button', { name: /^Bildirimler/ }),
          await accountAnywhere(page),
          await postAdAnywhere(page),
        ]) {
          await expect(item).toBeInViewport({ ratio: 1 })
        }
        await expectNoHorizontalOverflow(page, `üst menü @ ${width} px, yazı ${standard}`)
      }
    }
  })
})
