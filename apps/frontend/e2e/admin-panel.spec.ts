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
/** Öğenin çizgisinin (`outline`: odak halkası, `line`: seçili sekmenin alt çizgisi) arkasındaki zemine kontrastı (WCAG 1.4.11: en az 3) */
const contrast = (el: Locator, part: 'outline' | 'line') =>
  el.evaluate((node, part) => {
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
    // Zemin: öğenin dışındaki ilk dolu renk
    let behind = node.parentElement!
    while (behind.parentElement && rgba(getComputedStyle(behind).backgroundColor)[3] < 255) behind = behind.parentElement
    const back = rgba(getComputedStyle(behind).backgroundColor)
    const line = rgba(part === 'outline' ? getComputedStyle(node).outlineColor : getComputedStyle(node, '::after').backgroundColor)
    const a = line[3] / 255
    const [hi, lo] = [lum(line.map((v, i) => v * a + back[i] * (1 - a))), lum(back)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
  }, part)
const outline = (l: Locator) => l.evaluate((n) => [getComputedStyle(n).outlineStyle, getComputedStyle(n).outlineWidth])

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

  test('Genel bakış: bekleyen işler tek kuyrukta, türüne göre daralır; sayılar menüyle ve süzülmüş listeyle aynı', async ({
    page,
    createListing,
  }) => {
    const title = `Kuyruk sayısı ${uniq()}`
    await createListing({ title, to: 'PENDING_REVIEW' })
    await page.goto('/yonetim')
    const { listings, reports, requests, orders, permissionRequests } = await inbox(page)
    const pending = listings!.pending
    const queue = page.getByRole('region', { name: 'Bekleyen işler' })
    const kinds = queue.getByRole('group', { name: 'İşin türü' })
    const total = pending + reports!.open + requests!.open + orders!.attention + permissionRequests!.open
    await expect(kinds.getByRole('button', { name: /^Hepsi/ })).toHaveText(`Hepsi ${total}`)
    await expect(kinds.getByRole('button', { name: /^Hepsi/ })).toHaveAttribute('aria-pressed', 'true')

    // Tür seçilince yalnız o işler kalır, altta o türün listesine giden bağlantı çıkar
    await kinds.getByRole('button', { name: /^İlan/ }).click()
    await expect(kinds.getByRole('button', { name: /^İlan/ })).toHaveText(`İlan ${pending}`)
    await expect(queue.locator('tbody tr').first()).toContainText('İlan onayı')
    await expect(queue.locator('tbody tr').filter({ hasNotText: 'İlan onayı' })).toHaveCount(0)
    await expect(queue).toContainText(`${pending} iş`)
    await queue.getByRole('link', { name: 'Bütün kuyruk' }).click()
    await expect(page).toHaveURL('/yonetim/ilanlar')
    await expect(page.getByRole('navigation', { name: 'İlan durumu' }).getByRole('link', { name: /^Onay bekleyen/ })).toContainText(String(pending))

    // "İncelemeye başla" kuyruğun en eskisini açar
    await page.getByRole('link', { name: 'İncelemeye başla' }).click()
    await expect(page).toHaveURL(/\/yonetim\/ilanlar\/[0-9a-f-]{36}$/)

    // Özet sayılar ve dağılım satırları süzülmüş listeyi açar
    await page.goto('/yonetim')
    const kpis = page.getByRole('group', { name: 'Özet' })
    await expect(kpis.getByRole('link', { name: /^Onay bekleyen ilan/ })).toHaveAttribute('href', '/yonetim/ilanlar')
    await expect(kpis.getByRole('link', { name: /^Karar bekleyen/ })).toHaveAttribute('href', '/yonetim/siparisler?dikkat=itiraz')
    await kpis.getByRole('link', { name: /^Kargo gecikti/ }).click()
    await expect(page).toHaveURL('/yonetim/siparisler?dikkat=gecikme')
    await page.goto('/yonetim')
    await page.getByRole('region', { name: 'İlanlar', exact: true }).getByRole('link', { name: /^Yayında/ }).click()
    await expect(page).toHaveURL('/yonetim/ilanlar?durum=yayinda')
  })

  test('ilan onaylanınca Genel bakış yenilenince bekleyen bir azalır, yayındaki bir artar', async ({ page, createListing }) => {
    const l = await createListing({ title: `Onay sayısı ${uniq()}`, to: 'PENDING_REVIEW' })
    /** Genel bakış › İlanlar'daki "Yayında" sayısı (satır, süzülmüş listeye giden bağlantıdır) */
    const publishedCount = async () => {
      const count = page.getByRole('region', { name: 'İlanlar', exact: true }).getByRole('link', { name: /^Yayında/ }).locator('b')
      await expect(count).toHaveText(/\d/)
      return Number((await count.innerText()).replaceAll('.', ''))
    }
    await page.goto('/yonetim')
    const before = { pending: (await inbox(page)).listings!.pending, published: await publishedCount() }

    await page.goto(`/yonetim/ilanlar/${l.id}`)
    const decision = page.getByRole('form', { name: 'Karar' })
    await decision.getByRole('radio', { name: /^Onayla/ }).check()
    await decision.getByRole('checkbox', { name: 'Sonrakine geç' }).uncheck()
    await decision.getByRole('button', { name: 'Onayla', exact: true }).click()
    await expect(page.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()

    await page.goto('/yonetim')
    await expect.poll(publishedCount).toBe(before.published + 1)
    expect((await inbox(page)).listings!.pending).toBe(before.pending - 1)
    await expect(page.getByRole('group', { name: 'İşin türü' }).getByRole('button', { name: /^İlan/ })).toHaveText(`İlan ${before.pending - 1}`)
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
      await expect.poll(() => nav.evaluate((el) => el.scrollHeight - el.clientHeight), `${size.width}x${size.height}`).toBeLessThanOrEqual(0)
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

  test("bildirim kutusu Windows'un değil sitenin temasına uyar: koyu panelde koyu, sitede açık", async ({ page, createListing }) => {
    const toaster = page.locator('[data-sonner-toaster]').filter({ has: page.locator('[data-sonner-toast]') })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.addInitScript(() => localStorage.setItem('sepotto-panel-tema', 'dark'))
    // Satır sınırına takılmış indirme: panelde bildirim çıkarmanın en kısa yolu
    await page.route('**/api/v1/admin/audit/export*', (r) => r.fulfill({ headers: { 'X-Export-Truncated': '1' }, body: 'x' }))
    await page.goto('/yonetim/islem-gecmisi')
    await page.getByRole('button', { name: 'CSV indir' }).click()
    await expect(toaster).toHaveAttribute('data-sonner-theme', 'dark')

    const l = await createListing({ title: `Bildirim teması ${uniq()}` })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto(`/ilan/${l.number}`)
    await page.getByRole('main').getByRole('button', { name: 'Favorilere ekle', exact: true }).first().click()
    await expect(page.getByText('Favorilerinize eklendi.')).toBeVisible()
    await expect(toaster).toHaveAttribute('data-sonner-theme', 'light')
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

  test('yönetim görünümü yalnız yönetimde (karar #105): koyu petrol yan menü, seçili öğe kayan kutu; site renkleri değişmez', async ({ page }) => {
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
    const menu = await bg('#yonetim-menu')
    expect(menu).not.toBe(canvas)
    // Sayfa gövdesi de aynı zeminde (kısa sayfada / telefonda iskeletin altında şerit kalmaz)
    expect(await bg('body')).toBe(canvas)
    // Yönetimin değişkenleri yalnız menüde: sitenin kökündeki yan menü değerleri yönetimdekinden farklı
    const menuVars = await side(page).evaluate((el) =>
      ['--sidebar', '--sidebar-accent'].map((v) => getComputedStyle(el).getPropertyValue(v).trim()),
    )
    expect(before[2]).not.toBe(menuVars[0])
    expect(before[3]).not.toBe(menuVars[1])
    // Seçili menü öğesinin arkasında kayan kutu; simgesi ve yazısı beyaz
    expect(await bg('#yonetim-menu .admin-nav-pill')).not.toBe(menu)
    const on = side(page).locator('a[aria-current="page"]')
    await expect(on).toHaveAccessibleName(/^İlanlar/)
    await expect(on.locator('svg')).toHaveCSS('color', 'rgb(255, 255, 255)')

    // Siteye dönünce yönetimin renkleri kalmaz: site değişkenleri ve zemini girmeden önceki gibi
    await side(page).getByRole('link', { name: 'Siteye dön' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.locator('.admin-shell')).toHaveCount(0)
    expect(await siteColors()).toEqual(before)
  })

  test('erişilebilirlik (karar #80 denetimi): seçili sekme kalın ve 3:1 çizgili, klavye odağı görünür, telefonda son sekme solmaz; iki temada', async ({
    page,
  }) => {
    for (const theme of ['acik', 'koyu'] as const) {
      await page.goto('/yonetim')
      await page.evaluate((t) => localStorage.setItem('sepotto-panel-tema', t === 'koyu' ? 'dark' : 'light'), theme)
      await page.setViewportSize({ width: 1366, height: 800 })

      // Seçili sekme: yazı kalın ve altındaki çizgi zemine karşı en az 3:1 (WCAG 1.4.11)
      await page.goto('/yonetim/ilanlar')
      await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
      const tabs = page.getByRole('navigation', { name: 'İlan durumu' })
      const active = tabs.locator('a[aria-current="page"]')
      const weight = (l: Locator) => l.evaluate((el) => Number(getComputedStyle(el).fontWeight))
      expect(await weight(active), theme).toBeGreaterThanOrEqual(600)
      expect(await weight(tabs.locator('a:not([aria-current])').first()), theme).toBeLessThan(600)
      expect(await contrast(active, 'line'), theme).toBeGreaterThanOrEqual(3)
      // Klavye odağı: 2 px çizgi, zemine karşı en az 3:1 (WCAG 2.4.7)
      await page.keyboard.press('Tab')
      await active.focus()
      expect(await outline(active), theme).toEqual(['solid', '2px'])
      expect(await contrast(active, 'outline'), theme).toBeGreaterThanOrEqual(3)

      // Genel bakış: dağılım satırında da
      await page.goto('/yonetim')
      const row = page.getByRole('region', { name: 'İlanlar', exact: true }).getByRole('link', { name: /^Yayında/ })
      await expect(row).toBeVisible()
      await page.keyboard.press('Tab')
      await row.focus()
      expect(await outline(row), theme).toEqual(['solid', '2px'])
      expect(await contrast(row, 'outline'), theme).toBeGreaterThanOrEqual(3)

      // Telefon: devamı varken sağ kenar solar, sona kaydırınca solma kalkar (son sekme tam kontrastla okunur)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/yonetim/ilanlar')
      const strip = page.getByRole('navigation', { name: 'İlan durumu' })
      const fade = () => strip.evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--scroll-fade-e')))
      // Solmayı kaydırmaya bağlayamayan tarayıcıda (Firefox) hiç solma yoktur: son sekme her zaman okunur
      const follows = await page.evaluate(() => CSS.supports('animation-timeline: scroll()'))
      if (follows) await expect.poll(fade).toBeGreaterThan(0)
      await strip.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
      await expect.poll(fade).toBe(0)
      await strip.evaluate((el) => el.scrollTo({ left: 0 }))
      if (follows) await expect.poll(fade).toBeGreaterThan(0)
    }

    // Windows Yüksek Karşıtlık zeminleri siler: seçili sekme, seçili düğme ve seçili menü öğesi orada gerçek çizgiyle ayrışır
    await page.setViewportSize({ width: 1366, height: 800 })
    await page.emulateMedia({ forcedColors: 'active' })
    await page.goto('/yonetim')
    const kind = page.getByRole('group', { name: 'İşin türü' }).getByRole('button', { name: /^Hepsi/ })
    await expect.poll(() => outline(kind)).toEqual(['solid', '1px'])
    await page.goto('/yonetim/ilanlar')
    const strip = page.getByRole('navigation', { name: 'İlan durumu' })
    await expect.poll(() => outline(strip.locator('a[aria-current="page"]'))).toEqual(['solid', '1px'])
    await expect.poll(() => outline(side(page).locator('a[aria-current="page"]'))).toEqual(['solid', '1px'])
    // ...ve klavye odağı orada da görünür (sekme, seçili sekme, menü, Genel bakış satırı)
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
    const row = page.getByRole('region', { name: 'İlanlar', exact: true }).getByRole('link', { name: /^Yayında/ })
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

  test('yönetimde olmayan adres: menü durur, "Sayfa bulunamadı" ve Genel bakışa dönüş', async ({ page }) => {
    await page.goto('/yonetim/boyle-bir-sayfa-yok')
    await expect(page.locator('main').getByText('Sayfa bulunamadı')).toBeVisible()
    await expect(side(page).getByRole('link', { name: /^İlanlar/ })).toBeVisible()
    await page.getByRole('link', { name: 'Genel bakışa dön' }).click()
    await expect(page).toHaveURL('/yonetim')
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
      .getByRole('region', { name: 'Kullanıcılar listesi' })
      .getByRole('link', { name: new RegExp(fullName(owner)) })
      .click()
    await expect(page.getByRole('heading', { level: 1, name: fullName(owner) })).toBeVisible()
    return owner
  }

  test('detaydaki "İlanları" yalnız o hesabın ilanlarını gösterir; İlanlar ekranında hesap kimliğiyle süzülü açılır', async ({ page, createListing }) => {
    const tag = uniq()
    await createListing({ title: `Sahibin ilanı ${tag}`, to: 'PENDING_REVIEW' })
    await createListing({ title: `Başkasının ilanı ${tag}`, to: 'PENDING_REVIEW', owner: 'other' })
    const owner = await openMember(page)
    await page.getByRole('navigation', { name: 'Bölümler' }).getByRole('link', { name: /^İlanları/ }).click()
    await expect(page).toHaveURL(/\?bolum=ilanlar$/)
    const mine = page.getByRole('link', { name: `Sahibin ilanı ${tag}` })
    const others = page.getByRole('link', { name: `Başkasının ilanı ${tag}` })
    await expect(mine).toBeVisible()
    await expect(others).toHaveCount(0)

    await page.getByRole('link', { name: 'İlanlar ekranında aç' }).click()
    await expect(page).toHaveURL(
      (url) => url.pathname === '/yonetim/ilanlar' && !!url.searchParams.get('sahip') && url.searchParams.get('durum') === 'tumu',
    )
    await expect(mine).toBeVisible()
    await expect(others).toHaveCount(0)
    // Süzgeç üstte yazılıdır ve kaldırılabilir
    await page.getByRole('link', { name: `Satıcı: ${fullName(owner)} Süzgeci kaldır` }).click()
    await expect(page).toHaveURL('/yonetim/ilanlar?durum=tumu')
  })

  test('askıya alma penceresinde hazır gerekçe kutuya yazılır; vazgeçince hesap değişmez', async ({ page }) => {
    await openMember(page)
    await page.getByRole('button', { name: 'Askıya al' }).click()
    const dialog = page.getByRole('dialog', { name: 'Hesabı askıya al' })
    await expect(dialog).toContainText('Açık oturumları hemen kapanır')
    const preset = dialog.getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: 'Kurallara aykırı ilan' })
    await preset.click()
    await expect(preset).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('textbox', { name: 'Gerekçe' })).toHaveValue('Kurallara aykırı ilan paylaşımı.')
    await dialog.getByRole('button', { name: 'Vazgeç' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('heading', { level: 1 }).locator('..').getByText('Aktif', { exact: true })).toBeVisible()
  })

  test('kullanıcı listesinde J / K yalnız bir satırdayken gezer (başka yerde odağı taşımaz), Enter hesabı açar', async ({ page }) => {
    await page.goto('/yonetim/kullanicilar?durum=tumu')
    const rows = page.getByRole('region', { name: 'Kullanıcılar listesi' }).locator('a[data-row]')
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

  test('ekranın kodu inerken geri dönülürse üstteki yükleniyor çizgisi kalmaz', async ({ page }) => {
    let release = () => {}
    const held = new Promise<void>((r) => (release = r))
    await page.route(/statistics-page/, async (route) => {
      await held
      await route.continue()
    })
    await page.goto('/yonetim')
    await side(page).getByRole('link', { name: /^İlanlar/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    const line = page.getByRole('progressbar', { name: 'Sayfa yükleniyor' })
    await side(page).getByRole('link', { name: 'Raporlar' }).click()
    await expect(line).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/yonetim$/)
    await expect(line).toHaveCount(0)
    release()
  })

  test('geçişler "hareketi azalt" açıkken de sürer (karar #60, #105): sayfa yumuşayarak döner, sekme çizgisi ve menüdeki kutu kayar', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => {
      const w = window as unknown as { hareket: string[] }
      w.hareket = []
      const start = document.startViewTransition.bind(document)
      document.startViewTransition = ((update: () => void) => {
        w.hareket.push('sayfa')
        return start(update)
      }) as typeof document.startViewTransition
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, options) {
        if (typeof options === 'object' && options.pseudoElement && this.closest('.dk-tabs, .dk-list')) w.hareket.push(options.pseudoElement)
        return animate.call(this, frames, options)
      }
    })
    const moves = () => page.evaluate(() => (window as unknown as { hareket: string[] }).hareket.splice(0))
    await page.goto('/yonetim/ilanlar')
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    const seconds = (sel: string, prop: 'animationDuration' | 'transitionDuration') =>
      page
        .locator(`.admin-shell ${sel}`)
        .first()
        .evaluate((el, prop) => Math.max(...getComputedStyle(el)[prop].split(',').map((d) => parseFloat(d) || 0)), prop)
    expect(await seconds('.admin-nav-pill', 'transitionDuration')).toBeGreaterThan(0.1)

    await moves()
    await page.getByRole('navigation', { name: 'İlan durumu' }).getByRole('link', { name: /^Yayında/ }).click()
    await expect(page).toHaveURL(/durum=/)
    expect(await moves()).toEqual(['sayfa'])
    // Başka sayfa, sonra tarayıcının geri düğmesi
    await side(page).getByRole('link', { name: /^Kullanıcılar/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Kullanıcılar' })).toBeVisible()
    expect(await moves()).toEqual(['sayfa'])
    await page.goBack()
    await expect(page.getByRole('heading', { level: 1, name: 'İlanlar' })).toBeVisible()
    expect(await moves()).toEqual(['sayfa'])
    // Soldaki listede başka satır
    await page.goto('/yonetim/roller')
    const roles = page.getByRole('navigation', { name: 'Roller' })
    await expect(roles.locator('a[aria-current]')).toBeVisible()
    await moves()
    await roles.getByRole('link', { name: /^Sistem Yöneticisi/ }).click()
    await expect(page).toHaveURL(/roller\/yonetici/)
    expect(await moves()).toEqual(['sayfa'])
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

    const n = await inbox(page).then(
      (b) => b.listings!.pending + b.reports!.open + (b.requests?.open ?? 0) + (b.orders?.attention ?? 0) + (b.permissionRequests?.open ?? 0),
    )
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

  test('zilde hesap talebi yok; Genel bakışta yalnız kendi alanlarının işi ve sayıları', async ({ page }) => {
    await page.goto('/yonetim')
    const own = await inbox(page)
    expect([own.requests, own.orders, own.permissionRequests]).toEqual([null, null, null])
    const kinds = page.getByRole('group', { name: 'İşin türü' })
    await expect(kinds.getByRole('button')).toHaveText([/^Hepsi/, /^İlan/, /^Şikâyet/])
    const kpis = page.getByRole('group', { name: 'Özet' })
    await expect(kpis.getByRole('link', { name: /^Onay bekleyen ilan/ })).toBeVisible()
    await expect(kpis.getByRole('link', { name: /^(Kargo gecikti|Bugünkü sipariş|Son 7 gün yeni üye)/ })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Son 14 gün' })).toHaveCount(0)
  })
})
