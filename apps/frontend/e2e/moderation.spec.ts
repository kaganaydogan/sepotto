import type { Page } from '@playwright/test'
import type { AdminListingDetail } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { fullName, runData, sessionFile } from './support/run-data.ts'

/**
 * Yönetim › İlanlar ve İlan İnceleme: temel akış + kendi ilanına karar verememe ve
 * iki moderatörün aynı anda karar vermesi (karar #41–#44). Sunucu kuralları (sürüm, tek transaction, işlem kaydı)
 * backend e2e testlerinde; burada moderatörün gördüğü ve kararın gerçekten kaydedildiği.
 */
test.use({ storageState: sessionFile('moderator') })

const reviewUrl = (id: string) => `/yonetim/ilanlar/${id}`
/** Sağdaki karar kartı (masaüstü) */
const decisionCard = (page: Page) => page.getByRole('complementary', { name: 'İlan özeti ve karar' })
/** Karar düğmesi: adında altındaki açıklama da var ("Onayla Yayına alınır, …") */
const decide = (page: Page, label: 'Onayla' | 'Reddet' | 'Yayından Kaldır') =>
  decisionCard(page).getByRole('button', { name: new RegExp(`^${label}`) })
/** Başlığıyla bulunan kart ("İlan bilgileri", "Durum geçmişi") */
const section = (page: Page, title: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: title, level: 2 }) })

test('bekleyen ilan kuyrukta; açınca fotoğrafları, bilgileri ve sahibiyle doğru ilan görünür', async ({ page, createListing, myListing }) => {
  const l = await createListing({
    title: `Tablet ${uniq()}`,
    to: 'PENDING_REVIEW',
    category: 'telefon',
    attributes: { durum: 'Az kullanılmış', garanti: true },
    photos: 2,
    price: 3200,
  })
  const saved = await myListing(l.id)
  const { accounts, category } = runData()

  // Kuyrukta ara (başlıkla) ve aç
  await page.goto('/yonetim/ilanlar')
  const list = page.getByRole('region', { name: 'İlan listesi' })
  await list.getByRole('search').getByRole('textbox').fill(l.title)
  await list.getByRole('search').getByRole('button', { name: 'Ara', exact: true }).click()
  await list.getByRole('link', { name: new RegExp(l.title) }).click()
  await expect(page).toHaveURL(reviewUrl(l.id))

  const card = decisionCard(page)
  await expect(card.getByRole('heading', { name: l.title, level: 1 })).toBeVisible()
  await expect(card.getByText('Onay bekliyor', { exact: true })).toBeVisible()
  await expect(card.getByText('3.200 TL')).toBeVisible()
  await expect(card.getByText(`${category.parentName} › Telefon`)).toBeVisible()
  await expect(card.getByText(fullName(accounts.owner))).toBeVisible()
  await expect(card.getByText(accounts.owner.email)).toBeVisible()

  // Fotoğraflar: kapak bu ilanın ilk fotoğrafı, 2 adet
  const photos = page.getByRole('region', { name: 'Fotoğraflar' })
  await expect(photos.getByAltText(`${l.title} — 1. fotoğraf`)).toHaveAttribute('src', new RegExp(saved.photos[0].id))
  await expect(photos.getByText('1 / 2')).toBeVisible()
  await photos.getByRole('button', { name: '2. fotoğrafı göster' }).click()
  await expect(photos.getByAltText(`${l.title} — 2. fotoğraf`)).toHaveAttribute('src', new RegExp(saved.photos[1].id))

  // Bilgiler ve geçmiş
  const info = section(page, 'İlan bilgileri')
  await expect(info.getByText('Ürün durumu')).toBeVisible()
  await expect(info.getByText('Az kullanılmış')).toBeVisible()
  await expect(info.getByText('2 adet')).toBeVisible()
  await expect(info.getByText(saved.description)).toBeVisible()
  await expect(section(page, 'Durum geçmişi')).toContainText('onaya gönderdi')
})

test('ilan onaylanır: durum Yayında, geçmişe onay kaydı yazılır', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Yürüyüş bandı ${uniq()}`, to: 'PENDING_REVIEW' })
  const moderator = fullName(runData().accounts.moderator)

  await page.goto(reviewUrl(l.id))
  await decide(page, 'Onayla').click()
  const dialog = page.getByRole('dialog', { name: 'İlanı onayla' })
  await expect(dialog.getByText(l.title)).toBeVisible() // hangi ilana karar verildiği pencerede yazıyor
  await dialog.getByRole('button', { name: 'Onayla', exact: true }).click()

  await expect(page.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Karar kaydedildi.' })).toBeVisible()
  await expect(decisionCard(page).getByText('Yayında', { exact: true })).toBeVisible()
  await expect(decide(page, 'Onayla')).toHaveCount(0) // karar verilen ilanda düğme kalmaz
  await expect(section(page, 'Durum geçmişi').getByRole('listitem').first()).toContainText(
    `${moderator} Yönetim onayladı`,
  )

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
  await decide(page, 'Reddet').click()
  const dialog = page.getByRole('dialog', { name: 'İlanı reddet' })
  const reason = dialog.getByLabel('Ret gerekçesi')
  const submit = dialog.getByRole('button', { name: 'Reddet', exact: true })

  // 1) Boş gerekçe: hata alanda, istek gitmez
  await submit.click()
  await expect(reason).toHaveAttribute('aria-invalid', 'true')
  await expect(reason).toHaveAccessibleDescription(/^Gerekçe zorunlu/)
  // 2) Çok kısa
  await reason.fill('Yok')
  await submit.click()
  await expect(reason).toHaveAccessibleDescription(/^Gerekçe en az 5 karakter olmalı/)
  expect(decisions).toEqual([])
  expect((await myListing(l.id)).status).toBe('PENDING_REVIEW')

  // 3) Hazır gerekçe kutuya yazılır, moderatör düzenleyebilir; gönderilince kaydedilir
  await dialog.getByRole('group', { name: 'Hazır gerekçeler' }).getByRole('button', { name: /^Açıklama yetersiz/ }).click()
  const text = 'Açıklama yetersiz; ürünün durumunu ve önemli özelliklerini yazın.'
  await expect(reason).toHaveValue(text)
  await submit.click()
  await expect(page.getByText('İlan reddedildi. Sahibi gerekçeyi görecek.')).toBeVisible()
  expect(decisions).toHaveLength(1)

  // Karar kartında ve geçmişte gerekçe
  await expect(decisionCard(page).getByText('Reddedildi', { exact: true }).first()).toBeVisible()
  await expect(decisionCard(page).locator('blockquote')).toContainText(text)
  await expect(section(page, 'Durum geçmişi')).toContainText(text)
  expect(await myListing(l.id)).toMatchObject({ status: 'REJECTED', statusReason: text })

  // İlan sahibi kendi ekranında gerekçeyi görür
  // Elle açılan pencere ayardaki adresi devralmaz: baseURL açıkça verilir
  const ownerContext = await browser.newContext({ baseURL, storageState: sessionFile('owner') })
  const ownerPage = await ownerContext.newPage()
  await ownerPage.goto('/ilanlarim?durum=reddedilen')
  const ownerCard = ownerPage.getByRole('article').filter({ hasText: l.title })
  await ownerCard.getByRole('button', { name: 'Ret gerekçesini gör' }).click()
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

  // Moderatör: yayındaki ilanda yalnız "Yayından Kaldır" vardır
  await page.goto(reviewUrl(l.id))
  await expect(decide(page, 'Onayla')).toHaveCount(0)
  await expect(decide(page, 'Reddet')).toHaveCount(0)
  await decide(page, 'Yayından Kaldır').click()
  const dialog = page.getByRole('dialog', { name: 'İlanı yayından kaldır' })
  await expect(dialog.getByText(/Kaldırma kesindir/)).toBeVisible()
  await dialog.getByLabel('Kaldırma gerekçesi').fill(text)
  await dialog.getByRole('button', { name: 'Yayından Kaldır', exact: true }).click()
  await expect(page.getByText('İlan yayından kaldırıldı.')).toBeVisible()

  const card = decisionCard(page)
  await expect(card.getByText('Son karar')).toBeVisible()
  await expect(card).toContainText(`Yayından kaldırıldı · ${moderator}`)
  await expect(card.locator('blockquote')).toContainText(text)

  const detail = (await (await (await api('moderator')).get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect(detail).toMatchObject({ status: 'REMOVED', statusReason: text, allowedActions: [] })
  expect(detail.history[0]).toMatchObject({ toStatus: 'REMOVED', reason: text, actor: { name: moderator } })
})

test('moderatör kendi ilanı hakkında karar veremez', async ({ page, api, createListing }) => {
  const own = await createListing({ title: `Moderatörün kendi ilanı ${uniq()}`, to: 'PENDING_REVIEW', owner: 'moderator' })

  // Kuyrukta "Sizin ilanınız" işareti
  await page.goto(`/yonetim/ilanlar?ara=${encodeURIComponent(own.title)}`)
  await expect(page.getByRole('link', { name: new RegExp(own.title) })).toContainText('Sizin ilanınız')

  await page.goto(reviewUrl(own.id))
  await expect(decisionCard(page).getByText(/Bu sizin ilanınız\. Kendi ilanınız hakkında karar veremezsiniz/)).toBeVisible()
  await expect(decide(page, 'Onayla')).toHaveCount(0)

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
  await expect(decide(page, 'Reddet')).toBeVisible()

  // Bu sırada başka bir moderatör (sayfa açıkken) ilanı onaylar
  const mod = await api('moderator')
  const { updatedAt: version } = (await (await mod.get(`/api/v1/admin/listings/${l.id}`)).json()) as AdminListingDetail
  expect((await mod.post(`/api/v1/admin/listings/${l.id}/approve`, { data: { version } })).ok()).toBe(true)

  // Ekranda eski hâl duruyor; reddetmeye çalışınca sunucu kabul etmez
  await decide(page, 'Reddet').click()
  const dialog = page.getByRole('dialog', { name: 'İlanı reddet' })
  await dialog.getByLabel('Ret gerekçesi').fill('Fotoğraflar ürünü net göstermiyor.')
  await dialog.getByRole('button', { name: 'Reddet', exact: true }).click()

  // Sunucu önce durumu denetler: ilan artık onay beklemiyor (sürüm farkı ise "siz incelerken değişti" der)
  await expect(page.getByText('Bu ilan "Yayında" durumunda; bu işlem yapılamaz.', { exact: false })).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(decisionCard(page).getByText('Yayında', { exact: true })).toBeVisible() // güncel hâl yüklendi
  expect((await myListing(l.id)).status).toBe('PUBLISHED') // ret uygulanmadı
})
