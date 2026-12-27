import { readFileSync } from 'node:fs'
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'
import type { FavoriteNumbersResponse, ListingSearchResponse } from '@sepotto/shared'
import { REMOVE_REASON, expect, test, uniq } from './support/fixtures.ts'
import { NO_SESSION, runData, sessionFile, type Who } from './support/run-data.ts'

/**
 * Favoriler (karar #79), kullanıcının gördüğü hâliyle. Sunucu kuralları (tek kayıt, üst sınır, yayından kalkan
 * ilan, başkasının listesi) backend testinde: `apps/backend/test/favorites.e2e-spec.ts`.
 * Her test kendi ilanını kurar ve başlığa özel bir kelimeyle arar; genel sayılara bakılmaz.
 */

test.use({ storageState: sessionFile('other') })

const newTag = () => `fav${uniq()}${uniq()}`
const card = (page: Page, title: string) =>
  page.getByRole('region', { name: 'Arama sonuçları' }).getByRole('article').filter({ hasText: title })
const heart = (page: Page, title: string) => page.getByRole('button', { name: `Favorilere ekle: ${title}` })

test.describe('ilan kartı', () => {
  test('kalp ilanı favoriye ekler ve çıkarır; ilana gitmez, sayfa yenilense de durum kalır', async ({ page, createListing }) => {
    const tag = newTag()
    const { title } = await createListing({ title: `${tag} kamp çadırı` })
    await page.goto(`/ilanlar?q=${tag}`)

    await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'false')
    await heart(page, title).click()
    await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'true')
    // Sunucu onaylayınca bildirim; içinden Favorilerim'e gidilir
    await expect(page.getByText('Favorilerinize eklendi.')).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/ilanlar\\?q=${tag}$`))
    // Üst menüdeki Favorilerim kalbi bir kez zıplar, sonra kendiliğinden durur (kalıcı sayı / renk yok)
    const menuHeart = page.locator('header [data-favorites-icon]')
    await expect.poll(() => menuHeart.evaluate((e) => e.getAnimations().length)).toBe(1)
    await expect.poll(() => menuHeart.evaluate((e) => e.getAnimations().length), { timeout: 3000 }).toBe(0)

    await page.reload()
    await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'true')
    await heart(page, title).click()
    await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'false')
    await page.reload()
    await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'false')
  })

  test('kendi ilanında kalp yok, "Sizin ilanınız" yazar', async ({ page, createListing }) => {
    const tag = newTag()
    const { title } = await createListing({ title: `${tag} kendi ilanım`, owner: 'other' })
    await page.goto(`/ilanlar?q=${tag}`)
    await expect(card(page, title)).toContainText('Sizin ilanınız')
    await expect(heart(page, title)).toHaveCount(0)
  })

  test('ikinci fotoğraf: kart açılınca inmez; noktaya basınca iner ve görünür, ilana gidilmez', async ({ page, api, createListing }) => {
    const tag = newTag()
    const two = await createListing({ title: `${tag} iki fotoğraflı`, photos: 2 })
    const one = await createListing({ title: `${tag} tek fotoğraflı` })
    const { items } = (await (await (await api('other')).get(`/api/v1/listings?q=${tag}`)).json()) as ListingSearchResponse
    const second = items.find((i) => i.id === two.id)!.secondThumbUrl!
    expect(second).toBeTruthy()

    const requested: string[] = []
    page.on('request', (r) => requested.push(new URL(r.url()).pathname))
    await page.goto(`/ilanlar?q=${tag}`)
    // Kart fotoğrafları süs görselidir (alt="", adı başlık bağlantısından gelir): rol değil öğe sayılır
    await expect(card(page, two.title).locator('img')).toHaveCount(1)
    expect(requested).not.toContain(second)

    // Tek fotoğraflı ilanda nokta yok
    await expect(card(page, one.title).getByRole('group', { name: /^Fotoğraflar/ })).toHaveCount(0)

    const dot = card(page, two.title).getByRole('button', { name: '2. fotoğraf' })
    await dot.click()
    await expect(dot).toHaveAttribute('aria-pressed', 'true')
    await expect(card(page, two.title).locator(`img[src="${second}"]`)).toBeVisible()
    expect(requested).toContain(second)
    await expect(page).toHaveURL(new RegExp(`/ilanlar\\?q=${tag}$`))

    // Kart boyu değişmez (iki fotoğraf üst üste durur)
    const before = await card(page, one.title).boundingBox()
    const after = await card(page, two.title).boundingBox()
    expect(after!.height).toBe(before!.height)
  })

  test.describe('istek başarısız olursa', () => {
    test('kalp eski hâline döner ve neden söylenir; "eklendi" bildirimi çıkmaz', async ({ page, createListing }) => {
      const tag = newTag()
      const { title } = await createListing({ title: `${tag} reddedilen favori` })
      // Bağlantı kopar (sunucuya ulaşılamaz): ekleme gerçekleşmez
      await page.route('**/api/v1/my/favorites/*', (route) =>
        route.request().method() === 'PUT' ? route.abort('failed') : route.continue(),
      )
      await page.goto(`/ilanlar?q=${tag}`)
      await heart(page, title).click()
      await expect(page.getByText('Favorilere eklenemedi. Bağlantınızı kontrol edip tekrar deneyin.')).toBeVisible()
      await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'false')
      await expect(page.getByText('Favorilerinize eklendi.')).toHaveCount(0)
    })
  })
})

test.describe('İlan Detay', () => {
  test('"Favorilere ekle" düğmesi ekler ("Favorilerinizde"), yenileyince kalır; kendi ilanında düğme yok', async ({
    page,
    createListing,
  }) => {
    const tag = newTag()
    const { number, title } = await createListing({ title: `${tag} detaydan favori` })
    await page.goto(`/ilan/${number}`)
    const summary = page.getByRole('complementary', { name: 'İlan özeti' })
    const button = summary.getByRole('button', { name: 'Favorilere ekle' })
    await expect(button).toHaveAttribute('aria-pressed', 'false')
    await button.click()
    const added = summary.getByRole('button', { name: 'Favorilerinizde' })
    await expect(added).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Favorilerinize eklendi.')).toBeVisible()
    await page.reload()
    await expect(added).toHaveAttribute('aria-pressed', 'true')
    await page.goto('/favorilerim')
    await expect(page.getByRole('link', { name: title })).toBeVisible()

    const own = await createListing({ title: `${tag} kendi detayım`, owner: 'other' })
    await page.goto(`/ilan/${own.number}`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(own.title)
    await expect(summary.getByRole('button', { name: /Favori/ })).toHaveCount(0)
  })
})

test.describe('misafir', () => {
  test.use({ storageState: NO_SESSION })

  test('kalbe basınca giriş sayfasına gider; girişten sonra aynı aramaya döner, favoriye kendiliğinden eklenmez', async ({
    page,
    createListing,
  }) => {
    const tag = newTag()
    const { title } = await createListing({ title: `${tag} misafirin beğendiği` })
    await page.goto(`/ilanlar?q=${tag}`)
    await heart(page, title).click()
    await expect(page).toHaveURL(/\/giris$/)

    const { accounts, password } = runData()
    await page.getByLabel('E-posta').fill(accounts.favorer.email)
    await page.getByLabel('Şifre', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Giriş Yap' }).click()
    await expect(page).toHaveURL(new RegExp(`/ilanlar\\?q=${tag}$`))
    // Bir bağlantının kullanıcıya favori ekletmesi mümkün olmasın: ekleme yalnız kullanıcının kendi tıklamasıyla
    await expect(heart(page, title)).toHaveAttribute('aria-pressed', 'false')
  })

  // Giriş istek sınırı (15 dakikada 30, karar #51) bütün turda paylaşılır: bu testler yalnız birer kez giriş yapar; hesap
  // değiştirmek için hazır oturum çerezi kullanılır, sonuç yeniden girişle değil sunucunun silme yanıtıyla doğrulanır.
  const loginAsFavorer = async (page: Page) => {
    const { accounts, password } = runData()
    expect((await page.request.post('/api/v1/auth/login', { data: { email: accounts.favorer.email, password } })).ok()).toBe(true)
  }

  test('çıkış, bekleyen ve yolda olan çıkarmaları oturum kapanmadan sonuçlandırır', async ({ page, createListing }) => {
    const tag = newTag()
    const yolda = await createListing({ title: `${tag} yolda silinen` })
    const bekleyen = await createListing({ title: `${tag} beklerken silinen` })
    await loginAsFavorer(page)
    for (const l of [yolda, bekleyen]) expect((await page.request.put(`/api/v1/my/favorites/${l.number}`)).status()).toBe(204)

    // Çıkarma istekleri yavaş: yanıt 1,5 sn sonra gelir; her yanıtın durumu ve bitiş anı kaydedilir
    const removals: { status: number; at: number }[] = []
    let logoutAt = 0
    await page.route('**/api/v1/my/favorites/remove', async (route) => {
      await new Promise((r) => setTimeout(r, 1_500))
      const response = await route.fetch()
      removals.push({ status: response.status(), at: Date.now() })
      await route.fulfill({ response })
    })
    page.on('request', (r) => {
      if (r.url().endsWith('/api/v1/auth/logout')) logoutAt = Date.now()
    })

    await page.goto('/favorilerim')
    const sent = page.waitForRequest('**/api/v1/my/favorites/remove')
    await page.getByRole('button', { name: `Favorilerden kaldır: ${yolda.title}` }).click()
    await sent // geri alma süresi doldu: ilk çıkarma yolda
    await page.getByRole('button', { name: `Favorilerden kaldır: ${bekleyen.title}` }).click() // ikincisi geri alma süresinde
    await page.getByRole('button', { name: /^Hesap menüsü/ }).click()
    await page.getByRole('menuitem', { name: 'Çıkış Yap' }).click()
    await expect(page).toHaveURL(/\/giris$/)

    // İkisi de oturum açıkken sunucuya ulaştı ve silindi; çıkış isteği ikisinin yanıtından sonra gitti
    expect(removals.map((r) => r.status)).toEqual([204, 204])
    expect(logoutAt).toBeGreaterThan(0)
    for (const r of removals) expect(logoutAt).toBeGreaterThanOrEqual(r.at)
  })

  test('aynı tarayıcıda başka hesaba geçilirse eski sayfada bekleyen çıkarma yeni hesabın favorisine dokunmaz', async ({
    page,
    api,
    createListing,
  }) => {
    const l = await createListing({ title: `${newTag()} iki hesabın favorisi`, owner: 'other' })
    await loginAsFavorer(page)
    expect((await page.request.put(`/api/v1/my/favorites/${l.number}`)).status()).toBe(204)
    const owner = await api('owner')
    expect((await owner.put(`/api/v1/my/favorites/${l.number}`)).status()).toBe(204)

    await page.goto('/favorilerim')
    await page.getByRole('button', { name: `Favorilerden kaldır: ${l.title}` }).click()
    // Başka sekmede başka hesapla giriş yapıldı: tarayıcının çerezi artık o hesabın (hazır oturumu; yeni giriş yapılmaz)
    const ownerState = JSON.parse(readFileSync(sessionFile('owner'), 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] }
    await page.context().addCookies(ownerState.cookies)
    // Geri alma süresi dolunca bekleyen çıkarma gider; başlatan hesap farklı olduğu için sunucu hiçbir şey silmez
    const removal = await page.waitForResponse((r) => r.url().endsWith('/api/v1/my/favorites/remove'))
    expect(removal.status()).toBe(409)
    const ownerNumbers = ((await (await owner.get('/api/v1/my/favorites/numbers')).json()) as FavoriteNumbersResponse).numbers
    expect(ownerNumbers).toContain(l.number)
    expect((await owner.delete(`/api/v1/my/favorites/${l.number}`)).status()).toBe(204)
  })
})

test.describe('Favorilerim', () => {
  const list = (page: Page) => page.getByRole('region', { name: 'Favori ilanlar' })
  const row = (page: Page, title: string) => list(page).getByRole('listitem').filter({ hasText: title })
  const removeHeart = (page: Page, title: string) => page.getByRole('button', { name: `Favorilerden kaldır: ${title}` })
  /** Sunucudaki favori numaraları (ekranın değil, kaydın kendisi) */
  const favNumbers = async (api: (who: Who) => Promise<APIRequestContext>, who: Who = 'other') =>
    ((await (await (await api(who)).get('/api/v1/my/favorites/numbers')).json()) as FavoriteNumbersResponse).numbers
  const favorite = async (api: (who: Who) => Promise<APIRequestContext>, no: number, who: Who = 'other') =>
    expect((await (await api(who)).put(`/api/v1/my/favorites/${no}`)).status()).toBe(204)

  test("1. karttan favorilenen ilan Favorilerim'de görünür ve satırdan açılır; menüdeki kalp oraya götürür", async ({
    page,
    createListing,
  }) => {
    const tag = newTag()
    const l = await createListing({ title: `${tag} favori kitaplık`, price: 2750 })
    await page.goto(`/ilanlar?q=${tag}`)
    await heart(page, l.title).click()
    await expect(page.getByText('Favorilerinize eklendi.')).toBeVisible()

    await page.getByRole('banner').getByRole('link', { name: 'Favorilerim' }).click()
    await expect(page).toHaveURL('/favorilerim')
    await expect(row(page, l.title)).toContainText('2.750 TL')
    await row(page, l.title).getByRole('link', { name: l.title }).click()
    await expect(page).toHaveURL(`/ilan/${l.number}`)
  })

  test('çıkar → Geri al: satır yerine döner, favori silinmez; çıkar → sayfadan çık: silme hemen gönderilir', async ({
    page,
    api,
    createListing,
  }) => {
    const tag = newTag()
    const a = await createListing({ title: `${tag} geri alınan` })
    const b = await createListing({ title: `${tag} çıkarılan` })
    await favorite(api, a.number)
    await favorite(api, b.number)

    await page.goto('/favorilerim')
    await removeHeart(page, a.title).click()
    await expect(row(page, a.title)).toHaveCount(0)
    await page.getByRole('button', { name: 'Geri al', exact: true }).click()
    await expect(row(page, a.title)).toBeVisible()
    expect(await favNumbers(api)).toContain(a.number)

    await removeHeart(page, b.title).click()
    await expect(row(page, b.title)).toHaveCount(0)
    await page.getByRole('link', { name: 'Ana sayfa' }).first().click()
    await expect.poll(() => favNumbers(api)).not.toContain(b.number)
    expect(await favNumbers(api)).toContain(a.number)
  })

  test("doğrudan Favorilerim'de çıkar → geri al: öteki favorilerin kalpleri de dolu kalır", async ({ page, api, createListing }) => {
    const tag = newTag()
    const a = await createListing({ title: `${tag} çıkarılıp dönen kalp` })
    const b = await createListing({ title: `${tag} dokunulmayan kalp` })
    await favorite(api, a.number)
    await favorite(api, b.number)

    await page.goto('/favorilerim')
    await removeHeart(page, a.title).click()
    const undo = page.getByRole('button', { name: 'Geri al', exact: true })
    await expect(undo).toBeVisible()
    await undo.click()
    // Sayfa yenilenmeden İlan Ara'ya geçilir (önbellek korunur): iki kalp de dolu
    const box = page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).first()
    await box.fill(tag)
    await box.press('Enter')
    await expect(page).toHaveURL(/\/ilanlar\?/)
    await expect(heart(page, a.title)).toHaveAttribute('aria-pressed', 'true')
    await expect(heart(page, b.title)).toHaveAttribute('aria-pressed', 'true')
  })

  test('3. kaldırılan ilan "Artık yayında olmayanlar"a iner: eski başlığıyla, fiyatsız; listeden çıkarılabilir', async ({
    page,
    api,
    createListing,
  }) => {
    const tag = newTag()
    const l = await createListing({ title: `${tag} kaldırılacak lamba` })
    await favorite(api, l.number)
    const mod = await api('moderator')
    const { updatedAt: version } = await (await mod.get(`/api/v1/admin/listings/${l.id}`)).json()
    expect((await mod.post(`/api/v1/admin/listings/${l.id}/remove`, { data: { version, reason: REMOVE_REASON } })).ok()).toBe(true)

    await page.goto('/favorilerim')
    const item = page
      .getByRole('region', { name: /Artık yayında olmayanlar/ })
      .getByRole('listitem')
      .filter({ hasText: l.title })
    await expect(item).toContainText('yayından alındı')
    await expect(item).not.toContainText('TL')
    await expect(item.getByRole('link', { name: 'Benzerlerini gör' })).toHaveAttribute('href', /\/ilanlar\?kategori=/)
    await item.getByRole('button', { name: `Listeden çıkar: ${l.title}` }).click()
    await expect(item).toHaveCount(0)
    // Bildirim kendiliğinden kapanınca (5 sn) silme gönderilir
    await expect.poll(() => favNumbers(api), { timeout: 12_000 }).not.toContain(l.number)
  })

  test('4. başka hesabın favorisi bu listede görünmez', async ({ page, api, createListing }) => {
    const l = await createListing({ title: `${newTag()} başkasının favorisi`, owner: 'other' })
    await favorite(api, l.number, 'owner')
    await page.goto('/favorilerim')
    await expect(page.getByRole('heading', { level: 1, name: 'Favorilerim' })).toBeVisible()
    await expect(list(page).or(page.getByRole('heading', { name: 'Favori listeniz boş' }))).toBeVisible()
    await expect(page.getByText(l.title)).toHaveCount(0)
  })

  test('arama Türkçe harfi katlar (BISIKLET = bisiklet); süzgeç ve arama adreste durur', async ({ page, api, createListing }) => {
    const tag = newTag()
    // Arama kutusu 8 favoriden sonra görünür
    const made = await Promise.all(
      ['Şehir bisikleti', 'Dağ bisikleti', 'Kitaplık', 'Masa', 'Sandalye', 'Lamba', 'Halı', 'Ayna'].map((t) =>
        createListing({ title: `${tag} ${t}` }),
      ),
    )
    for (const l of made) await favorite(api, l.number)
    await page.goto('/favorilerim')
    await page.getByRole('searchbox', { name: 'Favorilerinizde ara' }).fill(`${tag} BISIKLET`)
    await expect(list(page).getByRole('heading', { level: 3 })).toHaveCount(2)
    expect((await list(page).getByRole('heading', { level: 3 }).allTextContents()).sort()).toEqual(
      [`${tag} Dağ bisikleti`, `${tag} Şehir bisikleti`].sort(),
    )
    await expect(page).toHaveURL(/[?&]ara=/)
    await page.reload()
    await expect(list(page).getByRole('heading', { level: 3 })).toHaveCount(2)
    // Adres dışarıdan sıfırlanınca kutu da boşalır (eski kelime kutuda kalıp süzmüyormuş gibi görünmez)
    const box = page.getByRole('searchbox', { name: 'Favorilerinizde ara' })
    await box.fill(`${tag} böyle bir ilan yok`)
    await page.getByRole('button', { name: 'Bütün favorileri göster' }).click()
    await expect(box).toHaveValue('')
    await expect(page).not.toHaveURL(/[?&]ara=/)
    await expect(list(page).getByRole('heading', { level: 3 }).filter({ hasText: tag })).toHaveCount(8)
  })

  test('fiyat değişimi yalnız fiyat sütununda; "En çok düşen" sıralaması; kategori süzgeci adreste durur', async ({ page }) => {
    // Eklenme fiyatı sunucuda yalnız ekleme anında yazılır: değişimi görmek için liste yanıtı sabitlenir (görünüm testi)
    const KITAP = '00000000-0000-4000-8000-00000000000a'
    const TELEFON = '00000000-0000-4000-8000-00000000000b'
    const item = (number: number, title: string, price: number, priceAtAdd: number, categoryId: string, categoryName: string) => ({
      available: true,
      number,
      title,
      price,
      currency: 'TRY',
      priceAtAdd,
      condition: 'USED',
      city: 'İzmir',
      brand: null,
      stock: 1,
      coverThumbUrl: null,
      categoryId,
      categoryName,
      addedAt: new Date().toISOString(),
    })
    const items = [
      item(990001, 'Az düşen roman', 900, 1000, KITAP, 'Kitap'),
      item(990002, 'Çok düşen telefon', 500, 1000, TELEFON, 'Telefon'),
      item(990003, 'Pahalanan sözlük', 1200, 1000, KITAP, 'Kitap'),
    ]
    await page.route('**/api/v1/my/favorites', (route) => route.fulfill({ json: { items, limit: 500 } }))
    await page.goto('/favorilerim')
    const titles = () => list(page).getByRole('heading', { level: 3 }).allTextContents()

    await expect(page.getByText('2 ilanın fiyatı düştü')).toBeVisible()
    await expect(page.locator('header').getByText('600 TL')).toBeVisible()
    // Düşüş tek yerde: tutar + yüzde; başlığın altında ikinci bir "düştü" satırı yok
    await expect(row(page, 'Az düşen roman')).toContainText('100 TL düştü · %10')
    await expect(row(page, 'Az düşen roman').getByText(/düştü/)).toHaveCount(1)
    await expect(row(page, 'Pahalanan sözlük')).toContainText('Eklerken 1.000 TL')
    await expect(row(page, 'Pahalanan sözlük')).toContainText('200 TL arttı')
    // Çıkarma yazılı ("Kaldır"), erişilebilir adı ilanı söyler
    await expect(removeHeart(page, 'Az düşen roman')).toContainText('Kaldır')

    await page.getByLabel('Sırala').selectOption('en-cok-dusen')
    await expect.poll(titles).toEqual(['Çok düşen telefon', 'Az düşen roman', 'Pahalanan sözlük'])
    await expect(page).toHaveURL(/[?&]sirala=en-cok-dusen/)

    const filters = page.getByRole('complementary', { name: 'Süzgeç' })
    await filters.getByRole('button', { name: /^Kitap/ }).click()
    await expect.poll(async () => (await titles()).sort()).toEqual(['Az düşen roman', 'Pahalanan sözlük'])
    await expect(page).toHaveURL(new RegExp(`[?&]kategori=${KITAP}`))
    await page.reload()
    await expect(list(page).getByRole('heading', { level: 3 })).toHaveCount(2)
    await expect(filters.getByRole('button', { name: /^Kitap/ })).toHaveAttribute('aria-pressed', 'true')
    await filters.getByRole('button', { name: /^Tüm kategoriler/ }).click()
    await expect(list(page).getByRole('heading', { level: 3 })).toHaveCount(3)
  })

  test("%1'in altındaki düşüş büyütülmez; bozuk liste yanıtı boş liste sanılmaz, hata ekranına gider", async ({ page }) => {
    const item = {
      available: true,
      number: 990010,
      title: 'Kuruşluk düşen saat',
      price: 9999,
      currency: 'TRY',
      priceAtAdd: 10000,
      condition: 'USED',
      city: 'İzmir',
      brand: null,
      stock: 1,
      coverThumbUrl: null,
      categoryId: null,
      categoryName: null,
      addedAt: new Date().toISOString(),
    }
    let body: unknown = { items: [item], limit: 500 }
    await page.route('**/api/v1/my/favorites', (route) => route.fulfill({ json: body }))
    await page.goto('/favorilerim')
    await expect(row(page, 'Kuruşluk düşen saat')).toContainText("1 TL düştü · %1'den az")

    // Biçimi bozuk yanıt (200 {}): "Favori listeniz boş" değil, yeniden denenebilen hata
    body = {}
    await page.reload()
    await expect(page.getByRole('alert')).toContainText('Favorileriniz yüklenemedi.')
    await expect(page.getByRole('heading', { name: 'Favori listeniz boş' })).toHaveCount(0)
  })

  test('boş liste: açıklama, aramaya bağlantı ve gerçek son eklenen ilanlar', async ({ page }) => {
    await page.route('**/api/v1/my/favorites', (route) => route.fulfill({ json: { items: [], limit: 500 } }))
    await page.goto('/favorilerim')
    await expect(page.getByRole('heading', { name: 'Favori listeniz boş' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'İlanlara göz at' })).toHaveAttribute('href', '/ilanlar')
    await expect(page.getByRole('heading', { name: 'Son eklenen ilanlar' })).toBeVisible()
  })

  test('yüklenemezse kalıcı hata ve "Yeniden dene"', async ({ page }) => {
    let fail = true
    await page.route('**/api/v1/my/favorites', (route) => (fail ? route.abort('failed') : route.continue()))
    await page.goto('/favorilerim')
    await expect(page.getByRole('alert')).toContainText('Favorileriniz yüklenemedi.')
    fail = false
    await page.getByRole('button', { name: 'Yeniden dene' }).click()
    await expect(page.getByText('Favorileriniz yüklenemedi.')).toHaveCount(0)
  })
})
