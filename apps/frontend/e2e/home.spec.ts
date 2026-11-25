import { readFileSync } from 'node:fs'
import type { BrowserContext, Page } from '@playwright/test'
import type { AdminListingDetail, ListingSearchResponse } from '@sepotto/shared'
import { REMOVE_REASON, expect, test, uniq } from './support/fixtures.ts'
import { runData, sessionFile, type Who } from './support/run-data.ts'

/**
 * Ana Sayfa — temel akış kullanıcının gördüğü hâliyle (karar #55). Dördüncü madde (telefonda menü ve
 * alt bilgi) `mobile.spec.ts` içinde. Görünürlük kuralının ayrıntıları: `apps/backend/test/home.e2e-spec.ts`.
 * Testler sırayla çalışır ve az önce onaylanan ilan en yenidir; yine de her test yalnız kendi ilanına bakar.
 */

const latest = (page: Page) => page.getByRole('region', { name: 'Son eklenen ilanlar' })
const tile = (page: Page, title: string) => latest(page).getByRole('article').filter({ hasText: title })

/** Uygulama içinde (sayfa yenilenmeden) ana sayfaya dönüş: üst menüdeki logo */
/** Üst menü › Hesabım › İlanlarım (karar #61) */
const goMyListings = async (page: Page) => {
  await page.getByRole('banner').getByRole('button', { name: /^Hesap menüsü/ }).click()
  await page.getByRole('menuitem', { name: 'İlanlarım' }).click()
}
const goHome = (page: Page) => page.getByRole('banner').getByRole('link', { name: /Ana Sayfa$/ }).click()

test.describe('üye', () => {
  test.use({ storageState: sessionFile('owner') })

  test('1. yeni onaylanan ilan Son eklenenler’in başında; karttan doğru detay açılır', async ({ page, api, createListing }) => {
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
    await expect(first).toContainText(runData().category.children.kitap.name)
    await expect(first).not.toContainText('Sizin ilanınız')

    await first.getByRole('link', { name: l.title }).click()
    await expect(page).toHaveURL(`/ilan/${l.number}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(l.title)
  })

  test('2. arama alanında kelime ve kategori seçilir; İlan Ara bu değerlerle açılır', async ({ page, createListing }) => {
    const tag = `ana${uniq()}${uniq()}`
    const { children, parentName } = runData().category
    const match = await createListing({ title: `${tag} telefon`, category: 'telefon', attributes: { durum: 'Sıfır', garanti: true } })
    await createListing({ title: `${tag} kitap` }) // kelime aynı, kategori başka

    await page.goto('/')
    const search = page.getByRole('search', { name: 'İlan ara', exact: true })
    await search.getByLabel('Aranacak kelime').fill(`  ${tag} `)
    await search.getByLabel('Kategori').selectOption(children.telefon.id)
    await search.getByRole('button', { name: 'İlan Ara' }).click()

    await expect(page).toHaveURL(`/ilanlar?q=${tag}&kategori=${children.telefon.id}`)
    const results = page.getByRole('region', { name: 'Arama sonuçları' })
    await expect(results.getByRole('article').getByRole('heading')).toHaveText([match.title])
    await expect(page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).first()).toHaveValue(tag)
    await expect(page.getByRole('group', { name: 'Uygulanan filtreler' })).toContainText(`${parentName} › ${children.telefon.name}`)

    // Kategori kartı o kategorinin ilanlarını açar
    await page.goto('/')
    await page.getByRole('region', { name: 'Kategoriler' }).getByRole('link', { name: parentName, exact: true }).click()
    await expect(page).toHaveURL(/\/ilanlar\?kategori=[0-9a-f-]{36}$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${parentName} ilanları`)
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
    await latest(page).getByRole('link', { name: 'Tümünü gör' }).click()
    await expect(page).toHaveURL('/ilanlar')
    const results = page.getByRole('region', { name: 'Arama sonuçları' })
    await expect(results.getByRole('article').filter({ hasText: l.title })).toBeVisible()

    await goMyListings(page)
    const card = page.getByRole('article').filter({ hasText: l.title })
    await card.getByRole('button', { name: 'Pasife al', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Pasife al', exact: true }).click()
    await expect(page.getByText('İlan pasife alındı.')).toBeVisible()

    await page.getByRole('contentinfo').getByRole('link', { name: 'İlan Ara' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tüm ilanlar')
    await expect(results.getByRole('article').filter({ hasText: l.title })).toHaveCount(0)
    await goHome(page)
    await expect(tile(page, l.title)).toHaveCount(0)
  })

  test('en fazla 12 kart; devamı "Tüm ilanları gör" ile İlan Ara’da', async ({ page, createListing }) => {
    await createListing({ title: `Çoğaltılan ilan ${uniq()}` })
    // 24 ilanlık tam sayfa: gerçek yanıttaki ilk ilan çoğaltılır (24 ilanı tek tek kurmak turu uzatır)
    await page.route(/\/api\/v1\/listings\?/, async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as ListingSearchResponse
      const items = Array.from({ length: 24 }, (_, i) => ({ ...body.items[0], id: `kopya-${i}` }))
      await route.fulfill({ response, json: { ...body, items, total: 1234 } })
    })
    await page.goto('/')
    await expect(latest(page).getByRole('article')).toHaveCount(12)
    await latest(page).getByRole('link', { name: 'Tüm ilanları gör (1.234)' }).click()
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

test('misafir tanıtımı görür; ilan istenmez', async ({ page, request }) => {
  const asked: string[] = []
  page.on('request', (r) => {
    const { pathname } = new URL(r.url())
    if (pathname.startsWith('/api/v1/listing') || pathname === '/api/v1/categories') asked.push(pathname)
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Neden bu platform?' })).toBeVisible()
  await expect(latest(page)).toHaveCount(0)
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([])
  const res = await request.get('/api/v1/listings?sort=newest&page=1')
  expect(res.status()).toBe(401)
  expect(await res.json()).toMatchObject({ code: 'UNAUTHENTICATED' })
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
    await expect(page.getByText(`Merhaba ${runData().accounts.other.firstName},`)).toBeVisible()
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
    await page.getByLabel('İlan başlığı').fill('Kaydedilmemiş başlık')
    // Aynı kullanıcı sekmeye dönünce yazdıkları durur
    const asked = page.waitForResponse('**/api/v1/auth/me')
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await asked
    await expect(page.getByLabel('İlan başlığı')).toHaveValue('Kaydedilmemiş başlık')

    await switchSession(context, page, 'other')
    const { firstName, lastName } = runData().accounts.other
    await expect(page.getByRole('banner').getByRole('button', { name: /^Hesap menüsü/ })).toContainText(`${firstName} ${lastName}`)
    await expect(page.getByLabel('İlan başlığı')).toHaveValue('')
  })

  /**
   * Sayfanın verisi anında gelir (ağ beklemesi yok): "yükleniyor" ekranı hiç çizilmez. Form sıfırlanması o ekrana
   * dayanıyordu; hızlı yanıtta öncekinin yazdıkları kalıyordu. Oturum sorgusu (/auth/me) gerçek sunucuya gider.
   */
  async function answerInstantly(page: Page) {
    await page.evaluate(async () => {
      const real = window.fetch.bind(window)
      const urls = performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.pathname.startsWith('/api/v1/') && !u.pathname.endsWith('/auth/me'))
      const saved = new Map<string, string>()
      for (const u of urls) {
        const res = await real(u)
        if (res.ok && res.headers.get('content-type')?.includes('json')) saved.set(u.pathname + u.search, await res.text())
      }
      window.fetch = (input, init) => {
        const body = (init?.method ?? 'GET') === 'GET' ? saved.get(String(input)) : undefined
        if (body === undefined) return real(input, init)
        // Gerçek Response gövdeyi ayrı bir turda okur; bu sahte yanıt hiç bekletmez
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(body) as unknown) } as Response)
      }
    })
  }
  /** Üst menüde yeni kullanıcı (pencere açıkken menü ekran okuyucuya kapalıdır, o yüzden rolüyle aranmaz) */
  const expectUser = (page: Page, who: Who) => {
    const { firstName, lastName } = runData().accounts[who]
    return expect(page.locator('header').getByText(`${firstName} ${lastName}`).first()).toBeAttached()
  }

  for (const [where, path, field] of [
    ['İlan Ver', '/ilan-ver', (page: Page) => page.getByLabel('İlan başlığı')],
    ['ana sayfa araması', '/', (page: Page) => page.locator('main').getByRole('searchbox')],
    ['üst menü araması', '/ilanlarim', (page: Page) => page.locator('header').getByRole('searchbox').filter({ visible: true })],
  ] as const) {
    test(`${where}: yanıt anında gelse de öncekinin yazdığı kalmaz`, async ({ page, context }) => {
      await page.goto(path)
      const input = field(page)
      await input.fill('Öncekinin yazdığı')
      await page.waitForLoadState('networkidle')
      await answerInstantly(page)
      await switchSession(context, page, 'other')
      await expectUser(page, 'other')
      await expect(input).toHaveValue('')
    })
  }

  test('Profilim: yanıt anında gelse de öncekinin yazdığı telefon kalmaz', async ({ page, context }) => {
    await page.goto('/profilim')
    await page.getByRole('region', { name: 'İletişim bilgileri' }).getByRole('button', { name: 'Düzenle' }).click()
    const phone = page.getByLabel('Telefon', { exact: true })
    await phone.fill('0500 000 88 77')
    await page.waitForLoadState('networkidle')
    await answerInstantly(page)
    await switchSession(context, page, 'other')
    await expectUser(page, 'other')
    await expect(phone).toHaveCount(0) // düzenleme kapanır
  })

  test.describe('yönetim', () => {
    test.use({ storageState: sessionFile('moderator') })

    test('karar penceresine yazılmış gerekçe başka yetkiliye geçilince kalmaz', async ({ page, context, createListing }) => {
      const l = await createListing({ title: `Gerekçe denemesi ${uniq()}`, to: 'PENDING_REVIEW' })
      await page.goto(`/yonetim/ilanlar/${l.id}`)
      await page.getByRole('complementary', { name: 'İlan özeti ve karar' }).getByRole('button', { name: /^Reddet/ }).click()
      await page.getByRole('dialog').getByRole('textbox').first().fill('Öncekinin yazdığı gerekçe metni')
      await page.waitForLoadState('networkidle')
      await answerInstantly(page)
      await switchSession(context, page, 'admin')
      await expectUser(page, 'admin')
      await expect(page.getByRole('dialog')).toHaveCount(0)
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
