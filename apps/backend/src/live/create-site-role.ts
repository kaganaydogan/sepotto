/**
 * Canlıda sitenin kısıtlı veritabanı kullanıcısını kurar (karar #113, kurallar `site-role.ts`):
 *   pnpm db:deploy     → tablolar (sahip kullanıcı)
 *   pnpm live:db-user  → DATABASE_URL içindeki ad ve parolayla site kullanıcısı
 *   pnpm live:setup    → ilk kurulum (artık site kullanıcısıyla)
 * Yedekten dönüldükten ve parola değiştirildikten sonra yeniden çalıştırılır.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { safeErrorLog } from '../common/log-redaction.js';
import { loadEnv, loadOwnerEnv } from '../env.js';
import { PrismaClient } from '../generated/prisma/client.js';
import { liveEnvReason } from './live.js';
import { SiteRoleError, applySiteRole, assertSiteRole, siteRoleFrom } from './site-role.js';

const connect = (connectionString: string | undefined) => new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

async function main() {
  loadEnv();
  loadOwnerEnv();
  if (!liveEnvReason()) throw new SiteRoleError('Ayarlar yerel siteyi gösteriyor. Bu komut yalnız canlı sunucuda çalışır.');
  const role = siteRoleFrom(process.env);
  const owner = connect(process.env.DATABASE_OWNER_URL);
  const site = connect(process.env.DATABASE_URL);
  try {
    await applySiteRole(owner, role);
    // Yeni kullanıcıyla gerçekten bağlanılır
    await assertSiteRole(site);
    console.log(`Site kullanıcısı hazır: "${role.name}", veritabanı "${role.database}".`);
  } finally {
    await Promise.all([owner.$disconnect(), site.$disconnect()]);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof SiteRoleError ? e.message : `Kullanıcı kurulamadı.\n${safeErrorLog(e)}`);
  process.exitCode = 1;
});
