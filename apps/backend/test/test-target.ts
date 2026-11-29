/**
 * Testlerin veritabanı ve fotoğraf klasörü (karar #72): backend e2e testleri (`pnpm test:e2e`) ve arayüz
 * testleri (`pnpm test:ui`: test sunucusu, veri kurulumu, temizlik) GELİŞTİRME verisine hiç dokunmaz. Hepsi aynı hedefi kullanır:
 *
 *   veritabanı: geliştirme veritabanının adı + `_test` (ör. `sepotto_test`), aynı PostgreSQL sunucusunda
 *               (CI gibi ortamlarda `TEST_DATABASE_URL` ile verilebilir; adı yine `_test` ile bitmeli)
 *   fotoğraflar: depo kökünde `storage-test/` (git'e girmez)
 *
 * Yazmadan önce hedef doğrulanır (`assertTestTarget`): bağlanılan veritabanının gerçek adı beklenen test veritabanı mı, adı
 * `_test` ile bitiyor mu, geliştirme veritabanından farklı mı, bu bilgisayarda mı; fotoğraf klasörü geliştirmeninkinden farklı mı.
 * Biri tutmazsa hiçbir şey yazılmadan durur. Veritabanı adresi (içinde parola var) hiçbir mesaja yazılmaz; yalnız ad ve sunucu.
 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const BACKEND_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ENV_FILE = path.join(BACKEND_ROOT, '.env');
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];
/** Test fotoğraf klasöründe durur: klasörün bilerek test için açıldığını gösterir */
const STORAGE_MARKER = '.sepotto-test-storage';

export interface TestTarget {
  databaseUrl: string;
  databaseName: string;
  host: string;
  storageDir: string;
}

/** `.env` dosyasındaki (geliştirme) değerler. Ortamdaki değişkenlere bakılmaz: test hedefi uygulanmış süreçte de doğru kalsın. */
function devEnv(): Record<string, string | undefined> {
  return existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {};
}

const databaseNameOf = (url: URL) => decodeURIComponent(url.pathname.replace(/^\//, ''));

/** Geliştirme hedefi: test hedefinin onunla AYNI olmadığını denetlemek için */
function devTarget() {
  const env = devEnv();
  const url = env.DATABASE_URL ?? (process.env.TEST_DATABASE_URL ? undefined : process.env.DATABASE_URL);
  return {
    databaseName: url ? databaseNameOf(new URL(url)) : undefined,
    storageDir: path.resolve(BACKEND_ROOT, env.STORAGE_DIR ?? '../../storage'),
  };
}

/** Test hedefini hesaplar (bağlanmaz, yazmaz). */
export function testTarget(): TestTarget {
  let url: URL;
  if (process.env.TEST_DATABASE_URL) {
    url = new URL(process.env.TEST_DATABASE_URL);
  } else {
    const dev = devEnv().DATABASE_URL ?? process.env.DATABASE_URL;
    if (!dev) throw new Error('DATABASE_URL tanımlı değil: test veritabanının adresi ondan türetilir (apps/backend/.env).');
    url = new URL(dev);
    url.pathname = `/${databaseNameOf(url)}_test`;
  }
  const target = {
    databaseUrl: url.toString(),
    databaseName: databaseNameOf(url),
    host: url.hostname,
    storageDir: path.resolve(BACKEND_ROOT, '../../storage-test'),
  };
  checkNames(target);
  return target;
}

/** Bağlanmadan yapılabilen denetimler: ad, sunucu, klasör */
function checkNames(t: TestTarget) {
  const dev = devTarget();
  const problems: string[] = [];
  if (!/^[a-z0-9_]+_test$/.test(t.databaseName)) problems.push(`veritabanı adı "_test" ile bitmeli (bulunan: "${t.databaseName}")`);
  if (dev.databaseName && dev.databaseName === t.databaseName) problems.push('test veritabanı geliştirme veritabanıyla aynı');
  if (!LOCAL_HOSTS.includes(t.host)) problems.push(`veritabanı bu bilgisayarda olmalı (bulunan sunucu: "${t.host}")`);
  if (path.resolve(t.storageDir) === path.resolve(dev.storageDir)) problems.push('test fotoğraf klasörü geliştirmeninkiyle aynı');
  if (problems.length > 0) throw new Error(`Test hedefi reddedildi: ${problems.join('; ')}.`);
}

/**
 * Bu süreci (ve açacağı alt süreçleri) test hedefine yönlendirir: Prisma, PhotoStorage ve `prisma` komutları ortamdaki
 * DATABASE_URL / STORAGE_DIR'i okur (backend `.env`'i yalnız tanımsız değişkenler için yükler).
 */
export function useTestTarget(): TestTarget {
  const t = testTarget();
  process.env.TEST_DATABASE_URL = t.databaseUrl;
  process.env.DATABASE_URL = t.databaseUrl;
  process.env.STORAGE_DIR = t.storageDir;
  return t;
}

/**
 * Yazmadan ÖNCE: bağlanılan veritabanı gerçekten test veritabanı mı (adresin yanlış yere çözülmesine karşı sunucuya sorulur),
 * fotoğraf klasörü test klasörü mü (işaret dosyası).
 */
export async function assertTestTarget(prisma: PrismaClient, t: TestTarget = testTarget()): Promise<void> {
  checkNames(t);
  const [row] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
  if (row?.name !== t.databaseName) {
    throw new Error(`Test hedefi reddedildi: bağlanılan veritabanı "${row?.name}", beklenen "${t.databaseName}".`);
  }
  if (path.resolve(process.env.STORAGE_DIR ?? '', '.') !== path.resolve(t.storageDir)) {
    throw new Error('Test hedefi reddedildi: STORAGE_DIR test fotoğraf klasörünü göstermiyor.');
  }
  if (!existsSync(path.join(t.storageDir, STORAGE_MARKER))) {
    throw new Error(`Test hedefi reddedildi: ${t.storageDir} içinde ${STORAGE_MARKER} yok (önce prepareTestTarget).`);
  }
}

/**
 * Test veritabanını hazırlar: yoksa açar, bütün migration'ları uygular (`prisma migrate deploy`), deneme hesaplarını ve
 * ayarları yükler (seed; tekrar çalışması güvenli). Fotoğraf klasörünü işaretiyle açar. Sonunda hedefi doğrular.
 * Tur başına bir kez (backend e2e: vitest globalSetup; arayüz testleri: test sunucusu açılırken).
 */
export async function prepareTestTarget(): Promise<TestTarget> {
  const t = useTestTarget();
  mkdirSync(t.storageDir, { recursive: true });
  writeFileSync(path.join(t.storageDir, STORAGE_MARKER), 'Sepotto test fotoğrafları. Testler silip yeniden yazar.\n');

  // Aynı sunucunun bakım veritabanına bağlanıp test veritabanını aç (aynı anda iki tur açmaya çalışırsa biri "zaten var" alır)
  const admin = new URL(t.databaseUrl);
  admin.pathname = '/postgres';
  admin.search = '';
  const server = new PrismaClient({ adapter: new PrismaPg({ connectionString: admin.toString() }) });
  try {
    const exists = await server.$queryRaw<unknown[]>`SELECT 1 FROM pg_database WHERE datname = ${t.databaseName}`;
    if (exists.length === 0) {
      try {
        // Ad checkNames'te yalnız [a-z0-9_] olarak doğrulandı; CREATE DATABASE parametre almaz
        await server.$executeRawUnsafe(`CREATE DATABASE "${t.databaseName}"`);
        console.log(`Test veritabanı açıldı: ${t.databaseName}`);
      } catch (e) {
        if (!/42P04|already exists/.test(String(e))) throw e; // 42P04: aynı anda başka tur açtı
      }
    }
  } finally {
    await server.$disconnect();
  }

  const run = (cmd: string) => execSync(cmd, { cwd: BACKEND_ROOT, env: process.env, stdio: ['ignore', 'ignore', 'inherit'] });
  run('pnpm exec prisma migrate deploy');
  run('pnpm exec prisma db seed');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: t.databaseUrl }) });
  try {
    await assertTestTarget(prisma, t);
  } finally {
    await prisma.$disconnect();
  }
  return t;
}
