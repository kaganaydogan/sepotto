import { createTransport } from 'nodemailer';
import { Mailer, type Mail } from './mailer-base.js';

/** `.env`'den okunan gönderim ayarları (karar #65). Şifre yalnız `.env`'de durur; log'a ve hata metnine yazılmaz. */
export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

/**
 * SMTP ayarları tam mı? Hiçbiri yoksa `null` (geliştirmede terminale yazılır). Bir kısmı eksik ya da hatalıysa hangi
 * ayarların eksik olduğu döner (değerleri değil); yarım ayarla gönderim denenmez.
 */
export function readSmtpConfig(env: NodeJS.ProcessEnv): SmtpConfig | { missing: string[] } | null {
  const value = (key: string) => env[key]?.trim() ?? '';
  const keys = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'];
  // SMTP_HOST boşsa gönderim bilerek kapalıdır (testler de böyle kapatır)
  if (!value('SMTP_HOST')) return null;
  const missing = keys.filter((k) => !value(k));
  const port = Number(value('SMTP_PORT') || '465');
  if (!Number.isInteger(port) || port < 1 || port > 65_535) missing.push('SMTP_PORT');
  if (missing.length > 0) return { missing };
  return {
    host: value('SMTP_HOST'),
    port,
    user: value('SMTP_USER'),
    // Google uygulama şifresini boşluklu gösterir ("abcd efgh …"); boşluklar şifreye dahil değildir
    pass: value('SMTP_PASS').replace(/\s+/g, ''),
    from: value('MAIL_FROM'),
  };
}

/** Gerçek dünyada e-posta alamayan adresler (RFC 2606/6762): deneme hesapları (`@sepotto.test`) buradadır. */
const RESERVED = /\.(local|test|example|invalid|localhost)$|@(example\.(com|net|org)|localhost)$/i;
export const isReservedAddress = (email: string) => RESERVED.test(email);

/** Bağlantı kurulamazsa arka plan işi sonsuza kadar asılı kalmasın */
const TIMEOUT_MS = 15_000;

type Send = (message: { from: string; to: { name: string; address: string }; subject: string; text: string }) => Promise<unknown>;

/** nodemailer bağlantısı: şifreleme zorunlu, sertifika denetimi açık. */
export function smtpSend(c: SmtpConfig): Send {
  const transport = createTransport({
    host: c.host,
    port: c.port,
    secure: c.port === 465, // baştan şifreli
    requireTLS: true, // öteki portlarda STARTTLS olmadan asla gönderme
    tls: { minVersion: 'TLSv1.2' },
    auth: { user: c.user, pass: c.pass },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    // İçerik yalnız düz metindir: dosya ya da adresten içerik çekilmesine izin yok
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return (message) => transport.sendMail(message);
}

/**
 * Gerçek gönderim (karar #65). Deneme adreslerine gönderilmez (`fallback`: yerelde terminale yazan ConsoleMailer).
 * Alıcı tek adres olarak verilir: virgüllü bir metinden ikinci alıcı üretilemez.
 */
export class SmtpMailer extends Mailer {
  constructor(
    private readonly from: string,
    private readonly transmit: Send,
    private readonly fallback: Mailer,
  ) {
    super();
  }

  async send(mail: Mail): Promise<void> {
    if (isReservedAddress(mail.to)) return this.fallback.send(mail);
    await this.transmit({ from: this.from, to: { name: '', address: mail.to }, subject: mail.subject, text: mail.text });
  }
}
