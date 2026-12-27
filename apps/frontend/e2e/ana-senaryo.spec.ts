import type { Page } from '@playwright/test'
import type { ListingDetail, MyListing } from '@sepotto/shared'
import { expect, test, uniq } from './support/fixtures.ts'
import { actionBar, photoInput, photoTile, pickCategory } from './support/listing-form.ts'
import { expectNoHorizontalOverflow } from './support/layout.ts'
import { VERIFY_SUBJECT, verifyLinkIn, waitForMail } from './support/mailbox.ts'
import { photoFile, runData } from './support/run-data.ts'
import { pickStar } from './support/review.ts'

/**
 * Ana senaryo: iki yabancı siteye kayıt olur, biri ürününü satar, öbürü alır; ilan sonunda şikâyetle kalkar. Bütün zincir
 * tek testte ve YALNIZ ekrandan yürür: bir adımın çıktısı sonrakinin girdisidir, hesapların önceden kurulmuş hiçbir şeyi (adres, sepet,
 * onay, bildirim) yoktur. Adımların kendi ayrıntıları (hatalar, sınırlar, telefon düzeni) kendi dosyalarındadır; burada halkaların
 * birbirine bağlandığı denenir. API yalnız okunur: ekranda görünenin sunucuda gerçekten olduğunu doğrulamak için.
 */

interface Person {
  first: string
  last: string
  email: string
  password: string
}

/** Formdan açılan adres `ui-test-data.ts` › `formEmails`'te de vardır: tur sonunda hesap ve ona bağlı her şey silinir */
const newcomer = (key: 'ana-satici' | 'ana-alici', first: string, last: string): Person => ({
  first,
  last,
  email: runData().registerEmail.replace('-kayit@', `-${key}@`),
  password: 'AnaSenaryo1234',
})

const accountMenu = (page: Page, p: Person) => page.getByRole('button', { name: `Hesap menüsü: ${p.first} ${p.last}` })

/** Kayıt formu → e-postadaki bağlantı → şifre: oturum açılmış olarak ana sayfada biter */
async function register(page: Page, p: Person) {
  await page.goto('/kayit')
  await page.getByLabel('Ad', { exact: true }).fill(p.first)
  await page.getByLabel('Soyad').fill(p.last)
  await page.getByLabel('E-posta').fill(p.email)
  await page.getByLabel('Şifre', { exact: true }).fill(p.password)
  await page.getByLabel('Şifre tekrarı').fill(p.password)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Kayıt Ol', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'E-postanızı kontrol edin' })).toBeVisible()

  await page.goto(verifyLinkIn(await waitForMail(p.email, VERIFY_SUBJECT)))
  await page.getByLabel('Şifre', { exact: true }).fill(p.password)
  await page.getByRole('button', { name: 'Doğrula ve giriş yap' }).click()
  await expect(page).toHaveURL('/')
  await expect(accountMenu(page, p)).toBeVisible()
}

/** Bildirimler sayfasında bu ürünle ilgili bildirim gelmiş olmalı; tıklanınca götürdüğü yer beklenen adres */
async function followNotice(page: Page, notice: string, subject: string, target: string | RegExp) {
  await page.goto('/bildirimler')
  // Satırın yanındaki "Sil: …" düğmesi de aynı adı taşır
  const row = page.getByRole('button', { name: /^(?!Sil: )/ }).filter({ hasText: notice }).filter({ hasText: subject })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Okunmadı')
  await row.click()
  await expect(page).toHaveURL(target)
}

/** Üst menüdeki arama kutusundan arar; sonuç kartlarını döndürür */
async function search(page: Page, text: string) {
  await page.goto('/')
  const box = page.getByRole('banner').getByRole('searchbox', { name: 'İlanlarda ara' }).filter({ visible: true })
  await box.fill(text)
  await box.press('Enter')
  await expect(page).toHaveURL(/\/ilanlar\?/)
  return page.getByRole('region', { name: 'Arama sonuçları' }).getByRole('article')
}

/** Moderatör ilanı kuyrukta arar, açar ve kararını verir */
async function decide(page: Page, title: string, decision: 'Onayla' | 'Düzeltme iste', reason?: string) {
  await page.goto('/yonetim/ilanlar')
  const list = page.getByRole('region', { name: 'İlanlar listesi' })
  await page.getByRole('main').getByRole('search').getByRole('textbox').fill(title)
  await expect(list.locator('a[data-row]')).toHaveCount(1)
  await list.getByRole('link', { name: new RegExp(title) }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()

  const panel = page.getByRole('form', { name: 'Karar' })
  await panel.getByRole('radio', { name: new RegExp(`^${decision}`) }).check()
  if (reason) await panel.getByRole('textbox', { name: 'Gerekçe' }).fill(reason)
  // Sıradakine geçerse başka testin ilanı açılır
  await panel.getByRole('checkbox', { name: 'Sonrakine geç' }).uncheck()
  await panel.getByRole('button', { name: decision, exact: true }).click()
}

const summary = (page: Page) => page.getByRole('complementary', { name: 'İlan özeti' })

test('ana senaryo: iki yeni üye, bir ilan, bir satış; kayıttan şikâyetle kaldırmaya', async ({ page: seller, openPage }) => {
  test.setTimeout(240_000)
  const satici = newcomer('ana-satici', 'Defne', 'Aksoy')
  const alici = newcomer('ana-alici', 'Mert', 'Yalın')
  const buyer = await openPage()
  const moderator = await openPage('moderator')
  const guest = await openPage()

  const title = `Şiir antolojisi seti ana${uniq()}${uniq()}`
  const rejectReason = 'Açıklama yetersiz; baskı yılını ve sayfaların durumunu yazın.'
  const removeReason = 'Eserin çoğaltma izni bulunmuyor.'
  let id = ''
  let number = 0
  let photoUrl = ''
  let orderNo = ''

  const mine = async () => {
    const res = await seller.request.get(`/api/v1/my/listings/${id}`)
    expect(res.status()).toBe(200)
    return (await res.json()) as MyListing
  }
  const listed = async () => {
    const res = await guest.request.get(`/api/v1/listings/${number}`)
    expect(res.status()).toBe(200)
    return (await res.json()) as ListingDetail
  }

  await test.step('satıcı kayıt olur, e-postasını doğrular; çıkıp yeniden giriş yapar', async () => {
    await register(seller, satici)
    await accountMenu(seller, satici).click()
    await seller.getByRole('menuitem', { name: 'Çıkış Yap' }).click()
    await expect(seller).toHaveURL('/giris')
    await seller.getByLabel('E-posta').fill(satici.email)
    await seller.getByLabel('Şifre', { exact: true }).fill(satici.password)
    await seller.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
    await expect(accountMenu(seller, satici)).toBeVisible()
  })

  await test.step('satıcı ilanını verir: 3 adet, fotoğraflı', async () => {
    await seller.goto('/ilan-ver')
    await pickCategory(seller, 'kitap')
    await seller.getByLabel('İlan başlığı').fill(title)
    await seller.getByLabel('Açıklama').fill('Dört ciltlik set, kutusuyla birlikte.')
    await seller.getByLabel('Fiyat', { exact: true }).fill('640')
    await seller.getByRole('radio', { name: 'Sıfır' }).click()
    await seller.getByLabel('Stok', { exact: true }).fill('3')
    await seller.getByLabel('Şehir', { exact: true }).selectOption('İzmir')
    await photoInput(seller).setInputFiles(photoFile('foto.jpg'))
    await expect(photoTile(seller, 1)).toBeVisible()
    await actionBar(seller).getByRole('button', { name: 'Önizle' }).click()
    await expect(seller).toHaveURL(/\/ilan-ver\/[0-9a-f-]{36}\?adim=3$/)
    id = seller.url().match(/[0-9a-f-]{36}/)![0]
    await actionBar(seller).getByRole('button', { name: 'Onaya gönder' }).click()
    await expect(seller.getByRole('heading', { name: 'İlanınız onaya gönderildi.' })).toBeVisible()

    const saved = await mine()
    expect(saved).toMatchObject({ status: 'PENDING_REVIEW', title, price: 640, stock: 3, condition: 'NEW', city: 'İzmir' })
    expect(saved.photos).toHaveLength(1)
    number = saved.number
    photoUrl = `/api/v1/listing-photos/${saved.photos[0].id}/lg`
  })

  await test.step('onaylanmadan kimse göremez: ne sayfası ne fotoğrafı', async () => {
    await guest.goto(`/ilan/${number}`)
    await expect(guest.getByRole('heading', { level: 1 })).toHaveText('İlan bulunamadı')
    expect((await guest.request.get(photoUrl)).status()).toBe(404)
  })

  await test.step('moderatör gerekçeyle geri çevirir', async () => {
    await decide(moderator, title, 'Düzeltme iste', rejectReason)
    await expect(moderator.getByText('Düzeltme istendi. Satıcı gerekçeyi görecek.')).toBeVisible()
  })

  await test.step('satıcı bildirimden gerekçeyi görür, düzeltir, yeniden gönderir', async () => {
    await followNotice(seller, 'İlanınız için düzeltme istendi', title, '/ilanlarim?durum=reddedilen')
    const card = seller.getByRole('article').filter({ hasText: title })
    await expect(card.getByText(rejectReason)).toBeVisible()
    await card.getByRole('link', { name: 'Düzenle ve gönder', exact: true }).click()
    await expect(seller.getByRole('heading', { level: 1 })).toHaveText('İlanı düzeltin.')
    await seller.getByLabel('Açıklama').fill('Dört ciltlik set, kutusuyla birlikte. 2019 baskısı, sayfaları temiz, hiç okunmadı.')
    await actionBar(seller).getByRole('button', { name: 'Önizle' }).click()
    await actionBar(seller).getByRole('button', { name: 'Yeniden onaya gönder' }).click()
    await expect(seller).toHaveURL('/ilanlarim?durum=onay-bekleyen')
    await expect(seller.getByRole('article').filter({ hasText: title })).toBeVisible()
  })

  await test.step('moderatör onaylar; satıcının bildirimi yayındaki ilanı açar', async () => {
    await decide(moderator, title, 'Onayla')
    await expect(moderator.getByText('İlan onaylandı ve yayına alındı.')).toBeVisible()
    await followNotice(seller, 'İlanınız yayında', title, `/ilan/${number}`)
    await expect(seller.getByText('Bu sizin ilanınız')).toBeVisible()
    await expect(seller.getByRole('region', { name: 'Açıklama' })).toContainText('2019 baskısı')
    expect((await guest.request.get(photoUrl)).status()).toBe(200)
  })

  await test.step('alıcı kayıt olur; yeni hesabın bütün listeleri boş ekranını gösterir, telefonda da sığar', async () => {
    await register(buyer, alici)
    const desktop = buyer.viewportSize()!
    for (const [path, text] of [
      ['/ilanlarim', 'Henüz ilanınız yok'],
      ['/siparislerim', 'Henüz siparişiniz yok'],
      ['/satislarim', 'Henüz satışınız yok'],
      ['/favorilerim', 'Favori listeniz boş'],
      ['/mesajlar', 'Henüz mesajınız yok'],
      ['/bildirimler', 'Henüz bildiriminiz yok'],
      ['/sepetim', 'Sepetiniz şimdilik boş.'],
    ]) {
      await buyer.goto(path)
      await expect(buyer.getByRole('main').getByText(text)).toBeVisible()
      await buyer.setViewportSize({ width: 360, height: 740 })
      await expect(buyer.getByRole('main').getByText(text)).toBeVisible()
      await expectNoHorizontalOverflow(buyer, `${path} boş, 360 px`)
      await buyer.setViewportSize(desktop)
    }
  })

  await test.step('alıcı ürünü arayıp bulur, favorisine ekler', async () => {
    const tiles = await search(buyer, title)
    await expect(tiles).toHaveCount(1)
    await tiles.getByRole('link', { name: title }).click()
    await expect(buyer).toHaveURL(`/ilan/${number}`)
    await expect(summary(buyer)).toContainText('640 TL')
    await summary(buyer).getByRole('button', { name: 'Favorilere ekle' }).click()
    await expect(summary(buyer).getByRole('button', { name: 'Favorilerinizde' })).toHaveAttribute('aria-pressed', 'true')
  })

  await test.step('alıcı sepete ekler, iki sözleşmeyi onaylar', async () => {
    await summary(buyer).getByRole('button', { name: /^Sepete ekle/ }).click()
    const drawer = buyer.getByRole('dialog', { name: 'Sepete eklendi' })
    await expect(drawer).toContainText(title)
    await buyer.keyboard.press('Escape')
    await expect(drawer).toBeHidden()
    await summary(buyer).getByRole('link', { name: 'Sepete git' }).click()
    await expect(buyer).toHaveURL('/sepetim')
    await expect(buyer.getByRole('complementary', { name: 'Sipariş özeti' })).toContainText('640 TL')
    const consents = buyer.getByRole('group', { name: 'Sipariş onayları' }).getByRole('checkbox')
    await consents.nth(0).check()
    await consents.nth(1).check()
    await buyer.getByRole('button', { name: 'Alışverişi tamamla' }).filter({ visible: true }).click()
    await expect(buyer).toHaveURL('/odeme')
  })

  await test.step('alıcı ilk adresini yazar (form açık gelir), test kartıyla öder', async () => {
    await buyer.getByLabel('Adres başlığı').fill('Ev')
    await buyer.getByLabel('Cep telefonu').fill('0500 000 22 33')
    await buyer.getByLabel('Ad soyad').fill('Mert Yalın')
    await buyer.getByLabel('İl', { exact: true }).selectOption('Ankara')
    await buyer.getByLabel('İlçe').selectOption('Çankaya')
    await buyer.getByLabel('Mahalle').fill('Kızılay Mah.')
    await buyer.getByLabel(/Açık adres/).fill('Atatürk Bulvarı No: 10')
    await buyer.getByRole('button', { name: 'Adresi kaydet' }).click()
    await expect(buyer.getByText('Kızılay Mah. Atatürk Bulvarı No: 10, Çankaya / Ankara')).toBeVisible()

    await buyer.getByRole('button', { name: 'Test kartını doldur' }).click()
    await buyer.getByRole('menuitem', { name: /Onaylanan kart \(Visa\)/ }).click()
    await expect(buyer.locator('#pay-card-cvc')).toHaveValue('123', { timeout: 8000 })
    await buyer.getByRole('button', { name: 'Ödemeyi tamamla' }).filter({ visible: true }).click()
    await expect(buyer).toHaveURL(/\/siparis\/SP-\d{8}$/, { timeout: 10_000 })
    await expect(buyer.getByRole('heading', { name: 'Siparişiniz alındı' })).toBeVisible()
    orderNo = buyer.url().match(/SP-\d{8}$/)![0]
  })

  await test.step('sipariş iki tarafa e-postayla gider, stok bir azalır', async () => {
    const receipt = await waitForMail(alici.email, `Siparişiniz alındı: ${orderNo}`)
    expect(receipt.text).toContain(title)
    // Alıcının adresi satıcıya e-postayla gitmez (karar #90)
    const sale = await waitForMail(satici.email, `Yeni sipariş: ${orderNo}`)
    expect(sale.text).toContain(title)
    expect(sale.text).not.toContain('Atatürk Bulvarı')
    expect((await listed()).stock).toBe(2)
  })

  await test.step('satıcı bildirimden siparişi açar, hazırlar, kargoya verir', async () => {
    await followNotice(seller, 'Yeni sipariş aldınız', title, `/satislarim?sekme=tumu&q=${orderNo}`)
    const sale = seller.getByRole('article').filter({ hasText: orderNo })
    await expect(sale).toContainText('Mert Yalın')
    await expect(sale).toContainText('Atatürk Bulvarı No: 10')
    await sale.getByRole('button', { name: 'Hazırlamaya başla' }).click()
    await expect(sale.getByRole('heading', { name: 'Hazırlanıyor' })).toBeVisible()
    await sale.getByRole('button', { name: 'Kargoya verdim' }).click()
    const dialog = seller.getByRole('dialog', { name: 'Kargoya verdim' })
    await dialog.getByLabel('Kargo firması').selectOption({ label: 'Aras Kargo' })
    await dialog.getByLabel('Takip numarası').fill('4021 9937 118')
    await dialog.getByRole('button', { name: 'Kaydet' }).click()
    await expect(sale.getByRole('heading', { name: 'Kargoda' })).toBeVisible()
  })

  await test.step('alıcı bildirimden kargoyu görür, teslim alır', async () => {
    await followNotice(buyer, 'Siparişiniz kargoya verildi', title, `/siparislerim/${orderNo}`)
    const order = buyer.getByRole('article').filter({ hasText: title })
    await expect(order).toContainText('4021 9937 118')
    await order.getByRole('button', { name: 'Teslim aldım' }).click()
    await buyer.getByRole('dialog').getByRole('button', { name: 'Teslim aldım' }).click()
    await expect(order.getByRole('heading', { name: 'Teslim edildi' })).toBeVisible()
  })

  await test.step('alıcı değerlendirir; yorum ilanda görünür, satıcının bildirimi yoruma götürür', async () => {
    const comment = 'Paketleme özenliydi, ciltler tertemiz geldi.'
    const order = buyer.getByRole('article').filter({ hasText: title })
    await order.getByRole('button', { name: /^Değerlendir/ }).click()
    const dialog = buyer.getByRole('dialog', { name: 'Ürünü değerlendir' })
    await pickStar(dialog, '5 yıldız, Çok iyi')
    await dialog.getByLabel(/Yorumunuz/).fill(comment)
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(dialog).toBeHidden()
    await expect(order).toContainText('Değerlendirdiniz')

    await followNotice(seller, 'Yeni değerlendirme aldınız', title, `/ilan/${number}#degerlendirmeler`)
    await expect(seller.locator('#degerlendirmeler')).toContainText(comment)
    await guest.goto(`/ilan/${number}`)
    await expect(guest.locator('#degerlendirmeler')).toContainText(comment)
  })

  await test.step('alıcı satıcıya yazar, satıcı yanıtlar; ikisi de bildirimden konuşmaya gider', async () => {
    const question = 'Merhaba, aynı setin ikinci cildi tek olarak var mı?'
    const answer = 'Merhaba, tek cilt satmıyorum ama hafta sonu bir set daha gelecek.'
    await buyer.goto(`/ilan/${number}`)
    await summary(buyer).getByRole('link', { name: 'Satıcıya yaz' }).click()
    await expect(buyer).toHaveURL(`/mesajlar/ilan/${number}`)
    const write = async (page: Page, text: string) => {
      const input = page.getByLabel('Mesaj', { exact: true })
      await input.fill(text)
      await input.press('Enter')
      await expect(page.getByRole('log').getByText(text)).toBeVisible()
    }
    await write(buyer, question)
    await expect(buyer).toHaveURL(/\/mesajlar\/[0-9a-f-]{36}$/)
    const conversation = buyer.url()
    // Alıcı konuşmadan ayrılır: açık konuşmaya gelen yanıt okunmuş sayılırdı
    await buyer.goto('/')

    await followNotice(seller, 'Yeni mesajınız var', title, conversation)
    await expect(seller.getByRole('log').getByText(question)).toBeVisible()
    await write(seller, answer)
    await followNotice(buyer, 'Yeni mesajınız var', title, conversation)
    await expect(buyer.getByRole('log').getByText(answer)).toBeVisible()
  })

  await test.step('alıcı ilanı şikâyet eder', async () => {
    await buyer.goto(`/ilan/${number}`)
    await buyer.getByRole('button', { name: 'Şikâyet et' }).click()
    const dialog = buyer.getByRole('dialog', { name: 'İlanı şikâyet et' })
    await dialog.getByText('Sahte / taklit ürün').click()
    await dialog.getByRole('button', { name: 'Gönder' }).click()
    await expect(buyer.getByRole('dialog', { name: 'Şikâyetiniz alındı' })).toBeVisible()
    await buyer.getByRole('button', { name: 'Tamam' }).click()
    await expect(buyer.getByText('Şikâyet ettiniz')).toBeVisible()
  })

  await test.step('moderatör şikâyeti açar, ilanı yayından kaldırır', async () => {
    await moderator.goto(`/yonetim/sikayetler?ara=${number}`)
    await moderator.getByRole('link', { name: new RegExp(title) }).click()
    await expect(moderator.getByRole('heading', { level: 1, name: title })).toBeVisible()
    const panel = moderator.getByRole('form', { name: 'Karar' })
    await panel.getByRole('radio', { name: /^Yayından kaldır/ }).check()
    await panel.getByRole('textbox', { name: 'Gerekçe' }).fill(removeReason)
    await panel.getByRole('checkbox', { name: 'Sonrakine geç' }).uncheck()
    await panel.getByRole('button', { name: 'Yayından kaldır' }).click()
    await expect(moderator.getByText('İlan yayından kaldırıldı.')).toBeVisible()
  })

  await test.step('ilan herkese kapanır: aramada, bağlantıda ve fotoğrafında yok', async () => {
    const tiles = await search(guest, title)
    await expect(guest.getByText('Aramanıza uygun ilan bulunamadı')).toBeVisible()
    await expect(tiles).toHaveCount(0)
    await guest.goto(`/ilan/${number}`)
    await expect(guest.getByRole('heading', { level: 1 })).toHaveText('İlan bulunamadı')
    expect((await guest.request.get(photoUrl)).status()).toBe(404)
  })

  await test.step('satıcı gerekçeyi görür; alıcıya sonuç bildirilir, siparişi ve favorisi durur', async () => {
    await followNotice(seller, 'İlanınız yayından kaldırıldı', title, '/ilanlarim?durum=kaldirilan')
    await expect(seller.getByRole('article').filter({ hasText: title }).getByText(removeReason)).toBeVisible()
    expect((await mine()).status).toBe('REMOVED')

    // Şikâyetin gidilecek sayfası yok: bildirim okunur, sayfa yerinde kalır. Gerekçe şikâyet edene gösterilmez (karar #89)
    await followNotice(buyer, 'Şikâyetiniz incelendi', title, '/bildirimler')
    await expect(buyer.getByRole('main')).not.toContainText(removeReason)

    await buyer.goto(`/siparislerim/${orderNo}`)
    const order = buyer.getByRole('article').filter({ hasText: title })
    await expect(order.getByRole('heading', { name: 'Teslim edildi' })).toBeVisible()
    await expect(order).toContainText('Değerlendirdiniz')
    // Fotoğraf misafire kapandı (üstteki adım), satın alana kapanmaz (karar #101)
    const thumb = order.locator('img[src*="/listing-photos/"]').first()
    await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    await buyer.goto('/favorilerim')
    const gone = buyer.getByRole('region', { name: /Artık yayında olmayanlar/ }).getByRole('listitem').filter({ hasText: title })
    await expect(gone).toContainText('yayından alındı')
  })
})
