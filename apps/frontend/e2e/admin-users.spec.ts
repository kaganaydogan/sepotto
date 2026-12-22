import { request, type APIRequestContext, type Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { NO_SESSION, fullName, runData, sessionFile, type Account } from './support/run-data.ts'

/**
 * Yönetim › Kullanıcılar: temel akış tarayıcıda (yönetici gözünden).
 * Her işlemin kendi hesabı var (applicant, applicantReject, member): testler birbirinin durumunu değiştirmez.
 * Sunucu kuralları (eş zamanlı işlem, ADMIN askısı, izinsiz geçişler, CSRF, sızıntı) backend e2e testlerinde.
 */

const REJECT_REASON = 'Üye listesinde bu adla kayıt bulunamadı.'
const SUSPEND_REASON = 'Kurallara aykırı ilan paylaşımı; inceleme süresince askıda.'
const ACTIVATE_NOTE = 'İnceleme tamamlandı, hesap yeniden açıldı.'

interface UserRow {
  id: string
  status: string
}

/** Hesabın sunucudaki hâli (yönetici gözünden): ekrandaki sonucun gerçekten kaydedildiğini doğrulamak için */
async function serverUser(admin: APIRequestContext, a: Account): Promise<UserRow> {
  const res = await admin.get(`/api/v1/admin/users?q=${encodeURIComponent(a.email)}`)
  expect(res.status()).toBe(200)
  const items = ((await res.json()) as { items: (UserRow & { email: string })[] }).items.filter((u) => u.email === a.email)
  expect(items, `${a.email} listede tek kayıt olmalı`).toHaveLength(1)
  return items[0]
}

/** Giriş denemesi (ayrı istemciyle; yöneticinin oturumu etkilenmez): yanıt kodu ve hata kodu */
async function tryLogin(a: Account) {
  const { password } = runData()
  const ctx = await request.newContext({ baseURL: test.info().project.use.baseURL, storageState: NO_SESSION })
  const res = await ctx.post('/api/v1/auth/login', { data: { email: a.email, password } })
  const body = res.ok() ? {} : ((await res.json()) as { code?: string })
  await ctx.dispose()
  return { status: res.status(), code: body.code }
}

/** Listede ara ve hesabın detayını aç (gerçek kullanım: yönetici adı veya e-postayı yazar) */
async function openFromList(page: Page, a: Account, tab: 'Doğrulama bekleyen' | 'Aktif') {
  await page.goto('/yonetim/kullanicilar')
  const list = page.getByRole('region', { name: 'Kullanıcı listesi' })
  await list.getByRole('navigation', { name: 'Hesap durumu' }).getByRole('link', { name: new RegExp(`^${tab}`) }).click()
  await list.getByRole('textbox', { name: 'Ad, soyad veya e-posta ile ara' }).fill(a.email)
  await list.getByRole('button', { name: 'Ara', exact: true }).click()
  await expect(page).toHaveURL((url) => url.searchParams.get('ara') === a.email)
  const row = list.getByRole('link', { name: new RegExp(fullName(a)) })
  await expect(row).toHaveCount(1)
  await row.click()
  await expect(page.getByRole('heading', { level: 1, name: fullName(a) })).toBeVisible()
}

/** Başlık kartı: ad, durum rozeti, işlem düğmeleri ve uyarı notu */
const header = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 1 }) })
const historyPanel = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'İşlem geçmişi', exact: true }) })
const dialog = (page: Page, title: string) => page.getByRole('dialog', { name: title })

test.describe('Yönetim › Kullanıcılar', () => {
  test.use({ storageState: sessionFile('admin') })

  test('bekleyen hesap listede bulunur, onaylanır; kullanıcı giriş yapabilir, işlem geçmişine yazılır', async ({ page, api }) => {
    const { accounts } = runData()
    const applicant = accounts.applicant
    expect(await tryLogin(applicant)).toEqual({ status: 403, code: 'ACCOUNT_PENDING' })

    await openFromList(page, applicant, 'Doğrulama bekleyen')
    await expect(header(page).getByText('Doğrulama bekliyor', { exact: true })).toBeVisible()
    await expect(historyPanel(page).getByText('Henüz işlem yok')).toBeVisible()

    await header(page).getByRole('button', { name: 'Onayla' }).click()
    const confirm = dialog(page, 'Kaydı onayla')
    await expect(confirm).toContainText(applicant.email)
    // Onayda gerekçe sorulmaz
    await expect(confirm.getByRole('textbox')).toHaveCount(0)
    await confirm.getByRole('button', { name: 'Onayla', exact: true }).click()
    await expect(confirm).toBeHidden()

    // Ekran güncel duruma geçer: rozet Aktif, artık Onayla / Reddet yok; rol değiştirilebilir (karar #94), askıya alınabilir
    await expect(header(page).getByText('Aktif', { exact: true })).toBeVisible()
    await expect(header(page).getByRole('button')).toHaveText(['Rolü değiştir', 'Askıya Al'])
    await expect(historyPanel(page).getByRole('listitem')).toHaveCount(1)
    // Hesabın kendi akışı cümle biçiminde (karar #78): ne oldu, altında kim yaptı
    await expect(historyPanel(page).getByRole('listitem')).toContainText('Kayıt elle onaylandı')
    await expect(historyPanel(page).getByRole('listitem')).toContainText(fullName(accounts.admin))

    expect((await serverUser(await api('admin'), applicant)).status).toBe('ACTIVE')
    expect((await tryLogin(applicant)).status).toBe(200)

    // "Kullanıcılar"a dönünce aynı sekme ve arama açılır; onaylanan hesap artık bekleyenlerde yok
    await page.getByRole('navigation', { name: 'Konum' }).getByRole('link', { name: 'Kullanıcılar' }).click()
    await expect(page).toHaveURL(/ara=/)
    await expect(page.getByText('Sonuç bulunamadı')).toBeVisible()
  })

  test('bekleyen hesap gerekçeyle reddedilir; gerekçe zorunlu, detayda ve işlem geçmişinde görünür', async ({ page, api }) => {
    const { accounts } = runData()
    const applicant = accounts.applicantReject

    await openFromList(page, applicant, 'Doğrulama bekleyen')
    await header(page).getByRole('button', { name: 'Reddet' }).click()
    const reject = dialog(page, 'Kaydı reddet')
    const reason = reject.getByRole('textbox', { name: /Ret gerekçesi/ })

    // Gerekçesiz gönderilemez: hata alanın altında, pencere açık, hesap değişmedi
    const sent: string[] = []
    page.on('request', (req) => req.url().includes('/reject') && sent.push(req.method()))
    await reject.getByRole('button', { name: 'Reddet', exact: true }).click()
    await expect(reason).toHaveAttribute('aria-invalid', 'true')
    await expect(reason).toHaveAccessibleDescription(/Gerekçe zorunlu/)
    expect(sent).toEqual([])

    await reason.fill(REJECT_REASON)
    await reject.getByRole('button', { name: 'Reddet', exact: true }).click()
    await expect(reject).toBeHidden()

    await expect(header(page).getByText('Reddedildi', { exact: true })).toBeVisible()
    await expect(header(page).getByRole('button')).toHaveCount(0)
    await expect(header(page)).toContainText('Reddedilen kayıt kesindir')
    await expect(page.getByText('Ret gerekçesi', { exact: true }).locator('..')).toContainText(REJECT_REASON)
    const entry = historyPanel(page).getByRole('listitem')
    await expect(entry).toHaveCount(1)
    await expect(entry).toContainText('Kayıt reddedildi')
    await expect(entry).toContainText(fullName(accounts.admin))
    await expect(entry.getByRole('blockquote')).toContainText(REJECT_REASON)

    const { id, status } = await serverUser(await api('admin'), applicant)
    expect(status).toBe('REJECTED')
    expect(await tryLogin(applicant)).toEqual({ status: 403, code: 'ACCOUNT_REJECTED' })

    // Genel işlem geçmişinde de: kim, hangi hesaba, ne yaptı, gerekçe
    // Karar #94: kullanıcı sayfasındaki "Tümü" bütün işlemlerin geçmişini bu hesaba süzer
    await page.goto(`/yonetim/islem-gecmisi?hedef=${id}`)
    const records = page.getByRole('region', { name: 'İşlem kayıtları' })
    // Geniş ekranda günlere bölünmüş tablo: Saat | İşlem (ne değişti) | Konu | Yapan | Gerekçe
    const row = records.getByRole('row').filter({ has: page.getByRole('link', { name: fullName(applicant) }) })
    await expect(row).toHaveCount(1)
    const cells = row.getByRole('cell')
    await expect(cells.nth(0)).toHaveText(/^\d{2}:\d{2}$/)
    await expect(cells.nth(1)).toContainText('Kaydı reddetti')
    await expect(cells.nth(1)).toContainText('Doğrulama bekliyor → Reddedildi')
    await expect(cells.nth(2)).toHaveText(fullName(applicant))
    await expect(cells.nth(3)).toHaveText(fullName(accounts.admin))
    await expect(cells.nth(4)).toHaveText(REJECT_REASON)
    await expect(records.locator('th[scope=colgroup]').first()).toHaveText(/^Bugün · /)
  })

  test('aktif hesap askıya alınınca açık oturumu kapanır; etkinleştirilince yeniden girer', async ({ page, browser, baseURL, api }) => {
    const { accounts, password } = runData()
    const member = accounts.member

    // Kullanıcı kendi tarayıcısında oturum açmış, İlanlarım'da
    const memberCtx = await browser.newContext({ baseURL, storageState: NO_SESSION })
    const memberPage = await memberCtx.newPage()
    expect((await memberCtx.request.post('/api/v1/auth/login', { data: { email: member.email, password } })).status()).toBe(200)
    await memberPage.goto('/ilanlarim')
    await expect(memberPage.getByRole('heading', { name: 'İlanlarım', level: 1 })).toBeVisible()

    await test.step('yönetici gerekçeyle askıya alır', async () => {
      await openFromList(page, member, 'Aktif')
      await header(page).getByRole('button', { name: 'Askıya Al' }).click()
      const suspend = dialog(page, 'Hesabı askıya al')
      await expect(suspend).toContainText('açık oturumları hemen kapanır')
      await suspend.getByRole('textbox', { name: /Askı gerekçesi/ }).fill(SUSPEND_REASON)
      await suspend.getByRole('button', { name: 'Askıya Al', exact: true }).click()
      // Karar #93: hassas işlem şifre doğrulaması ister (bu oturumda 15 dakika); doğrulanınca işlem kendiliğinden sürer
      const reauth = dialog(page, 'Şifrenizi doğrulayın')
      // Vazgeçilirse işlem yapılmaz ve hata gösterilmez: askı penceresi olduğu gibi kalır
      await reauth.getByRole('button', { name: 'Vazgeç' }).click()
      await expect(reauth).toBeHidden()
      await expect(suspend).toBeVisible()
      await expect(suspend.getByRole('alert')).toHaveCount(0)
      await suspend.getByRole('button', { name: 'Askıya Al', exact: true }).click()
      await reauth.getByLabel('Şifreniz').fill('yanlis-sifre-1')
      await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
      await expect(reauth.getByRole('alert')).toContainText('Şifre yanlış')
      await reauth.getByLabel('Şifreniz').fill(password)
      await reauth.getByRole('button', { name: 'Doğrula ve devam et' }).click()
      await expect(reauth).toBeHidden()
      await expect(suspend).toBeHidden()

      await expect(header(page).getByText('Askıya alındı', { exact: true })).toBeVisible()
      await expect(header(page).getByRole('button')).toHaveText(['Etkinleştir'])
      await expect(page.getByText('Askı gerekçesi', { exact: true }).locator('..')).toContainText(SUSPEND_REASON)
    })

    await test.step('kullanıcının önceden açık oturumu reddedilir: korumalı istek 401, sayfa girişe döner', async () => {
      expect((await memberCtx.request.get('/api/v1/my/listings')).status()).toBe(401)
      await memberPage.reload()
      await expect(memberPage).toHaveURL('/giris')
      expect(await tryLogin(member)).toEqual({ status: 403, code: 'ACCOUNT_SUSPENDED' })
    })

    await test.step('yönetici etkinleştirir (not isteğe bağlı); kullanıcı yeniden giriş yapar', async () => {
      await header(page).getByRole('button', { name: 'Etkinleştir' }).click()
      const activate = dialog(page, 'Hesabı etkinleştir')
      await activate.getByRole('textbox', { name: /Not/ }).fill(ACTIVATE_NOTE)
      await activate.getByRole('button', { name: 'Etkinleştir', exact: true }).click()
      await expect(activate).toBeHidden()

      await expect(header(page).getByText('Aktif', { exact: true })).toBeVisible()
      await expect(page.getByText('Askı gerekçesi', { exact: true })).toHaveCount(0)
      expect((await serverUser(await api('admin'), member)).status).toBe('ACTIVE')
      expect((await tryLogin(member)).status).toBe(200)
    })

    // İşlem geçmişi yeniden eskiye: etkinleştirme (notuyla) üstte, askı (gerekçesiyle) altta
    const entries = historyPanel(page).getByRole('listitem')
    await expect(entries).toHaveCount(2)
    await expect(entries.nth(0)).toContainText('Yeniden etkinleştirildi')
    await expect(entries.nth(0)).toContainText(ACTIVATE_NOTE)
    await expect(entries.nth(1)).toContainText('Askıya alındı')
    await expect(entries.nth(1)).toContainText(SUSPEND_REASON)
    await memberCtx.close()
  })

  test('yönetici kendi hesabında işlem yapamaz: düğme yok, sunucu da reddeder', async ({ page, api }) => {
    const { accounts } = runData()
    const admin = await api('admin')
    const me = await serverUser(admin, accounts.admin)

    await page.goto(`/yonetim/kullanicilar/${me.id}`)
    await expect(page.getByRole('heading', { level: 1, name: fullName(accounts.admin) })).toBeVisible()
    await expect(header(page)).toContainText('Bu sizin hesabınız. Kendi hesabınızda durum değişikliği yapamazsınız.')
    await expect(header(page).getByRole('button')).toHaveCount(0)

    // Arayüzde gizlemek yetki değildir: doğrudan istek de reddedilir, hesap değişmez (şifresi doğrulanmış oturumla da)
    const { password } = runData()
    expect((await admin.post('/api/v1/my/account/confirm-password', { data: { password } })).status()).toBe(200)
    const res = await admin.post(`/api/v1/admin/users/${me.id}/suspend`, { data: { reason: SUSPEND_REASON } })
    expect(res.status()).toBe(403)
    expect(((await res.json()) as { code: string }).code).toBe('SELF_ACTION')
    expect((await serverUser(admin, accounts.admin)).status).toBe('ACTIVE')
  })

  test('üye onay ve askı isteği gönderemez; hesap durumları değişmez', async ({ api }) => {
    const { accounts } = runData()
    const admin = await api('admin')
    const plainMember = await api('owner')
    const pending = await serverUser(admin, accounts.pending)
    const active = await serverUser(admin, accounts.other)

    // Kod da denetlenir: 403 başka bir korumadan (ör. istek kaynağı, BAD_ORIGIN) gelseydi test yanlış sebeple geçerdi
    for (const res of [
      await plainMember.post(`/api/v1/admin/users/${pending.id}/approve`),
      await plainMember.post(`/api/v1/admin/users/${active.id}/suspend`, { data: { reason: SUSPEND_REASON } }),
    ]) {
      expect(res.status()).toBe(403)
      expect(((await res.json()) as { code: string }).code).toBe('FORBIDDEN')
    }
    expect((await serverUser(admin, accounts.pending)).status).toBe('PENDING')
    expect((await serverUser(admin, accounts.other)).status).toBe('ACTIVE')
  })
})
