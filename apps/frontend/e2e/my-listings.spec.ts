import type { Locator, Page } from '@playwright/test'
import { REJECT_REASON, REMOVE_REASON, expect, test, uniq } from './support/fixtures.ts'
import { NO_SESSION, sessionFile } from './support/run-data.ts'

/**
 * İlanlarım: temel akış + arama, tarayıcıda.
 * Her test kendi ilanlarını gerçek API'den kurar (başlıkta kısa ek: testler birbirinin ilanını görmez);
 * sekme sayıları gibi genel sayılara bakılmaz, çünkü aynı hesabın başka testlerdeki ilanları da sayılır.
 */
test.use({ storageState: sessionFile('owner') })

/** Sekme bağlantısı; adında sayı da var ("Tümü 7"). `\b` Türkçe harfte (ü, ı) çalışmadığı için boşluk/son aranır. */
const tab = (page: Page, label: string) =>
  page.getByRole('navigation', { name: 'İlan durumu' }).getByRole('link', { name: new RegExp(`^${label}(\\s|$)`) })

/** İlanlarım'ın kendi arama kutusu (üst menüde de "Ara" düğmesi var) */
const listSearch = (page: Page) => page.getByRole('region', { name: 'İlan listesi' }).getByRole('search')

const card = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) })

/** Görünen rozet (rozet telefon ve masaüstü için iki kez çizilir, biri gizlidir) */
const badge = (c: Locator, text: string) => c.getByText(text, { exact: true }).filter({ visible: true })

test('her ilan kendi sekmesinde; ret gerekçesi açılıp kapanır, kaldırma gerekçesi görünür', async ({ page, createListing }) => {
  const tag = uniq()
  const draft = await createListing({ title: `Ders kitabı seti ${tag}`, to: 'DRAFT' })
  const pending = await createListing({ title: `Kalem kutusu ${tag}`, to: 'PENDING_REVIEW' })
  const rejected = await createListing({ title: `Okuma lambası ${tag}`, to: 'REJECTED' })
  const removed = await createListing({ title: `Eski yatak ${tag}`, to: 'REMOVED' })

  await page.goto('/ilanlarim')
  // Reddedilen ilan sayfanın üstünde uyarılır
  await expect(page.getByText(/ilanınız düzeltme bekliyor/)).toBeVisible()

  await tab(page, 'Taslak').click()
  await expect(page).toHaveURL('/ilanlarim?durum=taslak')
  await expect(card(page, draft.title)).toBeVisible()
  await expect(badge(card(page, draft.title), 'Taslak')).toBeVisible()
  await expect(card(page, draft.title).getByRole('link', { name: 'Devam et', exact: true })).toHaveAttribute('href', `/ilan-ver/${draft.id}`)
  await expect(card(page, rejected.title)).toHaveCount(0)

  // Onay bekleyen: değiştirilemez, yalnız görüntülenir
  await tab(page, 'Onay bekleyen').click()
  const p = card(page, pending.title)
  await expect(badge(p, 'Onay bekliyor')).toBeVisible()
  await expect(p.getByText('Moderatör inceliyor')).toBeVisible()
  await expect(p.getByRole('link', { name: 'Görüntüle', exact: true })).toBeVisible()
  await expect(p.getByRole('link', { name: 'Düzenle' })).toHaveCount(0)
  await expect(card(page, draft.title)).toHaveCount(0)

  await tab(page, 'Reddedilen').click()
  await expect(page).toHaveURL('/ilanlarim?durum=reddedilen')
  const r = card(page, rejected.title)
  await expect(badge(r, 'Reddedildi')).toBeVisible()
  await expect(card(page, draft.title)).toHaveCount(0)

  // Gerekçe kapalı gelir, tek tıkla açılır
  await expect(r.getByText(REJECT_REASON)).toBeHidden()
  await r.getByRole('button', { name: 'Ret gerekçesini gör' }).click()
  await expect(r.getByText(REJECT_REASON)).toBeVisible()
  await r.getByRole('button', { name: 'Gerekçeyi gizle' }).click()
  await expect(r.getByText(REJECT_REASON)).toBeHidden()

  // Düzeltme yolu: kartta "Düzenle ve gönder" düzenleme sayfasına gider
  await expect(r.getByRole('link', { name: 'Düzenle ve gönder', exact: true })).toHaveAttribute('href', `/ilanlarim/${rejected.id}/duzenle`)

  // Kaldırılan: sekme yalnız böyle ilan varken görünür; gerekçe kartta, ilan yeniden yayına alınamaz ve silinemez
  await tab(page, 'Kaldırılan').click()
  const k = card(page, removed.title)
  await expect(badge(k, 'Yayından kaldırıldı')).toBeVisible()
  await expect(k.getByText('Moderatör bu ilanı yayından kaldırdı')).toBeVisible()
  await expect(k.getByText(REMOVE_REASON)).toBeVisible()
  await expect(k.getByRole('link', { name: /Düzenle/ })).toHaveCount(0)
  await expect(k.getByRole('button', { name: 'Yeniden yayına al' })).toHaveCount(0)
  await k.getByRole('button', { name: `Diğer işlemler: ${removed.title}` }).click()
  await expect(page.getByRole('menuitem', { name: 'İlan numarasını kopyala' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'İlanı sil' })).toHaveCount(0)
})

test('yayındaki ilan pasife alınır, yenilemede korunur; pasif ilan yeniden onaya gönderilir', async ({ page, api, createListing }) => {
  const listing = await createListing({ title: `Çalışma masası ${uniq()}` })

  await page.goto('/ilanlarim?durum=yayinda')
  await card(page, listing.title).getByRole('button', { name: 'Pasife al', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: 'İlan pasife alınsın mı?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(listing.title)).toBeVisible() // hangi ilan olduğu pencerede yazıyor
  await dialog.getByRole('button', { name: 'Pasife al', exact: true }).click()

  await expect(dialog).toBeHidden()
  await expect(page.getByText('İlan pasife alındı. Artık listelerde görünmüyor.')).toBeVisible()
  await expect(card(page, listing.title)).toHaveCount(0) // Yayında sekmesinden çıktı

  await page.reload()
  await expect(card(page, listing.title)).toHaveCount(0)
  await tab(page, 'Pasif').click()
  await expect(badge(card(page, listing.title), 'Pasif')).toBeVisible()
  await expect(card(page, listing.title).getByRole('button', { name: 'Yeniden yayına al', exact: true })).toBeVisible()

  // Sunucuda da pasif (yalnız ekranda değil)
  const owner = await api('owner')
  const statusOf = async () => (await (await owner.get(`/api/v1/my/listings/${listing.id}`)).json()).status
  expect(await statusOf()).toBe('INACTIVE')

  // Yeniden yayına al: ilan moderatör onayına gider (doğrudan yayına girmez)
  await card(page, listing.title).getByRole('button', { name: 'Yeniden yayına al', exact: true }).click()
  const again = page.getByRole('dialog', { name: 'İlan yeniden yayına alınsın mı?' })
  await expect(again.getByText('İlan moderatör onayına gönderilir; onaylanınca yeniden görünür.')).toBeVisible()
  await again.getByRole('button', { name: 'Onaya gönder' }).click()
  await expect(page.getByText('İlan onaya gönderildi. Onaylanınca yeniden yayına girecek.')).toBeVisible()
  await tab(page, 'Onay bekleyen').click()
  await expect(badge(card(page, listing.title), 'Onay bekliyor')).toBeVisible()
  expect(await statusOf()).toBe('PENDING_REVIEW')
})

test('ilan tamamlandı olarak işaretlenir; silmede önce vazgeçilir, sonra onaylanır', async ({ page, api, createListing }) => {
  const tag = uniq()
  const sold = await createListing({ title: `Bisiklet kaskı ${tag}` })
  const toDelete = await createListing({ title: `Ütü masası ${tag}` })

  await page.goto('/ilanlarim?durum=yayinda')

  // Tamamlandı: geri alınamayacağı pencerede söylenir
  await card(page, sold.title).getByRole('button', { name: 'Tamamlandı', exact: true }).click()
  const complete = page.getByRole('dialog', { name: 'İlan tamamlandı olarak işaretlensin mi?' })
  await expect(complete.getByText('Bu işlem geri alınamaz')).toBeVisible()
  await complete.getByRole('button', { name: 'Tamamlandı olarak işaretle' }).click()
  await expect(page.getByText('İlan tamamlandı olarak işaretlendi.')).toBeVisible()
  await tab(page, 'Tamamlanan').click()
  await expect(badge(card(page, sold.title), 'Tamamlandı')).toBeVisible()

  // Silme: "⋯" menüsünde; pencere önce sonucu açıklar
  await tab(page, 'Yayında').click()
  const target = card(page, toDelete.title)
  const openDelete = async () => {
    await target.getByRole('button', { name: `Diğer işlemler: ${toDelete.title}` }).click()
    await page.getByRole('menuitem', { name: 'İlanı sil' }).click()
    const dialog = page.getByRole('dialog', { name: 'İlan silinsin mi?' })
    await expect(dialog.getByText('İlan hemen yayından kalkar.')).toBeVisible()
    return dialog
  }

  // 1) Vazgeç: hiçbir şey olmaz
  const first = await openDelete()
  await expect(first.getByRole('button', { name: 'Vazgeç' })).toBeFocused() // Enter'a yanlışlıkla basmak silmesin
  await first.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(first).toBeHidden()
  await expect(target).toBeVisible()
  const owner = await api('owner')
  expect((await (await owner.get(`/api/v1/my/listings/${toDelete.id}`)).json()).status).toBe('PUBLISHED')

  // 2) Onayla: ilan bütün sekmelerden kalkar
  const second = await openDelete()
  await second.getByRole('button', { name: 'Evet, ilanı sil' }).click()
  await expect(page.getByText('İlan silindi.')).toBeVisible()
  await expect(target).toHaveCount(0)
  await tab(page, 'Tümü').click()
  await expect(card(page, toDelete.title)).toHaveCount(0)
  await page.reload()
  await expect(card(page, sold.title)).toBeVisible() // liste yüklendi
  await expect(card(page, toDelete.title)).toHaveCount(0)
})

test('başka üyenin ilanı listede çıkmaz; doğrudan bağlantı ve istekle de erişilemez', async ({ page, api, createListing }) => {
  const theirs = await createListing({ title: `Bebek arabası ${uniq()}`, owner: 'other' })

  // Listede ilan numarasıyla aransa bile çıkmaz
  await page.goto(`/ilanlarim?ara=${theirs.number}`)
  // (numara kendi ilanının başlık ekinde rastlantıyla geçebilir: boş sonuç değil, onun ilanının olmaması ölçülür)
  await expect(page.getByRole('article').or(page.getByText(`"${theirs.number}" ile eşleşen ilan yok`)).first()).toBeVisible()
  await expect(card(page, theirs.title)).toHaveCount(0)

  // Düzenleme bağlantısı doğrudan açılınca
  await page.goto(`/ilanlarim/${theirs.id}/duzenle`)
  await expect(page.getByText('İlan bulunamadı')).toBeVisible()
  await expect(page.getByText('Bu ilan size ait değil ya da silinmiş olabilir.')).toBeVisible()

  // Doğrudan istekler: hepsi "bulunamadı" (ilanın varlığı da belli edilmez)
  const me = await api('owner')
  const base = `/api/v1/my/listings/${theirs.id}`
  expect((await me.get(base)).status()).toBe(404)
  expect((await me.post(`${base}/deactivate`)).status()).toBe(404)
  expect((await me.post(`${base}/complete`)).status()).toBe(404)
  expect((await me.delete(base)).status()).toBe(404)

  // İlan sahibinde olduğu gibi duruyor
  const owner = await api('other')
  expect((await (await owner.get(base)).json()).status).toBe('PUBLISHED')
})

test('arama başlık ve ilan numarasıyla çalışır; adres ve kutu yenilemede korunur', async ({ page, createListing }) => {
  const tag = uniq()
  const lamp = await createListing({ title: `Masa lambası ${tag}` })
  const shelf = await createListing({ title: `Kitaplık ${tag}` })
  const search = listSearch(page).getByRole('textbox', { name: /İlanlarımda ara/ })

  await page.goto('/ilanlarim')
  await search.fill(`lambası ${tag}`)
  await listSearch(page).getByRole('button', { name: 'Ara', exact: true }).click()
  await expect(page).toHaveURL(`/ilanlarim?ara=${encodeURIComponent(`lambası ${tag}`).replace(/%20/g, '+')}`)
  await expect(card(page, lamp.title)).toBeVisible()
  await expect(card(page, shelf.title)).toHaveCount(0)

  await page.reload()
  await expect(search).toHaveValue(`lambası ${tag}`)
  await expect(card(page, lamp.title)).toBeVisible()

  // İlan numarasıyla
  await search.fill(String(shelf.number))
  await search.press('Enter')
  await expect(card(page, shelf.title)).toBeVisible()
  await expect(card(page, lamp.title)).toHaveCount(0)

  // Temizle: arama kalkar, iki ilan da görünür
  await listSearch(page).getByRole('button', { name: 'Aramayı temizle' }).click()
  await expect(page).toHaveURL('/ilanlarim')
  await expect(card(page, lamp.title)).toBeVisible()
  await expect(card(page, shelf.title)).toBeVisible()
})

test('stok İlanlarım\'dan değişir: yayındaki ilan onaya düşmez; 0 olunca aramadan çıkar, ilan sayfası açık kalır (karar #69)', async ({
  page,
  browser,
  baseURL,
  createListing,
  myListing,
}) => {
  const l = await createListing({ title: `Tükenecek kupa ${uniq()}`, stock: 2 })
  await page.goto(`/ilanlarim?q=${encodeURIComponent(l.title)}`)
  const c = card(page, l.title)
  await expect(c.getByText('Stok: 2', { exact: true })).toBeVisible()

  await c.getByRole('button', { name: `Stoğu değiştir: ${l.title}` }).click()
  const dialog = page.getByRole('dialog', { name: 'Stoğu değiştir' })
  await dialog.getByRole('button', { name: 'Stoğu bir azalt' }).click()
  await dialog.getByRole('button', { name: 'Stoğu bir azalt' }).click()
  await expect(dialog.getByLabel('Stok', { exact: true })).toHaveValue('0')
  await dialog.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(c.getByText('Tükendi (stok 0)', { exact: true })).toBeVisible()
  await expect(c.getByText(/Stok 0: ilan listelerde görünmüyor/)).toBeVisible()

  // Sunucuda: stok 0, ilan hâlâ yayında (yeniden onaya düşmedi)
  expect(await myListing(l.id)).toMatchObject({ stock: 0, status: 'PUBLISHED' })

  // Misafir: aramada yok, ilan sayfası açık
  const guestCtx = await browser.newContext({ baseURL, storageState: NO_SESSION })
  const guest = await guestCtx.newPage()
  await guest.goto(`/ilanlar?q=${encodeURIComponent(l.title)}`)
  await expect(guest.getByRole('heading', { name: l.title })).toHaveCount(0)
  await guest.goto(`/ilan/${l.number}`)
  await expect(guest.getByRole('heading', { level: 1 })).toHaveText(l.title)
  await guestCtx.close()

  // Geçersiz değer sunucuya gitmez, alanın altında yazar
  await c.getByRole('button', { name: `Stoğu değiştir: ${l.title}` }).click()
  await dialog.getByLabel('Stok', { exact: true }).fill('')
  await dialog.getByRole('button', { name: 'Kaydet', exact: true }).click()
  await expect(dialog.getByLabel('Stok', { exact: true })).toHaveAccessibleDescription('Stoğu 0 ile 999 arasında tam sayı olarak yazın')
})
