import type { Page } from '@playwright/test'
import type { AdminListingDetail } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/**
 * Yönetim › İlanlar ve İlan İnceleme: temel akış + kendi ilanına karar verememe ve
 * iki moderatörün aynı anda karar vermesi (karar #41–#44). Kurumsal panel (karar #75): karar yan panelde
 * (seçenek + gerekçe + gönder), otomatik denetim, kısayollar, karardan sonra sıradaki ilan. Sunucu kuralları (sürüm, tek
 * transaction, işlem kaydı) backend e2e testlerinde; burada moderatörün gördüğü ve kararın gerçekten kaydedildiği.
 */
test.use({ storageState: sessionFile('moderator') })

const reviewUrl = (id: string) => `/yonetim/ilanlar/${id}`
/** Sağ sütun: karar paneli (ya da son karar), satıcı ve kurallar */
const side = (page: Page) => page.getByRole('complementary', { name: 'Karar ve satıcı' })
/** Karar paneli (masaüstü) */
const panel = (page: Page) => page.getByRole('form', { name: 'Karar' })
type Decision = 'Onayla' | 'Düzeltme iste' | 'Yayından kaldır'
/** Karar seçeneği: adında altındaki açıklama da var ("Onayla Yayına alınır, …") */
const option = (page: Page, label: Decision) => panel(page).getByRole('radio', { name: new RegExp(`^${label}`) })
/** Gönder düğmesi seçilen kararın adını taşır (karar #105) */
const submit = (page: Page, label: Decision) => panel(page).getByRole('button', { name: label, exact: true })
/** Testte karardan sonra aynı ilanda kalınsın (kuyruk başka testlerin ilanlarıyla dolu) */
const stayHere = (page: Page) => panel(page).getByRole('checkbox', { name: 'Sonrakine geç' }).uncheck()
/** Başlık şeridiyle bulunan bölüm ("İlan bilgileri", "Son karar") */
const section = (page: Page, title: string) => page.getByRole('region', { name: title, exact: true })
/** Ortadaki bölmenin başlığı: ad, fiyat, durum */
const head = (page: Page) => page.getByRole('region', { name: 'İlan', exact: true }).locator('header')
const timeline = (page: Page) => page.getByRole('list', { name: 'Durum geçmişi' })
const openHistory = (page: Page) => page.getByRole('navigation', { name: 'Görünüm' }).getByRole('link', { name: /^Geçmiş/ }).click()

test('arama yazılıp hemen bir ilana basılınca ilan açılır: gecikmeli arama geçişi iptal etmez', async ({ page, createListing }) => {
  const l = await createListing({ title: `Hızlı açılan ${uniq()}`, to: 'PENDING_REVIEW' })
  await page.goto(`/yonetim/ilanlar?ara=${encodeURIComponent(l.title)}`)
  const row = page.getByRole('region', { name: 'İlanlar listesi' }).getByRole('link', { name: new RegExp(l.title) })
  await expect(row).toBeVisible()
  // Aramanın yazıldığı an geçişin neresine denk gelirse gelsin: kutu ekranda kaldıkça yeni arama gönderilir
  const sent = await row.evaluate(async (link: HTMLElement) => {
    const box = document.querySelector<HTMLInputElement>('form[role=search] input')!
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const wait = () => new Promise((r) => setTimeout(r, 0))
    link.click()
    let count = 0
    for (const end = performance.now() + 1500; box.isConnected && performance.now() < end; count++) {
      setValue.call(box, `Hızlı ${count}`)
      box.dispatchEvent(new Event('input', { bubbles: true }))
      await wait()
      box.form?.requestSubmit()
      await wait()
    }
    return count
  })
  expect(sent).toBeGreaterThan(0)
  await expect(page).toHaveURL(reviewUrl(l.id))
  await expect(page.getByRole('heading', { name: l.title }).first()).toBeVisible()
})

test('ilanın kodu inerken geri dönülürse liste araması çalışmaya devam eder', async ({ page, createListing }) => {
  const l = await createListing({ title: `Yarım kalan ${uniq()}`, to: 'PENDING_REVIEW' })
  const published = await createListing({ title: `Yayındaki ${uniq()}` })
  // İnceleme ekranının kodu bekletilir
  await page.route('**/assets/listing-review-page-*.js', () => {})
  await page.goto('/yonetim/ilanlar')
  await page.getByRole('navigation', { name: 'İlan durumu' }).getByRole('link', { name: /^Yayında/ }).click()
  await expect(page).toHaveURL(/durum=/)
  await page.getByRole('region', { name: 'İlanlar listesi' }).getByRole('link', { name: new RegExp(published.title) }).click()
  await page.goBack()
  await expect(page).not.toHaveURL(/durum=/)
  await page.getByRole('search').getByRole('textbox').fill(l.title)
  await expect(page).toHaveURL(/[?&]ara=/)
  await expect(page.getByRole('link', { name: new RegExp(l.title) })).toBeVisible()
})

test('bekleyen ilan kuyrukta; açınca fotoğrafları, ürün bilgileri, otomatik denetim ve sahibiyle doğru ilan görünür', async ({ page, createListing, myListing }) => {
  const l = await createListing({
    title: `Tablet ${uniq()}`,
    to: 'PENDING_REVIEW',
    category: 'telefon',
    attributes: { hafiza: '128 GB', garanti: true },
    photos: 2,
    price: 3200,
    condition: 'USED',
    city: 'İzmir',
    brand: 'Lenovo',
  })
  const saved = await myListing(l.id)
  const { accounts, category } = runData()

  // Kuyrukta ara (başlıkla); satırda ürün bilgisi; klavyeyle (satıra gel, Enter) aç
  await page.goto('/yonetim/ilanlar')
  const list = page.getByRole('region', { name: 'İlanlar listesi' })
  const box = page.getByRole('search').getByRole('textbox')
  await box.fill(l.title)
  const row = list.getByRole('link', { name: new RegExp(l.title) })
  // Bağlantı yalnız başlıktır (karar #93, satırın tamamına yayılır); bilgiler satırda
  const line = list.getByRole('row').filter({ has: page.getByRole('link', { name: new RegExp(l.title) }) })
  await expect(line).toContainText(`No ${l.number}, İkinci el, Lenovo, 2 fotoğraf`)
  await expect(line).toContainText('3.200 TL')
  await box.blur()
  // Arama sonucu gelsin (liste daralsın), sonra satıra gelinir (J/K yalnız listedeyken çalışır, WCAG 2.1.4)
  await expect(list.locator('a[data-row]')).toHaveCount(1)
  await row.focus()
  await expect(row).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(reviewUrl(l.id))
  // Satıcının bütün ilanları hesap kimliğiyle süzülür (e-posta araması benzer adresleri de bulurdu, karar #78)
  await expect(page.getByRole('link', { name: 'Tüm ilanları' })).toHaveAttribute('href', /[?&]sahip=[0-9a-f-]{36}(&|$)/)

  // Başlık: durum, ad, fiyat, ürün bilgisi
  await expect(page.getByRole('heading', { name: l.title, level: 1 })).toBeVisible()
  await expect(head(page)).toContainText('3.200 TL, ikinci el, İzmir')
  // Solda kuyruk: bu ilan seçili
  await expect(page.getByRole('navigation', { name: 'Kuyruk' }).locator('a[aria-current="page"]')).toContainText(l.title)
  const seller = section(page, 'Satıcı')
  await expect(seller.getByText(fullName(accounts.owner))).toBeVisible()
  await expect(seller.getByText(accounts.owner.email)).toBeVisible()

  // Fotoğraflar: kapak büyük, küçüğüne basınca o büyür; büyüğe basınca tam ekran
  const photos = page.getByRole('region', { name: 'Fotoğraflar' })
  await expect(photos.getByAltText(`${l.title}, 1. fotoğraf`)).toHaveAttribute('src', new RegExp(saved.photos[0].id))
  await photos.getByRole('button', { name: '2. fotoğraf', exact: true }).click()
  await expect(photos.getByAltText(`${l.title}, 2. fotoğraf`)).toHaveAttribute('src', new RegExp(saved.photos[1].id))
  await photos.getByRole('button', { name: '2. fotoğrafı tam ekran aç' }).click()
  await expect(page.getByRole('dialog', { name: `${l.title} — fotoğraflar` })).toBeVisible()
  await page.keyboard.press('Escape')

  // Otomatik denetim: sorun yok satırları
  const checks = section(page, 'Otomatik denetim')
  await expect(checks).toContainText('2 fotoğraf')
  await expect(checks).toContainText('İletişim bilgisi yok')
  await expect(checks).toContainText('Kategori açık')

  // Bilgiler (ürün bilgisi dahil) ve geçmiş
  const info = section(page, 'İlan bilgileri')
  await expect(info.getByText(`${category.parentName} › Telefon`)).toBeVisible()
  for (const text of ['İkinci el', 'Lenovo', 'İzmir', 'Hafıza', '128 GB', '1 adet']) await expect(info.getByText(text, { exact: true })).toBeVisible()
  await expect(section(page, 'Açıklama')).toContainText(saved.description)
  await openHistory(page)
  await expect(timeline(page)).toContainText('Onaya gönderdi')

  // Sitede görünümü: alıcının göreceği sayfa, sitenin kendi parçalarıyla
  await page.getByRole('link', { name: 'Sitede görünümü' }).click()
  await expect(page).toHaveURL(/gorunum=site/)
  await expect(page.getByText('Onaylanırsa alıcılar böyle görecek')).toBeVisible()
  // Telefon düğmesi: sitenin telefon düzeni kendi genişliğinde çizilir, içindekilere basılamaz
  const screens = page.getByRole('group', { name: 'Ekran' })
  await screens.getByRole('button', { name: 'Telefon' }).click()
  const phone = page.locator('iframe[title="Telefonda görünümü"]')
  await expect(phone).toHaveJSProperty('offsetWidth', 390)
  await expect(phone.contentFrame().locator('[inert]')).toContainText(l.title)
  await screens.getByRole('button', { name: 'Bilgisayar' }).click()
  await expect(phone).toHaveCount(0)
})

test('ilan onaylanır: durum Yayında, geçmişe onay kaydı yazılır', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Yürüyüş bandı ${uniq()}`, to: 'PENDING_REVIEW' })
  const moderator = fullName(runData().accounts.moderator)

  await page.goto(reviewUrl(l.id))
  // Seçmeden gönderilemez; seçmek göndermez
  await expect(panel(page).getByRole('button', { name: 'Kararı ver' })).toBeDisabled()
  // Fareyle seçilen seçenekte (odak radyo düğmesinde) 1/2/3 kısayolları yine çalışır
  await option(page, 'Onayla').check()
  await page.keyboard.press('2')
  await expect(option(page, 'Düzeltme iste')).toBeChecked()
  await option(page, 'Onayla').check()
  await stayHere(page)
  await submit(page, 'Onayla').click()

  await expect(page.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Karar kaydedildi.' })).toBeVisible()
  await expect(head(page).getByText('Yayında', { exact: true })).toBeVisible()
  await expect(option(page, 'Onayla')).toHaveCount(0) // yayındaki ilanda yalnız "Yayından kaldır" kalır
  // Aynı ilanda kalındı: verilen karar seçili kalmaz, ikinci basış eski kararı göndermez
  await expect(panel(page).getByRole('button', { name: 'Kararı ver' })).toBeDisabled()
  await expect(option(page, 'Yayından kaldır')).not.toBeChecked()
  await openHistory(page)
  await expect(timeline(page).getByRole('listitem').first()).toContainText('Onayladı')
  await expect(timeline(page).getByRole('listitem').first()).toContainText(`${moderator}, yönetim`)

  // Sunucuda: sahibi Yayında görür; geçmişin ilk satırı moderatörün onayı
  expect((await myListing(l.id)).status).toBe('PUBLISHED')
  const detail = (await (await (await api('moderator')).get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect(detail.history[0]).toMatchObject({ fromStatus: 'PENDING_REVIEW', toStatus: 'PUBLISHED', actor: { name: moderator } })
})

test('gerekçesiz düzeltme istenemez; gerekçeyle kaydedilir ve ilan sahibi gerekçeyi görür', async ({ page, browser, baseURL, createListing, myListing }) => {
  const l = await createListing({ title: `Elektrikli süpürge ${uniq()}`, to: 'PENDING_REVIEW' })
  const decisions: string[] = []
  page.on('request', (r) => r.method() === 'POST' && /\/admin\/listings\/[^/]+\/reject$/.test(r.url()) && decisions.push(r.url()))

  await page.goto(reviewUrl(l.id))
  await expect(option(page, 'Düzeltme iste')).toBeVisible()
  // Klavye: 2 "Düzeltme iste"yi seçer ve gerekçe kutusuna odaklanır; Ctrl+Enter gönderir (boşken hata, istek yok)
  await page.keyboard.press('2')
  await expect(option(page, 'Düzeltme iste')).toBeChecked()
  const reason = panel(page).getByRole('textbox', { name: 'Gerekçe' })
  await expect(reason).toBeFocused()
  await stayHere(page)
  await reason.focus()
  await page.keyboard.press('Control+Enter')
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(reason).toHaveAccessibleDescription(/^En az 5 karakter yazın/)
  // Çok kısa
  await reason.fill('Yok')
  await submit(page, 'Düzeltme iste').click()
  await expect(reason).toHaveAccessibleDescription(/^En az 5 karakter yazın/)
  expect(decisions).toEqual([])
  expect((await myListing(l.id)).status).toBe('PENDING_REVIEW')

  // Hazır gerekçe kutuya yazılır, moderatör düzenleyebilir; gönderilince kaydedilir
  await reason.fill('')
  await panel(page).getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: 'Açıklama' }).click()
  const text = 'Açıklama yetersiz; ürünün durumunu ve önemli özelliklerini yazın.'
  await expect(reason).toHaveValue(text)
  await submit(page, 'Düzeltme iste').click()
  await expect(page.getByText('Düzeltme istendi. Satıcı gerekçeyi görecek.')).toBeVisible()
  expect(decisions).toHaveLength(1)

  // Son kararda ve geçmişte gerekçe
  const final = section(page, 'Son karar')
  await expect(final).toContainText('Düzeltme istendi')
  await expect(final).toContainText(text)
  await expect(head(page).getByText('Reddedildi', { exact: true })).toBeVisible()
  await openHistory(page)
  await expect(timeline(page).getByRole('listitem').first()).toContainText(text)
  expect(await myListing(l.id)).toMatchObject({ status: 'REJECTED', statusReason: text })

  // İlan sahibi kendi ekranında gerekçeyi görür
  // Elle açılan pencere ayardaki adresi devralmaz: baseURL açıkça verilir
  const ownerContext = await browser.newContext({ baseURL, storageState: sessionFile('owner') })
  const ownerPage = await ownerContext.newPage()
  await ownerPage.goto('/ilanlarim?durum=reddedilen')
  const ownerCard = ownerPage.getByRole('article').filter({ hasText: l.title })
  await expect(ownerCard.getByText(text)).toBeVisible()
  await ownerContext.close()
})

test('yayındaki ilan gerekçeyle kaldırılır; gerekçe ve karar veren saklanır; üye aynı işlemi yapamaz', async ({ page, api, createListing, myListing }) => {
  const tag = uniq()
  const l = await createListing({ title: `Serum askısı ${tag}` })
  const other = await createListing({ title: `Tansiyon aleti ${tag}` })
  const moderator = fullName(runData().accounts.moderator)
  const text = 'Yasaklı ilan: size ait olmayan ürün satılamaz.'

  // Üye: yönetim ekranı açılmaz, doğrudan istek reddedilir, ilan yayında kalır
  const plainMember = await api('owner')
  const { updatedAt: version } = await myListing(other.id)
  const res = await plainMember.post(`/api/v1/admin/listings/${other.id}/remove`, { data: { version, reason: text } })
  expect(res.status()).toBe(403)
  expect((await myListing(other.id)).status).toBe('PUBLISHED')

  // Moderatör: yayındaki ilanda yalnız "Yayından kaldır" vardır; sıradakini açma seçeneği yok (kuyrukta değil)
  await page.goto(reviewUrl(l.id))
  await expect(option(page, 'Yayından kaldır')).toBeVisible()
  await expect(option(page, 'Onayla')).toHaveCount(0)
  await expect(option(page, 'Düzeltme iste')).toHaveCount(0)
  await expect(panel(page).getByRole('checkbox')).toHaveCount(0)
  await option(page, 'Yayından kaldır').check()
  await expect(panel(page).getByText(/Kesin karar/)).toBeVisible()
  await panel(page).getByRole('textbox', { name: 'Gerekçe' }).fill(text)
  await submit(page, 'Yayından kaldır').click()
  await expect(page.getByText('İlan yayından kaldırıldı.')).toBeVisible()

  const final = section(page, 'Son karar')
  await expect(final).toContainText('Yayından kaldırıldı')
  await expect(final).toContainText(moderator)
  await expect(page).toHaveURL(reviewUrl(l.id)) // yayındaki ilanı kaldırmak kuyruk işi değil: sayfada kalınır
  await expect(final).toContainText(text)

  const detail = (await (await (await api('moderator')).get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect(detail).toMatchObject({ status: 'REMOVED', statusReason: text, allowedActions: [] })
  expect(detail.history[0]).toMatchObject({ toStatus: 'REMOVED', reason: text, actor: { name: moderator } })
})

test('toplu işlem (karar #129): seçilen ilanlar birlikte onaylanır; bu arada karar verilen ilan nedeniyle yazılır', async ({
  page,
  api,
  createListing,
  myListing,
}) => {
  const word = uniq()
  const a = await createListing({ title: `Toplu bir ${word}`, to: 'PENDING_REVIEW' })
  const b = await createListing({ title: `Toplu iki ${word}`, to: 'PENDING_REVIEW' })
  await page.goto(`/yonetim/ilanlar?ara=${word}`)
  await page.getByRole('checkbox', { name: `Seç: Toplu bir ${word}` }).check()
  const bar = page.getByRole('region', { name: 'Toplu işlem' })
  await expect(bar).toContainText('1 ilan seçildi')
  await bar.getByRole('button', { name: 'Hepsini seç' }).click()
  await expect(bar).toContainText('2 ilan seçildi')

  // Liste açıkken başka bir moderatör birini onaylar
  const mod = await api('moderator')
  const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${b.id}`)).json()) as AdminListingDetail
  expect((await mod.post(`/api/v1/admin/listings/${b.id}/approve`, { data: { version } })).ok()).toBe(true)

  await bar.getByRole('button', { name: 'Onayla' }).click()
  await page.getByRole('dialog', { name: '2 ilanı onayla' }).getByRole('button', { name: 'Onayla' }).click()
  const result = page.getByRole('dialog', { name: '1 kayıt değişmedi' })
  await expect(result).toContainText(`Toplu iki ${word}`)
  await result.getByRole('button', { name: 'Tamam' }).click()
  await expect(bar).toHaveCount(0)
  expect((await myListing(a.id)).status).toBe('PUBLISHED')
})

test('moderatör kendi ilanı hakkında karar veremez', async ({ page, api, createListing }) => {
  const own = await createListing({ title: `Moderatörün kendi ilanı ${uniq()}`, to: 'PENDING_REVIEW', owner: 'moderator' })

  // Kuyrukta "Sizin ilanınız" işareti
  await page.goto(`/yonetim/ilanlar?ara=${encodeURIComponent(own.title)}`)
  await expect(
    page.getByRole('row').filter({ has: page.getByRole('link', { name: new RegExp(own.title) }) }),
  ).toContainText('Sizin ilanınız')

  await page.goto(reviewUrl(own.id))
  await expect(side(page).getByText('Kendi ilanınız hakkında karar veremezsiniz')).toBeVisible()
  await expect(panel(page)).toHaveCount(0)

  // Doğrudan istek de reddedilir
  const mod = await api('moderator')
  const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${own.id}`)).json()) as AdminListingDetail
  const res = await mod.post(`/api/v1/admin/listings/${own.id}/approve`, { data: { version } })
  expect(res.status()).toBe(403)
  expect((await res.json()).code).toBe('OWN_LISTING')
})

test('iki moderatör aynı anda karar verirse ikinci karar uygulanmaz, güncel hâl gösterilir', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Bebek telsizi ${uniq()}`, to: 'PENDING_REVIEW' })
  await page.goto(reviewUrl(l.id))
  await expect(option(page, 'Düzeltme iste')).toBeVisible()

  // Bu sırada başka bir moderatör (sayfa açıkken) ilanı onaylar
  const mod = await api('moderator')
  const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect((await mod.post(`/api/v1/admin/listings/${l.id}/approve`, { data: { version } })).ok()).toBe(true)

  // Ekranda eski hâl duruyor; reddetmeye çalışınca sunucu kabul etmez
  await option(page, 'Düzeltme iste').check()
  await stayHere(page)
  await panel(page).getByRole('textbox', { name: 'Gerekçe' }).fill('Fotoğraflar ürünü net göstermiyor.')
  await submit(page, 'Düzeltme iste').click()

  // Sunucu önce durumu denetler: ilan artık onay beklemiyor. Neden kararın yanında yazar, ekran güncel hâle yenilenir
  await expect(panel(page).getByRole('alert')).toContainText('Bu ilan "Yayında" durumunda; bu işlem yapılamaz.')
  await expect(panel(page).getByRole('alert')).toContainText('Ekran güncel hâliyle yenilendi')
  await expect(head(page).getByText('Yayında', { exact: true })).toBeVisible()
  expect((await myListing(l.id)).status).toBe('PUBLISHED') // düzeltme isteği uygulanmadı
})

test('otomatik denetim iletişim bilgisini ve satıcının geçmişini uyarır; karardan sonra sıradaki ilan açılır', async ({ page, api, createListing, myListing }) => {
  const tag = uniq()
  // Satıcının daha önce kaldırılmış bir ilanı olsun
  const old = await createListing({ title: `Eski ilan ${tag}` })
  const mod = await api('moderator')
  const { updatedAt: v1 } = (await (await mod.get(`/api/v1/admin/listings/${old.id}`)).json()) as AdminListingDetail
  expect((await mod.post(`/api/v1/admin/listings/${old.id}/remove`, { data: { version: v1, reason: 'Yasaklı ürün satışı.' } })).ok()).toBe(true)
  const l = await createListing({ title: `Ulaşın 0500 000 57 45 ${tag}`, to: 'PENDING_REVIEW' })
  await createListing({ title: `Sıradaki bekleyen ${tag}`, to: 'PENDING_REVIEW' })

  // Listede satıcının geçmişi satırda yazar
  await page.goto(`/yonetim/ilanlar?ara=${encodeURIComponent(l.title)}`)
  await expect(page.getByRole('row').filter({ has: page.getByRole('link', { name: new RegExp(tag) }) })).toContainText(
    /ilanı kaldırılmış/,
  )

  await page.goto(reviewUrl(l.id))
  const checks = section(page, 'Otomatik denetim')
  await expect(checks).toContainText('İletişim bilgisi olabilir')
  await expect(checks).toContainText('Başlık: telefon')
  // Bulunduğu yerde işaretlenir: başlıktaki numara başlığın içinde
  await expect(page.getByRole('heading', { level: 1 }).locator('mark')).toHaveText('0500 000 57 45')
  await expect(checks).toContainText(/Satıcının \d+ ilanı kaldırılmış/)
  await expect(section(page, 'Satıcı').getByRole('definition').last()).not.toHaveText('0')

  // "Sonrakine geç" açık (varsayılan): karardan sonra başka bir bekleyen ilana geçilir
  await option(page, 'Düzeltme iste').check()
  await panel(page).getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: 'İletişim bilgisi' }).click()
  await submit(page, 'Düzeltme iste').click()
  await expect(page.getByText('Düzeltme istendi. Satıcı gerekçeyi görecek.')).toBeVisible()
  await expect(page).not.toHaveURL(reviewUrl(l.id))
  await expect(page).toHaveURL(/\/yonetim\/ilanlar\/[0-9a-f-]{36}$/)
  await expect(head(page)).toContainText(/bekliyor|az önce geldi/)
  expect((await myListing(l.id)).status).toBe('REJECTED')
})

test('karardan sonra sıradaki ilana bakılamazsa "kuyruk boş" denmez; Yeniden dene kararı tekrar göndermez; boş kuyruk ayrı yazılır', async ({ page, createListing, myListing }) => {
  const l = await createListing({ title: `Sıradaki denemesi ${uniq()}`, to: 'PENDING_REVIEW' })
  const decisions: string[] = []
  page.on('request', (r) => r.method() === 'POST' && /\/admin\/listings\/[^/]+\/(approve|reject|remove)$/.test(r.url()) && decisions.push(r.url()))
  // Sıradaki ilan sorgusu ağ hatası verir (karar isteği etkilenmez)
  await page.route('**/api/v1/admin/listings/next*', (route) => route.abort())

  await page.goto(reviewUrl(l.id))
  await option(page, 'Onayla').check()
  await submit(page, 'Onayla').click()
  const banner = page.getByRole('status').filter({ hasText: 'Karar kaydedildi' })
  await expect(banner).toContainText('Karar kaydedildi; sıradaki ilan kontrol edilemedi.')
  await expect(banner).not.toContainText('bekleyen başka ilan yok')
  expect((await myListing(l.id)).status).toBe('PUBLISHED')

  // "Yeniden dene" yalnız kuyruğa bakar; bu kez kuyruk gerçekten boş: ayrı mesaj, karar ikinci kez gitmez
  await page.unroute('**/api/v1/admin/listings/next*')
  await page.route('**/api/v1/admin/listings/next*', (route) => route.fulfill({ json: { id: null } }))
  await banner.getByRole('button', { name: 'Yeniden dene' }).click()
  await expect(banner).toContainText('Kuyrukta bekleyen başka ilan yok.')
  await expect(banner.getByRole('link', { name: 'Listeye dön' })).toBeVisible()
  expect(decisions).toHaveLength(1)
})
