import { execSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect } from '@playwright/test'
import { CACHE_DIR, OUTBOX_DIR } from './run-data.ts'

/**
 * Test sunucusunun posta kutusu (karar #54). Backend e-postaları göndermez, `OUTBOX_DIR`'e JSON dosyası olarak
 * yazar (`OutboxMailer`). Testler buradan okur: kullanıcı e-postasını açıp bağlantıya tıklamış gibi.
 */

export interface SentMail {
  to: string
  subject: string
  text: string
  sentAt: string
}

/** Backend'deki konu satırları (`password-reset.service.ts`) */
export const RESET_SUBJECT = 'Şifre yenileme bağlantınız'
export const CHANGED_SUBJECT = 'Şifreniz değiştirildi'
export const VERIFY_SUBJECT = 'E-posta adresinizi doğrulayın' // email-verification.service.ts

/** Bu adrese gelen e-postalar, eskiden yeniye. */
export function mailsTo(to: string): SentMail[] {
  let files: string[]
  try {
    files = readdirSync(OUTBOX_DIR).filter((f) => f.endsWith('.json'))
  } catch {
    return [] // henüz hiç e-posta yazılmadı
  }
  return files
    .map((f) => JSON.parse(readFileSync(path.join(OUTBOX_DIR, f), 'utf8')) as SentMail)
    .filter((m) => m.to === to)
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
}

/**
 * Bu adrese bu konuyla gelen `count`. e-postayı bekler ve döndürür. E-posta arka planda gönderildiği için
 * (yanıt hesabın varlığını ele vermesin) birkaç yüz milisaniye sonra gelebilir.
 */
export async function waitForMail(to: string, subject: string, count = 1): Promise<SentMail> {
  const matching = () => mailsTo(to).filter((m) => m.subject === subject)
  await expect
    .poll(() => matching().length, { message: `${to} adresine "${subject}" e-postası gelmedi`, timeout: 10_000 })
    .toBeGreaterThanOrEqual(count)
  return matching()[count - 1]
}

/** E-postadaki şifre yenileme bağlantısı (tam adres: http://localhost:5180/yeni-sifre#<token>) */
export function resetLinkIn(mail: SentMail): string {
  const link = mail.text.match(/https?:\/\/\S+\/yeni-sifre#[A-Za-z0-9_-]+/)?.[0]
  if (!link) throw new Error(`"${mail.subject}" e-postasında şifre yenileme bağlantısı yok`)
  return link
}

/** E-postadaki doğrulama bağlantısı (http://localhost:5180/eposta-dogrula#<token>, karar #62) */
export function verifyLinkIn(mail: SentMail): string {
  const link = mail.text.match(/https?:\/\/\S+\/eposta-dogrula#[A-Za-z0-9_-]+/)?.[0]
  if (!link) throw new Error(`"${mail.subject}" e-postasında doğrulama bağlantısı yok`)
  return link
}

/** Hesabın kullanılmamış bağlantılarının süresini geçirir (30 dakika beklemeden "süresi doldu" denemesi). Yalnız bu turun hesabı. */
export function expireResetLinks(email: string) {
  execSync(`pnpm --filter @sepotto/backend -s test:ui-data expire-reset "${CACHE_DIR}" "${email}"`, { stdio: 'inherit' })
}
