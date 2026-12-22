/**
 * Testlerin veritabanı ve fotoğraf klasörü (karar #72): backend e2e testleri (`pnpm test:e2e`) ve arayüz
 * testleri (`pnpm test:ui`: test sunucusu, veri kurulumu, temizlik) GELİŞTİRME verisine hiç dokunmaz. Hepsi aynı hedefi kullanır:
 *
 *   veritabanı: geliştirme veritabanının adı + `_test` (ör. `sepotto_test`), aynı PostgreSQL sunucusunda
 *               (CI gibi ortamlarda `TEST_DATABASE_URL` ile verilebilir; adı yine `_test` ile bitmeli)
 *   fotoğraflar: depo kökünde `storage-test/` (git'e girmez)
 *
 * Geliştirme hedefinin kimliği (veritabanı ve fotoğraf klasörü) test ortamı UYGULANMADAN ÖNCE belirlenir: `.env` ve o anki
 * ortam değişkenleri (ikisi farklıysa ikisi de geliştirme sayılır). Uygulanınca (`useTestTarget`, vitest yapılandırması)
 * DATABASE_URL artık test adresini gösterir; geliştirme kimliği alt süreçlere `SEPOTTO_TEST_TARGET` ile taşınır, böylece hiçbir
 * süreç test adresini "geliştirme" sanıp denetimi boşa düşürmez. Bu değişken bozuk ya da tutarsızsa hedef reddedilir.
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
/** Test hedefi uygulanmış sürecin işareti; içinde test veritabanının ve geliştirme hedeflerinin kimliği (adres/parola yok) */
export const APPLIED_VAR = 'SEPOTTO_TEST_TARGET';
/** Test hedefinin prisma yapılandırması: `.env` okumaz, yalnız uygulanmış test adresiyle çalışır */
const PRISMA_TEST_CONFIG = 'test/prisma.test.config.ts';

export interface TestTarget {
  databaseUrl: string;
  databaseName: string;
  host: string;
  storageDir: string;
  /** Geliştirme hedefleri (kimlik: "sunucu:port/ad" ve klasör yolu); test hedefi bunların hiçbiri olamaz */
  dev: { databases: string[]; storageDirs: string[] };
}

/** Planın girdileri: süreçten okunur, birim testinde elle verilir */
export interface TargetInputs {
  /** `apps/backend/.env` (yoksa null) */
  envFile: Record<string, string | undefined> | null;
  env: Record<string, string | undefined>;
  backendRoot: string;
}

interface AppliedMarker {
  database: string;
  devDatabases: string[];
  devStorageDirs: string[];
}

const databaseNameOf = (url: URL) => decodeURIComponent(url.pathname.replace(/^\//, ''));
const isLocal = (host: string) => LOCAL_HOSTS.includes(host);
/** Aynı sunucudaki aynı veritabanı aynı kimliği alır (localhost = 127.0.0.1, port yazılmadıysa 5432) */
function databaseKey(url: URL): string {
  const host = isLocal(url.hostname) ? 'local' : url.hostname.toLowerCase();
  return `${host}:${url.port || '5432'}/${databaseNameOf(url)}`;
}
function parseUrl(value: string, what: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new Error(`Test hedefi reddedildi: ${what} okunamadı.`);
  }
}
/** a, b'nin kendisi ya da içinde mi? */
function isSameOrInside(a: string, b: string) {
  const rel = path.relative(b, a);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Test hedefini hesaplar (bağlanmaz, yazmaz). Kural dışı bir şey varsa hata atar. */
export function planTestTarget({ envFile, env, backendRoot }: TargetInputs): TestTarget {
  const storageDir = path.resolve(backendRoot, '../../storage-test');
  const defaultDevStorage = path.resolve(backendRoot, '../../storage');

  // 1) Geliştirme kimliği: uygulanmış süreçte işaretten, değilse .env + ortamdan (test ortamı henüz uygulanmadı)
  let devDatabases: string[];
  let devStorageDirs: string[];
  let marker: AppliedMarker | null = null;
  if (env[APPLIED_VAR] !== undefined) {
    marker = parseMarker(env[APPLIED_VAR]);
    devDatabases = marker.devDatabases;
    devStorageDirs = marker.devStorageDirs;
  } else {
    const urls = [envFile?.DATABASE_URL, env.DATABASE_URL].filter((u): u is string => !!u);
    devDatabases = [...new Set(urls.map((u) => databaseKey(parseUrl(u, 'geliştirme veritabanı adresi'))))];
    const dirs = [envFile?.STORAGE_DIR, env.STORAGE_DIR].filter((d): d is string => !!d).map((d) => path.resolve(backendRoot, d));
    devStorageDirs = [...new Set([defaultDevStorage, ...dirs])];
  }

  // 2) Test adresi: açıkça verildiyse o, yoksa geliştirme adresinden türetilir
  let url: URL;
  if (env.TEST_DATABASE_URL) {
    url = parseUrl(env.TEST_DATABASE_URL, 'TEST_DATABASE_URL');
  } else {
    if (marker) throw new Error('Test hedefi reddedildi: test ortamı uygulanmış ama TEST_DATABASE_URL yok.');
    const dev = envFile?.DATABASE_URL ?? env.DATABASE_URL;
    if (!dev) throw new Error('DATABASE_URL tanımlı değil: test veritabanının adresi ondan türetilir (apps/backend/.env).');
    url = parseUrl(dev, 'DATABASE_URL');
    url.pathname = `/${databaseNameOf(url)}_test`;
  }
  const target: TestTarget = {
    databaseUrl: url.toString(),
    databaseName: databaseNameOf(url),
    host: url.hostname,
    storageDir,
    dev: { databases: devDatabases, storageDirs: devStorageDirs },
  };

  // 3) Kurallar
  const problems: string[] = [];
  if (!/^[a-z0-9_]+_test$/.test(target.databaseName)) problems.push(`veritabanı adı "_test" ile bitmeli (bulunan: "${target.databaseName}")`);
  if (!isLocal(target.host)) problems.push(`veritabanı bu bilgisayarda olmalı (bulunan sunucu: "${target.host}")`);
  if (devDatabases.includes(databaseKey(url))) problems.push('test veritabanı geliştirme veritabanıyla aynı');
  if (devStorageDirs.some((d) => isSameOrInside(storageDir, d) || isSameOrInside(d, storageDir))) {
    problems.push('test fotoğraf klasörü geliştirmeninkiyle aynı ya da iç içe');
  }
  // Uygulanmış süreçte ortam sonradan değiştirildiyse (başka test adresi) işaret ona ait değildir
  if (marker && marker.database !== databaseKey(url)) problems.push('test ortamının işareti bu test veritabanına ait değil');
  if (marker && (env.DATABASE_URL !== target.databaseUrl || path.resolve(env.STORAGE_DIR ?? '') !== storageDir)) {
    problems.push('test ortamı uygulanmış ama DATABASE_URL / STORAGE_DIR test hedefini göstermiyor');
  }
  if (problems.length > 0) throw new Error(`Test hedefi reddedildi: ${problems.join('; ')}.`);
  return target;
}

function parseMarker(value: string | undefined): AppliedMarker {
  try {
    const m = JSON.parse(value ?? '') as Partial<AppliedMarker>;
    const strings = (a: unknown) => Array.isArray(a) && a.every((s) => typeof s === 'string');
    if (typeof m.database === 'string' && strings(m.devDatabases) && strings(m.devStorageDirs) && m.devStorageDirs!.length > 0) {
      return m as AppliedMarker;
    }
  } catch {
    // aşağıda reddedilir
  }
  throw new Error(`Test hedefi reddedildi: ${APPLIED_VAR} bozuk (geliştirme hedefi bilinmeden yazılmaz).`);
}

/** Test hedefini gösteren ortam değişkenleri: süreç (`useTestTarget`) ve alt süreçler (vitest çalışanları) bunu alır */
export function testEnv(t: TestTarget): Record<string, string> {
  const marker: AppliedMarker = {
    database: databaseKey(new URL(t.databaseUrl)),
    devDatabases: t.dev.databases,
    devStorageDirs: t.dev.storageDirs,
  };
  return {
    DATABASE_URL: t.databaseUrl,
    TEST_DATABASE_URL: t.databaseUrl,
    STORAGE_DIR: t.storageDir,
    [APPLIED_VAR]: JSON.stringify(marker),
  };
}

/** `.env` dosyasındaki değerler (yoksa null). */
function readEnvFile(): Record<string, string | undefined> | null {
  return existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : null;
}

/** Bu sürecin test hedefi (bağlanmaz, yazmaz). */
export function testTarget(): TestTarget {
  return planTestTarget({ envFile: readEnvFile(), env: process.env, backendRoot: BACKEND_ROOT });
}

/**
 * Bu süreci (ve açacağı alt süreçleri) test hedefine yönlendirir: Prisma, PhotoStorage ve `prisma` komutları ortamdaki
 * DATABASE_URL / STORAGE_DIR'i okur (backend `.env`'i yalnız tanımsız değişkenler için yükler).
 */
export function useTestTarget(): TestTarget {
  const t = testTarget();
  Object.assign(process.env, testEnv(t));
  return t;
}

/**
 * Yazmadan ÖNCE: bağlanılan veritabanı gerçekten test veritabanı mı (adresin yanlış yere çözülmesine karşı sunucuya sorulur),
 * fotoğraf klasörü test klasörü mü (işaret dosyası).
 */
export async function assertTestTarget(prisma: PrismaClient, t: TestTarget = testTarget()): Promise<void> {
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

async function assertWithClient(t: TestTarget) {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: t.databaseUrl }) });
  try {
    await assertTestTarget(prisma, t);
  } finally {
    await prisma.$disconnect();
  }
}

/**
 * Test veritabanını hazırlar: yoksa açar, hedefi DOĞRULAR, sonra bütün migration'ları uygular (`prisma migrate deploy`) ve
 * deneme hesaplarını ve ayarları yükler (seed; tekrar çalışması güvenli). Migration ve seed `.env` okumayan test yapılandırmasıyla
 * (`test/prisma.test.config.ts`) ve doğrulanmış adresle çalışır; seed ayrıca bağlandığı veritabanının adını kendisi denetler.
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
        // Ad planTestTarget'ta yalnız [a-z0-9_] olarak doğrulandı; CREATE DATABASE parametre almaz
        await server.$executeRawUnsafe(`CREATE DATABASE "${t.databaseName}"`);
        console.log(`Test veritabanı açıldı: ${t.databaseName}`);
      } catch (e) {
        if (!/42P04|already exists/.test(String(e))) throw e; // 42P04: aynı anda başka tur açtı
      }
    }
    // Karar #94 · işlem geçmişi değişmez; testler kendi kayıtlarını temizleyebilsin diye YALNIZ test veritabanında bakım izni
    await server.$executeRawUnsafe(`ALTER DATABASE "${t.databaseName}" SET sepotto.audit_maintenance = 'on'`);
  } finally {
    await server.$disconnect();
  }

  // Migration ve seed veritabanına YAZAR: önce bağlanılan veritabanı sunucuya sorulur
  await assertWithClient(t);
  const run = (cmd: string, extraEnv: Record<string, string> = {}) =>
    execSync(cmd, { cwd: BACKEND_ROOT, env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'ignore', 'inherit'] });
  run(`pnpm exec prisma migrate deploy --config ${PRISMA_TEST_CONFIG}`);
  run(`pnpm exec prisma db seed --config ${PRISMA_TEST_CONFIG}`, { SEED_EXPECT_DATABASE: t.databaseName });
  await assertWithClient(t);
  return t;
}
