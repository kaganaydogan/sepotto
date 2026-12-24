/**
 * Canlı veritabanı koruması (karar #106). "Canlı mı" sorusu üç yerden yanıtlanır, biri yeter:
 *   1. `NODE_ENV=production`
 *   2. `WEB_URL` bu bilgisayarı göstermiyor (tanımsız ya da bozuksa da canlı sayılır: güvenli taraf)
 *   3. veritabanındaki damga (`LIVE_KEY`): canlı kurulum komutu yazar. Geliştirme bilgisayarından yanlışlıkla canlı veritabanına
 *      bağlanılırsa ilk ikisi "yerel" der; damga veritabanıyla birlikte gelir, o yakalar.
 */

/** `SystemSetting` anahtarı; değeri kurulum anı. Yönetim › Ayarlar yalnız kendi anahtarlarını okur, bunu göstermez. */
export const LIVE_KEY = 'liveSince';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Site yerel bilgisayarda mı çalışıyor? (`WEB_URL`). Tanımlı değilse veya başka bir adresse "hayır": güvenli taraf varsayılır. */
export function isLocalWebUrl(webUrl = process.env.WEB_URL): boolean {
  if (!webUrl) return false;
  try {
    return LOCAL_HOSTS.includes(new URL(webUrl).hostname);
  } catch {
    return false;
  }
}

/** Ortam ayarları canlıyı mı gösteriyor? Evetse nedeni, değilse null. */
export function liveEnvReason(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.NODE_ENV?.trim().toLowerCase() === 'production') return 'NODE_ENV=production';
  if (!env.WEB_URL) return 'WEB_URL tanımlı değil';
  if (!isLocalWebUrl(env.WEB_URL)) return 'WEB_URL yerel bir adres değil';
  return null;
}

/** Yalnız okuyan istemci yeterlidir: Prisma istemcisi ya da transaction */
export interface RawReader {
  $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
}

/** Damganın tarihi; yoksa (ya da tablolar henüz kurulmadıysa) null. Okunamazsa hata atar: çağıran durur. */
export async function readLiveStamp(db: RawReader): Promise<string | null> {
  const [table] = await db.$queryRaw<{ ready: boolean }[]>`SELECT to_regclass('"SystemSetting"') IS NOT NULL AS ready`;
  if (!table?.ready) return null;
  const [row] = await db.$queryRaw<{ value: string }[]>`SELECT "value"::text AS value FROM "SystemSetting" WHERE "key" = ${LIVE_KEY}`;
  return row ? row.value.replaceAll('"', '') : null;
}
