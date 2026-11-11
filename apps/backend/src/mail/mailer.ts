import { Injectable, Logger } from '@nestjs/common';

export interface Mail {
  to: string;
  subject: string;
  /** Düz metin gövde */
  text: string;
}

/**
 * E-posta gönderen servis. Uygulama yalnız bu sınıfı tanır; gerçek gönderim (SMTP) eklendiğinde
 * yalnız buradaki uygulama değişir, şifre sıfırlama kodu değişmez.
 * Testlerde yerine kurmaca posta kutusu konur (test/test-mailbox.ts).
 */
export abstract class Mailer {
  abstract send(mail: Mail): Promise<void>;
}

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
