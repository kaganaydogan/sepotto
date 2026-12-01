import type { Page } from '@playwright/test'
import { expect, test } from './support/fixtures.ts'
import { VERIFY_SUBJECT, mailsTo, verifyLinkIn, waitForMail } from './support/mailbox.ts'
import { fullName, runData, sessionFile, type Account } from './support/run-data.ts'

/**
 * Kayıt Ol ve Giriş Yap: temel akış tarayıcıda.
 * Sunucu kuralları (rol alanı atılır, eş zamanlı kayıt, hesap kilidi, IP sınırı) backend e2e testlerinde;
 * burada kullanıcının gördüğü sonuç: yönlendirme, uyarının yeri ve metni, oturumun gerçekten kapanması.
 */

async function login(page: Page, email: string, password: string) {
  await page.goto('/giris')
  await page.getByLabel('E-posta').fill(email)
  await page.getByLabel('Şifre', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
}

const accountMenu = (page: Page, a: Account) => page.getByRole('button', { name: `Hesap menüsü: ${fullName(a)}` })

test.describe('Giriş Yap', () => {
  test('aktif üye giriş yapar: ana sayfaya yönlenir, yenilemede oturum sürer', async ({ page }) => {
    const { accounts, password } = runData()
    await login(page, accounts.owner.email, password)

    await expect(page).toHaveURL('/')
    await expect(accountMenu(page, accounts.owner)).toBeVisible()
    await page.reload()
    await expect(accountMenu(page, accounts.owner)).toBeVisible()
  })

  test('moderatör giriş yapınca yönetim alanına yönlenir', async ({ page }) => {
    const { accounts, password } = runData()
    await login(page, accounts.moderator.email, password)

    await expect(page).toHaveURL('/yonetim')
    await expect(page.getByRole('navigation', { name: 'Yönetim menüsü' })).toBeVisible()
  })

  test('yanlış şifre genel uyarıyla reddedilir, şifre alanı temizlenir', async ({ page }) => {
    const { accounts } = runData()
    await login(page, accounts.owner.email, 'YanlisSifre123')

    await expect(page.getByRole('alert')).toHaveText('E-posta veya şifre hatalı')
    await expect(page).toHaveURL('/giris')
    await expect(page.getByLabel('Şifre', { exact: true })).toHaveValue('')
    await expect(page.getByLabel('Şifre', { exact: true })).toBeFocused()
  })

  test('e-postası doğrulanmamış hesap doğru şifreyle de giremez, nedeni söylenir', async ({ page }) => {
    const { accounts, password } = runData()
    await login(page, accounts.pending.email, password)

    await expect(page.getByRole('status').filter({ hasText: 'E-posta adresiniz henüz doğrulanmadı' })).toBeVisible()
    await expect(page).toHaveURL('/giris')
  })

  // Giriş ekranındaki deneme hesapları (dev-accounts.tsx) yalnız `pnpm dev` içindir; şifre derlenen siteye sızmamalı.
  // Bu testler derlenmiş uygulamada (vite build) çalışır. Alan yayından önce silinince bu test kalabilir.
  test('deneme hesapları ve şifresi derlenmiş sitede yok', async ({ page }) => {
    const bodies: Promise<string>[] = []
    page.on('response', (res) => {
      if (res.request().resourceType() === 'script') bodies.push(res.text())
    })
    await page.goto('/giris')
    await expect(page.getByRole('button', { name: 'Giriş Yap', exact: true })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(page.getByText('Deneme hesapları')).toHaveCount(0)

    const code = (await Promise.all(bodies)).join(' ')
    expect(code).toContain('Giriş yapılıyor') // giriş sayfasının kodu gerçekten okundu
    expect(code).not.toContain('OrnekSifre1')
    expect(code).not.toContain('uye@sepotto.test')
  })

  test('şifre göster/gizle düğmesi çalışır', async ({ page }) => {
    await page.goto('/giris')
    const password = page.getByLabel('Şifre', { exact: true })
    await password.fill('Gizli1234')
    await expect(password).toHaveAttribute('type', 'password')

    await page.getByRole('button', { name: 'Şifreyi göster' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await page.getByRole('button', { name: 'Şifreyi gizle' }).click()
    await expect(password).toHaveAttribute('type', 'password')
  })

  test.describe('oturumu açık üye', () => {
    test.use({ storageState: sessionFile('owner') })

    test('yönetim bağlantısını açamaz; sunucu da yönetim isteğini reddeder', async ({ page }) => {
      await page.goto('/yonetim/ilanlar')
      await expect(page.getByRole('heading', { name: 'Bu sayfaya erişim yetkiniz yok' })).toBeVisible()

      // Arayüzde gizlemek yetki değildir: asıl engel sunucuda
      const res = await page.request.get('/api/v1/admin/listings')
      expect(res.status()).toBe(403)
    })

    test('giriş sayfasına gelirse kendi ana sayfasına yönlenir', async ({ page }) => {
      await page.goto('/giris')
      await expect(page).toHaveURL('/')
    })
  })

  test('çıkış yapınca oturum sunucuda kapanır; korumalı bağlantı girişe, girişten sonra geri döner', async ({ page }) => {
    const { accounts, password } = runData()
    // Ayrı oturum: diğer testlerin kullandığı kayıtlı oturum kapanmasın
    await login(page, accounts.other.email, password)
    await expect(page).toHaveURL('/')
    const sid = (await page.context().cookies()).find((c) => c.name === 'sid')
    expect(sid).toBeDefined()

    await accountMenu(page, accounts.other).click()
    await page.getByRole('menuitem', { name: 'Çıkış Yap' }).click()
    await expect(page).toHaveURL('/giris')

    // Eski çerez artık geçersiz (yalnız tarayıcıdan silinmesi yetmez)
    const reuse = await page.request.get('/api/v1/auth/me', { headers: { Cookie: `sid=${sid!.value}` } })
    expect(reuse.status()).toBe(401)

    await page.goto('/ilanlarim?durum=yayinda')
    await expect(page).toHaveURL('/giris')
    await expect(page.getByRole('status').filter({ hasText: 'Bu sayfayı görmek için giriş yapın.' })).toBeVisible()

    await page.getByLabel('E-posta').fill(accounts.other.email)
    await page.getByLabel('Şifre', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click()
    await expect(page).toHaveURL('/ilanlarim?durum=yayinda')
    await expect(page.getByRole('heading', { name: 'İlanlarım', level: 1 })).toBeVisible()
  })
})

test.describe('Kayıt Ol', () => {
  async function fillForm(page: Page, values: { email: string; password: string; confirm?: string }) {
    await page.goto('/kayit')
    await page.getByLabel('Ad', { exact: true }).fill('Selin')
    await page.getByLabel('Soyad').fill('Karaağaç')
    await page.getByLabel('E-posta').fill(values.email)
    await page.getByLabel('Şifre', { exact: true }).fill(values.password)
    await page.getByLabel('Şifre tekrarı').fill(values.confirm ?? values.password)
    await page.getByRole('checkbox').check()
  }
  const submit = (page: Page) => page.getByRole('button', { name: 'Kayıt Ol', exact: true }).click()

  test('kayıt → e-posta → bağlantı + şifre: hesap açılır; öncesinde giriş yok, yanlış şifreyle açılmaz (karar #62)', async ({ page }) => {
    const { registerEmail } = runData()
    await fillForm(page, { email: registerEmail, password: 'Kayit1234' })
    await submit(page)

    await expect(page.getByRole('heading', { name: 'E-postanı kontrol et' })).toBeVisible()
    await expect(page.getByText(registerEmail)).toBeVisible()
    // E-posta az önce gitti: hemen yeniden gönderilemez
    await expect(page.getByRole('button', { name: /^Yeniden gönder \(\d+ sn\)$/ })).toBeDisabled()
    const mail = await waitForMail(registerEmail, VERIFY_SUBJECT)
    expect(mail.text).not.toContain('Kayit1234')

    // Doğrulamadan giriş yapılamaz; giriş ekranı yeni bağlantı önerir
    await page.getByRole('link', { name: 'Giriş sayfasına git' }).click()
    await login(page, registerEmail, 'Kayit1234')
    await expect(page.getByRole('status').filter({ hasText: 'E-posta adresiniz henüz doğrulanmadı' })).toBeVisible()
    await page.getByRole('button', { name: 'Doğrulama e-postasını yeniden gönder' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'İstek alındı' })).toBeVisible()
    await expect(page).toHaveURL('/giris')

    // Sunucu 60 saniyede bir e-posta gönderir: yenisi gitmedi, ilk bağlantı hâlâ geçerli
    const link = verifyLinkIn(mail)
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'E-postanı doğrula' })).toBeVisible()
    await expect(page.getByText(registerEmail)).toBeVisible()
    const password = page.getByLabel('Şifre', { exact: true })
    await password.fill('Yanlis1234')
    await page.getByRole('button', { name: 'Doğrula ve giriş yap' }).click()
    await expect(password).toHaveAccessibleDescription(/Şifre hatalı/)
    await expect(page).toHaveURL(/eposta-dogrula/)

    await password.fill('Kayit1234')
    await page.getByRole('button', { name: 'Doğrula ve giriş yap' }).click()
    await expect(page).toHaveURL('/')
    await expect(page.getByRole('button', { name: 'Hesap menüsü: Selin Karaağaç' })).toBeVisible()
    expect(mailsTo(registerEmail)).toHaveLength(1)

    // Bağlantı bir daha kullanılamaz
    await page.goto('/')
    await page.goto(link)
    await expect(page.getByRole('heading', { name: 'Hesap zaten doğrulanmış' })).toBeVisible()
  })

  test('doğrulama bağlantısı eksik ya da uydurmaysa açıklama ve Giriş Yap', async ({ page }) => {
    for (const hash of ['', `#${'A'.repeat(43)}`, '#kisa']) {
      await page.goto('/')
      await page.goto(`/eposta-dogrula${hash}`)
      await expect(page.getByRole('heading', { name: 'Bağlantı geçersiz' })).toBeVisible()
    }
    await page.getByRole('main').getByRole('link', { name: 'Giriş Yap' }).click()
    await expect(page).toHaveURL('/giris')
  })

  test('kayıtlı e-postayla ikinci kayıt olmaz, hata e-posta alanının altında', async ({ page }) => {
    const { accounts } = runData()
    await fillForm(page, { email: accounts.owner.email, password: 'Kayit1234' })
    await submit(page)

    const email = page.getByLabel('E-posta')
    await expect(email).toHaveAttribute('aria-invalid', 'true')
    await expect(email).toHaveAccessibleDescription(/daha önce kayıt olunmuş/)
    await expect(page.getByRole('heading', { name: 'E-postanı kontrol et' })).toHaveCount(0)
  })

  test('metin güncellendiyse (eski sekme) hesap açılmaz; onay kutusu boşalır, hata altında (karar #77)', async ({ page }) => {
    // Sayfa açıkken yeni metin yayımlanmış gibi: istekteki sürümü eskisiyle değiştir
    await page.route('**/api/v1/auth/register', (route) =>
      route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), termsVersion: '2026-01-01' }) }),
    )
    const email = runData().registerEmail.replace('-kayit@', '-eski-surum@')
    await fillForm(page, { email, password: 'Kayit1234' })
    await submit(page)

    const consent = page.getByRole('checkbox')
    await expect(consent).not.toBeChecked()
    await expect(consent).toHaveAttribute('aria-invalid', 'true')
    await expect(consent).toHaveAccessibleDescription(/Kullanım koşulları güncellendi/)
    await expect(page.getByRole('heading', { name: 'E-postanı kontrol et' })).toHaveCount(0)
    await expect(page).toHaveURL('/kayit')

    // Güncel metin yeniden onaylanınca kayıt tamamlanır (form verisi yerinde, yalnız kutu yeniden işaretlenir)
    await page.unroute('**/api/v1/auth/register')
    await consent.check()
    await submit(page)
    await expect(page.getByRole('heading', { name: 'E-postanı kontrol et' })).toBeVisible()
    await expect(page.getByText(email)).toBeVisible()
  })

  test('şifre tekrarı uyuşmazsa hata o alanda; sunucuya istek gitmez', async ({ page }) => {
    const sent: string[] = []
    page.on('request', (req) => req.url().includes('/auth/register') && sent.push(req.method()))
    // Yine de istek giderse temizlikte silinsin diye bu turun e-posta önekiyle
    const email = runData().registerEmail.replace('-kayit@', '-uyusmaz@')
    await fillForm(page, { email, password: 'Kayit1234', confirm: 'Kayit9999' })
    await submit(page)

    const confirm = page.getByLabel('Şifre tekrarı')
    await expect(confirm).toHaveAttribute('aria-invalid', 'true')
    await expect(confirm).toHaveAccessibleDescription('Şifreler eşleşmiyor')
    await expect(page.getByLabel('Şifre', { exact: true })).not.toHaveAttribute('aria-invalid', 'true')
    expect(sent).toEqual([])
  })
})

/** Giriş ↔ Kayıt sayfa geçişi (app/layouts/auth-transition.css) */
test.describe('giriş ve kayıt arasında geçiş', () => {
  const heading = (page: Page, name: string) => page.getByRole('heading', { name, level: 1 })
  const link = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name, exact: true })

  /** Her geçişte oynayan form animasyonlarını (CSS adlarıyla) `window.gecisler` içine yazar */
  async function recordTransitions(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { gecisler: string[][] }
      w.gecisler = []
      const start = document.startViewTransition.bind(document)
      document.startViewTransition = ((update: () => void) => {
        const t = start(update)
        void t.ready.then(() =>
          w.gecisler.push(
            document
              .getAnimations()
              .flatMap((a) => (a instanceof CSSAnimation && a.animationName.startsWith('auth-') ? [a.animationName] : []))
              .sort(),
          ),
        )
        return t
      }) as typeof document.startViewTransition
    })
  }
  const transitions = (page: Page) => page.evaluate(() => (window as unknown as { gecisler: string[][] }).gecisler)

  test('Kayıt Ol sağdan gelir; geri dönüşte yön ters, form yine kullanılır', async ({ page }) => {
    await recordTransitions(page)
    await page.goto('/giris')
    await link(page, 'Kayıt Ol').click()
    await expect(page).toHaveURL('/kayit')
    await expect(heading(page, 'Kayıt Ol')).toBeVisible()
    await expect.poll(() => transitions(page)).toEqual([['auth-in-right', 'auth-out-left']])

    // Tarayıcının geri tuşu da aynı geçişi ters yönde oynatır
    await page.goBack()
    await expect(heading(page, 'Giriş Yap')).toBeVisible()
    await expect.poll(() => transitions(page)).toEqual([
      ['auth-in-right', 'auth-out-left'],
      ['auth-in-left', 'auth-out-right'],
    ])
    await page.getByLabel('E-posta').fill('deneme@sepotto.test')
    await expect(page.getByLabel('E-posta')).toHaveValue('deneme@sepotto.test')
  })

  test('"animasyonları azalt" ayarı açıkken de geçiş oynar (ürün kararı)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await recordTransitions(page)
    await page.goto('/giris')
    await link(page, 'Kayıt Ol').click()
    await expect(heading(page, 'Kayıt Ol')).toBeVisible()
    await expect.poll(() => transitions(page)).toEqual([['auth-in-right', 'auth-out-left']])
  })

  test('geçişi desteklemeyen tarayıcıda da sayfalar açılır', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Document.prototype, 'startViewTransition', { value: undefined })
    })
    await page.goto('/giris')
    await link(page, 'Kayıt Ol').click()
    await expect(heading(page, 'Kayıt Ol')).toBeVisible()
    await link(page, 'Giriş Yap').click()
    await expect(heading(page, 'Giriş Yap')).toBeVisible()
  })
})
