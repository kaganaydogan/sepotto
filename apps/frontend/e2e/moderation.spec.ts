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
/** Karar seçeneği: adında altındaki açıklama da var ("Onayla Yayına alınır, …") */
const option = (page: Page, label: 'Onayla' | 'Reddet' | 'Yayından Kaldır') =>
  panel(page).getByRole('radio', { name: new RegExp(`^${label}`) })
/** Gönder düğmesi seçilen kararın adını taşır; sıradakine geçilecekse sonuna "ve sıradakine geç" eklenir (karar #93) */
const submit = (page: Page, label: 'Onayla' | 'Reddet' | 'Yayından kaldır') =>
  panel(page).getByRole('button', { name: new RegExp(`^${label}( ve sıradakine geç)?$`) })
/** Testte karardan sonra aynı ilanda kalınsın (kuyruk başka testlerin ilanlarıyla dolu) */
const stayHere = (page: Page) => panel(page).getByRole('checkbox', { name: 'Karardan sonra sıradaki ilanı aç' }).uncheck()
/** Başlığıyla bulunan kart ("İlan bilgileri", "Durum geçmişi") */
const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: title, level: 2 }) })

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
  const list = page.getByRole('region', { name: 'İlan listesi' })
  await list.getByRole('search').getByRole('textbox').fill(l.title)
  await list.getByRole('search').getByRole('button', { name: 'Ara', exact: true }).click()
  const row = list.getByRole('link', { name: new RegExp(l.title) })
  // Bağlantı yalnız başlıktır (karar #93, satırın tamamına yayılır); bilgiler satırda
  const line = list.getByRole('listitem').filter({ has: page.getByRole('link', { name: new RegExp(l.title) }) })
  // Ürün durumu başlığın yanında etiket (karar #93), marka ve şehir ürün satırında
  await expect(line.getByText('İkinci el', { exact: true })).toBeVisible()
  await expect(line).toContainText('Lenovo · İzmir')
  await expect(line).toContainText('3.200 TL')
  await list.getByRole('search').getByRole('textbox').blur()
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
  await expect(page.getByRole('main').locator('header').getByText('Onay bekliyor', { exact: true })).toBeVisible()
  await expect(page.getByText('3.200 TL').first()).toBeVisible()
  const seller = section(page, 'Satıcı')
  await expect(seller.getByText(fullName(accounts.owner))).toBeVisible()
  await expect(seller.getByText(accounts.owner.email)).toBeVisible()

  // Fotoğraflar: ikisi birden görünür, kapak bu ilanın ilk fotoğrafı; tıklayınca tam ekran
  const photos = page.getByRole('region', { name: 'Fotoğraflar' })
  await expect(photos.getByAltText(`${l.title} — 1. fotoğraf`)).toHaveAttribute('src', new RegExp(saved.photos[0].id))
  await expect(photos.getByAltText(`${l.title} — 2. fotoğraf`)).toHaveAttribute('src', new RegExp(saved.photos[1].id))
  await photos.getByRole('button', { name: '2. fotoğrafı tam ekran aç' }).click()
  await expect(page.getByRole('dialog', { name: `${l.title} — fotoğraflar` })).toBeVisible()
  await page.keyboard.press('Escape')

  // Otomatik denetim: sorun yok satırları
  const checks = section(page, 'Otomatik denetim')
  await expect(checks).toContainText('Fotoğraf: 2 adet')
  await expect(checks).toContainText('İletişim bilgisi yok')
  await expect(checks).toContainText('Kategori açık')

  // Bilgiler (ürün bilgisi dahil) ve geçmiş
  const info = section(page, 'İlan bilgileri')
  await expect(info.getByText(`${category.parentName} › Telefon`)).toBeVisible()
  for (const text of ['İkinci el', 'Lenovo', 'İzmir', 'Hafıza', '128 GB', '2 adet']) await expect(info.getByText(text, { exact: true })).toBeVisible()
  await expect(info.getByText(saved.description)).toBeVisible()
  await expect(section(page, 'Durum geçmişi')).toContainText('onaya gönderdi')
})

test('ilan onaylanır: durum Yayında, geçmişe onay kaydı yazılır', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Yürüyüş bandı ${uniq()}`, to: 'PENDING_REVIEW' })
  const moderator = fullName(runData().accounts.moderator)

  await page.goto(reviewUrl(l.id))
  // Seçmeden gönderilemez; seçmek göndermez
  await expect(panel(page).getByRole('button', { name: 'Bir karar seçin' })).toBeDisabled()
  // Fareyle seçilen seçenekte (odak radyo düğmesinde) 1/2/3 kısayolları yine çalışır
  await option(page, 'Onayla').check()
  await page.keyboard.press('2')
  await expect(option(page, 'Reddet')).toBeChecked()
  await option(page, 'Onayla').check()
  await stayHere(page)
  await submit(page, 'Onayla').click()

  await expect(page.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Karar kaydedildi.' })).toBeVisible()
  await expect(page.getByRole('main').getByText('Yayında', { exact: true }).first()).toBeVisible()
  await expect(option(page, 'Onayla')).toHaveCount(0) // yayındaki ilanda yalnız "Yayından Kaldır" kalır
  // Aynı ilanda kalındı: verilen karar seçili kalmaz, ikinci basış eski kararı göndermez
  await expect(panel(page).getByRole('button', { name: 'Bir karar seçin' })).toBeDisabled()
  await expect(option(page, 'Yayından Kaldır')).not.toBeChecked()
  await expect(section(page, 'Durum geçmişi').getByRole('listitem').first()).toContainText(`${moderator} Yönetim onayladı`)

  // Sunucuda: sahibi Yayında görür; geçmişin ilk satırı moderatörün onayı
  expect((await myListing(l.id)).status).toBe('PUBLISHED')
  const detail = (await (await (await api('moderator')).get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect(detail.history[0]).toMatchObject({ fromStatus: 'PENDING_REVIEW', toStatus: 'PUBLISHED', actor: { name: moderator } })
})

test('gerekçesiz ret yapılamaz; gerekçeyle ret kaydedilir ve ilan sahibi gerekçeyi görür', async ({ page, browser, baseURL, createListing, myListing }) => {
  const l = await createListing({ title: `Elektrikli süpürge ${uniq()}`, to: 'PENDING_REVIEW' })
  const decisions: string[] = []
  page.on('request', (r) => r.method() === 'POST' && /\/admin\/listings\/[^/]+\/reject$/.test(r.url()) && decisions.push(r.url()))

  await page.goto(reviewUrl(l.id))
  await expect(option(page, 'Reddet')).toBeVisible()
  // Klavye: 2 "Reddet"i seçer ve gerekçe kutusuna odaklanır; Ctrl+Enter gönderir (boşken hata, istek yok)
  await page.keyboard.press('2')
  await expect(option(page, 'Reddet')).toBeChecked()
  const reason = panel(page).getByLabel('Ret gerekçesi')
  await expect(reason).toBeFocused()
  await stayHere(page)
  await reason.focus()
  await page.keyboard.press('Control+Enter')
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(reason).toHaveAccessibleDescription(/^Gerekçe zorunlu/)
  // Çok kısa
  await reason.fill('Yok')
  await submit(page, 'Reddet').click()
  await expect(reason).toHaveAccessibleDescription(/^Gerekçe en az 5 karakter olmalı/)
  expect(decisions).toEqual([])
  expect((await myListing(l.id)).status).toBe('PENDING_REVIEW')

  // Hazır gerekçe kutuya yazılır, moderatör düzenleyebilir; gönderilince kaydedilir
  await reason.fill('')
  await panel(page).getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: /^Açıklama yetersiz/ }).click()
  const text = 'Açıklama yetersiz; ürünün durumunu ve önemli özelliklerini yazın.'
  await expect(reason).toHaveValue(text)
  await submit(page, 'Reddet').click()
  await expect(page.getByText('İlan reddedildi. Sahibi gerekçeyi görecek.')).toBeVisible()
  expect(decisions).toHaveLength(1)

  // Son karar kartında ve geçmişte gerekçe
  const final = section(page, 'Son karar')
  await expect(final.getByText('Reddedildi', { exact: true }).first()).toBeVisible()
  await expect(final.locator('blockquote')).toContainText(text)
  await expect(section(page, 'Durum geçmişi')).toContainText(text)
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

  // Moderatör: yayındaki ilanda yalnız "Yayından Kaldır" vardır; sıradakini açma seçeneği yok (kuyrukta değil)
  await page.goto(reviewUrl(l.id))
  await expect(option(page, 'Yayından Kaldır')).toBeVisible()
  await expect(option(page, 'Onayla')).toHaveCount(0)
  await expect(option(page, 'Reddet')).toHaveCount(0)
  await expect(panel(page).getByRole('checkbox')).toHaveCount(0)
  await option(page, 'Yayından Kaldır').check()
  await expect(panel(page).getByText(/Kesin karar/)).toBeVisible()
  await panel(page).getByLabel('Kaldırma gerekçesi').fill(text)
  await submit(page, 'Yayından kaldır').click()
  await expect(page.getByText('İlan yayından kaldırıldı.')).toBeVisible()

  const final = section(page, 'Son karar')
  await expect(final).toContainText(`Yayından kaldırıldı · ${moderator}`)
  await expect(page).toHaveURL(reviewUrl(l.id)) // yayındaki ilanı kaldırmak kuyruk işi değil: sayfada kalınır
  await expect(final.locator('blockquote')).toContainText(text)

  const detail = (await (await (await api('moderator')).get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect(detail).toMatchObject({ status: 'REMOVED', statusReason: text, allowedActions: [] })
  expect(detail.history[0]).toMatchObject({ toStatus: 'REMOVED', reason: text, actor: { name: moderator } })
})

test('moderatör kendi ilanı hakkında karar veremez', async ({ page, api, createListing }) => {
  const own = await createListing({ title: `Moderatörün kendi ilanı ${uniq()}`, to: 'PENDING_REVIEW', owner: 'moderator' })

  // Kuyrukta "Sizin ilanınız" işareti
  await page.goto(`/yonetim/ilanlar?ara=${encodeURIComponent(own.title)}`)
  await expect(
    page.getByRole('listitem').filter({ has: page.getByRole('link', { name: new RegExp(own.title) }) }),
  ).toContainText('Sizin ilanınız')

  await page.goto(reviewUrl(own.id))
  await expect(side(page).getByText('Kendi ilanınız hakkında karar veremezsiniz.')).toBeVisible()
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
  await expect(option(page, 'Reddet')).toBeVisible()

  // Bu sırada başka bir moderatör (sayfa açıkken) ilanı onaylar
  const mod = await api('moderator')
  const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect((await mod.post(`/api/v1/admin/listings/${l.id}/approve`, { data: { version } })).ok()).toBe(true)

  // Ekranda eski hâl duruyor; reddetmeye çalışınca sunucu kabul etmez
  await option(page, 'Reddet').check()
  await stayHere(page)
  await panel(page).getByLabel('Ret gerekçesi').fill('Fotoğraflar ürünü net göstermiyor.')
  await submit(page, 'Reddet').click()

  // Sunucu önce durumu denetler: ilan artık onay beklemiyor. Neden kararın yanında yazar, ekran güncel hâle yenilenir
  await expect(panel(page).getByRole('alert')).toContainText('Bu ilan "Yayında" durumunda; bu işlem yapılamaz.')
  await expect(panel(page).getByRole('alert')).toContainText('Ekran güncel hâliyle yenilendi')
  await expect(page.getByRole('main').getByText('Yayında', { exact: true }).first()).toBeVisible()
  expect((await myListing(l.id)).status).toBe('PUBLISHED') // ret uygulanmadı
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
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('link', { name: new RegExp(tag) }) })).toContainText(
    /ilanı kaldırılmış/,
  )

  await page.goto(reviewUrl(l.id))
  const checks = section(page, 'Otomatik denetim')
  await expect(checks).toContainText('İlan metninde iletişim bilgisi olabilir')
  await expect(checks).toContainText('Başlık: telefon')
  // Bulunduğu yerde işaretlenir: başlıktaki numara başlığın içinde
  await expect(page.getByRole('heading', { level: 1 }).locator('mark')).toHaveText('0500 000 57 45')
  await expect(checks).toContainText(/Satıcının \d+ ilanı kaldırılmış/)
  await expect(section(page, 'Satıcı').getByRole('definition').last()).not.toHaveText('0')

  // "Karardan sonra sıradaki ilanı aç" açık (varsayılan): reddedince başka bir bekleyen ilana geçilir
  await option(page, 'Reddet').check()
  await panel(page).getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: /^İlanda telefon/ }).click()
  await submit(page, 'Reddet').click()
  await expect(page.getByText('İlan reddedildi. Sahibi gerekçeyi görecek.')).toBeVisible()
  await expect(page).not.toHaveURL(reviewUrl(l.id))
  await expect(page).toHaveURL(/\/yonetim\/ilanlar\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('main').locator('header').getByText('Onay bekliyor', { exact: true })).toBeVisible()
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
