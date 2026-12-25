import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Bu turun kimliği: Playwright yapılandırmayı ilk yüklediğinde üretilir, test süreçleri (worker) ortamdan devralır. Her turun
 * kendi klasörü, hesapları ve temizliği vardır: yarıda kalan ya da aynı anda çalışan başka tur bu turun verisine dokunmaz.
 */
process.env.UI_TEST_RUN_ID ??= randomBytes(4).toString('hex')
export const RUN_ID = process.env.UI_TEST_RUN_ID

/** Bütün turların klasörü (git'e girmez: içinde tura özel şifre ve oturum dosyaları var) */
export const RUNS_DIR = fileURLToPath(new URL('../.cache/runs', import.meta.url))

/**
 * Bu turun klasörü. `global-setup.ts` backend betiğiyle (`apps/backend/test/ui/ui-test-data.ts`) kurar: `run.json` (hesaplar,
 * şifre, kategori), `manifest.json` (temizliğin sileceği kimlikler), deneme fotoğrafları, oturumlar, posta kutusu.
 */
export const CACHE_DIR = path.join(RUNS_DIR, RUN_ID)

export type Who = 'owner' | 'other' | 'moderator' | 'admin'

export interface Account {
  email: string
  firstName: string
  lastName: string
}

/**
 * Tek bir testin hesabı (durumu o testte değişir, başka test kullanmaz):
 * pending: giriş testinde "onay bekliyor" · applicant: onaylanır · applicantReject: reddedilir ·
 * member: askıya alınır ve etkinleştirilir · reset: şifresi yenilenir · resetExpired: süresi geçmiş bağlantı ·
 * favorer: misafirken kalbe basıp giriş yapar · guarded: moderatör, iki adımlı girişi kurar
 */
export type SingleUseAccount = 'pending' | 'applicant' | 'applicantReject' | 'member' | 'reset' | 'resetExpired' | 'favorer' | 'guarded'

export interface RunData {
  runId: string
  password: string
  accounts: Record<Who | SingleUseAccount, Account>
  /**
   * Bu turun kategorisi. Alt kategoriler ve özel alanları (anahtar: etiket):
   *   kitap: özel alan yok · telefon: durum "Ürün durumu" (seçim, zorunlu), garanti "Garantisi var" (evet/hayır)
   *   daire: oda "Oda sayısı" (sayı, zorunlu), esyali "Eşyalı" (evet/hayır)
   */
  category: { parentName: string; children: Record<CategoryKey, { id: string; name: string }> }
  /** Kayıt testinin kullanacağı, henüz var olmayan e-posta */
  registerEmail: string
  /** Tur başlamadan önce var olan (deneme) ilan fotoğrafları: testlerde istenmez (bkz. fixtures.ts) */
  otherPhotos: string[]
}

let cached: RunData | undefined

/** Dosya kurulumdan sonra okunur (test dosyaları yüklenirken henüz olmayabilir). */
export function runData(): RunData {
  cached ??= JSON.parse(readFileSync(path.join(CACHE_DIR, 'run.json'), 'utf8')) as RunData
  return cached
}

/** Rolün kayıtlı oturumu (`auth.setup.ts` yazar). Sayfa testleri `test.use({ storageState: sessionFile('owner') })`. */
export const sessionFile = (who: Who) => path.join(CACHE_DIR, `oturum-${who}.json`)

export type CategoryKey = 'kitap' | 'telefon' | 'daire'

/** Deneme dosyaları: iki farklı gerçek JPEG ve içi fotoğraf olmayan bir ".jpg" */
export const photoFile = (name: 'foto.jpg' | 'foto-2.jpg' | 'karanlik.jpg' | 'sahte.jpg' = 'foto.jpg') => path.join(CACHE_DIR, name)

export const fullName = (a: Account) => `${a.firstName} ${a.lastName}`

/**
 * Oturumsuz tarayıcı/istemci için: `browser.newContext({ storageState: NO_SESSION })`. Test içinde açılan yeni
 * bağlam ve istemci, `test.use({ storageState })` ile verilen oturumu da DEVRALIR. O çerezle başka hesaba giriş
 * yapılırsa sunucu "tarayıcı başına tek oturum" kuralıyla testin kendi oturumunu kapatır.
 */
export const NO_SESSION = { cookies: [], origins: [] }

/**
 * Test sunucusunun posta kutusu (karar #54): backend e-postaları buraya JSON dosyası olarak yazar
 * (`playwright.config.ts` → `MAIL_OUTBOX_DIR`). Okuyucu: `support/mailbox.ts`.
 */
export const OUTBOX_DIR = path.join(CACHE_DIR, 'posta')
