import type { Page } from '@playwright/test'
import { expect, test, uniq, type CreatedListing } from './support/fixtures.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * İlan Ara — temel akış kullanıcının gördüğü hâliyle (karar #52).
 * Veritabanında başka ilanlar da olduğu için her test bu teste özel bir kelimeyle (`tag`) arar ve yalnız kendi
 * ilanlarına bakar; genel sayılara bakılmaz. Sıralama/filtre kuralının bütün ayrıntıları (para birimi grupları,
 * sınır değerleri, askıdaki sahip) backend testinde: `apps/backend/test/listing-search.e2e-spec.ts`.
 */

test.use({ storageState: sessionFile('owner') })

/** Arama kelimesi: rakamla başlamaz (ilan numarasıyla eşleşmesin), başka ilanın metninde geçmeyecek kadar uzun */
const newTag = () => `ara${uniq()}${uniq()}`

const results = (page: Page) => page.getByRole('region', { name: 'Arama sonuçları' })
const tiles = (page: Page) => results(page).getByRole('article')
/** Kart başlıkları. `toHaveText` ile denetlenir: sonuçlar gelene kadar bekler (yükleniyor iskeletini okumaz). */
const tileTitles = (page: Page) => tiles(page).getByRole('heading')
const filters = (page: Page) => page.getByRole('complementary', { name: 'Filtreler' })

/** Üst menüdeki arama kutusu (masaüstü) */
async function searchFor(page: Page, text: string) {
  const box = page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).first()
  await box.fill(text)
  await box.press('Enter')
  await expect(page).toHaveURL(/\/ilanlar\?/)
}

/** Sonuç sayısı satırı ("3 ilan") */
const countLine = (page: Page) => results(page).getByText(/^\d[\d.]* ilan$/)

test('1. kelime + alt kategori + fiyat aralığı birlikte: sonuçlar üç koşulu da karşılar', async ({ page, createListing }) => {
  const tag = newTag()
  const { parentName, children } = runData().category
  const phone = { category: 'telefon' as const, attributes: { durum: 'Az kullanılmış', garanti: true } }
  const match = await createListing({ title: `${tag} iPhone kılıflı`, price: 4500, ...phone })
  await createListing({ title: `${tag} iPhone pahalı`, price: 9000, ...phone }) // fiyat dışı
  await createListing({ title: `${tag} iPhone kitabı`, price: 4500 }) // başka alt kategori (kitap)
  await createListing({ title: `${tag} Samsung`, price: 4500, ...phone }) // kelime yok

  await page.goto('/ilanlar')
  await searchFor(page, `${tag} iphone`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`"${tag} iphone" için sonuçlar`)
  await expect(countLine(page)).toHaveText('3 ilan')

  // Kategori: önce ana kategori (alt kategoriler açılır), sonra alt kategori
  await filters(page).getByRole('link', { name: parentName, exact: true }).click()
  await filters(page).getByRole('link', { name: children.telefon.name, exact: true }).click()
  await expect(countLine(page)).toHaveText('2 ilan')

  // Fiyat aralığı: noktalı yazım ("4.000") rakama çevrilir
  await filters(page).getByLabel('En düşük fiyat').fill('4.000')
  await filters(page).getByLabel('En yüksek fiyat').fill('5000')
  await filters(page).getByRole('button', { name: 'Uygula' }).click()

  await expect(countLine(page)).toHaveText('1 ilan')
  await expect(tileTitles(page)).toHaveText([match.title])
  const tile = tiles(page).first()
  await expect(tile).toContainText('4.500 TL')
  await expect(tile).toContainText(children.telefon.name)
  await expect(tile).toContainText('Sizin ilanınız')

  // Uygulanan filtreler görünür; adres paylaşılabilir: yenileyince aynı sonuç
  const applied = page.getByRole('group', { name: 'Uygulanan filtreler' })
  await expect(applied.getByRole('link')).toHaveText([
    `"${tag} iphone"filtresini kaldır`,
    `${parentName} › ${children.telefon.name}filtresini kaldır`,
    '4.000 – 5.000 TLfiltresini kaldır',
    'Filtreleri temizle',
  ])
  await expect(page).toHaveURL(/min=4000&max=5000/)
  await page.reload()
  await expect(tileTitles(page)).toHaveText([match.title])

  // Fiyat filtresini kaldırınca o filtre kalkar, diğerleri korunur
  await applied.getByRole('link', { name: /4\.000 – 5\.000 TL/ }).click()
  await expect(countLine(page)).toHaveText('2 ilan')
  await expect(page).toHaveURL(new RegExp(`kategori=${children.telefon.id}`))

  // Hatalı aralık: en yüksek < en düşük → istek gitmez, hata alana bağlı görünür
  await filters(page).getByLabel('En düşük fiyat').fill('500')
  await filters(page).getByLabel('En yüksek fiyat').fill('100')
  await filters(page).getByRole('button', { name: 'Uygula' }).click()
  await expect(filters(page).getByLabel('En yüksek fiyat')).toHaveAccessibleDescription(
    'En yüksek fiyat, en düşük fiyattan küçük olamaz',
  )
  await expect(page).not.toHaveURL(/min=/)
})

test('2. en yeni ve fiyat artan sıralama; sayfa değişince filtreler korunur', async ({ page, createListing }) => {
  test.setTimeout(120_000) // 26 ilan gerçek akışla kurulur (taslak → fotoğraf → onay)
  const tag = newTag()
  // 26 ilan (sayfa boyu 24 → iki sayfa). Fiyatlar karışık sırada; en pahalısı en son oluşturulan değil.
  const created: (CreatedListing & { price: number })[] = []
  const prices = Array.from({ length: 26 }, (_, i) => 100 + ((i * 7) % 26) * 10)
  for (let i = 0; i < prices.length; i += 5) {
    const batch = await Promise.all(
      prices.slice(i, i + 5).map(async (price, j) => ({
        ...(await createListing({ title: `${tag} kitap ${String(i + j).padStart(2, '0')}`, price })),
        price,
      })),
    )
    created.push(...batch)
  }
  const byPrice = [...created].sort((a, b) => a.price - b.price).map((l) => l.title)

  await page.goto('/ilanlar')
  await searchFor(page, tag)
  await expect(countLine(page)).toHaveText('26 ilan')

  // En yeni: ilk kart son yayımlanan (son onaylanan) ilan
  const newest = await page.request.get(`/api/v1/listings?q=${tag}&sort=newest`).then((r) => r.json())
  await expect(tileTitles(page).first()).toHaveText(newest.items[0].title)

  // Fiyat (artan): 1. sayfa en ucuz 24 ilan, sırayla
  await page.getByLabel('Sırala').selectOption({ label: 'Fiyat (artan)' })
  await expect(page).toHaveURL(/sirala=fiyat-artan/)
  await expect(tileTitles(page)).toHaveText(byPrice.slice(0, 24))

  // 2. sayfa: kelime ve sıralama adreste ve ekranda korunur, kalan 2 ilan (en pahalılar) gelir
  await page.getByRole('link', { name: 'Sonraki sayfa' }).click()
  await expect(page).toHaveURL(new RegExp(`q=${tag}.*sirala=fiyat-artan.*sayfa=2`))
  await expect(tileTitles(page)).toHaveText(byPrice.slice(24))
  await expect(page.getByLabel('Sırala')).toHaveValue('price_asc')
  await expect(page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).first()).toHaveValue(tag)
  await expect(page.getByText('Sayfa 2/2')).toBeVisible()

  // Sıralama değişince 1. sayfaya dönülür
  await page.getByLabel('Sırala').selectOption({ label: 'Fiyat (azalan)' })
  await expect(page).not.toHaveURL(/sayfa=/)
  await expect(tileTitles(page).first()).toHaveText(byPrice.at(-1) as string)
})

test('3. sonuçsuz sorgu: boş durum görünür, filtreler temizlenebilir', async ({ page }) => {
  const tag = newTag()
  await page.goto(`/ilanlar?q=${tag}&tarih=7`)

  await expect(page.getByText('Aramanıza uygun ilan bulunamadı')).toBeVisible()
  await expect(countLine(page)).toHaveText('0 ilan')
  await expect(filters(page).getByRole('radio', { name: 'Son 7 gün' })).toBeChecked()

  await results(page).getByRole('link', { name: 'Filtreleri temizle' }).last().click()
  await expect(page).toHaveURL(/\/ilanlar$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tüm ilanlar')
  await expect(page.getByRole('group', { name: 'Uygulanan filtreler' })).toHaveCount(0)
  await expect(filters(page).getByRole('radio', { name: 'Tümü' })).toBeChecked()
  // Testlerin kurduğu yayındaki ilanlar var: liste artık boş değil
  await expect(tiles(page).first()).toBeVisible()
  await expect(page.getByText('Aramanıza uygun ilan bulunamadı')).toHaveCount(0)
})

test('4. taslak, bekleyen, reddedilen, kaldırılan ve pasif ilan aramada çıkmaz; kart detayı açar', async ({
  page,
  createListing,
}) => {
  const tag = newTag()
  for (const to of ['DRAFT', 'PENDING_REVIEW', 'REJECTED', 'REMOVED', 'INACTIVE'] as const) {
    await createListing({ title: `${tag} ${to} ilanı`, to })
  }
  // Başka üyenin yayındaki ilanı görünür ("Sizin ilanınız" etiketi olmadan)
  const visible = await createListing({ title: `${tag} yayındaki ilan`, owner: 'other' })

  await page.goto('/ilanlar')
  await searchFor(page, tag)
  await expect(countLine(page)).toHaveText('1 ilan')
  await expect(tileTitles(page)).toHaveText([visible.title])
  await expect(tiles(page).first()).not.toContainText('Sizin ilanınız')

  // İlan numarasıyla aramak da gizli ilanı getirmez; yayındakini getirir
  await searchFor(page, String(visible.number))
  await expect(tiles(page).filter({ hasText: visible.title })).toHaveCount(1)

  // Kart → İlan Detay adresi (sayfa sonra)
  await tiles(page).filter({ hasText: visible.title }).getByRole('link', { name: visible.title }).click()
  await expect(page).toHaveURL(`/ilan/${visible.number}`)
})
