import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Mailer, type Mail } from './mailer-base.js';
import { SmtpMailer, readSmtpConfig, smtpSend } from './smtp-mailer.js';

export { Mailer, type Mail };

/**
 * Site yerel bilgisayarda mı çalışıyor? (.env → WEB_URL: localhost / 127.0.0.1 / [::1])
 * WEB_URL tanımlı değilse veya başka bir adresse "hayır": güvenli taraf varsayılır.
 */
export function isLocalWebUrl(webUrl = process.env.WEB_URL): boolean {
  if (!webUrl) return false;
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(webUrl).hostname);
  } catch {
    return false;
  }
}

/**
 * Geliştirme postacısı: e-postayı göndermez, terminale yazdırır.
 *
 * E-posta içeriği — ve içindeki tek kullanımlık şifre yenileme bağlantısı — YALNIZ site yerel adreste
 * çalışırken yazdırılır. Sunucuda (WEB_URL gerçek bir adres veya hiç tanımlı değil) içerik log'a
 * KESİNLİKLE yazılmaz; yalnız gönderimin yapılandırılmadığı uyarısı çıkar. Koruma bir ayarın
 * hatırlanmasına bağlı değildir: hiçbir şey ayarlanmasa da varsayılan güvenlidir.
 */
@Injectable()
export class ConsoleMailer extends Mailer {
  private readonly logger = new Logger('Mail');

  send(mail: Mail): Promise<void> {
    if (!isLocalWebUrl()) {
      this.logger.warn(`E-posta gönderimi yapılandırılmadı; "${mail.subject}" e-postası gönderilemedi.`);
      return Promise.resolve();
    }
    const line = '─'.repeat(60);
    this.logger.log(`\n${line}\nKime : ${mail.to}\nKonu : ${mail.subject}\n\n${mail.text}\n${line}`);
    return Promise.resolve();
  }
}

/**
 * Arayüz testlerinin posta kutusu (karar #54): e-postayı göndermez, klasöre JSON dosyası olarak yazar
 * (`{ to, subject, text, sentAt }`). Playwright testi şifre yenileme bağlantısını buradan okur: kullanıcı
 * e-postasını açıp bağlantıya tıklamış gibi. Backend e2e testlerindeki `TestMailbox`'ın gerçek sunucudaki karşılığı.
 *
 * Yalnız `createMailer` seçer: `MAIL_OUTBOX_DIR` verilmiş VE site yerel adreste çalışıyorsa. Dosyaya yazılan
 * içerik, ConsoleMailer'ın yerelde terminale yazdığından fazlası değildir.
 */
export class OutboxMailer extends Mailer {
  constructor(private readonly dir: string) {
    super();
  }

  async send(mail: Mail): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${Date.now()}-${randomUUID()}.json`);
    const body = JSON.stringify({ ...mail, sentAt: new Date().toISOString() });
    // Önce geçici adla yazılıp sonra yeniden adlandırılır: okuyan taraf yarım yazılmış dosya görmez
    await writeFile(`${file}.tmp`, body, { mode: 0o600 });
    await rename(`${file}.tmp`, file);
  }
}

/**
 * Uygulamanın postacısını seçer: test posta kutusu → SMTP (`SMTP_HOST` verilmişse, karar #65) → ConsoleMailer. `MAIL_OUTBOX_DIR` (mutlak klasör yolu) yalnız yerel
 * adreste geçerlidir; sunucuda (WEB_URL yerel değil) verilmişse YOK SAYILIR ve uyarı yazılır: yanlışlıkla
 * bırakılan bir ayar, gerçek kullanıcıların şifre yenileme bağlantılarını diske yazamaz.
 */
export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const dir = env.MAIL_OUTBOX_DIR;
  if (dir) {
    if (isLocalWebUrl(env.WEB_URL) && path.isAbsolute(dir)) return new OutboxMailer(dir);
    new Logger('Mail').warn('MAIL_OUTBOX_DIR yalnız yerel adreste ve mutlak klasör yoluyla kullanılır; yok sayıldı.');
  }
  const smtp = readSmtpConfig(env);
  if (smtp && 'missing' in smtp) {
    new Logger('Mail').warn(`SMTP ayarı eksik veya hatalı (${smtp.missing.join(', ')}); e-posta gönderilmeyecek.`);
  } else if (smtp) {
    return new SmtpMailer(smtp.from, smtpSend(smtp), new ConsoleMailer());
  }
  return new ConsoleMailer();
}
