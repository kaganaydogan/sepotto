import type { Page } from '@playwright/test'
import { expect, test, uniq, type CreatedListing } from './support/fixtures.ts'
import { runData, sessionFile } from './support/run-data.ts'

/**
 * İlan Ara — temel akış kullanıcının gördüğü hâliyle (karar #52), ürün bilgisi tasarımıyla (karar #71):
 * yan süzgeçlerde seçenek sayıları, durum anahtarı, şehir arama kutusu, kendiliğinden yükleme, telefonda alttan çekmece.
 * Veritabanında başka ilanlar da olduğu için her test bu teste özel bir kelimeyle (`tag`) arar ve yalnız kendi
 * ilanlarına bakar; genel sayılara bakılmaz. Sayıların sunucudaki kuralı (her süzgeç kendisi dışındakilere göre, gizli ilan
 * sayılmaz) backend testinde: `apps/backend/test/urun-bilgisi.e2e-spec.ts`; sıralama/filtre ayrıntıları
 * `apps/backend/test/listing-search.e2e-spec.ts`.
 */

test.use({ storageState: sessionFile('owner') })

/** Arama kelimesi: rakamla başlamaz (ilan numarasıyla eşleşmesin), başka ilanın metninde geçmeyecek kadar uzun */
const newTag = () => `ara${uniq()}${uniq()}`

const results = (page: Page) => page.getByRole('region', { name: 'Arama sonuçları' })
const tiles = (page: Page) => results(page).getByRole('article')
/** Kart başlıkları. `toHaveText` ile denetlenir: sonuçlar gelene kadar bekler (yükleniyor iskeletini okumaz). */
const tileTitles = (page: Page) => tiles(page).getByRole('heading')
const filters = (page: Page) => page.getByRole('complementary', { name: 'Filtreler' })
const applied = (page: Page) => page.getByRole('group', { name: 'Uygulanan filtreler' })
const conditionSwitch = (page: Page) => page.getByRole('group', { name: 'Ürün durumu' })
/** "^Ad" ile başlayan erişilebilir ad: seçeneklerin adında yanındaki ilan sayısı da var ("Telefon 2") */
const startsWith = (text: string) => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)

/** Üst menüdeki arama kutusu (masaüstü) */
async function searchFor(page: Page, text: string) {
  const box = page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).first()
  await box.fill(text)
  await box.press('Enter')
  await expect(page).toHaveURL(/\/ilanlar\?/)
}

/** Bantta ekran okuyucunun duyduğu sayı ("3 ilan yayında"); gözle görülen sayı sayarak gelir, bu son değeri tutar */
const countLine = (page: Page) => page.getByRole('region', { name: 'Arama başlığı' }).locator('[aria-live]')

test('1. kelime + alt kategori + fiyat aralığı birlikte: sonuçlar üç koşulu da karşılar', async ({ page, createListing }) => {
  const tag = newTag()
  const { parentName, children } = runData().category
  const phone = { category: 'telefon' as const, attributes: { hafiza: '128 GB', garanti: true } }
  const match = await createListing({ title: `${tag} iPhone kılıflı`, price: 4500, ...phone })
  await createListing({ title: `${tag} iPhone pahalı`, price: 9000, ...phone }) // fiyat dışı
  await createListing({ title: `${tag} iPhone kitabı`, price: 4500 }) // başka alt kategori (kitap)
  await createListing({ title: `${tag} Samsung`, price: 4500, ...phone }) // kelime yok

  await page.goto('/ilanlar')
  await searchFor(page, `${tag} iphone`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`"${tag} iphone" için sonuçlar`)
  await expect(countLine(page)).toHaveText('3 ilan yayında')

  // Kategori: önce ana kategori (alt kategoriler açılır), sonra alt kategori; yanlarında kaç ilan kalacağı yazar
  await filters(page).getByRole('link', { name: startsWith(parentName) }).click()
  await expect(filters(page).getByRole('link', { name: startsWith(children.telefon.name) })).toHaveAccessibleName(
    `${children.telefon.name} 2`,
  )
  await filters(page).getByRole('link', { name: startsWith(children.telefon.name) }).click()
  await expect(countLine(page)).toHaveText('2 ilan yayında')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`"${tag} iphone" için sonuçlar`)

  // Fiyat aralığı: noktalı yazım ("4.000") rakama çevrilir
  await filters(page).getByLabel('En düşük fiyat', { exact: true }).fill('4.000')
  await filters(page).getByLabel('En yüksek fiyat', { exact: true }).fill('5000')
  await filters(page).getByRole('button', { name: 'Uygula' }).click()

  await expect(countLine(page)).toHaveText('1 ilan yayında')
  await expect(tileTitles(page)).toHaveText([match.title])
  // Kart: fiyat, "İkinci el · İstanbul", kendi ilanında etiket
  const tile = tiles(page).first()
  await expect(tile).toContainText('4.500 TL')
  await expect(tile).toContainText('İkinci el·İstanbul')
  await expect(tile).toContainText('Sizin ilanınız')

  // Uygulanan filtreler görünür; adres paylaşılabilir: yenileyince aynı sonuç
  await expect(applied(page).getByRole('link')).toHaveText([
    `"${tag} iphone"filtresini kaldır`,
    `${children.telefon.name}filtresini kaldır`,
    '4.000 – 5.000 TLfiltresini kaldır',
    'Tümünü temizle',
  ])
  await expect(page).toHaveURL(/min=4000&max=5000/)
  await page.reload()
  await expect(tileTitles(page)).toHaveText([match.title])

  // Fiyat filtresini kaldırınca o filtre kalkar, diğerleri korunur
  await applied(page).getByRole('link', { name: /4\.000 – 5\.000 TL/ }).click()
  await expect(countLine(page)).toHaveText('2 ilan yayında')
  await expect(page).toHaveURL(new RegExp(`kategori=${children.telefon.id}`))

  // Hatalı aralık: en yüksek < en düşük → istek gitmez, hata alana bağlı görünür
  await filters(page).getByLabel('En düşük fiyat', { exact: true }).fill('500')
  await filters(page).getByLabel('En yüksek fiyat', { exact: true }).fill('100')
  await filters(page).getByRole('button', { name: 'Uygula' }).click()
  await expect(filters(page).getByLabel('En yüksek fiyat', { exact: true })).toHaveAccessibleDescription(
    'En yüksek fiyat, en düşük fiyattan küçük olamaz',
  )
  await expect(page).not.toHaveURL(/min=/)
})

test('2. sıralama; sona yaklaşınca sonraki sayfa kendiliğinden eklenir, adreste kalır', async ({ page, createListing }) => {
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
  await expect(countLine(page)).toHaveText('26 ilan yayında')

  // En yeni: ilk kart son yayımlanan (son onaylanan) ilan
  const newest = await page.request.get(`/api/v1/listings?q=${tag}&sort=newest`).then((r) => r.json())
  await expect(tileTitles(page).first()).toHaveText(newest.items[0].title)

  // Fiyat (artan): ilk 24 ilan en ucuzlar, sırayla
  await page.getByLabel('Sırala').selectOption({ label: 'Fiyat (artan)' })
  await expect(page).toHaveURL(/sirala=fiyat-artan/)
  await expect(tileTitles(page)).toHaveText(byPrice.slice(0, 24))
  await expect(results(page).getByText('26 ilanın 24 tanesini görüyorsunuz')).toBeVisible()

  // Sona doğru kaydırınca kalan 2 ilan (en pahalılar) listenin sonuna eklenir; düğme gerekmez (ilk iki yükleme kendiliğinden)
  for (let i = 0; i < 10 && (await tileTitles(page).count()) < 26; i++) {
    await page.mouse.wheel(0, 1500)
    await page.waitForTimeout(150)
  }
  await expect(tileTitles(page)).toHaveText(byPrice)
  await expect(results(page).getByText('26 ilanın hepsini gördünüz')).toBeVisible()
  await expect(results(page).getByRole('button', { name: 'Daha fazla göster' })).toHaveCount(0)
  // Kaç sayfa yüklendiği adreste: yenileyince 26 ilanın hepsi yine gelir, kelime ve sıralama korunur
  await expect(page).toHaveURL(new RegExp(`q=${tag}.*sirala=fiyat-artan.*sayfa=2`))
  await page.reload()
  await expect(tileTitles(page)).toHaveText(byPrice)
  await expect(page.getByLabel('Sırala')).toHaveValue('price_asc')
  await expect(page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).first()).toHaveValue(tag)

  // Sıralama değişince baştan (1. sayfa)
  await page.getByLabel('Sırala').selectOption({ label: 'Fiyat (azalan)' })
  await expect(page).not.toHaveURL(/sayfa=/)
  await expect(tileTitles(page).first()).toHaveText(byPrice.at(-1) as string)
  await expect(tileTitles(page)).toHaveCount(24)
})

test('3. sonuçsuz sorgu: boş durum görünür, filtreler temizlenebilir', async ({ page }) => {
  const tag = newTag()
  await page.goto(`/ilanlar?q=${tag}&tarih=7`)

  await expect(page.getByText('Aramanıza uygun ilan bulunamadı')).toBeVisible()
  await expect(countLine(page)).toHaveText('0 ilan yayında')
  await expect(filters(page).getByRole('radio', { name: 'Son 7 gün' })).toBeChecked()

  await results(page).getByRole('link', { name: 'Filtreleri temizle' }).last().click()
  await expect(page).toHaveURL(/\/ilanlar$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tüm ilanlar')
  await expect(applied(page)).toHaveCount(0)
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
  await expect(countLine(page)).toHaveText('1 ilan yayında')
  await expect(tileTitles(page)).toHaveText([visible.title])
  await expect(tiles(page).first()).not.toContainText('Sizin ilanınız')
  // Gizli ilanlar seçenek sayılarına da girmez (Tümü 1)
  await expect(conditionSwitch(page).getByRole('button', { name: startsWith('Tümü') })).toHaveAccessibleName('Tümü 1')

  // İlan numarasıyla aramak da gizli ilanı getirmez; yayındakini getirir
  await searchFor(page, String(visible.number))
  await expect(tiles(page).filter({ hasText: visible.title })).toHaveCount(1)

  // Kart → İlan Detay adresi (sayfa sonra)
  await tiles(page).filter({ hasText: visible.title }).getByRole('link', { name: visible.title }).click()
  await expect(page).toHaveURL(`/ilan/${visible.number}`)
})

test('5. durum, şehir ve marka: yanlarında kalacak ilan sayısı; sonuç yoksa son süzgeç tek tıkla kalkar', async ({
  page,
  createListing,
}) => {
  const tag = newTag()
  await createListing({ title: `${tag} A`, condition: 'NEW', city: 'İzmir', brand: 'Canon' })
  await createListing({ title: `${tag} B`, condition: 'USED', city: 'İzmir' })
  const c = await createListing({ title: `${tag} C`, condition: 'USED', city: 'Ankara', brand: 'Canon' })

  await page.goto(`/ilanlar?q=${tag}`)
  for (const [i, name] of ['Tümü 3', 'Sıfır 1', 'İkinci el 2'].entries()) {
    await expect(conditionSwitch(page).getByRole('button').nth(i)).toHaveAccessibleName(name)
  }

  // Durum: İkinci el → 2 ilan; durum sayıları kendi süzgecinden bağımsız kalır (Sıfır yine 1)
  await conditionSwitch(page).getByRole('button', { name: startsWith('İkinci el') }).click()
  await expect(conditionSwitch(page).getByRole('button', { name: startsWith('İkinci el') })).toHaveAttribute('aria-pressed', 'true')
  await expect(countLine(page)).toHaveText('2 ilan yayında')
  await expect(conditionSwitch(page).getByRole('button', { name: startsWith('Sıfır') })).toHaveAccessibleName('Sıfır 1')

  // Şehir: 81 il içinden yazarak (ok + Enter), "ank" → Ankara
  const cityBox = filters(page).getByRole('combobox', { name: 'İl ara' })
  await cityBox.fill('ank')
  await expect(filters(page).getByRole('option', { name: /^Ankara/ })).toBeVisible()
  await cityBox.press('Enter')
  await expect(page).toHaveURL(/sehir=6(&|$)/)
  await expect(tileTitles(page)).toHaveText([c.title])

  // Marka: yanında kaç ilan kaldığı; seçilince yalnız o marka
  const canon = filters(page).getByRole('checkbox', { name: startsWith('Canon') })
  await expect(canon).toHaveAccessibleName('Canon 1')
  // İşaret adresten okunur (geri tuşu da kaldırır): tıklanınca adres değişir, sonra işaretlenir
  await canon.click()
  await expect(page).toHaveURL(/marka=canon/)
  await expect(canon).toBeChecked()
  await expect(tileTitles(page)).toHaveText([c.title])

  // Sıfır'a geçince sonuç kalmaz: boş durum son DEĞİŞEN süzgeci (durum) kaldırmayı önerir
  await conditionSwitch(page).getByRole('button', { name: startsWith('Sıfır') }).click()
  await expect(page.getByText('Aramanıza uygun ilan bulunamadı')).toBeVisible()
  await results(page).getByRole('link', { name: '“Sıfır” filtresini kaldır' }).click()
  await expect(page).not.toHaveURL(/durum=/)
  await expect(tileTitles(page)).toHaveText([c.title])
  await expect(applied(page).getByRole('link')).toHaveText([
    `"${tag}"filtresini kaldır`,
    'Ankarafiltresini kaldır',
    'Canonfiltresini kaldır',
    'Tümünü temizle',
  ])
})

test('6. telefon: filtreler alttan açılan çekmecede, düğme kalan ilanı sayar', async ({ page, createListing }) => {
  const tag = newTag()
  const { parentName } = runData().category
  await createListing({ title: `${tag} kitap` }) // test kategorisinin "kitap" alt kategorisi
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ilanlar?q=${tag}`)
  await expect(countLine(page)).toHaveText('1 ilan yayında')

  // Masaüstü sütunu telefonda yok; "Filtreler" çekmeceyi açar
  await expect(filters(page)).toBeHidden()
  await page.getByRole('button', { name: 'Filtreler' }).click()
  const sheet = page.getByRole('dialog', { name: 'Filtreler' })
  await expect(sheet.getByRole('button', { name: '1 ilanı gör' })).toBeVisible()
  await sheet.getByRole('link', { name: startsWith(parentName) }).click()
  await expect(page).toHaveURL(/kategori=/)
  await expect(sheet.getByRole('button', { name: '1 ilanı gör' })).toBeVisible()
  await sheet.getByRole('button', { name: '1 ilanı gör' }).click()
  await expect(sheet).toBeHidden()
  // Seçim çekmece kapanınca da duruyor; düğmede seçim sayısı
  await expect(page.getByRole('button', { name: 'Filtreler 1' })).toBeVisible()
  await expect(tileTitles(page)).toHaveText([`${tag} kitap`])
})
