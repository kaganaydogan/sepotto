/**
 * Arayüz testlerinin (Playwright, `apps/frontend/e2e/`) veritabanı hazırlığı. Playwright bunu kendisi çalıştırır:
 *
 *   tsx test/ui/ui-test-data.ts setup <tur klasörü> <sahip süreç>
 *        → yarıda kalmış ESKİ turların artıklarını siler (yalnız sahibi kapanmış turlar), bu tur için hesap + kategori kurar,
 *          <klasör>/run.json (hesaplar, şifre, kategoriler) ve deneme fotoğraflarını (foto.jpg, foto-2.jpg, karanlik.jpg,
 *          sahte.jpg) yazar
 *   tsx test/ui/ui-test-data.ts cleanup <tur klasörü>
 *        → YALNIZ bu turun kurduğu ve bu turun hesaplarının açtığı kayıtları siler
 *   tsx test/ui/ui-test-data.ts expire-reset <tur klasörü> <e-posta>
 *        → bu turun o hesabının şifre yenileme bağlantılarının süresini geçirir (30 dakika beklemeden "süresi doldu" denemesi)
 *   tsx test/ui/ui-test-data.ts seed-questions <tur klasörü> <ilan no> <soran e-posta> <cevaplı> <bekleyen>
 *        → bu turun ilanına, bu turun hesabından hazır soru yazar (karar #82). Arayüz testi sunucunun soru sınırlarına
 *          (adres başına 15 dk'da 20, üye başına saatte 10) takılmadan "Tüm soruları göster" ve satıcı kutusunu dener
 *
 * Neden ayrı betik: Hesap açmak gerçek akışta e-posta doğrulaması ister ve parola özeti backend'in işidir; testler bu
 * yüzden hesaplarını doğrudan veritabanına yazar. İlanlar ise testlerin içinde gerçek API'den kurulur.
 *
 * Güvenlik:
 *  - Yalnız TEST veritabanına ve `storage-test/` klasörüne yazar (`../test-target.ts`); ilk yazmadan önce bağlanılan
 *    veritabanının gerçekten test veritabanı olduğu sunucuya sorulur. Geliştirme verisi ve deneme ilanları etkilenmez.
 *  - Önekle toplu silme YOK. Her tur kendi kayıt dosyasını (`manifest.json`) daha HİÇBİR ŞEY yazmadan açar: bu turun
 *    e-postaları (tam adres), kurduğu hesap ve kategori kimlikleri. Temizlik yalnız bunlara ve bu hesapların açtığı ilan /
 *    kategorilere (işlem geçmişinden) dokunur. Benzer adlı başka kayıt ve aynı anda süren başka tur etkilenmez.
 *  - Yarıda kalmış tur (bilgisayar kapandı, süreç öldürüldü): sonraki tur, sahip süreci artık çalışmayan kayıt dosyalarını
 *    bulup onların kimlikleriyle temizler. Tur YAŞINA bakılmaz: sahibi çalışan tur ne kadar uzun sürerse sürsün silinmez.
 *    (Sahibinin süreç numarası başka bir sürece geçmişse tur artığı o süreç kapanana kadar test veritabanında kalır: güvenli yön.)
 *  - Kayıt dosyası yoksa ya da okunamıyor / kurallara uymuyorsa (yarım yazılmış, elle bozulmuş) HİÇBİR şey silinmez: neyin
 *    turun olduğu bilinmeden silmek başka kaydı götürebilirdi. Dosya her güncellemede bütün olarak yazılır (geçici dosya +
 *    yeniden adlandırma): okuyan süreç yarım dosya görmez.
 *  - Şifre her turda rastgele üretilir; tur klasörü git'e girmez (.gitignore) ve tur sonunda silinir.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import sharp from 'sharp';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { hashPassword } from '../../src/auth/password.js';
import { CATEGORY_AUDIT } from '../../src/categories/categories.service.js';
import { PhotoStorage } from '../../src/listings/photo-storage.js';
import { assertTestTarget, useTestTarget } from '../test-target.js';

/**
 * Hesaplar. İlk dördü oturumla testlerde kullanılır; geri kalanların her biri TEK bir testin hesabıdır
 * (durumu o testte değişir, başka test etkilenmesin):
 *   pending: giriş testinde "onay bekliyor" · applicant: onaylanır · applicantReject: reddedilir ·
 *   member: askıya alınır ve etkinleştirilir · reset: şifresi yenilenir · resetExpired: süresi geçmiş bağlantı ·
 *   favorer: misafirken kalbe basıp giriş yapar (favorites.spec.ts; ortak hesapların oturumu kapanmasın) ·
 *   guarded: moderatör, iki adımlı girişi kurar (iki-adimli-giris.spec.ts)
 */
type AccountKey =
  | 'owner'
  | 'other'
  | 'moderator'
  | 'admin'
  | 'pending'
  | 'applicant'
  | 'applicantReject'
  | 'member'
  | 'reset'
  | 'resetExpired'
  | 'favorer'
  | 'guarded';

/** run.json biçimi: frontend tarafı (`e2e/support/run-data.ts`) aynı alanları okur. */
interface UiTestRun {
  runId: string;
  password: string;
  accounts: Record<
    AccountKey,
    { email: string; firstName: string; lastName: string }
  >;
  /** Ana kategori ve alt kategorileri; her alt kategorinin kendi özel alanları var (dinamik alanlar) */
  category: {
    parentName: string;
    children: Record<
      'kitap' | 'telefon' | 'daire',
      { id: string; name: string }
    >;
  };
  /** Kayıt testinin kullanacağı, henüz var olmayan e-posta */
  registerEmail: string;
  /** Tur başında var olan ilan fotoğrafları (arayüz testlerinde istenmez) */
  otherPhotos: string[];
}

/**
 * Turun sahip olduğu kayıtlar (`manifest.json`). Temizlik yalnız bunlara bakar.
 *   emails: bu turun BÜTÜN e-postaları, tam adres (kurulan hesaplar + testlerin kayıt formunda kullandıkları)
 *   userIds / categoryIds: kurulumda açılanlar, açılır açılmaz yazılır (kategori kimlikleri turdan türetilir: `runCategoryId`)
 */
interface Manifest {
  runId: string;
  ownerPid: number;
  startedAt: string;
  emails: string[];
  userIds: string[];
  categoryIds: string[];
}

/**
 * Kurulumun açtığı kategorinin kimliği turdan türetilir (UUID sürüm 8, "özel biçim"): aidiyetin kanıtı kimliğin kendisidir.
 * Üst kategori bilgisi kanıt DEĞİLDİR (kategori sonradan başka köke taşınabilir); başka turun ya da elle açılmış bir kategorinin
 * kimliği bu turunkini tutmaz. Kayıt dosyası yazılamadan kalmış kategori de bu kimlikle bulunur (yarıda kalmış tur).
 */
const SETUP_CATEGORY_KEYS = ['root', 'kitap', 'telefon', 'daire'] as const;
function runCategoryId(runId: string, key: (typeof SETUP_CATEGORY_KEYS)[number]): string {
  const h = createHash('sha256').update(`sepotto-ui-test-category\0${runId}\0${key}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x80; // sürüm 8
  h[8] = (h[8]! & 0x3f) | 0x80; // RFC 9562 varyantı
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const target = useTestTarget();
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: target.databaseUrl }),
});

const [command, dirArg, extra, ...rest] = process.argv.slice(2);
try {
  if (!dirArg) throw usage();
  const dir = path.resolve(dirArg);
  await assertTestTarget(prisma, target); // ilk yazmadan önce
  if (command === 'setup' && extra) await setup(dir, Number(extra));
  else if (command === 'cleanup') await cleanupRunDir(dir);
  else if (command === 'expire-reset' && extra) await expireResetLinks(dir, extra);
  else if (command === 'seed-questions' && extra && rest.length === 3)
    await seedQuestions(dir, Number(extra), rest[0]!, Number(rest[1]), Number(rest[2]));
  else throw usage();
} finally {
  await prisma.$disconnect();
}

function usage() {
  return new Error(
    'Kullanım: ui-test-data.ts setup <tur klasörü> <sahip süreç> | cleanup <tur klasörü> | expire-reset <tur klasörü> <e-posta> | ' +
      'seed-questions <tur klasörü> <ilan no> <soran e-posta> <cevaplı> <bekleyen>',
  );
}

// Fonksiyon bildirimi (const değil): yukarıdaki ana kod dosya yüklenirken çalışır, bunlar o anda hazır olmalı
function manifestPath(dir: string) {
  return path.join(dir, 'manifest.json');
}
function saveManifest(dir: string, m: Manifest) {
  return writeFileAtomic(manifestPath(dir), JSON.stringify(m, null, 2));
}

/**
 * Dosyayı bütün olarak yazar: önce aynı klasörde geçici dosya, sonra tek adımda yeniden adlandırma. Süreç yazarken ölürse eski
 * hâli (ya da hiç dosya) kalır, yarım JSON kalmaz. Windows'ta hedefi o an okuyan süreç adlandırmayı kısa süre engelleyebilir:
 * birkaç kez yeniden denenir.
 */
async function writeFileAtomic(file: string, content: string) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, content);
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(tmp, file);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 10 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) {
        await rm(tmp, { force: true });
        throw e;
      }
      await sleep(25 * (attempt + 1));
    }
  }
}

type ManifestRead = { state: 'missing' } | { state: 'invalid'; reason: string } | { state: 'ok'; manifest: Manifest };

/**
 * Kayıt dosyasını okur ve kurallarına göre denetler. Silinecek her şey buradan geldiği için yalnız bu turun biçimine uyan
 * kayıt dosyası geçerlidir: tur kimliği klasörün adı, e-postalar `ui-test-<tur>-…@sepotto.test`, kimlikler UUID.
 */
async function readManifest(dir: string): Promise<ManifestRead> {
  let text: string;
  try {
    text = await readFile(manifestPath(dir), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing' };
    return { state: 'invalid', reason: `okunamadı (${(e as NodeJS.ErrnoException).code ?? 'bilinmeyen hata'})` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { state: 'invalid', reason: 'JSON değil (yarım ya da bozuk)' };
  }
  const reason = manifestProblem(raw, path.basename(dir));
  return reason ? { state: 'invalid', reason } : { state: 'ok', manifest: raw as Manifest };
}

function manifestProblem(raw: unknown, dirName: string): string | null {
  // Fonksiyonun içinde: modül düzeyindeki const, yukarıdaki ana kod çalışırken henüz tanımlı olmazdı
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'nesne değil';
  const m = raw as Record<string, unknown>;
  if (typeof m.runId !== 'string' || !/^[a-z0-9]{8}$/.test(m.runId) || m.runId !== dirName) return 'tur kimliği klasörün adı değil';
  if (typeof m.ownerPid !== 'number' || !Number.isInteger(m.ownerPid) || m.ownerPid <= 0) return 'sahip süreç numarası geçersiz';
  if (typeof m.startedAt !== 'string' || Number.isNaN(Date.parse(m.startedAt))) return 'başlangıç zamanı geçersiz';
  const own = new RegExp(`^ui-test-${m.runId}-[a-z0-9-]+@sepotto\\.test$`);
  if (!Array.isArray(m.emails) || !m.emails.every((e) => typeof e === 'string' && own.test(e))) return 'e-postalar bu turun değil';
  for (const key of ['userIds', 'categoryIds'] as const) {
    const ids = m[key];
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string' && uuid.test(id))) return `${key} geçersiz`;
  }
  return null;
}

async function setup(dir: string, ownerPid: number) {
  if (!Number.isInteger(ownerPid) || ownerPid <= 0) throw usage();
  await cleanupStaleRuns(dir);

  const runId = path.basename(dir);
  if (!/^[a-z0-9]{8}$/.test(runId)) throw new Error(`Tur klasörünün adı tur kimliği olmalı (bulunan: "${runId}")`);
  const email = (name: string) => `ui-test-${runId}-${name}@sepotto.test`;
  // En az 8 karakter, harf ve rakam (kayıt kuralı); her turda farklı
  const password = `Ui${randomBytes(9).toString('base64url')}7`;

  const accounts: UiTestRun['accounts'] = {
    owner: { email: email('sahip'), firstName: 'Ayla', lastName: 'Sınar' },
    other: { email: email('baska'), firstName: 'Kerem', lastName: 'Öztürk' },
    moderator: {
      email: email('moderator'),
      firstName: 'Deniz',
      lastName: 'Çelik',
    },
    admin: {
      email: email('yonetici'),
      firstName: 'Selim',
      lastName: 'Yıldırım',
    },
    pending: { email: email('bekleyen'), firstName: 'Ece', lastName: 'Güneş' },
    applicant: {
      email: email('basvuru'),
      firstName: 'Mert',
      lastName: 'Aksoy',
    },
    applicantReject: {
      email: email('basvuru-ret'),
      firstName: 'Zeynep',
      lastName: 'Karaca',
    },
    member: { email: email('uye'), firstName: 'Burak', lastName: 'Tunç' },
    reset: { email: email('sifre'), firstName: 'Elif', lastName: 'Demir' },
    resetExpired: {
      email: email('sifre-sure'),
      firstName: 'Okan',
      lastName: 'Erdem',
    },
    favorer: { email: email('favori'), firstName: 'Deniz', lastName: 'Akın' },
    guarded: { email: email('korumali'), firstName: 'Selin', lastName: 'Arıkan' },
  };
  // Kayıt testleri bu adresleri formdan açar (auth.spec.ts: kayıt + "şifreler uyuşmuyor"; ana-senaryo.spec.ts: satıcı ve alıcı); temizlik onları da tam adresle bulur
  const registerEmail = email('kayit');
  const formEmails = [registerEmail, email('uyusmaz'), email('eski-surum'), email('ana-satici'), email('ana-alici')];

  const manifest: Manifest = {
    runId,
    ownerPid,
    startedAt: new Date().toISOString(),
    emails: [...Object.values(accounts).map((a) => a.email), ...formEmails],
    userIds: [],
    categoryIds: [],
  };
  // Bu adresler bu turundur: önceden var olan bir hesap (ne kadar olası olmasa da) turun sanılıp silinmesin
  const taken = await prisma.user.count({ where: { email: { in: manifest.emails } } });
  if (taken > 0) throw new Error(`Tur ${runId}: e-postalardan biri zaten kayıtlı; tur kimliği çakıştı, yeniden çalıştırın.`);
  // Kayıt dosyası İLK yazmadan önce: kurulum yarıda kalsa da sonraki tur neyi sileceğini bilir
  await mkdir(dir, { recursive: true });
  await saveManifest(dir, manifest);

  const passwordHash = await hashPassword(password);
  const roles: Record<AccountKey, 'MEMBER' | 'MODERATOR' | 'ADMIN'> = {
    owner: 'MEMBER',
    other: 'MEMBER',
    moderator: 'MODERATOR',
    admin: 'ADMIN',
    pending: 'MEMBER',
    applicant: 'MEMBER',
    applicantReject: 'MEMBER',
    member: 'MEMBER',
    reset: 'MEMBER',
    resetExpired: 'MEMBER',
    favorer: 'MEMBER',
    guarded: 'MODERATOR',
  };
  const pending: AccountKey[] = ['pending', 'applicant', 'applicantReject'];
  for (const [key, a] of Object.entries(accounts) as [
    AccountKey,
    (typeof accounts)['owner'],
  ][]) {
    const user = await prisma.user.create({
      data: {
        ...a,
        passwordHash,
        role: roles[key],
        status: pending.includes(key) ? 'PENDING' : 'ACTIVE',
        // Aktif hesaplar e-postasını doğrulamış üyedir (satıcı rozeti buna bakar, karar #81)
        emailVerifiedAt: pending.includes(key) ? null : new Date(),
      },
      select: { id: true },
    });
    manifest.userIds.push(user.id);
  }
  await saveManifest(dir, manifest);

  // Kendi kategorisi: seed kategorileri yöneticinin elinde değişebilir, testler onlara bağlı kalmasın
  // Alanlar seed'deki gerçek kategorilere benzer: seçim (zorunlu), sayı (zorunlu), evet/hayır (isteğe bağlı)
  const parent = await prisma.category.create({
    data: { id: runCategoryId(runId, 'root'), name: `UI Test ${runId}`, sortOrder: 999 },
  });
  manifest.categoryIds.push(parent.id);
  await saveManifest(dir, manifest);
  const child = async (
    key: (typeof SETUP_CATEGORY_KEYS)[number],
    name: string,
    sortOrder: number,
    fields: Prisma.CategoryFieldCreateWithoutCategoryInput[] = [],
    maxInstallments: number | null = null,
  ) => {
    const c = await prisma.category.create({
      data: {
        id: runCategoryId(runId, key),
        name,
        sortOrder,
        parentId: parent.id,
        maxInstallments,
        fields: { create: fields },
      },
    });
    manifest.categoryIds.push(c.id);
    await saveManifest(dir, manifest);
    return c;
  };
  const kitap = await child('kitap', 'Kitap', 0);
  const telefon = await child('telefon', 'Telefon', 1, [
    // Telefona özel zorunlu seçenek alanı. (karar #69'dan önce "Ürün durumu" idi; o artık her ilanın ortak alanı, karar #69)
    {
      key: 'hafiza',
      label: 'Hafıza',
      type: 'SELECT',
      required: true,
      options: ['64 GB', '128 GB', '256 GB'],
      sortOrder: 0,
    },
    { key: 'garanti', label: 'Garantisi var', type: 'BOOLEAN', sortOrder: 1 },
    // Seed'deki Telefon gibi: kredi kartına taksit yapılamaz (BDDK, karar #81)
  ], 0);
  const daire = await child('daire', 'Kiralık Daire', 2, [
    {
      key: 'oda',
      label: 'Oda sayısı',
      type: 'NUMBER',
      required: true,
      sortOrder: 0,
    },
    { key: 'esyali', label: 'Eşyalı', type: 'BOOLEAN', sortOrder: 1 },
  ]);

  const run: UiTestRun = {
    runId,
    password,
    accounts,
    category: {
      parentName: parent.name,
      children: {
        kitap: { id: kitap.id, name: kitap.name },
        telefon: { id: telefon.id, name: telefon.name },
        daire: { id: daire.id, name: daire.name },
      },
    },
    registerEmail,
    otherPhotos: (await prisma.listingPhoto.findMany({ where: { listing: { status: 'PUBLISHED' } }, select: { id: true } })).map((p) => p.id),
  };
  await writeFileAtomic(path.join(dir, 'run.json'), JSON.stringify(run, null, 2));

  // İlan fotoğrafları: iki farklı gerçek JPEG (sıra/kapak testinde ayırt edilsin) ve içi fotoğraf olmayan bir
  // ".jpg" (yükleme hattı içeriğe bakar, uzantıya ve tarayıcının bildirdiği türe güvenmez)
  const photo = (from: string, to: string) =>
    sharp(
      Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">
        <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
        <rect width="800" height="600" fill="url(#g)"/><circle cx="560" cy="220" r="120" fill="#fbbf24"/></svg>`),
    )
      .jpeg({ quality: 80 })
      .toBuffer();
  await writeFile(
    path.join(dir, 'foto.jpg'),
    await photo('#1e3a8a', '#60a5fa'),
  );
  await writeFile(
    path.join(dir, 'foto-2.jpg'),
    await photo('#065f46', '#34d399'),
  );
  // Fotoğraf kalite uyarısı: hem karanlık hem küçük (420×320)
  await writeFile(
    path.join(dir, 'karanlik.jpg'),
    await sharp({ create: { width: 420, height: 320, channels: 3, background: '#141414' } }).jpeg({ quality: 80 }).toBuffer(),
  );
  await writeFile(
    path.join(dir, 'sahte.jpg'),
    'Bu bir fotoğraf değil, yalnız uzantısı .jpg olan bir metin dosyası.',
  );
  console.log(`Arayüz testi verisi hazır (tur ${runId}, veritabanı ${target.databaseName}).`);
}

/**
 * Sahibi artık çalışmayan turların artıkları. Çalışan başka bir tura (ne kadar eski olursa olsun) dokunulmaz. Kayıt dosyası
 * olmayan klasör (tur şu an kuruluyor olabilir) ve bozuk kayıt dosyası olan klasör olduğu gibi bırakılır.
 */
async function cleanupStaleRuns(currentDir: string) {
  const root = path.dirname(currentDir);
  if (!existsSync(root)) return;
  for (const name of await readdir(root)) {
    const dir = path.join(root, name);
    if (dir === currentDir || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) continue;
    const read = await readManifest(dir);
    if (read.state === 'missing') continue;
    if (read.state === 'invalid') {
      console.warn(`Tur ${name}: kayıt dosyası ${read.reason}; hiçbir şey silinmedi (klasörü elle inceleyin).`);
      continue;
    }
    if (isAlive(read.manifest.ownerPid)) continue;
    try {
      await cleanupRun(read.manifest);
    } catch (e) {
      console.warn(`${(e as Error).message} (klasör yerinde bırakıldı)`);
      continue;
    }
    await rm(dir, { recursive: true, force: true });
    console.log(`Yarıda kalmış tur temizlendi: ${name}`);
  }
}

/**
 * Temizliğin yeniden denenebilirliğini sınayan hata noktası. YALNIZ `ui-test-data.e2e-spec.ts` açar (`UI_TEST_DATA_FAULT`); bir
 * yazma/silme işlemi yapmaz, yalnız o noktada hata fırlatır (ör. Windows'un kilitlediği bir dosya gibi).
 */
function injectedFault(point: 'after-first-photo-dir') {
  if (process.env.UI_TEST_DATA_FAULT === point) throw new Error(`Deneme hatası (${point}): temizlik yarıda kesildi.`);
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0); // sinyal göndermez, yalnız sürecin varlığına bakar
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Turun sonu: kayıt dosyası geçerliyse turun verisini siler, SONRA turun klasörünü kaldırır (klasörü yalnız burası kaldırır,
 * Playwright'ın tur sonu kaldırmaz). Kayıt dosyası yoksa ya da bozuksa, kimliklerden biri bu turun değilse hiçbir şey silinmez,
 * klasör incelenmek üzere yerinde kalır.
 */
async function cleanupRunDir(dir: string) {
  const read = await readManifest(dir);
  if (read.state === 'missing') {
    // Kurulum hiç başlamadı (kayıt dosyası ilk yazmadan önce açılır): veritabanında silinecek bir şey yok, klasör de bırakılır
    console.warn(`Tur ${path.basename(dir)}: kayıt dosyası yok; hiçbir şey silinmedi.`);
    return;
  }
  if (read.state === 'invalid') {
    throw new Error(`Tur ${path.basename(dir)}: kayıt dosyası ${read.reason}; temizlik yapılmadı.`);
  }
  await cleanupRun(read.manifest);
  await rm(dir, { recursive: true, force: true });
}

/**
 * Silinecek kayıtların bu turca OLUŞTURULDUĞU kanıtlanır; kanıtlanamayan bir şey varsa İLK silmeden önce durulur.
 *   Hesap: e-postası bu turun tam adreslerinden biri.
 *   Kategori: kimliği turdan türetilmiş (kurulum, `runCategoryId`) ya da işlem geçmişinde bu turun bir hesabı "açtı" diye yazıyor
 *   (yöneticinin arayüzden açtığı). Şu anki üst kategori kanıt sayılmaz.
 * Kayıt dosyasında kanıtlanamayan bir kimlik (başka turun, gerçek bir hesabın ya da kategorinin) varsa durulur. Silinecek
 * kategorilerin altında başka birinin kategorisi ya da ilanı varsa da durulur: silme onları kopartırdı (ON DELETE SET NULL).
 * Veritabanında artık olmayan kimlik (zaten silinmiş) sorun değildir.
 */
async function verifiedRunRecords(m: Manifest): Promise<{ userIds: string[]; categoryIds: string[] }> {
  const stop = (what: string) => new Error(`Tur ${m.runId}: ${what}; hiçbir şey silinmedi.`);
  const listed = await prisma.user.findMany({ where: { id: { in: m.userIds } }, select: { id: true, email: true } });
  const foreignUser = listed.find((u) => !m.emails.includes(u.email));
  if (foreignUser) throw stop(`kayıt dosyasındaki hesap ${foreignUser.id} bu turun değil`);
  const byEmail = await prisma.user.findMany({ where: { email: { in: m.emails } }, select: { id: true } });
  const userIds = [...new Set([...listed.map((u) => u.id), ...byEmail.map((u) => u.id)])];

  const created = await prisma.auditLog.findMany({
    where: { actorId: { in: userIds }, action: CATEGORY_AUDIT.CREATE },
    select: { targetId: true },
  });
  const owned = new Set<string>([...SETUP_CATEGORY_KEYS.map((k) => runCategoryId(m.runId, k)), ...created.map((a) => a.targetId)]);
  const foreignListed = m.categoryIds.find((id) => !owned.has(id));
  if (foreignListed) throw stop(`kayıt dosyasındaki kategori ${foreignListed} bu turca açılmadı`);
  const categoryIds = (await prisma.category.findMany({ where: { id: { in: [...owned] } }, select: { id: true } })).map((c) => c.id);

  const strayChild = await prisma.category.findFirst({
    where: { parentId: { in: categoryIds }, id: { notIn: categoryIds } },
    select: { id: true },
  });
  if (strayChild) throw stop(`turun kategorisinin altında bu turca açılmamış kategori ${strayChild.id} var`);
  const strayListing = await prisma.listing.findFirst({
    where: { categoryId: { in: categoryIds }, ownerId: { notIn: userIds } },
    select: { id: true },
  });
  if (strayListing) throw stop(`turun kategorisinde başka bir hesabın ilanı ${strayListing.id} var`);
  return { userIds, categoryIds };
}

/**
 * Yalnız turun DOĞRULANMIŞ kimlikleri: hesaplar, bu hesapların ilanları, turca açıldığı kanıtlanmış kategoriler.
 * Yeniden denenebilir: silinecek her şey önce hesaplanır; sonra DOSYALAR silinir, onları bulduran kayıtlar (ilan, işlem geçmişi)
 * yerinde dururken; en son veritabanı kayıtları TEK transaction'da (ya hepsi ya hiçbiri). Bir adım hata verirse (ör. Windows'un
 * kilitlediği dosya) kayıtlar yerinde kalır, tur klasörü kalkmaz (`cleanupRunDir`), sonraki deneme aynı listeyi yeniden çıkarır;
 * zaten silinmiş klasör sorun değildir (`force`).
 */
async function cleanupRun(m: Manifest) {
  const verified = await verifiedRunRecords(m); // ilk silmeden önce
  const userIds = verified.userIds;
  const listings = await prisma.listing.findMany({
    where: { ownerId: { in: userIds } },
    select: { id: true },
  });
  const listingIds = listings.map((l) => l.id);
  const categoryIds = verified.categoryIds;
  // Turun yöneticisinin ekrandan açtığı roller (karar #104): yerleşik rol ve başka hesabın taşıdığı rol silinmez
  const roles = await prisma.auditLog.findMany({
    where: { actorId: { in: userIds }, action: 'role.create' },
    select: { targetId: true },
  });
  const roleIds = roles.map((r) => r.targetId);
  // Değerlendirmeler (karar #87) sipariş satırıyla silinir; fotoğraf klasörleri `reviews/<değerlendirme>/`
  const reviews = await prisma.review.findMany({
    where: { OR: [{ authorId: { in: userIds } }, { sellerId: { in: userIds } }, { listingId: { in: listingIds } }] },
    select: { id: true },
  });

  // 1) Dosyalar (fotoğraflar ve bekleyen fotoğraflar `listings/<ilan>/` altında, değerlendirme fotoğrafları `reviews/<id>/`)
  const storage = new PhotoStorage();
  for (const r of reviews) await rm(path.join(storage.root, 'reviews', r.id), { recursive: true, force: true });
  for (const id of listingIds) {
    await rm(path.join(storage.root, 'listings', id), {
      recursive: true,
      force: true,
    });
    injectedFault('after-first-photo-dir');
  }

  // 2) Kayıtlar tek transaction'da. Kendiliğinden silinmeyen bağlar önce (siparişler, konuşmalar, şikâyetler: şikâyet eden ya da
  // şikâyet edilen turun hesabıysa da). Fotoğraf, bekleyen fotoğraf ve durum geçmişi ilanla; oturum, başvuru ve bildirim kullanıcıyla birlikte silinir
  // (cascade). Kategoriler yalnız doğrulanmış kimliklerle (üst kategoriye göre toplu silme yok); özel alanları cascade.
  await prisma.$transaction([
    prisma.message.deleteMany({ where: { senderId: { in: userIds } } }),
    prisma.conversation.deleteMany({
      where: {
        OR: [
          { listingId: { in: listingIds } },
          { buyerId: { in: userIds } },
          { sellerId: { in: userIds } },
        ],
      },
    }),
    prisma.report.deleteMany({
      where: {
        OR: [{ listingId: { in: listingIds } }, { reporterId: { in: userIds } }, { reportedUserId: { in: userIds } }],
      },
    }),
    prisma.auditLog.deleteMany({
      where: {
        OR: [
          { actorId: { in: userIds } },
          { targetId: { in: [...listingIds, ...userIds, ...categoryIds, ...roleIds] } },
        ],
      },
    }),
    // Siparişler ilana ve kullanıcıya silinmeyen bağla bağlı: önce onlar (paket, satır ve geçmiş siparişle birlikte silinir).
    // Turun hesaplarının aldığı ya da sattığı siparişler; turun ilanına verilmiş başka bir sipariş de ilanı tutar.
    prisma.order.deleteMany({
      where: {
        OR: [
          { buyerId: { in: userIds } },
          { packages: { some: { sellerId: { in: userIds } } } },
          { packages: { some: { items: { some: { listingId: { in: listingIds } } } } } },
        ],
      },
    }),
    prisma.listing.deleteMany({ where: { id: { in: listingIds } } }),
    prisma.user.deleteMany({ where: { id: { in: userIds } } }),
    prisma.staffRole.deleteMany({ where: { id: { in: roleIds }, builtIn: false, users: { none: {} } } }),
    prisma.category.deleteMany({ where: { id: { in: categoryIds } } }),
  ]);

  if (userIds.length || categoryIds.length) {
    console.log(
      `Arayüz testi verisi silindi (tur ${m.runId}): ${userIds.length} hesap, ${listingIds.length} ilan, ${categoryIds.length} kategori.`,
    );
  }
}

/**
 * Bağlantının süresi doldu denemesi: test hesabının kullanılmamış bağlantılarının bitiş zamanı bir dakika öncesine
 * çekilir. Yalnız BU turun hesaplarına dokunur.
 */
async function expireResetLinks(dir: string, email: string) {
  const read = await readManifest(dir);
  if (read.state !== 'ok' || !read.manifest.emails.includes(email)) {
    throw new Error(`Yalnız bu turun hesapları kullanılabilir (${email} turun kayıt dosyasında yok).`);
  }
  const { count } = await prisma.passwordResetToken.updateMany({
    where: { user: { email }, usedAt: null },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });
  if (count === 0) throw new Error(`${email} için kullanılmamış bağlantı yok.`);
}

/**
 * Hazır sorular (karar #82): ilan ve soran BU turun olmalı. Cevaplılar sırayla eskiden yeniye cevaplanmış sayılır
 * ("Hazır soru 1" en eski); metinler sunucu kurallarına uyar (10–500 karakter, iletişim bilgisi yok).
 */
async function seedQuestions(dir: string, listingNumber: number, askerEmail: string, answered: number, pending: number) {
  const read = await readManifest(dir);
  if (read.state !== 'ok' || !read.manifest.emails.includes(askerEmail)) {
    throw new Error(`Yalnız bu turun hesapları kullanılabilir (${askerEmail} turun kayıt dosyasında yok).`);
  }
  const counts = [answered, pending];
  if (!counts.every((n) => Number.isInteger(n) && n >= 0 && n <= 50)) throw new Error('Soru sayısı 0–50 olmalı.');
  const listing = await prisma.listing.findFirst({
    // Sahiplik e-postayla (temizlikteki gibi): kayıt dosyasındaki kimlik listesi tek başına kanıt sayılmaz
    where: { number: listingNumber, owner: { email: { in: read.manifest.emails } } },
    select: { id: true },
  });
  if (!listing) throw new Error(`${listingNumber} numaralı ilan bu turun değil.`);
  const asker = await prisma.user.findUniqueOrThrow({ where: { email: askerEmail }, select: { id: true } });
  const base = Date.now() - 24 * 60 * 60_000;
  await prisma.listingQuestion.createMany({
    data: [
      ...Array.from({ length: answered }, (_, i) => ({
        listingId: listing.id,
        askerId: asker.id,
        text: `Hazır soru ${i + 1}: ürün hakkında bilgi verir misiniz?`,
        status: 'ANSWERED' as const,
        answer: `Hazır cevap ${i + 1}: elbette, ürün açıklamadaki gibidir.`,
        createdAt: new Date(base + i * 60_000),
        answeredAt: new Date(base + i * 60_000 + 30_000),
      })),
      ...Array.from({ length: pending }, (_, i) => ({
        listingId: listing.id,
        askerId: asker.id,
        text: `Bekleyen soru ${i + 1}: kargoya ne zaman verirsiniz?`,
        status: 'PENDING' as const,
        createdAt: new Date(base + (answered + i) * 60_000),
      })),
    ],
  });
}
