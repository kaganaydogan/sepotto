import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoBrokenWords, expectNoHorizontalOverflow } from './support/layout.ts'
import { NO_SESSION, runData, sessionFile } from './support/run-data.ts'

/**
 * Girişsiz vitrin (karar #63): misafir gezer, arar, ilanı açar; satmak ve kişisel sayfalar giriş ister. Satıcının
 * telefonu misafire gönderilmez; misafirken yüklenen sayfa girişten sonra kullanıcıya göre yenilenir.
 * Sunucu kuralları (yayında olmayan ilan ve fotoğraf, önbellek): backend `listing-detail` ve `listing-search` testleri.
 */
test.use({ storageState: NO_SESSION })

/** Misafirin profil simgesi (karar #67) */
const guestMenu = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Giriş yap veya kayıt ol' })
/** Telefon düzeninde (48em altı) hesap ve İlan Ver alt çubuktadır (karar #68) */
const bottomNav = (page: Page) => page.getByRole('navigation', { name: 'Alt menü' })

test('misafir üst menüsü: bildirim ve mesaj yok; profil simgesinde Giriş Yap (aynı sayfaya döner) ve Kayıt Ol', async ({ page }) => {
  await page.goto('/ilanlar?min=100')
  await expect(guestMenu(page)).toBeVisible()
  const banner = page.getByRole('banner')
  await expect(banner.getByRole('button', { name: /^Bildirimler/ })).toHaveCount(0)
  await expect(banner.getByRole('link', { name: /^Mesajlar/ })).toHaveCount(0)
  // Sepetim gerçek bağlantı: misafire sayfanın içinde giriş formu gösterir
  await expect(banner.getByRole('link', { name: 'Sepetim' })).toHaveAttribute('href', '/sepetim')
  // Favorilerim gerçek bağlantı; misafiri girişe götürür, girişten sonra listeye döner
  await expect(banner.getByRole('link', { name: 'Favorilerim' })).toHaveAttribute('href', '/favorilerim')
  await expect(banner.getByRole('link', { name: 'İlan Ver' })).toBeVisible()

  // Fareyle gelince açılır, uzaklaşınca kapanır
  await guestMenu(page).hover()
  await expect(page.getByRole('menuitem')).toHaveText(['Giriş Yap', 'Kayıt Ol'])
  await page.mouse.move(640, 600)
  await expect(page.getByRole('menu')).toBeHidden()

  // Klavyeyle
  await guestMenu(page).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Kayıt Ol' }).press('Enter')
  await expect(page).toHaveURL('/kayit')

  await page.goto('/ilanlar?min=100')
  await guestMenu(page).click()
  await page.getByRole('menuitem', { name: 'Giriş Yap' }).click()
  const { accounts, password } = runData()
  await page.getByLabel('E-posta').fill(accounts.owner.email)
  await page.getByLabel('Şifre', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
  await expect(page).toHaveURL('/ilanlar?min=100')
})

test('ana sayfa → kategori → arama → ilan: misafir giriş yapmadan gezer', async ({ page, createListing }) => {
  const l = await createListing({ title: `Vitrin ilanı ${uniq()}`, price: 2350 })
  const pending = await createListing({ title: `Bekleyen vitrin ${uniq()}`, to: 'PENDING_REVIEW' })
  await page.setViewportSize({ width: 1800, height: 900 })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Yeni eklenenler' }).getByRole('article').filter({ hasText: l.title })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Sepotto’da alışveriş' })).toBeVisible()
  await expect(page.getByText(pending.title)).toHaveCount(0)
  await expect(page.getByText('Sizin ilanınız')).toHaveCount(0)

  const { parentName, children } = runData().category
  const bar = page.getByRole('navigation', { name: 'Kategoriler' })
  await bar.getByRole('link', { name: parentName, exact: true }).hover()
  await bar.getByRole('link', { name: children.kitap.name, exact: true }).click()
  // Başlık alt kategorinin adı, ana kategori üstteki konum yolunda (karar #71)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(children.kitap.name)
  await expect(page.getByRole('navigation', { name: 'Konum' })).toContainText(parentName)

  const box = page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).filter({ visible: true })
  await box.click()
  await box.fill(l.title)
  await page.keyboard.press('Enter')
  const results = page.getByRole('region', { name: 'Arama sonuçları' })
  await results.getByRole('article').getByRole('link', { name: l.title }).click()
  await expect(page).toHaveURL(`/ilan/${l.number}`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title)
  await expect(page.getByRole('main').getByText('2.350 TL').first()).toBeVisible()
  // Fotoğraf gerçekten yüklenir
  await expect
    .poll(() => page.getByRole('main').locator('img').first().evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0)
  await expect(page.getByRole('banner').getByRole('button', { name: /^Hesap menüsü/ })).toHaveCount(0)
})

test('oturum bilgisi geç gelse de misafirin aramaya yazdığı kaybolmaz', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/v1/auth/me', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/ilanlar')
  const box = page.getByRole('banner').getByRole('searchbox').filter({ visible: true })
  // Oturum belli olmadan kutu kurulmaz (kurulup sonra yenilenirse yazılan silinirdi)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(box).toHaveCount(0)
  release()
  await box.fill('bisiklet')
  await page.waitForLoadState('networkidle')
  await expect(box).toHaveValue('bisiklet')
})

test('satıcının telefonu misafire gönderilmez; girişten sonra aynı ilana dönülür ve numara görünür', async ({ page, api, createListing }) => {
  const phone = '0500 000 45 67'
  const seller = await api('other')
  expect((await seller.patch('/api/v1/my/profile', { data: { phone, showPhone: true } })).ok()).toBe(true)
  try {
    const l = await createListing({ title: `Telefonlu ilan ${uniq()}`, owner: 'other' })
    const bodies: string[] = []
    page.on('response', async (r) => r.url().includes('/api/v1/listings') && bodies.push(await r.text().catch(() => '')))
    await page.goto(`/ilan/${l.number}`)
    const ask = page.getByRole('link', { name: 'Numarayı görmek için giriş yap' })
    await expect(ask).toBeVisible()
    await expect(page.getByText(phone)).toHaveCount(0)
    expect(bodies.length).toBeGreaterThan(0)
    expect(bodies.join('')).not.toContain(phone)

    await ask.click()
    const { accounts, password } = runData()
    await page.getByLabel('E-posta').fill(accounts.owner.email)
    await page.getByLabel('Şifre', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
    await expect(page).toHaveURL(`/ilan/${l.number}`)
    await expect(page.getByRole('link', { name: phone })).toBeVisible()
  } finally {
    await seller.patch('/api/v1/my/profile', { data: { phone: '', showPhone: false } })
  }
})

test('misafirken açılmış sayfa girişten sonra kullanıcıya göre yenilenir; çıkınca eski kullanıcının izi kalmaz', async ({ page, context, createListing }) => {
  const l = await createListing({ title: `Kimin ilanı ${uniq()}` })
  const tile = page.getByRole('article').filter({ hasText: l.title })
  const own = tile.getByText('Sizin ilanınız')
  const refocus = () => page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await page.goto(`/ilanlar?q=${encodeURIComponent(l.title)}`)
  await expect(tile).toBeVisible()
  await expect(own).toHaveCount(0)

  // Başka sekmede giriş yapılmış gibi (çerez değişir, sayfa yenilenmez)
  await context.addCookies((JSON.parse(readFileSync(sessionFile('owner'), 'utf8')) as { cookies: [] }).cookies)
  await refocus()
  await expect(own).toBeVisible()

  // Başka sekmede çıkılmış gibi
  await context.clearCookies()
  await refocus()
  await expect(guestMenu(page)).toBeVisible()
  await expect(own).toHaveCount(0)
  await expect(tile).toBeVisible()
})

test('satmak ve kişisel sayfalar giriş ister; yazma istekleri sunucuda da reddedilir', async ({ page, request, createListing }) => {
  const l = await createListing({ title: `Dokunulmaz ilan ${uniq()}` })
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Satış yap' }).click()
  await expect(page).toHaveURL('/giris')
  for (const path of ['/ilanlarim', '/profilim', `/ilanlarim/${l.id}/duzenle`]) {
    await page.goto(path)
    await expect(page, path).toHaveURL('/giris')
  }
  for (const [method, path] of [
    ['post', '/api/v1/my/listings'],
    ['patch', `/api/v1/my/listings/${l.id}`],
    ['delete', `/api/v1/my/listings/${l.id}`],
    ['post', `/api/v1/my/listings/${l.id}/deactivate`],
    ['post', `/api/v1/admin/listings/${l.id}/remove`],
  ] as const) {
    expect((await request[method](path, { data: {} })).status(), `${method} ${path}`).toBe(401)
  }
  for (const path of ['/api/v1/my/profile', '/api/v1/my/listings', `/api/v1/my/listings/${l.id}`, '/api/v1/admin/listings']) {
    expect((await request.get(path)).status(), path).toBe(401)
  }
})

test('olmayan ve yayında olmayan ilan misafire aynı ekranı gösterir', async ({ page, createListing }) => {
  const hidden = await createListing({ title: `Gizli ilan ${uniq()}`, to: 'PENDING_REVIEW' })
  for (const no of [hidden.number, 2147483647]) {
    await page.goto(`/ilan/${no}`)
    await expect(page.getByRole('heading', { name: 'İlan bulunamadı' })).toBeVisible()
    await expect(page.getByText(hidden.title)).toHaveCount(0)
  }
})

test('misafir üst menüsü her ekran boyunda ve büyük yazıda sığar', async ({ page, createListing }) => {
  const l = await createListing({ title: 'Az kullanılmış çocuk bisikleti, 20 jant' })
  const cdp = await page.context().newCDPSession(page)
  for (const standard of [16, 24]) {
    await cdp.send('Page.setFontSizes', { fontSizes: { standard, fixed: 13 } })
    for (const path of ['/', '/ilanlar', `/ilan/${l.number}`]) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      for (const width of [320, 360, 768, 1024, 1366, 1920]) {
        await page.setViewportSize({ width, height: 800 })
        const phone = await bottomNav(page).isVisible()
        // Telefon düzeni ekranın em genişliğine bağlı: %150 yazıda 768 ve 1024 px de telefon düzenidir
        expect(phone, `${width} px, yazı ${standard}`).toBe(width < 48 * standard)
        const place = phone ? bottomNav(page) : page.getByRole('banner')
        await expect(phone ? bottomNav(page).getByRole('button', { name: /^Hesabım/ }) : guestMenu(page)).toBeInViewport({ ratio: 1 })
        await expect(place.getByRole('link', { name: 'İlan Ver' })).toBeInViewport({ ratio: 1 })
        await expectNoHorizontalOverflow(page, `misafir ${path} @ ${width} px, yazı ${standard}`)
        if (standard === 16) await expectNoBrokenWords(page, `misafir ${path} @ ${width} px`)
      }
    }
  }
  // Telefonda alt çubuktaki Hesabım'dan (karar #68)
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 16, fixed: 13 } })
  await page.setViewportSize({ width: 360, height: 740 })
  await bottomNav(page).getByRole('button', { name: /^Hesabım/ }).click()
  await page.getByRole('menuitem', { name: 'Kayıt Ol' }).click()
  await expect(page).toHaveURL('/kayit')
})
