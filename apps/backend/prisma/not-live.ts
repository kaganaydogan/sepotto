/**
 * Canlı veritabanı koruması (karar #106): deneme verisi ve sıfırlama komutları canlıda çalışmaz.
 *   - `assertCommandAllowed`: `prisma.config.ts` çağırır; `prisma` komutu elle yazılsa da geçerlidir.
 *   - `assertNotLive`: seed ve örnek veri betikleri, ilk yazmadan önce kendi bağlantılarıyla çağırır.
 * Veritabanı adresi (içinde parola var) hiçbir mesaja yazılmaz.
 */
import type { RawReader } from '../src/live/live.js';
import { liveEnvReason, readLiveStamp } from '../src/live/live.js';

/** Veritabanına bağlanmayan ya da canlıda gereken komutlar. Listede olmayan her komut canlıda reddedilir. */
const ALWAYS_ALLOWED = new Set(['generate', 'validate', 'format', 'version', 'help', '-v', '--version', '-h', '--help']);
/** `resolve`: yarıda kalan migration'ın kaydını düzeltir, tablolara dokunmaz */
const ALLOWED_MIGRATE = new Set(['deploy', 'status', 'resolve']);

export function isAllowedOnLive(args: readonly string[]): boolean {
  const [command, sub] = args;
  if (command === undefined || ALWAYS_ALLOWED.has(command)) return true;
  return command === 'migrate' && sub !== undefined && ALLOWED_MIGRATE.has(sub);
}

const refuse = (what: string, why: string) =>
  new Error(`Durduruldu: "${what}" canlı veritabanında çalıştırılmaz (${why}). Hiçbir şey değişmedi.`);

export async function assertNotLive(db: RawReader, what: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const reason = liveEnvReason(env);
  if (reason) throw refuse(what, reason);
  const stamp = await readLiveStamp(db);
  if (stamp) throw refuse(what, `veritabanı ${stamp} tarihinde canlı olarak kuruldu`);
}

/** Veritabanı henüz yok: korunacak veri de yok (yeni bilgisayarda ilk `pnpm db:migrate`) */
const isMissingDatabase = (e: unknown): boolean => {
  for (let err = e, depth = 0; err && typeof err === 'object' && depth < 5; depth++) {
    const { code, originalCode, cause, meta } = err as Record<string, unknown>;
    if (code === '3D000' || originalCode === '3D000' || code === 'P1003') return true;
    err = cause ?? (meta as { driverAdapterError?: unknown } | undefined)?.driverAdapterError;
  }
  return false;
};

export async function assertCommandAllowed(args: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  // `db push --url …` ve `migrate dev --url …` ayardaki adresin yerine geçer: denetlenen veritabanı ile yazılan aynı olmazdı
  if (args.some((a) => a === '--url' || a.startsWith('--url='))) {
    throw new Error('Durduruldu: veritabanı adresi komut satırından verilemez, DATABASE_URL ile verin. Hiçbir şey değişmedi.');
  }
  // Adres yoksa komut hiçbir veritabanına ulaşamaz; açıklamalı hatayı Prisma verir
  if (isAllowedOnLive(args) || !env.DATABASE_URL) return;
  const what = `prisma ${args.slice(0, 2).join(' ')}`;
  const reason = liveEnvReason(env);
  if (reason) throw refuse(what, reason);

  // İstemci burada yüklenir: `prisma generate` ondan önce çalışır, o sırada üretilmiş istemci henüz yoktur
  const [{ PrismaClient }, { PrismaPg }] = await Promise.all([import('../src/generated/prisma/client.js'), import('@prisma/adapter-pg')]);
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  try {
    await assertNotLive(db, what, env);
  } catch (e) {
    if (isMissingDatabase(e)) return;
    if (e instanceof Error && e.message.startsWith('Durduruldu:')) throw e;
    // Okunamadı: canlı mı bilinmiyor, komut çalışmaz. Sürücünün mesajı yazılmaz (adres içerebilir)
    throw new Error(`Durduruldu: veritabanının canlı olup olmadığı okunamadı, "${what}" çalıştırılmadı. Bağlantıyı kontrol edin.`);
  } finally {
    await db.$disconnect();
  }
}
