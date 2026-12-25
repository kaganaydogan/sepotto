/**
 * Arayüz testlerinin backend'i (`pnpm --filter @sepotto/backend test:ui-server`, Playwright açar): önce test hedefini hazırlar
 * ve doğrular (`../test-target.ts`: test veritabanı + `storage-test/`), sonra derlenmiş uygulamayı BU hedefin ortamıyla
 * ayrı bir `node` sürecinde başlatır (tsx içinden yüklenen Nest, paketleri iki kez yükleyip bağımlılık çözemiyor).
 * Veri kurulumu ve temizlik (`ui-test-data.ts`) aynı hedefi kullanır: üçü asla farklı veritabanına bakamaz.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { applySiteRole, siteRoleFrom } from '../../src/live/site-role.js';
import { prepareTestTarget } from '../test-target.js';

const target = await prepareTestTarget(); // process.env artık test hedefini gösterir
console.log(`Arayüz testi sunucusu: veritabanı ${target.databaseName}, fotoğraflar ${target.storageDir}`);

// Uygulama canlıdaki gibi kısıtlı veritabanı kullanıcısıyla çalışır (karar #113): eksik bir hak testlerde ortaya çıkar. Parola her turda yenidir.
const site = new URL(target.databaseUrl);
site.username = 'sepotto_test_site';
site.password = randomBytes(24).toString('base64url');
const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: target.databaseUrl }) });
await applySiteRole(owner, siteRoleFrom({ DATABASE_URL: site.toString(), DATABASE_OWNER_URL: target.databaseUrl }));
await owner.$disconnect();

const entry = fileURLToPath(new URL('../../dist-ui-test/main.js', import.meta.url));
const app = spawn(process.execPath, [entry], { env: { ...process.env, DATABASE_URL: site.toString() }, stdio: 'inherit' });
// Playwright bu süreci kapatınca uygulama da kapansın; uygulama düşerse bu süreç de aynı kodla çıksın
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.kill(signal));
app.on('exit', (code) => process.exit(code ?? 1));
