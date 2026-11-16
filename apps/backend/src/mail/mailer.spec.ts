import { Logger } from '@nestjs/common';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ConsoleMailer, OutboxMailer, createMailer, isLocalWebUrl } from './mailer.js';
import { errorText } from '../auth/password-reset.service.js';

describe('Arka plan hata kaydı kişisel veri içermez', () => {
  it('hata mesajı log\'a yazılmaz; yalnız tür ve kod', () => {
    const prismaLike = Object.assign(new Error('Invalid `prisma.user.findUnique()` where: { email: "ayse@sepotto.test" }'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2025',
    });
    expect(errorText(prismaLike)).toBe('PrismaClientKnownRequestError (P2025)');
    expect(errorText(new Error('ayse@sepotto.test'))).toBe('Error');
    expect(errorText('ayse@sepotto.test')).toBe('bilinmeyen hata');
  });
});

const mail = { to: 'ayse@sepotto.test', subject: 'Şifre yenileme bağlantınız', text: 'GIZLI-BAGLANTI' };

describe('ConsoleMailer · e-posta içeriği yalnız yerel geliştirmede yazdırılır', () => {
  const original = process.env.WEB_URL;
  afterEach(() => {
    process.env.WEB_URL = original;
    vi.restoreAllMocks();
  });

  /** Postacının log'a yazdığı her şey (log + uyarı) tek metin olarak. */
  async function logged(webUrl: string | undefined): Promise<string> {
    if (webUrl === undefined) delete process.env.WEB_URL;
    else process.env.WEB_URL = webUrl;
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await new ConsoleMailer().send(mail);
    return [...log.mock.calls, ...warn.mock.calls].flat().join(' ');
  }

  it('yerel adreste (localhost) e-posta terminale yazılır', async () => {
    expect(await logged('http://localhost:5173')).toContain('GIZLI-BAGLANTI');
  });

  it('sunucuda bağlantı log\'a YAZILMAZ, yalnız uyarı çıkar', async () => {
    for (const web of ['https://ilan.ornek.com.tr', 'http://10.0.0.5:8080', undefined, 'bozuk-adres']) {
      const out = await logged(web);
      expect(out).not.toContain('GIZLI-BAGLANTI');
      expect(out).toContain('E-posta gönderimi yapılandırılmadı');
    }
  });

  it('yerel adres tanıma', () => {
    expect(isLocalWebUrl('http://localhost:5173')).toBe(true);
    expect(isLocalWebUrl('http://127.0.0.1:5173')).toBe(true);
    expect(isLocalWebUrl('http://[::1]:5173')).toBe(true);
    // "localhost" ile başlayan ama başka bir alan adı olan adres yerel sayılmaz
    expect(isLocalWebUrl('https://localhost.saldirgan.com')).toBe(false);
    expect(isLocalWebUrl('https://ilan.ornek.com.tr')).toBe(false);
    expect(isLocalWebUrl(undefined)).toBe(false);
  });
});

describe('createMailer · test posta kutusu (OutboxMailer) yalnız yerelde seçilir (karar #54)', () => {
  let dir: string;
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'posta-'));
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it('ayar yoksa terminal postacısı', () => {
    expect(createMailer({ WEB_URL: 'http://localhost:5180' })).toBeInstanceOf(ConsoleMailer);
  });

  it('yerel adreste ve mutlak klasörde e-posta dosyaya yazılır', async () => {
    const mailer = createMailer({ WEB_URL: 'http://localhost:5180', MAIL_OUTBOX_DIR: dir });
    expect(mailer).toBeInstanceOf(OutboxMailer);
    await mailer.send(mail);
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/\.json$/); // geçici dosya kalmadı
    expect(JSON.parse(await readFile(path.join(dir, files[0]), 'utf8'))).toMatchObject(mail);
  });

  it('sunucuda veya göreli yolda ayar YOK SAYILIR: dosyaya hiçbir şey yazılmaz', async () => {
    for (const env of [
      { WEB_URL: 'https://ilan.ornek.com.tr', MAIL_OUTBOX_DIR: dir },
      { WEB_URL: undefined, MAIL_OUTBOX_DIR: dir },
      { WEB_URL: 'https://localhost.saldirgan.com', MAIL_OUTBOX_DIR: dir },
      { WEB_URL: 'http://localhost:5180', MAIL_OUTBOX_DIR: 'posta' },
    ]) {
      const mailer = createMailer(env);
      expect(mailer, JSON.stringify(env)).toBeInstanceOf(ConsoleMailer);
      vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      await mailer.send(mail);
    }
    expect(await readdir(dir)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('MAIL_OUTBOX_DIR'));
  });
});
