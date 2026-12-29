import { execSync } from 'node:child_process'
import type { Page } from '@playwright/test'
import type { ListingQuestions } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { CACHE_DIR, NO_SESSION, runData, sessionFile, type Who } from './support/run-data.ts'

/**
 * Karar #82 · Soru ve cevap, ilan sayfasında kullanıcının gördüğü hâliyle. Sunucu kuralları (yetki, sınırlar, yarış, gizlilik)
 * backend testinde: `apps/backend/test/soru-cevap.e2e-spec.ts`.
 * Soru sorma ucu adres başına 15 dakikada 20 istekle sınırlı ve bütün turda paylaşılır: arayüzden yalnız bir soru sorulur,
 * hazır sorular doğrudan veritabanına yazılır (`seed-questions`).
 */

/** Bu turun ilanına, bu turun hesabından hazır soru: cevaplılar "Hazır soru N", bekleyenler "Bekleyen soru N" */
function seedQuestions(listingNumber: number, asker: Who, answered: number, pending: number) {
  const email = runData().accounts[asker].email
  execSync(
    `pnpm --filter @sepotto/backend -s test:ui-data seed-questions "${CACHE_DIR}" ${listingNumber} "${email}" ${answered} ${pending}`,
    { stdio: 'inherit' },
  )
}

const section = (page: Page) => page.locator('#soru-ve-cevap')

/**
 * Pencerenin içi kendi kutusuna sığıyor mu. Sayfa geneli taşma denetimi (layout.ts) kendi içinde kayan kutuların içini saymaz;
 * pencere içeriği öyle bir kutu olduğu için taşan satırı göremezdi.
 */
async function expectDialogFits(page: Page, name: string, where: string) {
  const outside = await page.getByRole('dialog', { name }).evaluate((d) => {
    const box = d.getBoundingClientRect()
    return Array.from(d.querySelectorAll('*'))
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && (r.right > box.right + 1 || r.left < box.left - 1)
      })
      .map((el) => `<${el.tagName.toLowerCase()}> "${(el.textContent ?? '').trim().slice(0, 40)}"`)
  })
  expect(outside, `${where}: pencereden taşan öğeler`).toEqual([])
}
const publicList = (page: Page) => section(page).getByRole('list', { name: 'Sorular ve cevaplar' })
const barLink = (page: Page) => page.getByRole('navigation', { name: 'Bu sayfada' }).getByRole('link', { name: /^Soru ve cevap/ })

test.describe('misafir', () => {
  test.use({ storageState: NO_SESSION })

  test('önce 5 soru, "Tüm soruları göster" gerisini açar; bekleyen soru ve soranın adı görünmez; soru sormak girişe götürür', async ({
    page,
    createListing,
  }) => {
    const listing = await createListing({ title: `Soru vitrini ${uniq()}` })
    seedQuestions(listing.number, 'other', 7, 1)
    await page.goto(`/ilan/${listing.number}`)

    await expect(barLink(page)).toHaveText('Soru ve cevap (7)')
    const items = publicList(page).getByRole('listitem')
    await expect(items).toHaveCount(5)
    // En son cevaplanan önce
    await expect(items.first()).toContainText('Hazır soru 7')
    await expect(items.first()).toContainText('Hazır cevap 7')
    await expect(section(page)).not.toContainText('Bekleyen soru')
    await expect(section(page)).not.toContainText(runData().accounts.other.firstName)
    await expect(section(page)).not.toContainText('Sizin sorunuz')
    await expect(section(page).getByRole('button', { name: /^Kaldır/ })).toHaveCount(0)

    await section(page).getByRole('button', { name: 'Tüm soruları göster (7)' }).click()
    await expect(items).toHaveCount(7)
    // Düğme kaybolunca odak yeni açılan ilk soruya geçer
    await expect(items.nth(5)).toBeFocused()
    await expect(items.last()).toContainText('Hazır soru 1')

    await section(page).getByRole('button', { name: 'Satıcıya soru sor' }).click()
    await expect(page).toHaveURL(/\/giris$/)
  })

  test('soru yoksa boş durum; bölüm çubuğunda (0)', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Sorusuz ilan ${uniq()}` })
    await page.goto(`/ilan/${listing.number}`)
    await expect(barLink(page)).toHaveText('Soru ve cevap (0)')
    await expect(section(page)).toContainText('Henüz cevaplanmış soru yok. Ürünle ilgili merak ettiğinizi satıcıya sorabilirsiniz.')
    await expect(section(page).getByRole('button', { name: 'Satıcıya soru sor' })).toBeVisible()
  })

  test('bozuk yanıt bölümü çökertmez: "Tekrar dene" toparlar', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Bozuk yanıt ${uniq()}` })
    seedQuestions(listing.number, 'other', 1, 0)
    const path = `**/api/v1/listings/${listing.number}/questions?page=1`
    await page.route(path, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"answered":{}}' }))
    await page.goto(`/ilan/${listing.number}`)
    await expect(section(page).getByRole('alert')).toContainText('Sorular yüklenemedi')
    await expect(section(page)).not.toContainText('Henüz cevaplanmış soru yok')

    await page.unroute(path)
    await section(page).getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(publicList(page).getByRole('listitem')).toHaveCount(1)
  })

  test('okunamayan tarih bütün ilan sayfasını hata ekranına götürmez', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Bozuk tarih ${uniq()}` })
    const bad = {
      answered: {
        items: [{ id: 'x', text: 'Soru metni burada?', answer: 'Cevap.', askedAt: 'bozuk', answeredAt: 'bozuk', mine: false }],
        total: 1,
        page: 1,
        pageSize: 10,
      },
      mine: [],
      inbox: [],
      canAsk: true,
      askBlocked: null,
      canModerate: false,
    }
    await page.route(`**/api/v1/listings/${listing.number}/questions?page=1`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bad) }),
    )
    await page.goto(`/ilan/${listing.number}`)
    await expect(section(page).getByRole('alert')).toContainText('Sorular yüklenemedi')
    // Sayfanın geri kalanı yerinde
    await expect(page.getByRole('heading', { level: 1, name: listing.title })).toBeVisible()
  })
})

test.describe('sayfalama', () => {
  test.use({ storageState: NO_SESSION })

  test('sonraki sayfa yüklenemezse yüklenen sorular kalır, hata düğmenin yanında; yeniden denenince gelir', async ({
    page,
    createListing,
  }) => {
    const listing = await createListing({ title: `Çok sorulu ${uniq()}` })
    seedQuestions(listing.number, 'other', 12, 0)
    await page.goto(`/ilan/${listing.number}`)
    await section(page).getByRole('button', { name: 'Tüm soruları göster (12)' }).click()
    const items = publicList(page).getByRole('listitem')
    await expect(items).toHaveCount(10) // sunucunun sayfası 10

    const second = `**/api/v1/listings/${listing.number}/questions?page=2`
    await page.route(second, (route) => route.abort())
    await section(page).getByRole('button', { name: 'Daha fazla soru göster' }).click()
    await expect(section(page).getByRole('alert')).toContainText('Sorular yüklenemedi')
    await expect(items).toHaveCount(10)
    await expect(section(page).getByRole('button', { name: 'Satıcıya soru sor' })).toBeVisible()

    await page.unroute(second)
    await section(page).getByRole('button', { name: 'Tekrar dene' }).click()
    await expect(items).toHaveCount(12)
    await expect(items.nth(10)).toBeFocused()
    await expect(section(page).getByRole('alert')).toHaveCount(0)
  })
})

test.describe('alıcı', () => {
  test.use({ storageState: sessionFile('other') })

  test('soru sorar: kurala uymayan metin gönderilmez; sorusu yalnız ona "cevap bekleniyor" görünür, cevaplanınca "Sizin sorunuz"', async ({
    page,
    api,
    createListing,
  }) => {
    const listing = await createListing({ title: `Soru sorulan ilan ${uniq()}` })
    await page.goto(`/ilan/${listing.number}`)
    await section(page).getByRole('button', { name: 'Satıcıya soru sor' }).click()
    const box = section(page).getByLabel('Satıcıya sorunuz')
    await expect(box).toBeFocused()

    // Tarayıcıda da sunucunun kuralı: istek gitmeden alan hatası
    let asked = 0
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes(`/listings/${listing.number}/questions`)) asked++
    })
    await box.fill('Beni arayın: 0500 000 45 67')
    await section(page).getByRole('button', { name: 'Soruyu gönder' }).click()
    await expect(section(page)).toContainText('Telefon numarası ve e-posta yazılamaz')
    await expect(box).toHaveAttribute('aria-invalid', 'true')
    await box.fill('Kısa?')
    await section(page).getByRole('button', { name: 'Soruyu gönder' }).click()
    await expect(section(page)).toContainText('Soru en az 10 karakter olmalı')
    expect(asked).toBe(0)

    const text = `Kitabın içinde not ya da çizik var mı? ${uniq()}`
    await box.fill(text)
    await expect(section(page)).toContainText(`${text.length}/500`)
    await section(page).getByRole('button', { name: 'Soruyu gönder' }).click()
    await expect(page.getByText('Sorunuz satıcıya iletildi.')).toBeVisible()
    // Form kapanır, odak düğmeye döner
    await expect(section(page).getByRole('button', { name: 'Satıcıya soru sor' })).toBeFocused()
    const own = section(page).getByRole('region', { name: 'Sorularınız' })
    await expect(own).toContainText(text)
    await expect(own).toContainText('Satıcının cevabı bekleniyor')
    await expect(barLink(page)).toHaveText('Soru ve cevap (0)')

    // Satıcı cevaplar: soru herkese açık listeye geçer, "Sizin sorunuz" yalnız sorana
    const seller = await api('owner')
    const q = (await (await seller.get(`/api/v1/listings/${listing.number}/questions`)).json()) as ListingQuestions
    expect(q.inbox.map((i) => i.text)).toEqual([text])
    expect((await seller.post(`/api/v1/questions/${q.inbox[0]!.id}/answer`, { data: { text: 'Temiz, not yok.' } })).ok()).toBe(true)
    await page.reload()
    const item = publicList(page).getByRole('listitem').filter({ hasText: text })
    await expect(item).toContainText('Temiz, not yok.')
    await expect(item).toContainText('Sizin sorunuz')
    await expect(section(page).getByRole('region', { name: 'Sorularınız' })).toHaveCount(0)
    await expect(barLink(page)).toHaveText('Soru ve cevap (1)')
  })

  test('cevaplanmamış sorusunu geri çeker (karar #127); başkasının sorusunu şikâyet eder (karar #128)', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Geri çekme ${uniq()}` })
    seedQuestions(listing.number, 'other', 0, 1)
    seedQuestions(listing.number, 'moderator', 1, 0)
    await page.goto(`/ilan/${listing.number}`)

    await section(page).getByRole('button', { name: /^Geri çek/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Geri çek' }).click()
    await expect(page.getByText('Sorunuz geri çekildi.')).toBeVisible()
    await expect(section(page).getByRole('region', { name: 'Sorularınız' })).toHaveCount(0)
    await expect(section(page).getByRole('heading', { name: 'Soru ve cevap' })).toBeFocused()

    const item = publicList(page).getByRole('listitem')
    await item.getByRole('button', { name: 'Şikâyet et' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Soruyu şikâyet et')
    await dialog.getByText('Reklam ya da spam').click()
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await dialog.getByRole('button', { name: 'Tamam' }).click()
    await expect(item).toContainText('Şikâyet ettiniz')

    // Artık olmayan sayfa (son sorusunu geri çeken) boş kalmaz, dolu olan son sayfaya geçer
    seedQuestions(listing.number, 'other', 0, 1)
    await page.goto('/hesabim/sorular?sayfa=99')
    await expect(page).not.toHaveURL(/sayfa=99/)
    await expect(page.locator('#sorularim').getByRole('listitem').first()).toBeVisible()
  })

  test('yayımlanmayan sorusu yalnız ona "Yayımlanmadı" görünür', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: `Yayımlanmayan ${uniq()}` })
    seedQuestions(listing.number, 'other', 0, 1)
    const seller = await api('owner')
    const q = (await (await seller.get(`/api/v1/listings/${listing.number}/questions`)).json()) as ListingQuestions
    expect((await seller.post(`/api/v1/questions/${q.inbox[0]!.id}/reject`)).status()).toBe(204)

    await page.goto(`/ilan/${listing.number}`)
    const own = section(page).getByRole('region', { name: 'Sorularınız' })
    await expect(own).toContainText('Bekleyen soru 1')
    await expect(own).toContainText('Yayımlanmadı')
    await expect(publicList(page)).toHaveCount(0)
  })
})

test.describe('satıcı', () => {
  test.use({ storageState: sessionFile('owner') })

  test('bekleyen soruyu cevaplar ve birini yayımlamaz; kendi ilanına soru soramaz', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: `Satıcı kutusu ${uniq()}` })
    seedQuestions(listing.number, 'other', 0, 2)
    await page.goto(`/ilan/${listing.number}`)

    const inbox = section(page).getByRole('region', { name: /^Cevap bekleyen sorular/ })
    await expect(inbox).toContainText('Cevap bekleyen sorular (2)')
    await expect(section(page)).toContainText('Kendi ilanınıza soru soramazsınız.')
    await expect(section(page).getByRole('button', { name: 'Satıcıya soru sor' })).toHaveCount(0)
    // Satıcı soruyu kaldıramaz (yalnız moderatör); cevaplanmamışı "Yayımlama" ile geri çevirir
    await expect(section(page).getByRole('button', { name: /^Kaldır/ })).toHaveCount(0)

    // En eski önce: "Bekleyen soru 1"
    const first = inbox.getByRole('listitem').filter({ hasText: 'Bekleyen soru 1' })
    await first.getByRole('button', { name: 'Cevapla' }).click()
    const answerBox = first.getByLabel('Cevabınız')
    await expect(answerBox).toBeFocused()
    // Vazgeç formu kapatır, odak "Cevapla"ya döner
    await first.getByRole('button', { name: 'Vazgeç' }).click()
    await expect(first.getByRole('button', { name: 'Cevapla' })).toBeFocused()
    await first.getByRole('button', { name: 'Cevapla' }).click()
    await first.getByLabel('Cevabınız').fill('Sipariş gelince ertesi gün kargoya veriyorum.')
    await first.getByRole('button', { name: 'Cevabı yayımla' }).click()
    await expect(page.getByText('Cevabınız yayımlandı.')).toBeVisible()
    await expect(publicList(page).getByRole('listitem')).toHaveCount(1)
    // Cevaplanan soru kutudan çıkınca odak kaybolmaz: sıradaki sorunun "Cevapla" düğmesine geçer
    await expect(inbox.getByRole('listitem').filter({ hasText: 'Bekleyen soru 2' }).getByRole('button', { name: 'Cevapla' })).toBeFocused()
    await expect(publicList(page)).toContainText('Sipariş gelince ertesi gün kargoya veriyorum.')
    await expect(barLink(page)).toHaveText('Soru ve cevap (1)')
    await expect(inbox).toContainText('Cevap bekleyen sorular (1)')

    // Yayımlama: onay penceresi, odak "Vazgeç"te; Vazgeç hiçbir şey yapmaz
    const second = inbox.getByRole('listitem').filter({ hasText: 'Bekleyen soru 2' })
    await second.getByRole('button', { name: 'Yayımlama' }).click()
    const dialog = page.getByRole('dialog', { name: 'Bu soru yayımlanmasın mı?' })
    await expect(dialog).toContainText('Bekleyen soru 2')
    await expect(dialog.getByRole('button', { name: 'Vazgeç' })).toBeFocused()
    await dialog.getByRole('button', { name: 'Vazgeç' }).click()
    await expect(dialog).toBeHidden()
    await expect(second).toBeVisible()
    await second.getByRole('button', { name: 'Yayımlama' }).click()
    await dialog.getByRole('button', { name: 'Yayımlama' }).click()
    await expect(page.getByText('Soru yayımlanmayacak.')).toBeVisible()
    await expect(inbox).toHaveCount(0)
    // Kutuda soru kalmadı: odak bölüm başlığına
    await expect(page.getByRole('heading', { level: 2, name: 'Soru ve cevap' })).toBeFocused()
    await expect(section(page)).not.toContainText('Bekleyen soru 2')

    // Soranın gözünden: biri cevaplı, öteki yayımlanmadı
    const asker = (await (await (await api('other')).get(`/api/v1/listings/${listing.number}/questions`)).json()) as ListingQuestions
    expect(asker.answered.items.map((q) => q.text)).toEqual(['Bekleyen soru 1: kargoya ne zaman verirsiniz?'])
    expect(asker.mine.map((q) => q.status)).toEqual(['REMOVED'])
  })

  test('bu arada cevaplanmış soru: hata söylenir, kutudan düşer', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: `Eş zamanlı cevap ${uniq()}` })
    seedQuestions(listing.number, 'other', 0, 1)
    await page.goto(`/ilan/${listing.number}`)
    const inbox = section(page).getByRole('region', { name: /^Cevap bekleyen sorular/ })
    await inbox.getByRole('button', { name: 'Cevapla' }).click()
    await inbox.getByLabel('Cevabınız').fill('Bu sekmeden yazılan cevap.')

    // Başka sekmede cevaplandı
    const seller = await api('owner')
    const q = (await (await seller.get(`/api/v1/listings/${listing.number}/questions`)).json()) as ListingQuestions
    expect((await seller.post(`/api/v1/questions/${q.inbox[0]!.id}/answer`, { data: { text: 'Öbür sekmeden cevap.' } })).ok()).toBe(true)

    await inbox.getByRole('button', { name: 'Cevabı yayımla' }).click()
    await expect(page.getByText('Bu soru zaten cevaplandı.')).toBeVisible()
    await expect(inbox).toHaveCount(0)
    await expect(publicList(page)).toContainText('Öbür sekmeden cevap.')
    await expect(publicList(page)).not.toContainText('Bu sekmeden yazılan cevap.')
  })

  test('telefonda, büyük yazıda da taşma yok (satıcı kutusu, açık cevap formu, cevaplar)', async ({ page, createListing }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    const listing = await createListing({ title: `Dar ekran ${uniq()}` })
    seedQuestions(listing.number, 'other', 2, 1)
    const cdp = await page.context().newCDPSession(page)
    // Normal yazı ve tarayıcıda %200 yazı
    for (const [standard, fixed] of [
      [16, 13],
      [32, 26],
    ]) {
      await cdp.send('Page.setFontSizes', { fontSizes: { standard, fixed } })
      await page.goto(`/ilan/${listing.number}`)
      await expect(page.locator('html')).toHaveCSS('font-size', `${standard}px`)
      await section(page).getByRole('button', { name: 'Cevapla' }).focus()
      await page.keyboard.press('Enter')
      await expect(section(page).getByLabel('Cevabınız')).toBeVisible()
      await expectNoHorizontalOverflow(page, `soru ve cevap 320 px, yazı ${standard}px`)
      // "Yayımlama" onay penceresi de sığar
      // %200 yazıda ekranın çoğunu yapışkan üst menü ve alt menü kaplar: düğmelere klavyeyle basılır
      await section(page).getByRole('button', { name: 'Vazgeç' }).focus()
      await page.keyboard.press('Enter')
      await section(page).getByRole('button', { name: 'Yayımlama' }).focus()
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog', { name: 'Bu soru yayımlanmasın mı?' })).toBeVisible()
      await expectDialogFits(page, 'Bu soru yayımlanmasın mı?', `Yayımlama penceresi 320 px, yazı ${standard}px`)
      await page.keyboard.press('Escape')
    }
  })
})

test.describe('İlanlarım', () => {
  test.use({ storageState: sessionFile('owner') })

  test('kartta "N soru cevap bekliyor": ilan sayfasında Soru ve cevap bölümüne götürür', async ({ page, createListing }) => {
    const tag = `sorulu${uniq()}`
    const listing = await createListing({ title: `${tag} ilan` })
    const quiet = await createListing({ title: `${tag} sorusuz` })
    seedQuestions(listing.number, 'other', 1, 2)
    await page.goto(`/ilanlarim?durum=yayinda&ara=${tag}`)

    const card = (title: string) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    await expect(card(quiet.title)).toBeVisible()
    await expect(card(quiet.title)).not.toContainText('soru cevap bekliyor')
    const link = card(listing.title).getByRole('link', { name: '2 soru cevap bekliyor' })
    await link.click()
    await expect(page).toHaveURL(new RegExp(`/ilan/${listing.number}#soru-ve-cevap$`))
    // Bölüme kayılır, odak başlıkta; bekleyen sorular ekranda
    await expect(page.getByRole('heading', { level: 2, name: 'Soru ve cevap' })).toBeFocused()
    await expect(section(page).getByRole('region', { name: /^Cevap bekleyen sorular/ })).toBeInViewport()
  })
})

test.describe('moderatör', () => {
  test.use({ storageState: sessionFile('moderator') })

  test('kaldırma penceresi 320 px ve %200 yazıda taşmaz', async ({ page, createListing }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    const listing = await createListing({ title: `Dar kaldırma ${uniq()}` })
    seedQuestions(listing.number, 'other', 1, 0)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } })
    await page.goto(`/ilan/${listing.number}`)
    await expect(page.locator('html')).toHaveCSS('font-size', '32px')
    await section(page)
      .getByRole('button', { name: /^Kaldır/ })
      .focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Soruyu kaldır' })).toBeVisible()
    await expectDialogFits(page, 'Soruyu kaldır', 'Kaldırma penceresi 320 px, yazı 32px')
  })

  test('kodun 12 saati dolduysa "Kaldır" yine görünür, kod sorulur; vazgeçilince gerekçe yerinde kalır (karar #110)', async ({ page, createListing }) => {
    const listing = await createListing({ title: `Süresi dolan kod ${uniq()}` })
    seedQuestions(listing.number, 'other', 1, 0)
    // Süre dolunca sunucu yetkiyi göstermez, kaldırmayı da kodsuz yapmaz
    await page.route(/\/api\/v1\/listings\/\d+\/questions/, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), canModerate: false } })
    })
    await page.route('**/api/v1/admin/questions/*/remove', (route) => route.fulfill({ status: 403, json: { code: 'TWO_FACTOR_REQUIRED', message: 'Kod gerekli' } }))
    await page.route('**/api/v1/auth/two-factor/verify', (route) => route.fulfill({ status: 200, json: {} }))
    await page.goto(`/ilan/${listing.number}`)
    await publicList(page).getByRole('button', { name: /^Kaldır/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Soruyu kaldır' })
    await dialog.getByLabel('Gerekçe').fill('Ürünle ilgisiz içerik.')
    await dialog.getByRole('button', { name: 'Kaldır' }).click()
    const code = page.getByRole('dialog', { name: 'Doğrulama kodu' })
    await code.getByRole('button', { name: 'Vazgeç' }).click()
    await expect(code).toBeHidden()
    await expect(dialog.getByLabel('Gerekçe')).toHaveValue('Ürünle ilgisiz içerik.')
    await dialog.getByRole('button', { name: 'Kaldır' }).click()
    await expect(code).toBeVisible()
    await page.unroute('**/api/v1/admin/questions/*/remove')
    await code.getByLabel('Doğrulama kodu').fill('123456')
    await expect(page.getByText('Soru kaldırıldı.')).toBeVisible()
    await expect(dialog).toBeHidden()
  })

  test('soruyu gerekçeyle kaldırır: listeden ve sayıdan düşer, soran "Yayımlanmadı" görür', async ({ page, api, createListing }) => {
    const listing = await createListing({ title: `Kaldırılan soru ${uniq()}` })
    seedQuestions(listing.number, 'other', 2, 0)
    await page.goto(`/ilan/${listing.number}`)
    await expect(barLink(page)).toHaveText('Soru ve cevap (2)')
    // Her cevaplı soruda "Kaldır"
    const items = publicList(page).getByRole('listitem')
    await expect(items).toHaveCount(2)
    await items
      .filter({ hasText: 'Hazır soru 2' })
      .getByRole('button', { name: /^Kaldır/ })
      .click()

    const dialog = page.getByRole('dialog', { name: 'Soruyu kaldır' })
    await expect(dialog).toContainText('Hazır cevap 2')
    const reason = dialog.getByLabel('Gerekçe')
    await expect(reason).toBeFocused()
    // Gerekçesiz gönderilmez
    await dialog.getByRole('button', { name: 'Kaldır' }).click()
    await expect(dialog).toContainText('Gerekçe zorunlu')
    await reason.fill('Ürünle ilgisiz içerik.')
    await dialog.getByRole('button', { name: 'Kaldır' }).click()

    await expect(page.getByText('Soru kaldırıldı.')).toBeVisible()
    await expect(dialog).toBeHidden()
    await expect(items).toHaveCount(1)
    await expect(publicList(page)).not.toContainText('Hazır soru 2')
    await expect(barLink(page)).toHaveText('Soru ve cevap (1)')
    // Kaldırılan düğme yok: odak bölüm başlığına geçer
    await expect(page.getByRole('heading', { level: 2, name: 'Soru ve cevap' })).toBeFocused()

    const asker = (await (await (await api('other')).get(`/api/v1/listings/${listing.number}/questions`)).json()) as ListingQuestions
    expect(asker.answered.items.map((q) => q.text)).toEqual(['Hazır soru 1: ürün hakkında bilgi verir misiniz?'])
    expect(asker.mine.map((q) => [q.text, q.status])).toEqual([['Hazır soru 2: ürün hakkında bilgi verir misiniz?', 'REMOVED']])
  })
})
