import { emailSchema } from '@sepotto/shared';
import { parseTrustProxy } from '../app.setup.js';
import { parseTwoFactorKey } from '../auth/two-factor/crypto.js';
import { readSmtpConfig } from '../mail/smtp-mailer.js';
import { liveEnvReason, readLiveStamp, type RawReader } from './live.js';

/** Oturumun en uzun süresi (gün): canlıda bundan uzunu ayar hatası sayılır */
const MAX_SESSION_DAYS = 30;

/**
 * Canlının ayarları (karar #106). Eksik ya da hatalı ayar sessizce geçilmez: sunucu açılmaz ve hepsini birlikte söyler. Değerler
 * mesaja yazılmaz (SMTP şifresi, veritabanı adresi).
 */
export function liveConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  if (env.NODE_ENV?.trim().toLowerCase() !== 'production') problems.push('NODE_ENV "production" olmalı');

  const web = URL.canParse(env.WEB_URL ?? '') ? new URL(env.WEB_URL!) : null;
  if (web?.protocol !== 'https:') problems.push('WEB_URL "https://" ile başlayan site adresi olmalı (oturum çerezi yalnız HTTPS\'te korunur)');
  else if (web.pathname !== '/' || web.search || web.hash) problems.push('WEB_URL yalnız alan adını içermeli (ör. https://ornek.com)');

  const smtp = readSmtpConfig(env);
  if (!smtp) problems.push('SMTP_HOST boş: doğrulama ve şifre yenileme e-postaları gitmez');
  else if ('missing' in smtp) problems.push(`e-posta ayarı eksik ya da hatalı: ${smtp.missing.join(', ')}`);

  try {
    if (parseTrustProxy(env.TRUST_PROXY) === undefined) {
      problems.push('TRUST_PROXY boş: HTTPS\'i önündeki sunucu verir; sayısı ya da adresi yazılmazsa bütün ziyaretçiler tek istek sınırını paylaşır');
    }
  } catch {
    problems.push('TRUST_PROXY hatalı: proxy sayısı (ör. 1) ya da adresi olmalı');
  }

  const days = env.SESSION_DAYS?.trim();
  if (days && !(/^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= MAX_SESSION_DAYS)) {
    problems.push(`SESSION_DAYS 1 ile ${MAX_SESSION_DAYS} arasında tam sayı olmalı`);
  }
  if (!parseTwoFactorKey(env.TWO_FACTOR_KEY)) {
    problems.push('TWO_FACTOR_KEY eksik ya da hatalı: iki adımlı girişin anahtarı, base64 ile 32 bayt (nasıl üretileceği .env.example içinde)');
  }
  if (!emailSchema.safeParse(env.ALERT_EMAIL).success) problems.push('ALERT_EMAIL eksik ya da hatalı: site hata verince haber gidecek adres');
  if (env.DATABASE_OWNER_URL) problems.push('DATABASE_OWNER_URL sitenin ortamında olmamalı: yalnız apps/backend/.env.owner dosyasında durur');
  if (env.MAIL_OUTBOX_DIR) problems.push('MAIL_OUTBOX_DIR yalnız testler içindir, kaldırın');
  return problems;
}

/** Sunucu ve kurulum komutu açılırken: ayarlar canlıyı gösteriyorsa eksiksiz olmalı. */
export function assertLiveConfig(env: NodeJS.ProcessEnv = process.env): void {
  const reason = liveEnvReason(env);
  if (!reason) return;
  const problems = liveConfigProblems(env);
  if (problems.length > 0) {
    throw new Error(
      `Ayarlar canlı siteyi gösteriyor (${reason}) ama eksik ya da hatalı:\n${problems.map((p) => `  - ${p}`).join('\n')}\n` +
        'Geliştirme için apps/backend/.env dosyasında WEB_URL yerel adres olmalı (bkz. .env.example).',
    );
  }
}

/**
 * Ayarlar ile veritabanı aynı yeri mi gösteriyor? Sunucu istek almadan önce çağrılır:
 *   - canlı veritabanı + yerel ayar: gerçek üyelerin verisi geliştirme sunucusundan açılmaz
 *   - canlı ayar + kurulmamış veritabanı: deneme hesaplı bir veritabanı yayına çıkmaz
 */
export async function assertDatabaseMatches(db: RawReader, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const live = liveEnvReason(env) !== null;
  const stamp = await readLiveStamp(db);
  if (stamp && !live) throw new Error('Bu veritabanı canlı olarak kurulmuş; yerel ayarlarla açılmaz. apps/backend/.env içindeki DATABASE_URL\'i kontrol edin.');
  if (!stamp && live) throw new Error('Veritabanı canlı için kurulmamış. Önce boş veritabanında "pnpm db:deploy", sonra "pnpm live:setup" çalıştırın.');
}
