import type { Locator, Page } from '@playwright/test'
import type { StaffInbox } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/**
 * Yönetim paneli iskeleti ve Genel bakış (karar #78): bildirim zilinin "yeni" mantığı, Genel bakış sayılarının
 * süzülmüş listeyle tutması, daraltılabilir yan menü, panel teması (yalnız yönetimde) ve üst çubuktaki konum yolu.
 * Testler sırayla koşar (workers: 1); sayılar sunucudan okunup ekranla karşılaştırılır.
 */

const bell = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^Bildirimler/ })
const side = (page: Page) => page.locator('#yonetim-menu')
/**
 * Öğenin gölgesindeki `spread` px'lik halkanın (hap kenarı 1 px, odak halkası 2 px) arkasındaki zemine kontrastı (WCAG 1.4.11
 * için en az 3). Halkanın saydamlığı zemine karıştırılır: görünmez halka 1:1 verir. Zemin: `'box'` öğenin içinde durduğu kutu,
 * verilmezse yönetimin gri zemini.
 */
const ringContrast = (el: Locator, spread: number, backdrop: 'canvas' | 'box' = 'canvas') =>
  el.evaluate(
    (node, [spread, backdrop]) => {
      const cv = document.createElement('canvas')
      cv.width = cv.height = 1
      const cx = cv.getContext('2d', { willReadFrequently: true })!
      const rgba = (c: string) => {
        cx.clearRect(0, 0, 1, 1)
        cx.fillStyle = '#000'
        cx.fillStyle = c
        cx.fillRect(0, 0, 1, 1)
        return [...cx.getImageData(0, 0, 1, 1).data]
      }
      const lum = (c: number[]) => {
        const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
      }
      const shadow = getComputedStyle(node).boxShadow
      const layer = shadow.split(/,(?![^(]*\))/).find((l) => l.includes(`0px 0px 0px ${spread}px`))
      if (!layer) return 0
      const ring = rgba(
        layer
          .replace(/\s*-?[\d.]+px/g, '')
          .replace('inset', '')
          .trim(),
      )
      const behind = backdrop === 'box' ? node.closest('.admin-box') : document.querySelector('.admin-shell')
      const back = rgba(getComputedStyle(behind!).backgroundColor)
      const a = ring[3] / 255
      const mix = ring.map((v, i) => v * a + back[i] * (1 - a))
      const [hi, lo] = [lum(mix), lum(back)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    },
    [spread, backdrop] as const,
  )
const inbox = async (page: Page) => (await (await page.request.get('/api/v1/admin/inbox')).json()) as StaffInbox

test.describe('yönetici', () => {
  test.use({ storageState: sessionFile('admin') })

  test('zil: rozet yalnız yeni işi sayar, açınca söner ve yenileyince geri gelmez; yeni ilan gelince yeniden yanar', async ({
    page,
    createListing,
  }) => {
    await page.goto('/yonetim')
    // Önceki işler görülsün: zil açılınca rozet söner
    await bell(page).click()
    await expect(page.getByRole('menuitem', { name: 'Yönetim paneline git' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(bell(page)).toHaveAccessibleName('Bildirimler: yeni iş yok')
    // Sunucuda saklanır: sayfa yenilense de (başka bilgisayarda da) geri gelmez
    await page.reload()
    await expect(bell(page)).toHaveAccessibleName('Bildirimler: yeni iş yok')

    // Yeni ilan gelir: rozet yeniden yanar, menüde "1 yeni" yazar; bekleyen sayısı yan menüde durur
    const tag = uniq()
    await createListing({ title: `Zil denemesi ${tag}`, to: 'PENDING_REVIEW' })
    await page.reload()
    await expect(bell(page)).toHaveAccessibleName('Bildirimler: 1 yeni iş')
    await bell(page).click()
    await expect(page.getByRole('menuitem', { name: /ilan onay bekliyor/ })).toContainText('1 yeni')
    await page.keyboard.press('Escape')
    await expect(bell(page)).toHaveAccessibleName('Bildirimler: yeni iş yok')
    const pending = (await inbox(page)).listings!.pending
    await expect(side(page).getByRole('link', { name: /^İlanlar/ })).toHaveAccessibleName(
      new RegExp(`^İlanlar ?, ${pending} onay bekleyen ilan$`),
    )
  })

  test('zil veri gelmeden açılırsa: menü açıkken gelen ilk yanıt görülmüş sayılır; erken kapanırsa sayılmaz', async ({
    page,
    createListing,
  }) => {
    await createListing({ title: `Geç zil ${uniq()}`, to: 'PENDING_REVIEW' })
    const seenPosts: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().endsWith('/api/v1/admin/inbox/seen')) seenPosts.push(r.url())
    })
    // Zilin sayımı geç gelsin
    await page.route('**/api/v1/admin/inbox', async (route) => {
      if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500))
      await route.continue()
    })

    // Erken kapanış: yanıt gelmeden menü kapanır → görülme kaydı GÖNDERİLMEZ, rozet yanık kalır
    await page.goto('/yonetim')
    await bell(page).click()
    await expect(page.getByRole('menu')).toContainText('Yükleniyor')
    await page.keyboard.press('Escape')
    await expect(bell(page)).toHaveAccessibleName(/^Bildirimler: \d+ yeni iş$/)
    expect(seenPosts).toHaveLength(0)

    // Açık kalır: yanıt gelince bir kez kaydedilir, rozet söner
    await page.reload()
    await bell(page).click()
    await expect(page.getByRole('menu')).toContainText('Yükleniyor')
    await expect(page.getByRole('menuitem', { name: /ilan onay bekliyor/ })).toContainText('yeni')
    await expect.poll(() => seenPosts.length).toBe(1)
    await page.keyboard.press('Escape')
    await expect(bell(page)).toHaveAccessibleName('Bildirimler: yeni iş yok')
  })

  test('Genel bakış: kuyruk sayısı İlanlar ekranındaki "Onay bekleyen" sayısıyla aynı; sayılar süzülmüş listeye götürür', async ({
    page,
    createListing,
  }) => {
    await createListing({ title: `Kuyruk sayısı ${uniq()}`, to: 'PENDING_REVIEW' })
    await page.goto('/yonetim')
    const pending = (await inbox(page)).listings!.pending
    const queue = page.getByRole('region', { name: 'Onay bekleyen ilanlar' })
    await expect(queue.getByRole('heading', { level: 2 })).toHaveText(`Onay bekleyen ilanlar${pending}`)
    await queue.getByRole('link', { name: 'Bütün kuyruk' }).click()
    await expect(page).toHaveURL('/yonetim/ilanlar')
    await expect(page.getByRole('link', { name: /^Onay bekleyen/ })).toContainText(String(pending))

    // "İncelemeye başla" kuyruğun en eskisini açar
    await page.goto('/yonetim')
    await queue.getByRole('link', { name: 'İncelemeye başla' }).click()
    await expect(page).toHaveURL(/\/yonetim\/ilanlar\/[0-9a-f-]{36}$/)

    // Hesaplar bölümündeki satır ilgili sekmeyi açar
    await page.goto('/yonetim')
    await page.getByRole('link', { name: /^Askıda/ }).click()
    await expect(page).toHaveURL('/yonetim/kullanicilar?durum=askida')
  })

  test('ilan onaylanınca Genel bakış yenilenince bekleyen bir azalır, yayındaki bir artar', async ({ page, createListing }) => {
    const l = await createListing({ title: `Onay sayısı ${uniq()}`, to: 'PENDING_REVIEW' })
    /** Genel bakış › İlanlar'daki "Yayında" sayısı (satır, süzülmüş listeye giden bağlantıdır) */
    const publishedCount = async () => {
      const text = await page.getByRole('main').locator('a[href="/yonetim/ilanlar?durum=yayinda"] .tabular-nums').last().innerText()
      return Number(text.replaceAll('.', ''))
    }
    await page.goto('/yonetim')
    const before = { pending: (await inbox(page)).listings!.pending, published: await publishedCount() }

    await page.goto(`/yonetim/ilanlar/${l.id}`)
    const decision = page.getByRole('form', { name: 'Karar' })
    await decision.getByRole('radio', { name: /^Onayla/ }).check()
    await decision.getByRole('checkbox', { name: 'Karardan sonra sıradaki ilanı aç' }).uncheck()
    await decision.getByRole('button', { name: /^Onayla( ve sıradakine geç)?$/ }).click()
    await expect(page.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()

    await page.goto('/yonetim')
    await expect.poll(publishedCount).toBe(before.published + 1)
    expect((await inbox(page)).listings!.pending).toBe(before.pending - 1)
    // Başlıkta sayı 0 iken yazılmaz
    const left = before.pending - 1
    await expect(page.getByRole('region', { name: 'Onay bekleyen ilanlar' }).getByRole('heading', { level: 2 })).toHaveText(
      `Onay bekleyen ilanlar${left > 0 ? left : ''}`,
    )
  })

  test('yan menü: ☰ ile daralır (içerik genişler), üzerine gelince içeriğin üstüne açılır; tercih hatırlanır', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    await page.goto('/yonetim')
    const main = page.locator('main')
    const wide = (await main.boundingBox())!.x
    await page.getByRole('button', { name: 'Menüyü daralt' }).click()
    await expect.poll(async () => Math.round((await side(page).boundingBox())!.width)).toBe(64)
    // Geçiş (0,2 sn) bitince içerik şeridin hemen yanından başlar
    await expect.poll(async () => Math.round((await main.boundingBox())!.x)).toBe(64)
    expect(wide).toBeGreaterThan(64 + 150)
    // Daralınca da bağlantıların adı okunur (ekran okuyucu, klavye)
    await expect(side(page).getByRole('link', { name: 'Kullanıcılar' })).toBeVisible()

    // Üzerine gelince açılır, içerik kaymaz
    await side(page).hover()
    await expect.poll(async () => Math.round((await side(page).boundingBox())!.width)).toBe(240)
    expect(Math.round((await main.boundingBox())!.x)).toBe(64)
    await page.mouse.move(900, 400)

    // Yenileyince dar kalır; tek harfli kısayol yok (WCAG 2.1.4), ☰ geri açar
    await page.reload()
    await expect.poll(async () => Math.round((await side(page).boundingBox())!.width)).toBe(64)
    await page.keyboard.press('[')
    await expect(page.getByRole('button', { name: 'Menüyü genişlet' })).toHaveAttribute('aria-expanded', 'false')
    await page.getByRole('button', { name: 'Menüyü genişlet' }).click()
    await expect.poll(async () => Math.round((await side(page).boundingBox())!.width)).toBe(240)
    await expect(page.getByRole('button', { name: 'Menüyü daralt' })).toHaveAttribute('aria-expanded', 'true')
  })

  test('yan menü kısa dizüstü ekranında kaydırmadan sığar (bütün bölümler görünür)', async ({ page }) => {
    for (const size of [
      { width: 1366, height: 657 },
      { width: 1280, height: 640 },
    ]) {
      await page.setViewportSize(size)
      await page.goto('/yonetim')
      const nav = page.locator('#yonetim-menu nav')
      await expect(nav.getByRole('link', { name: 'Ayarlar' })).toBeInViewport({ ratio: 1 })
      expect(await nav.evaluate((el) => el.scrollHeight - el.clientHeight), `${size.width}x${size.height}`).toBeLessThanOrEqual(0)
    }
  })

  test('koyu tema yalnız yönetimde: hesap menüsünden seçilir, siteye dönünce site açık kalır, yönetime dönünce yine koyu', async ({
    page,
  }) => {
    await page.goto('/yonetim')
    const html = page.locator('html')
    await expect(html).not.toHaveClass(/\bdark\b/)
    await side(page)
      .getByRole('button', { name: /^Hesap menüsü/ })
      .click()
    await page.getByRole('menuitemradio', { name: 'Koyu' }).click()
    await expect(html).toHaveClass(/\bdark\b/)
    await expect(page.getByRole('menuitemradio', { name: 'Koyu' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')

    await side(page).getByRole('link', { name: 'Siteye dön' }).click()
    await expect(page).toHaveURL('/')
    await expect(html).not.toHaveClass(/\bdark\b/)
    await page.goto('/yonetim')
    await expect(html).toHaveClass(/\bdark\b/)

    // Üst şeridin en sağındaki düğme tek dokunuşla geçer; çan onun solunda
    const banner = page.getByRole('banner')
    await banner.getByRole('button', { name: 'Açık temaya geç' }).click()
    await expect(html).not.toHaveClass(/\bdark\b/)
    const toggle = banner.getByRole('button', { name: 'Koyu temaya geç' })
    const bell = banner.getByRole('button', { name: /^Bildirimler/ })
    expect((await bell.boundingBox())!.x).toBeLessThan((await toggle.boundingBox())!.x)
    await toggle.click()
    await expect(html).toHaveClass(/\bdark\b/)
  })

  test('tema geçişi tek harekettir: öğeler ayrı ayrı canlanmaz, art arda basınca son seçim kalır; "hareketi azalt"ta da yumuşak geçer', async ({
    page,
  }) => {
    await page.goto('/yonetim')
    const html = page.locator('html')
    const theme = page.getByRole('banner').getByRole('button', { name: /temaya geç$/ })
    await expect(theme).toBeVisible()
    await page.evaluate(() => {
      const w = window as unknown as { gecis: number; renk: number }
      w.gecis = 0
      w.renk = 0
      const start = document.startViewTransition.bind(document)
      document.startViewTransition = ((cb: () => void) => {
        w.gecis++
        return start(cb)
      }) as typeof document.startViewTransition
      document.addEventListener('transitionrun', (ev) => {
        if (document.documentElement.classList.contains('admin-theme-switching') && ev.propertyName.includes('color')) w.renk++
      })
    })
    const counts = () =>
      page.evaluate(() => {
        const w = window as unknown as { gecis: number; renk: number }
        return { gecis: w.gecis, renk: w.renk }
      })

    await theme.click()
    await expect(html).toHaveClass(/\bdark\b/)
    await expect(html).not.toHaveClass(/admin-theme-switching/)
    // İmlecin altındaki düğmenin kendi hover geçişi sayılabilir; sayfanın öğeleri (yüzlerce) canlanmaz
    const first = await counts()
    expect(first.gecis).toBe(1)
    expect(first.renk).toBeLessThan(10)

    // Art arda üç kez: koyu → açık → koyu → açık; işaret sınıfı kalmaz
    await theme.evaluate(async (b: HTMLElement) => {
      for (let i = 0; i < 3; i++) {
        b.click()
        await new Promise((r) => setTimeout(r, 60))
      }
    })
    await expect(html).not.toHaveClass(/admin-theme-switching/)
    await expect(html).not.toHaveClass(/\bdark\b/)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    const before = (await counts()).gecis
    await theme.click()
    await expect(html).toHaveClass(/\bdark\b/)
    expect((await counts()).gecis).toBe(before + 1)
  })

  test('yönetim görünümü yalnız yönetimde (karar #80, #93): beyaz içerik, açık nane yan menü, seçili öğe kayan hap, odak halkası görünür; site renkleri değişmez', async ({
    page,
  }) => {
    const bg = (sel: string) =>
      page
        .locator(sel)
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor)
    // Sitenin renk değişkenleri ve zemini yönetime girmeden önce (yönetimden dönünce aynı kalmalı)
    const siteColors = () =>
      page.evaluate(() => {
        const css = getComputedStyle(document.documentElement)
        const vars = ['--background', '--card', '--sidebar', '--sidebar-accent', '--border'].map((v) => css.getPropertyValue(v).trim())
        return [...vars, getComputedStyle(document.body).backgroundColor]
      })
    await page.goto('/')
    const before = await siteColors()

    await page.goto('/yonetim/ilanlar')
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    const canvas = await bg('.admin-shell')
    const card = await bg('main .admin-box')
    // Karar #93: içerik alanı sitenin zemininde (beyaz), kutular çizgiyle ayrılır; yan menü açık nane (karar #97) ve ince çizgiyle ayrılır
    expect(await bg('#yonetim-menu')).not.toBe(canvas)
    expect(await side(page).evaluate((el) => getComputedStyle(el.closest('.admin-side') ?? el).borderRightWidth)).toBe('1px')
    // Sayfa gövdesi de aynı zeminde (kısa sayfada / telefonda iskeletin altında şerit kalmaz)
    expect(await bg('body')).toBe(canvas)
    // Yönetimin değişkenleri yalnız iskelette: sitenin kökündeki yan menü değerleri yönetimdekinden farklı
    const shellVars = await page
      .locator('.admin-shell')
      .evaluate((el) => ['--sidebar', '--sidebar-accent'].map((v) => getComputedStyle(el).getPropertyValue(v).trim()))
    expect(before[2]).not.toBe(shellVars[0])
    expect(before[3]).not.toBe(shellVars[1])
    // Seçili menü öğesi ve seçili durum sekmesi: arkalarında kayan kutu rengi hap (bağlantının kendisi saydam)
    expect(await bg('#yonetim-menu .admin-nav-pill')).toBe(card)
    const tabs = page.getByRole('navigation', { name: 'İlan durumu' })
    expect(await tabs.locator('.admin-tabs-pill').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(card)
    expect(
      await tabs
        .locator('a:not([aria-current])')
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe(card)

    // Hap, klavye odak halkasını gizlemez (hap gölgesi yardımcı sınıfların altında kalır, WCAG 2.4.7)
    const activeTab = tabs.locator('a[aria-current="page"]')
    const shadow = () => activeTab.evaluate((el) => getComputedStyle(el).boxShadow)
    const resting = await shadow()
    await activeTab.focus()
    await expect(activeTab).toBeFocused()
    expect(await shadow()).not.toBe(resting)
    // Halka yalnız "var" değil, görünür: zemine karşı en az 3:1 (saydam halka geçemez)
    expect(await ringContrast(activeTab, 2)).toBeGreaterThanOrEqual(3)

    // Siteye dönünce yönetimin renkleri kalmaz: site değişkenleri ve zemini girmeden önceki gibi
    await side(page).getByRole('link', { name: 'Siteye dön' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.locator('.admin-shell')).toHaveCount(0)
    expect(await siteColors()).toEqual(before)
  })

  test('görünüm C erişilebilirlik (karar #80 denetimi): seçili sekme kalın ve 3:1 kenarlı, Genel bakış satırında görünür odak, telefonda son sekme solmaz; iki temada', async ({
    page,
  }) => {
    for (const theme of ['acik', 'koyu'] as const) {
      await page.goto('/yonetim')
      await page.evaluate((t) => localStorage.setItem('sepotto-panel-tema', t === 'koyu' ? 'dark' : 'light'), theme)
      await page.setViewportSize({ width: 1366, height: 800 })

      // Seçili sekme: odak başka yerdeyken de yazı kalın ve hap kenarı zemine karşı en az 3:1 (WCAG 1.4.11); menüdeki seçili öğe de
      await page.goto('/yonetim/ilanlar')
      await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
      const tabs = page.getByRole('navigation', { name: 'İlan durumu' })
      const active = tabs.locator('a[aria-current="page"]')
      const weight = (l: Locator) => l.evaluate((el) => Number(getComputedStyle(el).fontWeight))
      expect(await weight(active), theme).toBeGreaterThanOrEqual(600)
      expect(await weight(tabs.locator('a:not([aria-current])').first()), theme).toBeLessThan(600)
      // Karar #93: seçili hap ve menüdeki seçili kutu kayan öğelerdir (bağlantının arkasında): halka onlarda ölçülür
      expect(await ringContrast(tabs.locator('.admin-tabs-pill'), 1), theme).toBeGreaterThanOrEqual(3)
      expect(await ringContrast(side(page).locator('.admin-nav-pill'), 1), theme).toBeGreaterThanOrEqual(3)
      const listH1 = await page.locator('main h1').evaluate((el) => getComputedStyle(el).fontSize)

      // Genel bakış: sayı satırına Tab ile gelince kutunun içinde, kutuya karşı en az 3:1 halka; başlık ortak ölçüde
      await page.goto('/yonetim')
      const row = page.locator('main li a[href*="durum=aktif"]').first()
      await expect(row).toBeVisible()
      expect(await page.locator('main h1').evaluate((el) => getComputedStyle(el).fontSize), theme).toBe(listH1)
      await row.focus()
      await expect(row).toBeFocused()
      expect(await ringContrast(row, 2, 'box'), theme).toBeGreaterThanOrEqual(3)

      // Telefon: devamı varken sağ kenar solar, sona kaydırınca solma kalkar (son sekme tam kontrastla okunur)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/yonetim/ilanlar')
      const strip = page.getByRole('navigation', { name: 'İlan durumu' })
      const mask = () => strip.evaluate((el) => getComputedStyle(el).maskImage)
      await expect.poll(mask).not.toBe('none')
      await strip.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
      await expect.poll(mask).toBe('none')
      await strip.evaluate((el) => el.scrollTo({ left: 0 }))
      await expect.poll(mask).not.toBe('none')
    }

    // Windows Yüksek Karşıtlık gölgeleri siler: kutu ve seçili hap orada gerçek çizgiyle ayrışır
    await page.setViewportSize({ width: 1366, height: 800 })
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto('/yonetim/ilanlar')
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    for (const el of [
      page.locator('main .admin-box').first(),
      page.getByRole('navigation', { name: 'İlan durumu' }).locator('a[aria-current="page"]'),
    ]) {
      await expect
        .poll(() => el.evaluate((n) => [getComputedStyle(n).outlineStyle, getComputedStyle(n).outlineWidth]))
        .toEqual(['solid', '1px'])
    }
    // ...ve klavye odağı orada da görünür: gölge (ring) silinse de odaklanan öğe 2 px çizgi alır (sekme, seçili sekme, menü, Genel bakış satırı)
    const outline = (l: Locator) => l.evaluate((n) => [getComputedStyle(n).outlineStyle, getComputedStyle(n).outlineWidth])
    const strip = page.getByRole('navigation', { name: 'İlan durumu' })
    await page.keyboard.press('Tab') // klavye kipi: sonraki odaklar :focus-visible sayılır
    for (const el of [
      strip.getByRole('link', { name: /^Yayında/ }),
      strip.locator('a[aria-current="page"]'),
      side(page).getByRole('link', { name: /^Kategoriler/ }),
    ]) {
      await el.focus()
      await expect.poll(() => outline(el)).toEqual(['solid', '2px'])
    }
    await page.goto('/yonetim')
    const row = page.locator('main li a[href*="durum=aktif"]').first()
    await expect(row).toBeVisible()
    await page.keyboard.press('Tab')
    await row.focus()
    await expect.poll(() => outline(row)).toEqual(['solid', '2px'])
    // Telefon çekmecesi iskeletin dışında (gövdeye) açılır: oradaki bağlantıya da gerçek Tab ile gelinince çizgi görünür
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Yönetim menüsünü aç' }).click()
    const drawerLink = page.locator('.admin-sheet').getByRole('link', { name: /^Kategoriler/ })
    await expect(drawerLink).toBeVisible()
    for (let i = 0; i < 20 && !(await drawerLink.evaluate((n) => n === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(drawerLink).toBeFocused()
    await expect.poll(() => outline(drawerLink)).toEqual(['solid', '2px'])
  })

  test('ilan inceleme: geniş ekranda kayan sağ sütun kutuların kenarını kırpmaz (karar #80 denetimi)', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Kenar denemesi ${uniq()}`, to: 'PENDING_REVIEW' })
    await page.setViewportSize({ width: 1366, height: 800 })
    await page.goto(`/yonetim/ilanlar/${listing.id}`)
    const aside = page.getByRole('complementary', { name: 'Karar ve satıcı' })
    await expect(aside.locator('.admin-box').first()).toBeVisible()
    // Kutunun dışa çizilen 1 px kenarı kaydırma alanının içinde kalmalı (sol, sağ ve üstte en az 1 px pay)
    const gap = await aside.evaluate((el) => {
      const a = el.getBoundingClientRect()
      const b = el.querySelector('.admin-box')!.getBoundingClientRect()
      return Math.min(b.left - a.left, a.right - b.right, b.top - a.top)
    })
    expect(gap).toBeGreaterThanOrEqual(1)
  })

  test('konum yolu üst çubukta; telefonda yerine bir üst sayfaya geri bağlantısı', async ({ page }) => {
    // Eski adres yeni işlem geçmişine gider (karar #94); konum yolu üç basamaklı bir sayfada denenir
    await page.goto('/yonetim/kullanicilar/islem-gecmisi')
    await expect(page).toHaveURL('/yonetim/islem-gecmisi')
    const { accounts } = runData()
    const res = await page.request.get(`/api/v1/admin/users?q=${encodeURIComponent(accounts.owner.email)}`)
    const ownerId = ((await res.json()) as { items: { id: string }[] }).items[0].id
    await page.goto(`/yonetim/kullanicilar/${ownerId}`)
    const crumb = page.getByRole('banner').getByRole('navigation', { name: 'Konum' })
    await expect(crumb).toHaveText(`Yönetim/Kullanıcılar/${fullName(accounts.owner)}`)
    await expect(page.locator('main').getByRole('navigation', { name: 'Konum' })).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(crumb).toBeHidden()
    await page.locator('main').getByRole('link', { name: 'Kullanıcılar' }).click()
    await expect(page).toHaveURL('/yonetim/kullanicilar')
  })
})

test.describe('yönetici · kullanıcılar (karar #78)', () => {
  test.use({ storageState: sessionFile('admin') })

  /** Üyenin detayını listeden aç (e-postayla ara) */
  const openMember = async (page: Page) => {
    const owner = runData().accounts.owner
    await page.goto(`/yonetim/kullanicilar?durum=aktif&ara=${encodeURIComponent(owner.email)}`)
    await page
      .getByRole('region', { name: 'Kullanıcı listesi' })
      .getByRole('link', { name: new RegExp(fullName(owner)) })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: fullName(owner) })).toBeVisible()
    return owner
  }

  test('detaydaki "İlanları" yalnız o hesabın bütün ilanlarını açar (hesap kimliğiyle; Tümü sekmesi)', async ({ page, createListing }) => {
    const tag = uniq()
    await createListing({ title: `Sahibin ilanı ${tag}`, to: 'PENDING_REVIEW' })
    await createListing({ title: `Başkasının ilanı ${tag}`, to: 'PENDING_REVIEW', owner: 'other' })
    const owner = await openMember(page)
    await page.getByRole('link', { name: `${fullName(owner)} hesabının ilanları` }).click()
    await expect(page).toHaveURL(
      (url) => url.pathname === '/yonetim/ilanlar' && !!url.searchParams.get('sahip') && url.searchParams.get('durum') === 'tumu',
    )
    await expect(page.getByRole('link', { name: `Yalnız: ${fullName(owner)} Hesap süzgecini kaldır` })).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(`Sahibin ilanı ${tag}`) })).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(`Başkasının ilanı ${tag}`) })).toHaveCount(0)
  })

  test('askıya alma penceresinde hazır gerekçe kutuya yazılır; vazgeçince hesap değişmez', async ({ page }) => {
    await openMember(page)
    await page.getByRole('button', { name: 'Askıya Al' }).click()
    const dialog = page.getByRole('dialog', { name: 'Hesabı askıya al' })
    await expect(dialog.getByText('açık oturumları hemen kapanır')).toBeVisible()
    await dialog.getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: 'Kurallara aykırı ilan paylaşımı.' }).click()
    const reason = dialog.getByRole('textbox', { name: /Askı gerekçesi/ })
    await expect(reason).toHaveValue('Kurallara aykırı ilan paylaşımı.')
    await expect(reason).toBeFocused()
    await dialog.getByRole('button', { name: 'Vazgeç' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('heading', { level: 1 }).locator('..').getByText('Aktif', { exact: true })).toBeVisible()
  })

  test('kullanıcı listesinde J / K yalnız bir satırdayken gezer (başka yerde odağı taşımaz), Enter hesabı açar', async ({ page }) => {
    await page.goto('/yonetim/kullanicilar?durum=tumu')
    const rows = page.getByRole('region', { name: 'Kullanıcı listesi' }).locator('a[data-row]')
    await expect(rows.first()).toBeVisible()
    // Odak üst şeritteyken J hiçbir şey yapmaz (WCAG 2.1.4: tek harfli kısayol yalnız ilgili bileşende)
    await bell(page).focus()
    await page.keyboard.press('j')
    await expect(bell(page)).toBeFocused()
    await rows.nth(0).focus()
    await page.keyboard.press('j')
    await expect(rows.nth(1)).toBeFocused()
    await page.keyboard.press('k')
    await expect(rows.nth(0)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/yonetim\/kullanicilar\/[0-9a-f-]{36}$/)
  })
})

test.describe('yönetici · araçlar (karar #93)', () => {
  test.use({ storageState: sessionFile('admin') })

  test('Ctrl+K her yerden arar: ilan, kişi ve sayfa; oklarla seçilir, Enter açar', async ({ page, createListing }) => {
    const title = `Arama paleti ${uniq()}`
    await createListing({ title, to: 'PUBLISHED' })
    const member = runData().accounts.other
    await page.goto('/yonetim/kategoriler')
    await expect(page.getByRole('heading', { level: 1, name: 'Kategoriler' })).toBeVisible()

    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: 'Yönetimde ara' })
    const box = palette.getByRole('combobox')
    await expect(box).toBeFocused()
    // Boşken sayfalar listelenir
    await expect(palette.getByRole('option', { name: /^Siparişler/ })).toBeVisible()

    await box.fill(title)
    const hit = palette.getByRole('option', { name: new RegExp(title) })
    await expect(hit).toBeVisible()
    await expect(palette.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(palette).toBeHidden()
    await expect(page).toHaveURL(/\/yonetim\/ilanlar\/[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(title)

    // Kişi e-postasıyla; üst çubuktaki "Ara" düğmesi de açar
    await page.getByRole('banner').getByRole('button', { name: /^Ara/ }).first().click()
    await palette.getByRole('combobox').fill(member.email)
    await palette.getByRole('option', { name: new RegExp(fullName(member)) }).click()
    await expect(page).toHaveURL(/\/yonetim\/kullanicilar\/[0-9a-f-]{36}$/)

    // Sayfa adıyla; Esc kapatır
    await page.keyboard.press('Control+k')
    await palette.getByRole('combobox').fill('işlem geç')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL('/yonetim/islem-gecmisi')
    await page.keyboard.press('Control+k')
    await page.keyboard.press('Escape')
    await expect(palette).toBeHidden()
  })

  test('"Hareketi azalt" açıkken yönetimde hareket yok: sayfa ve kayan haplar anında yerinde (WCAG 2.3.3)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/yonetim/ilanlar')
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    const durations = await page.evaluate(() =>
      ['main > div > *', '.admin-tabs-pill', '.admin-nav-pill'].map((sel) => {
        const cs = getComputedStyle(document.querySelector(`.admin-shell ${sel}`)!)
        return Math.max(parseFloat(cs.animationDuration) || 0, ...cs.transitionDuration.split(',').map((d) => parseFloat(d) || 0))
      }),
    )
    for (const d of durations) expect(d).toBeLessThan(0.01)
  })

  test('"?" kısayolları gösterir (yazı alanındayken açılmaz); sekme başlığında bekleyen iş sayısı', async ({ page }) => {
    await page.goto('/yonetim/ilanlar')
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    await page.getByRole('search').getByRole('textbox').first().focus()
    await page.keyboard.press('Shift+Slash')
    await expect(page.getByRole('dialog', { name: 'Kısayollar' })).toHaveCount(0)
    await page.locator('main h1').click()
    await page.keyboard.press('?')
    const keys = page.getByRole('dialog', { name: 'Kısayollar' })
    await expect(keys).toContainText('Her yerden ara')
    await page.keyboard.press('Escape')
    await expect(keys).toBeHidden()

    const n = await inbox(page).then((b) => b.listings!.pending + b.reports!.open + (b.requests?.open ?? 0) + (b.orders?.attention ?? 0))
    if (n > 0) await expect(page).toHaveTitle(new RegExp(`^\\(${n}\\) `))
    else await expect(page).not.toHaveTitle(/^\(\d+\) /)
    // Siteye dönünce sayı kalkar
    await page.goto('/')
    await expect(page).not.toHaveTitle(/^\(\d+\) /)
  })
})

test.describe('moderatör', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('Ctrl+K moderatöre sipariş ve kişi aramaz, yalnız yetkili sayfaları listeler', async ({ page }) => {
    await page.goto('/yonetim')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.keyboard.press('Control+k')
    const palette = page.getByRole('dialog', { name: 'Yönetimde ara' })
    await expect(palette.getByRole('option', { name: /^İlanlar/ })).toBeVisible()
    await expect(palette.getByRole('option', { name: /^Siparişler/ })).toHaveCount(0)
    await expect(palette.getByRole('option', { name: /^Kullanıcılar/ })).toHaveCount(0)
    const res = await page.request.get(`/api/v1/admin/search?q=${encodeURIComponent(runData().accounts.other.email)}`)
    expect(res.status()).toBe(200)
    const body = (await res.json()) as { orders: unknown[]; users: unknown[] }
    expect(body.orders).toEqual([])
    expect(body.users).toEqual([])
  })

  test('zilde hesap talebi yok; Genel bakışta yalnız ilan kuyruğu ve ilanlar', async ({ page }) => {
    await page.goto('/yonetim')
    expect((await inbox(page)).requests).toBeNull()
    await expect(page.getByRole('region', { name: 'Onay bekleyen ilanlar' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Hesaplar' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /^Doğrulama bekleyen/ })).toHaveCount(0)
  })
})
