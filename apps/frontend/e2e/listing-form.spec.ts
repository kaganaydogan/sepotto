import { readFileSync } from 'node:fs'
import type { ListingLimits } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { actionBar, photoInput, photoTile, pickCategory } from './support/listing-form.ts'
import { photoFile, runData, sessionFile } from './support/run-data.ts'

/**
 * Yeni İlan Oluştur (İlan Ver), yeni tasarımıyla: üç adım (Kategori → İlan detayları → Önizleme ve onay).
 * Temel akış + adım akışı, zorunlu alan uyarıları, kendiliğinden taslak kaydı, fotoğraf kalite
 * uyarısı, fiyat yardımcısı ve önizleme. Sunucu kuralları (fotoğrafın içeriği, sınırlar, aynı `createKey` ile ikinci
 * taslak, fiyat aralığının hesabı) backend e2e testlerinde; burada kullanıcının gördüğü.
 */
test.use({ storageState: sessionFile('owner') })

/** Adresteki ilan kimliği: ilk kayıttan (veya ilk fotoğraftan) sonra /ilan-ver/<id>?adim=2 olur */
const listingIdFrom = (url: string) => url.match(/\/ilan-ver\/([0-9a-f-]{36})(?:\?|$)/)?.[1] ?? ''
const searchBox = (page: import('@playwright/test').Page) => page.getByRole('searchbox', { name: 'Ürününüzün adını yazın, kategoriyi önerelim' })

test('kategori adımı: ürün adından öneri; seçim "Devam et" ile onaylanır; adım adreste, geri tuşu önceki adıma döner', async ({ page }) => {
  const { parentName, children } = runData().category
  await page.goto('/ilan-ver')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ürününüz hangi kategoride?')
  const next = actionBar(page).getByRole('button', { name: 'Devam et' })
  await expect(next).toBeDisabled() // kategori seçilmeden ilerlenmez

  // Öneri: yazılan ürün adı kategori adıyla eşleşir
  await searchBox(page).fill(children.telefon.name)
  // Sitenin kendi kategorilerinde de "Telefon" var: bu turun ana kategorisindekini seç
  const suggestion = page.getByRole('list', { name: 'Kategori önerileri' }).getByRole('button').filter({ hasText: parentName }).filter({ hasText: children.telefon.name })
  await expect(suggestion).toContainText(`${parentName} › ${children.telefon.name}`)
  await suggestion.click()
  await expect(suggestion).toHaveAttribute('aria-pressed', 'true')
  await expect(actionBar(page)).toContainText(`Seçilen: ${parentName} › ${children.telefon.name}`)
  // Seçim kendiliğinden ilerletmez (yanlış kategori seçimini önler)
  await expect(page).toHaveURL('/ilan-ver')
  await searchBox(page).fill('qzxw')
  await expect(page.getByText('“qzxw” için öneri yok. Aşağıdan seçin.')).toBeVisible()

  await next.click()
  await expect(page).toHaveURL('/ilan-ver?adim=2')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ürününüzü tanıtın.')
  await expect(page.getByLabel('Hafıza')).toBeVisible()

  // Tarayıcının geri tuşu 1. adıma döner; seçim yerinde
  await page.goBack()
  await expect(page.locator('#kategori')).toBeVisible()
  await expect(page.getByRole('group', { name: `${parentName} alt kategorileri` }).getByRole('button', { name: children.telefon.name })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.goForward()
  await expect(page.getByLabel('Hafıza')).toBeVisible()
})

test('kategori değişince yalnız o kategorinin özel alanları açılır', async ({ page }) => {
  await page.goto('/ilan-ver')
  await pickCategory(page, 'telefon')
  await expect(page.getByLabel('Hafıza')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Garantisi var' })).toBeVisible()
  await expect(page.getByLabel('Oda sayısı')).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Eşyalı' })).toHaveCount(0)

  await pickCategory(page, 'daire')
  await expect(page.locator('#kategori-ozet')).toContainText('Kiralık Daire')
  await expect(page.getByLabel('Oda sayısı')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Eşyalı' })).toBeVisible()
  await expect(page.getByLabel('Hafıza')).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Garantisi var' })).toHaveCount(0)

  // Özel alanı olmayan kategori: özellik alanları hiç çıkmaz
  await pickCategory(page, 'kitap')
  await expect(page.locator('#ozellikler')).toHaveCount(0)
})

test('eksik form taslak olarak kaydedilir, sonra kendiliğinden kaydedilir; sayfa yeniden açılınca veriler yerinde', async ({ page, myListing }) => {
  const title = `Yarım kalan ilan ${uniq()}`
  await page.goto('/ilan-ver')
  await pickCategory(page, 'telefon')
  await page.getByLabel('İlan başlığı').fill(title)
  const price = page.getByLabel('Fiyat', { exact: true })
  await price.fill('1250')
  await price.blur()
  await expect(price).toHaveValue('1.250') // alandan çıkınca binlik ayırıcıyla
  await page.getByLabel('Hafıza').selectOption('128 GB')
  await page.getByRole('radiogroup', { name: 'Garantisi var' }).getByRole('radio', { name: 'Evet' }).click()
  // Açıklama ve fotoğraf yok: onaya gönderilemez ama taslak kaydedilebilir

  await expect(actionBar(page)).toContainText('Kaydedilmemiş değişiklikler var')
  await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect(page.getByText('Taslak kaydedildi', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/ilan-ver\/[0-9a-f-]{36}\?adim=2$/)
  await expect(actionBar(page)).toContainText(/Taslak kaydedildi · \d/)
  const id = listingIdFrom(page.url())

  // Kayıtlı taslakta yazılanlar birkaç saniye sonra kendiliğinden kaydedilir (düğmeye basmadan)
  const edited = `${title} (güncel)`
  await page.getByLabel('İlan başlığı').fill(edited)
  await expect(actionBar(page)).toContainText('Kaydedilmemiş değişiklikler var')
  await expect.poll(async () => (await myListing(id)).title, { timeout: 15_000 }).toBe(edited)
  await expect(actionBar(page)).toContainText(/Taslak kaydedildi · \d/)

  // Kayıt zamanı geldiğinde fotoğraf yükleniyorsa kayıt atlanmaz: yükleme bitince yapılır (yeni tuşa basmadan)
  const slow = '**/api/v1/my/listings/*/photos'
  await page.route(slow, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 6000))
    await route.continue()
  })
  const whileUploading = `${title} (yükleme sırasında)`
  await page.getByLabel('İlan başlığı').fill(whileUploading)
  await photoInput(page).setInputFiles(photoFile('foto.jpg'))
  await expect(page.getByText('Fotoğraf eklendi')).toBeVisible({ timeout: 15_000 })
  await page.unroute(slow)
  await expect.poll(async () => (await myListing(id)).title, { timeout: 15_000 }).toBe(whileUploading)
  const final = whileUploading

  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ürününüzü tanıtın.')
  await expect(page.getByText(/^İlan no \d+ · Adım 2 \/ 3$/)).toBeVisible()
  await expect(page.getByLabel('İlan başlığı')).toHaveValue(final)
  await expect(price).toHaveValue('1.250')
  await expect(page.locator('#kategori-ozet')).toContainText('Telefon')
  await expect(page.getByLabel('Hafıza')).toHaveValue('128 GB')
  await expect(page.getByRole('radio', { name: 'Evet' })).toHaveAttribute('aria-checked', 'true')
  await expect(actionBar(page)).toContainText(/Taslak kaydedildi · /) // yeniden açınca "kaydedilmemiş" demiyor

  const saved = await myListing(id)
  expect(saved).toMatchObject({ status: 'DRAFT', title: final, price: 1250, attributes: { hafiza: '128 GB', garanti: true } })
})

test('iki sekmede aynı taslak: birinin başlık değişikliği öbürünün eski hâliyle ezilmez; ikinci sekme uyarı gösterir', async ({ page, createListing, myListing }) => {
  // Gerileme testi: kendiliğinden kayıt sürüm göndermediğinde son kaydeden öbürünün değişikliğini sessizce siliyordu
  const draft = await createListing({ title: `İki sekmeli taslak ${uniq()}`, to: 'DRAFT' })
  const second = await page.context().newPage()
  await page.goto(`/ilan-ver/${draft.id}?adim=2`)
  await second.goto(`/ilan-ver/${draft.id}?adim=2`)
  await expect(second.getByLabel('İlan başlığı')).toHaveValue(draft.title)

  // A sekmesi başlığı değiştirir: kendiliğinden kaydedilir
  const titleA = `${draft.title} (A sekmesi)`
  await page.getByLabel('İlan başlığı').fill(titleA)
  await expect.poll(async () => (await myListing(draft.id)).title, { timeout: 15_000 }).toBe(titleA)

  // B sekmesi (eski hâli açık) açıklamayı değiştirir: kayıt yapılmaz, uyarı çıkar, A'nın başlığı yerinde
  await second.getByLabel('Açıklama').fill('B sekmesinde yazılan açıklama, A sekmesinin başlığını silmemeli.')
  await expect(second.getByText('Bu ilan başka bir sekmede ya da cihazda değişti', { exact: false })).toBeVisible({ timeout: 15_000 })
  const saved = await myListing(draft.id)
  expect(saved.title).toBe(titleA)
  expect(saved.description).not.toContain('B sekmesinde')
  // Yazılanlar ekranda kalır (kaybolmaz)
  await expect(second.getByLabel('Açıklama')).toHaveValue(/B sekmesinde yazılan/)
  await second.close()
})

test('iki sekme ve fotoğraf: fotoğraf eklemek eski formu güncel yapmaz; eski sıralama reddedilir; güncel içerik korunur', async ({
  page,
  api,
  createListing,
  myListing,
}) => {
  // Gerileme testi: sürüm `updatedAt` idi, fotoğraf yanıtı da onu ilerletiyordu. B başlığı kaydettikten sonra A fotoğraf ekleyince
  // A'nın eline B'nin içeriğini kapsayan yeni sürüm geçiyor, A'nın sonraki kendiliğinden kaydı B'nin başlığını eski başlıkla eziyordu.
  const draft = await createListing({ title: `Fotoğraflı iki sekme ${uniq()}`, to: 'DRAFT' })
  const owner = await api('owner')
  for (const name of ['foto.jpg', 'foto-2.jpg'] as const) {
    const photo = { name, mimeType: 'image/jpeg', buffer: readFileSync(photoFile(name)) }
    expect((await owner.post(`/api/v1/my/listings/${draft.id}/photos`, { multipart: { photo } })).status()).toBe(201)
  }
  const [first, second] = (await myListing(draft.id)).photos.map((p) => p.id)
  const tabB = await page.context().newPage()
  await page.goto(`/ilan-ver/${draft.id}?adim=2`)
  await tabB.goto(`/ilan-ver/${draft.id}?adim=2`)
  await expect(tabB.getByLabel('İlan başlığı')).toHaveValue(draft.title)

  // B başlığı değiştirir (kendiliğinden kaydedilir)
  const titleB = `${draft.title} (B sekmesi)`
  await tabB.getByLabel('İlan başlığı').fill(titleB)
  await expect.poll(async () => (await myListing(draft.id)).title, { timeout: 15_000 }).toBe(titleB)

  // A (eski hâli açık) fotoğraf ekler: fotoğraf işlemi içerikten bağımsızdır, eklenir
  await photoInput(page).setInputFiles(photoFile('foto.jpg'))
  await expect(page.getByText('Fotoğraf eklendi')).toBeVisible()
  await expect.poll(async () => (await myListing(draft.id)).photos.length).toBe(3)

  // A açıklamayı değiştirir: eski içerikle kayıt yapılmaz, uyarı çıkar, B'nin başlığı yerinde
  await page.getByLabel('Açıklama').fill('A sekmesinde fotoğraftan sonra yazılan açıklama, B sekmesinin başlığını silmemeli.')
  await expect(page.getByText('Bu ilan başka bir sekmede ya da cihazda değişti', { exact: false })).toBeVisible({ timeout: 15_000 })
  let saved = await myListing(draft.id)
  expect(saved.title).toBe(titleB)
  expect(saved.description).not.toContain('A sekmesinde')

  // Başka yerde bir fotoğraf silindi; A eski listeyle sıralamak ister: sıra değişmez, anlaşılır uyarı çıkar
  expect((await owner.delete(`/api/v1/my/listings/${draft.id}/photos/${second}`)).status()).toBe(200)
  await page.getByRole('button', { name: '1. fotoğrafı geriye al' }).click()
  await expect(page.getByText('Fotoğraflar başka bir yerde değişmiş, sayfayı yenileyin')).toBeVisible()
  saved = await myListing(draft.id)
  expect(saved.photos.map((p) => p.id)[0]).toBe(first)
  expect(saved.photos).toHaveLength(2)
  await tabB.close()
})

test('fotoğraf kaldırma sürerken onaya gönderilen ilan, kaldırılan fotoğrafla kuyruğa girmez', async ({ page, api, createListing, myListing }) => {
  // Gerileme testi: onaya gönderme yalnız yüklemeleri bekliyordu; kaldırma / sıralama yoldayken gönderim önce kilidi alırsa ilan
  // sahibinin az önce sildiği fotoğrafla onay kuyruğuna giriyordu
  const draft = await createListing({ title: `Kaldırma ve gönderim ${uniq()}`, to: 'DRAFT' })
  const owner = await api('owner')
  for (const name of ['foto.jpg', 'foto-2.jpg'] as const) {
    const photo = { name, mimeType: 'image/jpeg', buffer: readFileSync(photoFile(name)) }
    expect((await owner.post(`/api/v1/my/listings/${draft.id}/photos`, { multipart: { photo } })).status()).toBe(201)
  }
  const [first] = (await myListing(draft.id)).photos.map((p) => p.id)
  await page.goto(`/ilan-ver/${draft.id}?adim=2`)
  await expect(photoTile(page, 2)).toBeVisible()

  // Kaldırma isteği tarayıcıda bekletilir; kullanıcı hemen önizleyip gönderir
  const removal = `**/api/v1/my/listings/${draft.id}/photos/*`
  await page.route(removal, async (route) => {
    if (route.request().method() === 'DELETE') await new Promise((resolve) => setTimeout(resolve, 2500))
    await route.continue()
  })
  await page.getByRole('button', { name: '2. fotoğrafı kaldır' }).click()
  await actionBar(page).getByRole('button', { name: 'Önizle' }).click()
  await expect(page).toHaveURL(/\?adim=3$/)
  await actionBar(page).getByRole('button', { name: 'Onaya gönder' }).click()
  await expect(page.getByRole('heading', { name: 'İlanınız onaya gönderildi.' })).toBeVisible({ timeout: 15_000 })
  const sent = await myListing(draft.id)
  expect(sent.status).toBe('PENDING_REVIEW')
  expect(sent.photos.map((p) => p.id)).toEqual([first])
  await page.unroute(removal)
})

test('kendiliğinden kayıt yoldayken eklenen fotoğraf kaydı "başka sekmede değişti" diye düşürmez', async ({ page, createListing, myListing }) => {
  // Fotoğraf işlemi içerik sürümünü değiştirmez (karar #73): kayıt yoldayken biten fotoğraf işlemi kaydı 409'a düşürmez.
  const draft = await createListing({ title: `Kayıt ve fotoğraf yarışı ${uniq()}`, to: 'DRAFT' })
  const photosBefore = (await myListing(draft.id)).photos.length
  await page.goto(`/ilan-ver/${draft.id}?adim=2`)
  // Kaydı tarayıcıda bekletelim: fotoğraf isteği onu geçebilsin
  const save = `**/api/v1/my/listings/${draft.id}`
  await page.route(save, async (route) => {
    if (route.request().method() === 'PATCH') await new Promise((resolve) => setTimeout(resolve, 3000))
    await route.continue()
  })
  const title = `${draft.title} (yeni)`
  await page.getByLabel('İlan başlığı').fill(title)
  await page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith(`/my/listings/${draft.id}`), { timeout: 15_000 })
  await photoInput(page).setInputFiles(photoFile('foto-2.jpg'))
  await expect(page.getByText('Fotoğraf eklendi')).toBeVisible({ timeout: 15_000 })
  await expect.poll(async () => (await myListing(draft.id)).title, { timeout: 15_000 }).toBe(title)
  expect((await myListing(draft.id)).photos).toHaveLength(photosBefore + 1)
  await expect(page.getByText('Bu ilan başka bir sekmede ya da cihazda değişti', { exact: false })).toHaveCount(0)
  await page.unroute(save)
})

test('iki fotoğrafla sıra ve kapak değişir; geçersiz dosya reddedilir; karanlık ve küçük fotoğrafa uyarı çıkar', async ({ page, api, myListing }) => {
  const limits = (await (await (await api('owner')).get('/api/v1/my/listings/limits')).json()) as ListingLimits
  await page.goto('/ilan-ver')
  await pickCategory(page, 'kitap')
  await page.getByLabel('İlan başlığı').fill(`Fotoğraf denemesi ${uniq()}`)

  // İki fotoğraf birlikte: taslak kendiliğinden açılır, fotoğraflar sırayla yüklenir
  await photoInput(page).setInputFiles([photoFile('foto.jpg'), photoFile('foto-2.jpg')])
  await expect(page.getByText('2 fotoğraf eklendi')).toBeVisible()
  await expect(photoTile(page, 1)).toBeVisible()
  await expect(photoTile(page, 2)).toBeVisible()
  const id = listingIdFrom(page.url())
  const [first, second] = (await myListing(id)).photos.map((p) => p.id)

  // Kapak yap: 2. fotoğraf başa geçer (kapak her zaman ilk fotoğraf)
  await page.getByRole('button', { name: '2. fotoğrafı kapak yap' }).click()
  await expect(page.getByText('Kapak fotoğrafı değişti')).toBeVisible()
  await expect(photoTile(page, 1)).toHaveAttribute('src', new RegExp(second))
  expect((await myListing(id)).photos.map((p) => p.id)).toEqual([second, first])

  // Ok düğmesiyle sırala: kapak (şu an ikinci yüklenen) geriye gider, ilk yüklenen yeniden kapak olur
  await page.getByRole('button', { name: '1. fotoğrafı geriye al' }).click()
  await expect(photoTile(page, 1)).toHaveAttribute('src', new RegExp(first))
  await expect.poll(async () => (await myListing(id)).photos.map((p) => p.id)).toEqual([first, second])

  // Geçersiz dosyalar: tür ve boyut tarayıcıda, içerik sunucuda reddedilir; fotoğraf sayısı değişmez
  await photoInput(page).setInputFiles({ name: 'animasyon.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') })
  await expect(page.getByText(/^animasyon\.gif: yalnız .*fotoğraf yüklenebilir\.$/)).toBeVisible()

  const tooBig = Buffer.alloc((limits.maxPhotoSizeMb + 1) * 1024 * 1024, 0xff)
  await photoInput(page).setInputFiles({ name: 'buyuk.jpg', mimeType: 'image/jpeg', buffer: tooBig })
  await expect(page.getByText(`buyuk.jpg: fotoğraf en fazla ${limits.maxPhotoSizeMb} MB olabilir.`)).toBeVisible()

  await photoInput(page).setInputFiles(photoFile('sahte.jpg'))
  await expect(page.getByText(/^sahte\.jpg: Bu dosya geçerli bir fotoğraf değil\./)).toBeVisible()
  await expect(photoTile(page, 3)).toHaveCount(0)
  expect((await myListing(id)).photos).toHaveLength(2)

  // Kaldır
  await page.getByRole('button', { name: '2. fotoğrafı kaldır' }).click()
  await expect(page.getByText('Fotoğraf kaldırıldı')).toBeVisible()
  await expect(photoTile(page, 2)).toHaveCount(0)
  expect((await myListing(id)).photos.map((p) => p.id)).toEqual([first])

  // Kalite uyarısı: karanlık ve küçük (420×320) fotoğraf yüklenir ama satıcı uyarılır; iyi fotoğrafa uyarı yok
  const warnings = page.getByRole('list', { name: 'Fotoğraf uyarıları' })
  await expect(warnings).toHaveCount(0)
  await photoInput(page).setInputFiles(photoFile('karanlik.jpg'))
  await expect(photoTile(page, 2)).toBeVisible()
  await expect(warnings).toContainText('2. fotoğraf: düşük çözünürlük (420×320 px)')
  await expect(warnings).toContainText('karanlık görünüyor')
  await expect(warnings.getByRole('listitem')).toHaveCount(1)
  expect((await myListing(id)).photos).toHaveLength(2)
})

test('eksikler özette ve alanlarında gösterilir; tamamlanan ilan önizlenir ve çift tıklamada tek başvuru olarak onaya gider', async ({ page, api }) => {
  const title = `Dizüstü bilgisayar çantası ${uniq()}`
  await page.goto('/ilan-ver')
  await pickCategory(page, 'telefon')
  const preview = actionBar(page).getByRole('button', { name: 'Önizle' })

  // Boş formu önizlemeye geçirmeyi dene: hiçbir istek gitmez, eksikler hem özette hem kendi yerinde yazar
  const sent: string[] = []
  page.on('request', (r) => r.url().includes('/api/v1/my/listings') && r.method() !== 'GET' && sent.push(r.url()))
  await preview.click()
  await expect(page).toHaveURL('/ilan-ver?adim=2')
  const summary = page.getByRole('alert').filter({ hasText: 'Önizlemeden önce' })
  await expect(summary).toContainText(/Önizlemeden önce \d+ bilgiyi tamamlayın/)
  await expect(page.getByLabel('İlan başlığı')).toHaveAccessibleDescription('Başlık en az 5 karakter olmalı')
  await expect(page.getByLabel('Açıklama')).toHaveAccessibleDescription('Açıklama en az 20 karakter olmalı')
  await expect(page.getByLabel('Fiyat', { exact: true })).toHaveAccessibleDescription('Fiyat girin')
  await expect(page.getByLabel('Hafıza')).toHaveAccessibleDescription('Hafıza zorunlu')
  // Karar #69: ürün durumu ve şehir de zorunlu
  await expect(page.getByRole('radiogroup', { name: 'Ürün durumu' })).toHaveAccessibleDescription('Ürün durumunu seçin')
  await expect(page.getByLabel('Şehir', { exact: true })).toHaveAccessibleDescription('Şehir seçin')
  await expect(page.locator('#fotograflar').getByRole('alert')).toHaveText('En az bir fotoğraf ekleyin')
  expect(sent).toEqual([])

  // Özetteki eksik alana götürür
  await summary.getByRole('button', { name: /^Açıklama/ }).click()
  await expect(page.getByLabel('Açıklama')).toBeFocused()

  // Doldur
  await page.getByLabel('İlan başlığı').fill(title)
  await expect(page.getByLabel('İlan başlığı')).not.toHaveAttribute('aria-invalid', 'true') // yazınca hata kalkar
  await page.getByLabel('Açıklama').fill('İki gözlü, laptop bölmesi yastıklı. Bir kez kullanıldı, lekesiz.')
  await page.getByLabel('Fiyat', { exact: true }).fill('750')
  await page.getByRole('radio', { name: 'Sıfır' }).click()
  await page.getByLabel('Şehir', { exact: true }).selectOption('İzmir')
  await page.getByLabel('Hafıza').selectOption('64 GB')
  await photoInput(page).setInputFiles(photoFile('foto.jpg'))
  await expect(page.getByText('Fotoğraf eklendi')).toBeVisible()

  // 3. adım: önizleme (başlık, fiyat, açıklama, galeri, özellikler)
  await preview.click()
  await expect(page).toHaveURL(/\?adim=3$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Yayına hazır mı?')
  const page3 = page.getByRole('region', { name: 'İlan sayfası' })
  await expect(page3.getByRole('heading', { name: title })).toBeVisible()
  await expect(page3.getByText('750 TL')).toBeVisible()
  await expect(page3.getByText('İki gözlü, laptop bölmesi yastıklı.', { exact: false })).toBeVisible()
  await expect(page3.getByText('64 GB')).toBeVisible()
  await expect(page3.getByText('Sıfır', { exact: true })).toBeVisible()
  await expect(page3.getByText('İzmir', { exact: true })).toBeVisible()
  await expect(page3.getByRole('img').first()).toBeVisible()
  // Telefonda nasıl görüneceği
  await page3.getByRole('radio', { name: 'Telefon' }).click()
  await expect(page3.getByRole('radio', { name: 'Telefon' })).toHaveAttribute('aria-checked', 'true')

  // Çift tıklama: düğme ilk tıklamada kilitlenir (arayüz), sunucu da aynı ilanı ikinci kez kabul etmez (sunucu).
  // İkisi ayrı denetlenir: gönderme isteği bir kez gider VE sonuçta tek ilan vardır.
  const submits: string[] = []
  page.on('request', (r) => r.method() === 'POST' && /\/my\/listings\/[^/]+\/submit$/.test(r.url()) && submits.push(r.url()))
  await actionBar(page).getByRole('button', { name: 'Onaya gönder' }).dblclick()
  await expect(page.getByRole('heading', { name: 'İlanınız onaya gönderildi.' })).toBeVisible()
  expect(submits).toHaveLength(1)
  // Bitiş ekranı tek ekran: kaydırma yok
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)
  const res = await (await api('owner')).get(`/api/v1/my/listings?q=${encodeURIComponent(title)}`)
  const list = (await res.json()) as { total: number; items: { status: string; title: string }[] }
  expect(list.total).toBe(1)
  expect(list.items[0]).toMatchObject({ title, status: 'PENDING_REVIEW' })
})

test('açıklamaya telefon yazılınca alanda ve önizlemede uyarır; düzeltince uyarı kalkar, gönderme engellenmez', async ({ page, api, createListing }) => {
  const l = await createListing({ title: `İletişim uyarısı ${uniq()}`, to: 'DRAFT' })
  const photo = { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: readFileSync(photoFile('foto.jpg')) }
  expect((await (await api('owner')).post(`/api/v1/my/listings/${l.id}/photos`, { multipart: { photo } })).status()).toBe(201)
  await page.goto(`/ilan-ver/${l.id}?adim=2`)
  const description = page.getByLabel('Açıklama')
  await description.fill('Kutusu ve faturası duruyor. Bilgi için 0500 000 57 45 numarasını arayın.')
  await expect(description).toHaveAccessibleDescription('Telefon numarası yazmayın.')

  await actionBar(page).getByRole('button', { name: 'Önizle' }).click()
  const warning = page.getByRole('status').filter({ hasText: 'İletişim bilgisi olan ilan onaylanmayabilir' })
  await expect(warning).toContainText('Açıklama: telefon numarası')
  await expect(actionBar(page).getByRole('button', { name: 'Onaya gönder' })).toBeEnabled()

  await warning.getByRole('button', { name: 'Açıklama alanını düzelt' }).click()
  await expect(description).toBeFocused()
  await description.fill('Kutusu ve faturası duruyor, ekranında çizik yok.')
  await actionBar(page).getByRole('button', { name: 'Önizle' }).click()
  await expect(page.getByRole('region', { name: 'İlan sayfası' })).toBeVisible()
  await expect(warning).toHaveCount(0)
})

test('fiyat Türkçe yazımla okunur: karışık ya da bozuk yazım sessizce başka tutara dönmez, kayda gitmez; doğru yazım önizlemede ve kayıtta aynı', async ({ page, myListing }) => {
  // Gerileme testi: "1,250.50" eskiden 1,25 TL, "12.34,56" 1.234,56 TL, "12 34" 1234 TL, "12,000000001" 12 TL olarak kaydediliyordu
  const title = `Fiyat yazımı denemesi ${uniq()}`
  await page.goto('/ilan-ver')
  await pickCategory(page, 'kitap')
  await page.getByLabel('İlan başlığı').fill(title)
  await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect(page.getByText('Taslak kaydedildi', { exact: true })).toBeVisible()
  const id = listingIdFrom(page.url())

  const price = page.getByLabel('Fiyat', { exact: true })
  const patches: string[] = []
  page.on('request', (r) => r.method() === 'PATCH' && r.url().endsWith(`/my/listings/${id}`) && patches.push(r.postData() ?? ''))
  for (const wrong of ['1,250.50', '12.34,56', '1.250,555', '12 34', '12,000000001', '-50', '1e3']) {
    await price.fill(wrong)
    await price.blur()
    await expect(price).toHaveValue(wrong) // alandan çıkınca dokunulmaz (yuvarlanmaz, başka biçime çevrilmez)
    await expect(page.locator('#price-alan')).not.toContainText('İlanda:') // okunmuş bir tutar gösterilmez
    await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
    await expect(price).toHaveAccessibleDescription(/Türkçe yazımla girin/)
  }
  expect(patches).toEqual([]) // hatalı fiyatla hiçbir kayıt gitmedi (elle de, kendiliğinden de)
  expect((await myListing(id)).price).toBeNull()

  // Boşluklu binlik: alandan çıkınca noktalı yazıma geçer, kayıt gövdesinde aynı tutar
  await price.fill('6 400')
  await price.blur()
  await expect(price).toHaveValue('6.400')
  await expect(page.locator('#price-alan')).toContainText('İlanda: 6.400 TL')
  // Elle ya da kendiliğinden kayıt (hangisi önce giderse): gövdede ve sunucuda aynı tutar
  await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect.poll(async () => (await myListing(id)).price, { timeout: 15_000 }).toBe(6400)
  expect(patches.map((b) => (JSON.parse(b) as { price?: number }).price)).toContain(6400)

  await price.fill('1.250,50')
  await price.blur()
  await expect(price).toHaveValue('1.250,5')
  await expect(page.locator('#price-alan')).toContainText('İlanda: 1.250,50 TL')
  await page.getByLabel('Açıklama').fill('Okunmuş, sayfaları temiz. Kapakta küçük bir iz var.')
  await page.getByRole('radio', { name: 'İkinci el' }).click()
  await page.getByLabel('Şehir', { exact: true }).selectOption('Bursa')
  await photoInput(page).setInputFiles(photoFile('foto.jpg'))
  await expect(page.getByText('Fotoğraf eklendi')).toBeVisible()
  await actionBar(page).getByRole('button', { name: 'Önizle' }).click()
  await expect(page).toHaveURL(/\?adim=3$/)
  await expect(page.getByRole('region', { name: 'İlan sayfası' }).getByText('1.250,50 TL')).toBeVisible()
  await expect.poll(async () => (await myListing(id)).price, { timeout: 15_000 }).toBe(1250.5)
  // Sunucuya giden gövde de yazılanla aynı tutar (kendiliğinden ya da önizlemeye geçerken yapılan kayıt)
  expect(patches.map((b) => (JSON.parse(b) as { price?: number }).price)).toContain(1250.5)
  expect(patches.map((b) => (JSON.parse(b) as { price?: number }).price)).not.toContain(1234)
})

test('kargo, fatura ve garanti (karar #81): varsayılan ücretsiz kargo; alıcı öderse ücret sınırı ve yazımı; kayıt, yeniden açılış ve ücretsize dönüş', async ({
  page,
  myListing,
}) => {
  await page.goto('/ilan-ver')
  await pickCategory(page, 'kitap')
  await page.getByLabel('İlan başlığı').fill(`Kargo denemesi ${uniq()}`)
  await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect(page.getByText('Taslak kaydedildi', { exact: true })).toBeVisible()
  const id = listingIdFrom(page.url())

  // Varsayılan: ücretsiz kargo, ücret sorulmaz; gönderim süresi yasal metinle aynı (3 iş günü)
  await expect(page.getByRole('radio', { name: 'Ücretsiz kargo' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByLabel('Kargo ücreti')).toHaveCount(0)
  await expect(page.locator('#shippingPayer')).toContainText('en geç 3 iş günü')

  // Alıcı öder: ücret kutusu açılır; sınır dışı ücret hata verir ve kayda gitmez
  await page.getByRole('radio', { name: 'Alıcı öder' }).click()
  const fee = page.getByLabel('Kargo ücreti')
  const patches: string[] = []
  page.on('request', (r) => r.method() === 'PATCH' && r.url().endsWith(`/my/listings/${id}`) && patches.push(r.postData() ?? ''))
  for (const wrong of ['2.500', '0', '12,345', '1,250.50']) {
    await fee.fill(wrong)
    await fee.blur()
    await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
    await expect(fee).toHaveAttribute('aria-invalid', 'true')
  }
  expect(
    patches.map((b) => (JSON.parse(b) as { shippingFee?: number | null }).shippingFee).filter((f) => f !== null && f !== undefined),
  ).toEqual([])

  await fee.fill('149,90')
  await fee.blur()
  await expect(fee).toHaveValue('149,9')
  await expect(page.locator('#shippingFee-alan')).toContainText('İlanda: Kargo 149,90 TL (alıcı öder)')
  await page.getByLabel('Fatura (isteğe bağlı)').selectOption('Var')
  await page.getByLabel('Garanti (isteğe bağlı)').selectOption('Devam ediyor')
  await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect
    .poll(
      async () => {
        const l = await myListing(id)
        return [l.shippingPayer, l.shippingFee, l.hasInvoice, l.warranty]
      },
      { timeout: 15_000 },
    )
    .toEqual(['BUYER', 149.9, true, 'ACTIVE'])

  // Yeniden açılınca seçimler yerinde (kaydedilmemiş değişiklik uyarısı çıkmaz)
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Alıcı öder' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByLabel('Kargo ücreti')).toHaveValue('149,9')
  await expect(page.getByLabel('Fatura (isteğe bağlı)')).toHaveValue('true')
  await expect(page.getByLabel('Garanti (isteğe bağlı)')).toHaveValue('ACTIVE')

  // Ücretsize dönünce ücret kutusu kalkar, yazılan ücret kayda gitmez; fatura "Belirtmeyin"e döner
  await page.getByRole('radio', { name: 'Ücretsiz kargo' }).click()
  await expect(page.getByLabel('Kargo ücreti')).toHaveCount(0)
  await page.getByLabel('Fatura (isteğe bağlı)').selectOption('Belirtmeyin')
  await actionBar(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect
    .poll(
      async () => {
        const l = await myListing(id)
        return [l.shippingPayer, l.shippingFee, l.hasInvoice, l.warranty]
      },
      { timeout: 15_000 },
    )
    .toEqual(['SELLER', null, null, 'ACTIVE'])
})

test('fiyat yardımcısı: kategoride yeterli ilan varsa benzer ilanların fiyat aralığı görünür', async ({ page, createListing }) => {
  // Başka satıcının 5 ilanı (satıcının kendi ilanları sayılmaz; en az 5 ilan şart)
  for (const price of [1000, 2000, 3000, 4000, 5000]) {
    await createListing({ title: `Fiyat yardımcısı ${uniq()}`, owner: 'other', category: 'kitap', price })
  }
  await page.goto('/ilan-ver')
  await pickCategory(page, 'kitap')
  const note = page.locator('#satis').getByText(/^Benzer ilanlar:/)
  await expect(note).toBeVisible()
  await expect(note).toContainText(/\d[\d.]* – [\d.]+ TL/)
  await expect(note).toContainText(/\(.+, \d+ ilan\)/)
})

test('canlı kart kısa dizüstü ekranında da kaydırırken yanında kalır, alt çubuğun arkasına girmez', async ({ page }) => {
  // 1366×657: dizüstünde tarayıcı çubukları düşülünce kalan alan; 1280×560: kart sığmaz, sayfayla kayıp çubuğun üstünde durur
  for (const height of [657, 560]) {
    await page.setViewportSize({ width: height === 657 ? 1366 : 1280, height })
    await page.goto('/ilan-ver')
    await pickCategory(page, 'telefon')
    const card = page.getByRole('complementary', { name: 'İlanın aramadaki görünümü' })
    await expect(card).toBeInViewport()
    await page.mouse.move(400, 300)
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 300) // Firefox tek hareketi bir ekranla sınırlar
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(600)
    const box = await card.boundingBox()
    const bar = await actionBar(page).boundingBox()
    expect(box!.y + box!.height, `${height}: kartın altı çubuğun üstünde`).toBeLessThanOrEqual(bar!.y + 1)
    expect(box!.y + box!.height, `${height}: kart ekranda`).toBeGreaterThan(height / 2)
  }
})
