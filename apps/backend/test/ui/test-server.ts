/**
 * Arayüz testlerinin backend'i (`pnpm --filter @sepotto/backend test:ui-server`, Playwright açar): önce test hedefini hazırlar
 * ve doğrular (`../test-target.ts`: test veritabanı + `storage-test/`), sonra derlenmiş uygulamayı BU hedefin ortamıyla
 * ayrı bir `node` sürecinde başlatır (tsx içinden yüklenen Nest, paketleri iki kez yükleyip bağımlılık çözemiyor).
 * Veri kurulumu ve temizlik (`ui-test-data.ts`) aynı hedefi kullanır: üçü asla farklı veritabanına bakamaz.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepareTestTarget } from '../test-target.js';

const target = await prepareTestTarget(); // process.env artık test hedefini gösterir
console.log(`Arayüz testi sunucusu: veritabanı ${target.databaseName}, fotoğraflar ${target.storageDir}`);

const entry = fileURLToPath(new URL('../../dist-ui-test/main.js', import.meta.url));
const app = spawn(process.execPath, [entry], { env: process.env, stdio: 'inherit' });
// Playwright bu süreci kapatınca uygulama da kapansın; uygulama düşerse bu süreç de aynı kodla çıksın
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => app.kill(signal));
app.on('exit', (code) => process.exit(code ?? 1));
