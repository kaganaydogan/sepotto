import type { Page } from '@playwright/test'
import { REJECT_REASON, expect, test, uniq } from './support/fixtures.ts'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { actionBar, photoInput, photoTile, pickCategory } from './support/listing-form.ts'
import { photoFile, sessionFile } from './support/run-data.ts'

/**
 * İlan Düzenle: temel akış + kategori değişince eski alanların atılması ve
 * kaydetmeden ayrılma uyarısı. Yeni tasarım: kayıtlı ilan 2. adımdan (İlan detayları) açılır; gönderme 3. adımda
 * (Önizleme ve onay), düğmeler alttaki çubukta. Sunucu kuralları (sürüm denetimi, tek transaction, bekleyen fotoğraflar) backend
 * e2e testlerinde; burada formun doğru dolması, kaydedilenin sunucuda gerçekten değişmesi ve kullanıcının dönüşü.
 */
test.use({ storageState: sessionFile('owner') })

const editUrl = (id: string) => `/ilanlarim/${id}/duzenle`
/** 2. adımdan önizlemeye (3. adım) geç; gönderme düğmesi orada */
const toPreview = async (page: Page) => {
  await actionBar(page).getByRole('button', { name: 'Önizle' }).click()
  await expect(page).toHaveURL(/\?adim=3$/)
}
/** İlanlarım'daki sonuç şeridi (kapatılana kadar durur) */
const resultBanner = (page: Page) =>
  page.getByRole('status').filter({ has: page.getByRole('button', { name: 'Bilgiyi kapat' }) })

test('kendi ilanı düzenlemede mevcut alan ve fotoğraflarıyla dolu açılır', async ({ page, createListing, myListing }) => {
  const l = await createListing({
    title: `Akıllı telefon ${uniq()}`,
    category: 'telefon',
    attributes: { hafiza: '128 GB', garanti: true },
    photos: 2,
    price: 8500,
  })
  const saved = await myListing(l.id)

  await page.goto('/ilanlarim?durum=yayinda')
  await page.getByRole('article').filter({ hasText: l.title }).getByRole('link', { name: 'Düzenle', exact: true }).click()
  await expect(page).toHaveURL(editUrl(l.id))

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('İlanı düzenleyin.')
  await expect(page.getByText(`İlan no ${l.number} · Adım 2 / 3`)).toBeVisible()
  await expect(page.getByText('Bu ilan şu an yayında')).toBeVisible()
  await expect(page.locator('#kategori-ozet')).toContainText('Telefon')
  await expect(page.getByLabel('İlan başlığı')).toHaveValue(l.title)
  await expect(page.getByLabel('Açıklama')).toHaveValue(saved.description)
  await expect(page.getByLabel('Fiyat', { exact: true })).toHaveValue(/^8\.?500$/)
  await expect(page.getByLabel('Hafıza')).toHaveValue('128 GB')
  await expect(page.getByRole('radiogroup', { name: 'Garantisi var' }).getByRole('radio', { name: 'Evet' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(photoTile(page, 1)).toHaveAttribute('src', new RegExp(saved.photos[0].id))
  await expect(photoTile(page, 2)).toHaveAttribute('src', new RegExp(saved.photos[1].id))
  await expect(actionBar(page)).toContainText('İlan yayında · değişiklik yok')
})

test('yayındaki ilanın fiyatı ve kapağı değişir: ilan no aynı kalır, ilan onay kuyruğuna girer', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Ofis koltuğu ${uniq()}`, photos: 2, price: 1500 })
  const before = await myListing(l.id)

  await page.goto(editUrl(l.id))
  await page.getByLabel('Fiyat', { exact: true }).fill('1200')
  await page.getByRole('button', { name: '2. fotoğrafı kapak yap' }).click()
  await expect(photoTile(page, 1)).toHaveAttribute('src', new RegExp(before.photos[1].id))
  // Kaydedilene kadar ilan değişmez (ara kayıt yok): fiyat da fotoğraf sırası da yayındaki gibi
  const meanwhile = await myListing(l.id)
  expect(meanwhile.price).toBe(1500)
  expect(meanwhile.photos.map((p) => p.id)).toEqual(before.photos.map((p) => p.id))
  await toPreview(page)
  await expect(actionBar(page).getByText(/^Değişenler: /)).toBeVisible()

  await actionBar(page).getByRole('button', { name: 'Kaydet ve onaya gönder' }).click()
  const dialog = page.getByRole('dialog', { name: 'Değişiklikler onaya gönderilsin mi?' })
  await expect(dialog.getByRole('list', { name: 'Değişenler' })).toContainText('1.500 TL → 1.200 TL')
  await expect(dialog.getByText('İlan numarası ve ilk yayın tarihi değişmez.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Kaydet ve onaya gönder' }).click()

  // İlanlarım'da "Onay bekleyen" sekmesine dönülür; sonuç şeridi kapatılana kadar durur
  await expect(page).toHaveURL('/ilanlarim?durum=onay-bekleyen')
  await expect(resultBanner(page)).toContainText(`İlan No ${l.number}: değişiklikler onaya gönderildi`)
  await expect(page.getByRole('article').filter({ hasText: l.title })).toContainText('1.200 TL')

  const after = await myListing(l.id)
  expect(after).toMatchObject({ id: l.id, number: l.number, status: 'PENDING_REVIEW', price: 1200 })
  expect(after.photos.map((p) => p.id)).toEqual([before.photos[1].id, before.photos[0].id])

  // Moderatörün onay kuyruğunda
  const mod = await api('moderator')
  const queue = await (await mod.get(`/api/v1/admin/listings?status=PENDING_REVIEW&q=${encodeURIComponent(l.title)}`)).json()
  expect(queue.items.map((i: { id: string }) => i.id)).toEqual([l.id])

  await resultBanner(page).getByRole('button', { name: 'Bilgiyi kapat' }).click()
  await expect(resultBanner(page)).toHaveCount(0)
})

test('reddedilen ilan düzeltilip yeniden onaya gönderilir', async ({ page, createListing, myListing }) => {
  const l = await createListing({ title: `Kitap ayracı seti ${uniq()}`, to: 'REJECTED' })
  const fixedTitle = `${l.title} (gerçek fotoğraflı)`

  await page.goto('/ilanlarim?durum=reddedilen')
  await page.getByRole('article').filter({ hasText: l.title }).getByRole('link', { name: 'Düzenle ve gönder', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('İlanı düzeltin.')
  await expect(page.getByText('Bu ilan moderatör tarafından reddedildi')).toBeVisible()
  await expect(page.getByText(`Gerekçe: ${REJECT_REASON}`)).toBeVisible()

  await page.getByLabel('İlan başlığı').fill(fixedTitle)
  await toPreview(page)
  await actionBar(page).getByRole('button', { name: 'Yeniden onaya gönder' }).click()

  await expect(page).toHaveURL('/ilanlarim?durum=onay-bekleyen')
  await expect(resultBanner(page)).toContainText(`İlan No ${l.number} yeniden onaya gönderildi`)
  expect(await myListing(l.id)).toMatchObject({ status: 'PENDING_REVIEW', title: fixedTitle, number: l.number })
})

test('pasif ilan düzenlenip yeniden yayına gönderilir', async ({ page, createListing, myListing }) => {
  const l = await createListing({ title: `Katlanır sandalye ${uniq()}`, to: 'INACTIVE', price: 300 })

  await page.goto('/ilanlarim?durum=pasif')
  await page.getByRole('article').filter({ hasText: l.title }).getByRole('link', { name: 'Düzenle', exact: true }).click()
  await expect(page.getByText('Bu ilan pasif', { exact: true })).toBeVisible()
  await page.getByLabel('Fiyat', { exact: true }).fill('250')
  await toPreview(page)
  await actionBar(page).getByRole('button', { name: 'Kaydet ve yayına gönder' }).click()

  await expect(page).toHaveURL('/ilanlarim?durum=onay-bekleyen')
  await expect(resultBanner(page)).toContainText(`İlan No ${l.number} onaya gönderildi`)
  expect(await myListing(l.id)).toMatchObject({ status: 'PENDING_REVIEW', price: 250, number: l.number })
})

test('kategori değişince eski kategorinin özel alanları formdan da sunucudan da silinir', async ({ page, createListing, myListing }) => {
  const l = await createListing({
    title: `Yanlış kategorideki ilan ${uniq()}`,
    to: 'REJECTED',
    category: 'telefon',
    attributes: { hafiza: '256 GB', garanti: false },
  })

  await page.goto(editUrl(l.id))
  await expect(page.getByLabel('Hafıza')).toHaveValue('256 GB')
  await pickCategory(page, 'daire')
  await expect(page.getByLabel('Hafıza')).toHaveCount(0)
  await expect(page.getByLabel('Oda sayısı')).toHaveValue('')
  await page.getByLabel('Oda sayısı').fill('3')

  // Reddedilen ilanda "Kaydet": gönderilmeden kaydedilir, İlanlarım'a dönülür
  await actionBar(page).getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(page).toHaveURL('/ilanlarim?durum=reddedilen')
  await expect(resultBanner(page)).toContainText(`İlan No ${l.number}: değişiklikler kaydedildi`)

  const saved = await myListing(l.id)
  expect(saved.status).toBe('REJECTED')
  expect(saved.category?.name).toBe('Kiralık Daire')
  expect(saved.attributes).toEqual({ oda: 3 })
})

test('kaydetmeden ayrılırken uyarı çıkar; değişiklikler atılınca ilan olduğu gibi yayında kalır', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Kahve makinesi ${uniq()}` })
  const before = await myListing(l.id)

  await page.goto(editUrl(l.id))
  await page.getByLabel('İlan başlığı').fill(`${l.title} – yeni başlık`)
  // Yeni fotoğraf "bekleyen" olarak yüklenir: ilana girmez, yalnız sahibi görebilir
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  const staged = photoTile(page, 2)
  await expect(staged).toHaveAccessibleName('2. fotoğraf (yeni eklendi, henüz kaydedilmedi)')
  const stagedSrc = (await staged.getAttribute('src'))!
  const owner = await api('owner')
  expect((await owner.get(stagedSrc)).status()).toBe(200)
  const leave = () => page.getByRole('link', { name: /^İlanlarım/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler var' })

  await leave()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Formda kal' }).click()
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(editUrl(l.id))
  await expect(page.getByLabel('İlan başlığı')).toHaveValue(`${l.title} – yeni başlık`) // yazılanlar duruyor

  await leave()
  await dialog.getByRole('button', { name: 'Değişiklikleri at ve çık' }).click()
  await expect(page).toHaveURL('/ilanlarim')
  const after = await myListing(l.id)
  expect(after).toMatchObject({ status: 'PUBLISHED', title: l.title, updatedAt: before.updatedAt })
  expect(after.photos).toEqual(before.photos)
  // Bekleyen fotoğraf sunucudan da silindi
  await expect.poll(async () => (await owner.get(stagedSrc)).status()).toBe(404)
})

test('sayfa yenilenince bu ekranın bekleyen fotoğrafı atılır; yeniden açılan form temiz ve fotoğraf eklenebilir', async ({ page, api, createListing, myListing }) => {
  const l = await createListing({ title: `Yenilenen düzenleme ${uniq()}` })
  const before = await myListing(l.id)
  await page.goto(editUrl(l.id))
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  const staged = photoTile(page, 2)
  await expect(staged).toHaveAccessibleName('2. fotoğraf (yeni eklendi, henüz kaydedilmedi)')
  const stagedSrc = (await staged.getAttribute('src'))!
  const owner = await api('owner')
  expect((await owner.get(stagedSrc)).status()).toBe(200)

  // Yenileme (kaydetmeden): yeni ekran o fotoğrafı göstermez, sunucuda da kalmaz (diskte ve sınırda yer tutmaz)
  page.on('dialog', (d) => void d.accept())
  await page.reload()
  await expect(page.getByLabel('İlan başlığı')).toHaveValue(l.title)
  await expect(photoTile(page, 2)).toHaveCount(0)
  await expect.poll(async () => (await owner.get(stagedSrc)).status()).toBe(404)
  // Yeni ekranda yükleme yine çalışır; ilan değişmedi
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  await expect(photoTile(page, 2)).toHaveAccessibleName('2. fotoğraf (yeni eklendi, henüz kaydedilmedi)')
  expect(await myListing(l.id)).toMatchObject({ status: 'PUBLISHED', updatedAt: before.updatedAt })
})

test('uzun süre kapalı / uykuda kalan ekran: temizlenen yeni fotoğraf ekrandan çıkar ve söylenir, kayıt sessizce eksik gitmez', async ({
  page,
  api,
  createListing,
  myListing,
}) => {
  // Ekran açıkken düzenli "buradayım" der (karar #73). Bilgisayar 24 saatten uzun uyuduysa bekleyen fotoğraf bu arada temizlenmiş
  // olabilir: sekme yeniden görünür olunca ya da kaydetmeden önce ekran bunu öğrenir.
  const l = await createListing({ title: `Uyuyan düzenleme ${uniq()}` })
  const before = await myListing(l.id)
  await page.goto(editUrl(l.id))
  const upload = page.waitForResponse((r) => r.request().method() === 'POST' && /\/edit-photos\/[0-9a-f-]{36}$/.test(r.url()))
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  const uploaded = await upload
  const session = uploaded.url().split('/edit-photos/')[1]!
  const photoId = ((await uploaded.json()) as { id: string }).id
  await expect(photoTile(page, 2)).toHaveAccessibleName('2. fotoğraf (yeni eklendi, henüz kaydedilmedi)')

  // Ekran açıkken (gerçekte: uyurken) sunucu bu oturumun fotoğrafını temizledi
  const owner = await api('owner')
  expect((await owner.delete(`/api/v1/my/listings/${l.id}/edit-photos/${session}/${photoId}`)).status()).toBe(204)

  // Sekme yeniden görünür oldu: ekran bildirir, kaybolan fotoğrafı çıkarır ve nedenini yazar
  const keepalive = page.waitForResponse((r) => r.url().endsWith(`/edit-photos/${session}/keepalive`))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  expect((await keepalive).status()).toBe(200)
  await expect(page.getByText('Eklediğiniz 1 yeni fotoğraf, bu ekran 24 saatten uzun süre kapalı ya da uykuda kaldığı için kaldırıldı', { exact: false })).toBeVisible()
  await expect(photoTile(page, 2)).toHaveCount(0)
  expect(await myListing(l.id)).toMatchObject({ status: 'PUBLISHED', updatedAt: before.updatedAt })

  // Kaydetmeden önce de denetlenir: yeniden eklenen fotoğraf temizlenirse onay penceresi açılmaz, kayıt gitmez
  const upload2 = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/edit-photos/${session}`))
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  const second = ((await (await upload2).json()) as { id: string }).id
  await expect(photoTile(page, 2)).toBeVisible()
  expect((await owner.delete(`/api/v1/my/listings/${l.id}/edit-photos/${session}/${second}`)).status()).toBe(204)
  await toPreview(page)
  await actionBar(page).getByRole('button', { name: 'Kaydet ve onaya gönder' }).click()
  await expect(page.getByText('Eklediğiniz 1 yeni fotoğraf', { exact: false })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Değişiklikler onaya gönderilsin mi?' })).toHaveCount(0)
  expect(await myListing(l.id)).toMatchObject({ status: 'PUBLISHED', updatedAt: before.updatedAt })
})

test('fotoğraflar doğrulanamazsa (bağlantı yok) onay penceresi açılmaz, "Yeniden dene" sunulur; arka plandaki bildirim sessiz kalır', async ({
  page,
  createListing,
  myListing,
}) => {
  // Gerileme testi: denetim isteği başarısız olunca "kaybolan fotoğraf yok" sayılıyor, pencere açılıyordu
  const l = await createListing({ title: `Doğrulanamayan düzenleme ${uniq()}` })
  const before = await myListing(l.id)
  await page.goto(editUrl(l.id))
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  await expect(photoTile(page, 2)).toHaveAccessibleName('2. fotoğraf (yeni eklendi, henüz kaydedilmedi)')
  const keepalive = '**/edit-photos/*/keepalive'
  await page.route(keepalive, (route) => route.abort('internetdisconnected'))

  // Arka plandaki bildirim başarısız: sessiz kalır (uyarı yok, fotoğraf yerinde)
  const failed = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/keepalive'))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await failed
  await expect(page.getByText('doğrulanamadı', { exact: false })).toHaveCount(0)
  await expect(photoTile(page, 2)).toBeVisible()

  // Kaydetmeden önceki denetim başarısız: pencere açılmaz, neden yazılır, yeniden denenir
  await toPreview(page)
  await actionBar(page).getByRole('button', { name: 'Kaydet ve onaya gönder' }).click()
  await expect(page.getByText('Yeni eklediğiniz fotoğrafların durumu doğrulanamadı', { exact: false })).toBeVisible()
  const dialog = page.getByRole('dialog', { name: 'Değişiklikler onaya gönderilsin mi?' })
  await expect(dialog).toHaveCount(0)
  await page.unroute(keepalive)
  await page.getByRole('button', { name: 'Yeniden dene' }).click()
  await expect(dialog).toBeVisible()
  expect(await myListing(l.id)).toMatchObject({ status: 'PUBLISHED', updatedAt: before.updatedAt })
})

for (const withPhoto of [true, false]) {
  test(`fotoğraf denetiminin yanıtı bozuksa (200 ama photoIds yok) "kayıp" sayılmaz: pencere açılmaz, yeniden denenir (${withPhoto ? 'bekleyen fotoğrafla' : 'bekleyen fotoğraf yokken'})`, async ({
    page,
    createListing,
    myListing,
  }) => {
    // Gerileme testi: `{}` yanıtı "sunucuda bekleyen fotoğraf yok" sayılıyor, bekleyen fotoğraf ekrandan kaldırılıp pencere açılıyordu
    const l = await createListing({ title: `Bozuk yanıtlı düzenleme ${uniq()}` })
    const before = await myListing(l.id)
    await page.goto(editUrl(l.id))
    if (withPhoto) {
      await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
      await expect(photoTile(page, 2)).toHaveAccessibleName('2. fotoğraf (yeni eklendi, henüz kaydedilmedi)')
    } else {
      await page.getByLabel('İlan başlığı').fill(`${l.title} – yeni`)
    }
    const keepalive = '**/edit-photos/*/keepalive'
    const bodies = ['{}', '{"photoIds":null}', '{"photoIds":[1]}', '{"photoIds":["invalid"]}']
    let served = 0
    await page.route(keepalive, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: bodies[served++ % bodies.length]! }),
    )

    // Arka plandaki bildirim: sessiz, fotoğraf yerinde
    const answered = page.waitForResponse((r) => r.url().endsWith('/keepalive'))
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await answered
    await expect(page.getByText('kaldırıldı', { exact: false })).toHaveCount(0)
    if (withPhoto) await expect(photoTile(page, 2)).toBeVisible()

    // Kaydetmeden önceki denetim: her bozuk biçimde pencere açılmaz, fotoğraf kalır, neden yazılır
    await toPreview(page)
    const dialog = page.getByRole('dialog', { name: 'Değişiklikler onaya gönderilsin mi?' })
    for (let i = 0; i < bodies.length; i++) {
      const check = page.waitForResponse((r) => r.url().endsWith('/keepalive'))
      if (i === 0) await actionBar(page).getByRole('button', { name: 'Kaydet ve onaya gönder' }).click()
      else await page.getByRole('button', { name: 'Yeniden dene' }).first().click() // önceki bildirimler de görünüyor olabilir
      await check
      await expect(page.getByText('Yeni eklediğiniz fotoğrafların durumu doğrulanamadı', { exact: false })).toBeVisible()
      await expect(dialog).toHaveCount(0)
    }
    await expect(page.getByText('kaldırıldı', { exact: false })).toHaveCount(0)
    await page.unroute(keepalive)
    await page.getByRole('button', { name: 'Yeniden dene' }).first().click()
    await expect(dialog).toBeVisible()
    expect(await myListing(l.id)).toMatchObject({ status: 'PUBLISHED', updatedAt: before.updatedAt })
  })
}

test('başka kullanıcının ilanı doğrudan bağlantıyla düzenlenemez; kayıt değişmez', async ({ page, api, createListing, myListing }) => {
  const tag = uniq()
  const theirs = await createListing({ title: `Başkasının ilanı ${tag}`, owner: 'other' })
  // Taslak: sahibi için her işleme açık, yani saldırganın önünde sahiplik denetiminden başka engel yok
  const theirDraft = await createListing({ title: `Başkasının taslağı ${tag}`, owner: 'other', to: 'DRAFT' })
  const before = await myListing(theirs.id, 'other')
  const draftBefore = await myListing(theirDraft.id, 'other')

  for (const url of [editUrl(theirs.id), `/ilan-ver/${theirs.id}`, `/ilan-ver/${theirDraft.id}`]) {
    await page.goto(url)
    await expect(page.getByText('İlan bulunamadı')).toBeVisible()
    await expect(page.getByLabel('İlan başlığı')).toHaveCount(0)
  }

  // Doğrudan istekler hepsi "bulunamadı" (ilanın varlığı da belli edilmez). Fotoğraf gerçek bir JPEG: içerik
  // denetimine takılıp yanlışlıkla "engellendi" görünmesin, yalnız sahiplik denetimi durdursun.
  const me = await api('owner')
  const jpeg = { photo: { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: readFileSync(photoFile()) } }
  const draft = `/api/v1/my/listings/${theirDraft.id}`
  // Geçerli istek (içerik sürümüyle): doğrulamayı geçer, sahiplik denetiminde 404 alır
  expect((await me.patch(draft, { data: { title: 'Ele geçirildi', contentVersion: draftBefore.contentVersion } })).status()).toBe(404)
  expect((await me.post(`${draft}/photos`, { multipart: jpeg })).status()).toBe(404)
  expect((await me.post(`${draft}/submit`)).status()).toBe(404)
  expect(await myListing(theirDraft.id, 'other')).toEqual(draftBefore)

  const base = `/api/v1/my/listings/${theirs.id}`
  expect((await me.patch(base, { data: { title: 'Ele geçirildi', contentVersion: 0 } })).status()).toBe(404)
  // En kötü durum: saldırgan ilanın güncel sürümünü ve fotoğraf kimliklerini biliyor, gövde tamamen geçerli
  const validEdit = {
    categoryId: before.category?.id ?? null,
    title: 'Ele geçirildi',
    description: before.description,
    price: before.price,
    currency: before.currency,
    attributes: before.attributes,
    version: before.updatedAt,
    photoOrder: before.photos.map((p) => p.id),
    editSession: randomUUID(),
  }
  expect((await me.post(`${base}/edit`, { data: validEdit })).status()).toBe(404)
  // Bekleyen fotoğraf uçları (düzenleme oturumuyla): yükleme, oturumu atma, bırakılmışları temizleme
  expect((await me.post(`${base}/edit-photos/${validEdit.editSession}`, { multipart: jpeg })).status()).toBe(404)
  expect((await me.delete(`${base}/edit-photos/${validEdit.editSession}`)).status()).toBe(404)
  expect((await me.delete(`${base}/edit-photos`)).status()).toBe(404)
  expect((await me.post(`${base}/photos`, { multipart: jpeg })).status()).toBe(404)

  expect(await myListing(theirs.id, 'other')).toEqual(before)
})
