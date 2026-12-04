import type { Page } from '@playwright/test'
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
    const pending = (await inbox(page)).listings.pending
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
    const pending = (await inbox(page)).listings.pending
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

  test('görünüm C yalnız yönetimde (karar #80): gri zeminde beyaz kutular, seçili menü öğesi ve sekme beyaz hap, odak halkası görünür; site renkleri değişmez', async ({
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
    // Zemin kutudan farklı; yan menü de aynı zeminde (ara çizgisiz tek yüzey)
    expect(canvas).not.toBe(card)
    expect(await bg('#yonetim-menu')).toBe(canvas)
    // Yönetimin değişkenleri yalnız iskelette: sitenin kökündeki yan menü / zemin değerleri yönetimdekinden farklı
    const shellVars = await page
      .locator('.admin-shell')
      .evaluate((el) => ['--sidebar', '--sidebar-accent'].map((v) => getComputedStyle(el).getPropertyValue(v).trim()))
    expect(before[2]).not.toBe(shellVars[0])
    expect(before[3]).not.toBe(shellVars[1])
    expect(before[5]).not.toBe(canvas)
    // Seçili menü öğesi ve seçili durum sekmesi kutu renginde (beyaz hap), seçili olmayan sekme zemine karışır
    expect(
      await side(page)
        .getByRole('link', { name: /^İlanlar/ })
        .evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe(card)
    const tabs = page.getByRole('navigation', { name: 'İlan durumu' })
    expect(await tabs.locator('a[aria-current="page"]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(card)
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

    // Siteye dönünce yönetimin renkleri kalmaz: site değişkenleri ve zemini girmeden önceki gibi
    await side(page).getByRole('link', { name: 'Siteye dön' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.locator('.admin-shell')).toHaveCount(0)
    expect(await siteColors()).toEqual(before)
  })

  test('konum yolu üst çubukta; telefonda yerine bir üst sayfaya geri bağlantısı', async ({ page }) => {
    await page.goto('/yonetim/kullanicilar/islem-gecmisi')
    const crumb = page.getByRole('banner').getByRole('navigation', { name: 'Konum' })
    await expect(crumb).toHaveText('Yönetim/Kullanıcılar/İşlem geçmişi')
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

test.describe('moderatör', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('zilde hesap talebi yok; Genel bakışta yalnız ilan kuyruğu ve ilanlar', async ({ page }) => {
    await page.goto('/yonetim')
    expect((await inbox(page)).requests).toBeNull()
    await expect(page.getByRole('region', { name: 'Onay bekleyen ilanlar' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Hesaplar' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /^Doğrulama bekleyen/ })).toHaveCount(0)
  })
})
