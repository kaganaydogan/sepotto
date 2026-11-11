import { Mailer, type Mail } from '../src/mail/mailer.js';

/**
 * Kurmaca posta kutusu ("testte kurmaca posta kutusu"): e-postalar gönderilmez, burada birikir.
 * Testte `overrideProvider(Mailer).useValue(mailbox)` ile gerçek postacının yerine konur.
 */
export class TestMailbox extends Mailer {
  readonly sent: Mail[] = [];

  send(mail: Mail): Promise<void> {
    this.sent.push(mail);
    return Promise.resolve();
  }

  /** Bu adrese gelen e-postalar (eskiden yeniye). */
  inbox(to: string): Mail[] {
    return this.sent.filter((m) => m.to === to);
  }

  /** Bu adrese gelen en son şifre yenileme bağlantısının token'ı ("şifreniz değişti" bildirimleri atlanır). */
  lastResetToken(to: string): string {
    const tokens = this.inbox(to)
      .map((m) => m.text.match(/\/yeni-sifre#([A-Za-z0-9_-]+)/)?.[1])
      .filter((t): t is string => Boolean(t));
    const token = tokens.at(-1);
    if (!token) throw new Error(`${to} adresine şifre yenileme bağlantısı gelmedi`);
    return token;
  }
}
