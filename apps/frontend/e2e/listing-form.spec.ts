import type { ListingLimits } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { photoInput, photoTile, pickCategory, sidePanel } from './support/listing-form.ts'
import { photoFile, sessionFile } from './support/run-data.ts'

/**
 * Yeni İlan Oluştur (İlan Ver): temel akış + zorunlu alan uyarıları ve önizleme.
 * Sunucu kuralları (fotoğrafın içeriği, sınırlar, aynı `createKey` ile ikinci taslak) backend e2e testlerinde; burada
 * kullanıcının gördüğü: hangi alanın açıldığı, uyarının nerede çıktığı, kaydedilenin sayfa yenilenince geri gelmesi.
 */
test.use({ storageState: sessionFile('owner') })

/** Adresteki ilan kimliği: ilk kayıttan (veya ilk fotoğraftan) sonra /ilan-ver/<id> olur */
const listingIdFrom = (url: string) => url.match(/\/ilan-ver\/([0-9a-f-]{36})$/)?.[1] ?? ''

test('kategori değişince yalnız o kategorinin özel alanları açılır', async ({ page }) => {
  await page.goto('/ilan-ver')
  await expect(page.getByRole('heading', { name: 'İlan Ver', level: 1 })).toBeVisible()
  // Kategori seçilmeden özel alan yok
  await expect(page.getByText('Özellikler', { exact: true })).toHaveCount(0)

  await pickCategory(page, 'telefon')
  await expect(page.getByLabel('Hafıza')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Garantisi var' })).toBeVisible()
  await expect(page.getByLabel('Oda sayısı')).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Eşyalı' })).toHaveCount(0)

  await pickCategory(page, 'daire')
  await expect(page.locator('#kategori')).toContainText('Kiralık Daire')
  await expect(page.getByLabel('Oda sayısı')).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Eşyalı' })).toBeVisible()
  await expect(page.getByLabel('Hafıza')).toHaveCount(0)
  await expect(page.getByRole('radiogroup', { name: 'Garantisi var' })).toHaveCount(0)

  // Özel alanı olmayan kategori: "Özellikler" bölümü hiç çıkmaz
  await pickCategory(page, 'kitap')
  await expect(page.getByText('Özellikler', { exact: true })).toHaveCount(0)
})

test('eksik form taslak olarak kaydedilir; sayfa yeniden açılınca veriler yerinde', async ({ page, myListing }) => {
  const title = `Yarım kalan ilan ${uniq()}`
  await page.goto('/ilan-ver')
  await pickCategory(page, 'telefon')
  await page.getByLabel('İlan başlığı').fill(title)
  await page.getByLabel('Fiyat', { exact: true }).fill('1.250')
  await page.getByLabel('Hafıza').selectOption('128 GB')
  await page.getByRole('radiogroup', { name: 'Garantisi var' }).getByRole('radio', { name: 'Evet' }).click()
  // Açıklama ve fotoğraf yok: onaya gönderilemez ama taslak kaydedilebilir

  await expect(page.getByText('Kaydedilmemiş değişiklikler var')).toBeVisible()
  await sidePanel(page).getByRole('button', { name: 'Taslak kaydet' }).click()
  await expect(page.getByText('Taslak kaydedildi', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/ilan-ver\/[0-9a-f-]{36}$/)
  await expect(page.getByText(/^Taslak kaydedildi · /)).toBeVisible()
  const id = listingIdFrom(page.url())

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Taslağı tamamla', level: 1 })).toBeVisible()
  await expect(page.getByLabel('İlan başlığı')).toHaveValue(title)
  await expect(page.getByLabel('Fiyat', { exact: true })).toHaveValue(/^1\.?250$/)
  await expect(page.locator('#kategori')).toContainText('Telefon')
  await expect(page.getByLabel('Hafıza')).toHaveValue('128 GB')
  await expect(page.getByRole('radio', { name: 'Evet' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText(/^Taslak kaydedildi · /)).toBeVisible() // yeniden açınca "kaydedilmemiş" demiyor

  const saved = await myListing(id)
  expect(saved).toMatchObject({ status: 'DRAFT', title, price: 1250, attributes: { hafiza: '128 GB', garanti: true } })
})

test('iki fotoğrafla sıra ve kapak değişir; türü, boyutu veya içeriği geçersiz dosya reddedilir', async ({ page, api, myListing }) => {
  const limits = (await (await (await api('owner')).get('/api/v1/my/listings/limits')).json()) as ListingLimits
  await page.goto('/ilan-ver')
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
})

test('eksikler alanlarında gösterilir; tamamlanan ilan önizlenir ve çift tıklamada tek başvuru olarak onaya gider', async ({ page, api }) => {
  const title = `Dizüstü bilgisayar çantası ${uniq()}`
  await page.goto('/ilan-ver')
  const submit = sidePanel(page).getByRole('button', { name: 'Onaya gönder' })

  // Boş formu göndermeyi dene: hiçbir istek gitmez, her eksik kendi yerinde yazar
  const sent: string[] = []
  page.on('request', (r) => r.url().includes('/api/v1/my/listings') && r.method() !== 'GET' && sent.push(r.url()))
  await submit.click()
  await expect(page.getByText('Göndermeden önce eksik alanları tamamlayın')).toBeVisible()
  await expect(page.locator('#kategori').getByRole('alert')).toHaveText('Kategori seçin')
  await expect(page.getByLabel('İlan başlığı')).toHaveAccessibleDescription('Başlık en az 5 karakter olmalı')
  await expect(page.getByLabel('Açıklama')).toHaveAccessibleDescription('Açıklama en az 20 karakter olmalı')
  await expect(page.getByLabel('Fiyat', { exact: true })).toHaveAccessibleDescription('Fiyat girin')
  // Karar #69: ürün durumu ve şehir de zorunlu
  await expect(page.getByRole('radiogroup', { name: 'Ürün durumu' })).toHaveAccessibleDescription('Ürün durumunu seçin')
  await expect(page.getByLabel('Şehir', { exact: true })).toHaveAccessibleDescription('Şehir seçin')
  await expect(page.locator('#fotograflar').getByRole('alert')).toHaveText('En az bir fotoğraf ekleyin')
  expect(sent).toEqual([])

  // Doldur: zorunlu özel alan da kategoriyle birlikte istenir
  await pickCategory(page, 'telefon')
  await page.getByLabel('İlan başlığı').fill(title)
  await expect(page.getByLabel('İlan başlığı')).not.toHaveAttribute('aria-invalid', 'true') // yazınca hata kalkar
  await page.getByLabel('Açıklama').fill('İki gözlü, laptop bölmesi yastıklı. Bir kez kullanıldı, lekesiz.')
  await page.getByLabel('Fiyat', { exact: true }).fill('750')
  await page.getByRole('radio', { name: /^Sıfır/ }).click()
  await page.getByLabel('Şehir', { exact: true }).selectOption('İzmir')
  await submit.click()
  await expect(page.getByLabel('Hafıza')).toHaveAccessibleDescription('Hafıza zorunlu')
  await page.getByLabel('Hafıza').selectOption('64 GB')
  await photoInput(page).setInputFiles(photoFile('foto.jpg'))
  await expect(page.getByText('Fotoğraf eklendi')).toBeVisible()

  // Önizleme: başlık, fiyat, açıklama, galeri, özel alan
  await sidePanel(page).getByRole('button', { name: 'Önizle', exact: true }).click()
  const preview = page.getByRole('dialog', { name: 'Önizleme' })
  await expect(preview.getByRole('heading', { name: title })).toBeVisible()
  await expect(preview.getByText('750 TL')).toBeVisible()
  await expect(preview.getByText('İki gözlü, laptop bölmesi yastıklı.', { exact: false })).toBeVisible()
  await expect(preview.getByText('64 GB')).toBeVisible()
  await expect(preview.getByText('Sıfır', { exact: true })).toBeVisible()
  await expect(preview.getByText('İzmir', { exact: true })).toBeVisible()
  await expect(preview.getByRole('img').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()

  // Çift tıklama: düğme ilk tıklamada kilitlenir (arayüz), sunucu da aynı ilanı ikinci kez kabul etmez (sunucu).
  // İkisi ayrı denetlenir: gönderme isteği bir kez gider VE sonuçta tek ilan vardır.
  const submits: string[] = []
  page.on('request', (r) => r.method() === 'POST' && /\/my\/listings\/[^/]+\/submit$/.test(r.url()) && submits.push(r.url()))
  await submit.dblclick()
  await expect(page.getByRole('heading', { name: 'İlanınız onaya gönderildi' })).toBeVisible()
  expect(submits).toHaveLength(1)
  const res = await (await api('owner')).get(`/api/v1/my/listings?q=${encodeURIComponent(title)}`)
  const list = (await res.json()) as { total: number; items: { status: string; title: string }[] }
  expect(list.total).toBe(1)
  expect(list.items[0]).toMatchObject({ title, status: 'PENDING_REVIEW' })
})
