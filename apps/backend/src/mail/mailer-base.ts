export interface Mail {
  to: string;
  subject: string;
  /** Düz metin gövde */
  text: string;
}

/**
 * E-posta gönderen servis. Uygulama yalnız bu sınıfı tanır; hangisinin kullanılacağını `createMailer` seçer.
 * Testlerde yerine kurmaca posta kutusu konur (test/test-mailbox.ts).
 */
export abstract class Mailer {
  abstract send(mail: Mail): Promise<void>;
}
