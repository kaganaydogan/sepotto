import { Global, Module } from '@nestjs/common';
import { createMailer, Mailer } from './mailer.js';

/**
 * E-posta gönderimi. Global: bildirimler gibi sonraki modüller de doğrudan kullanır.
 * Postacı `createMailer` ile seçilir: arayüz testinde OutboxMailer (#54), SMTP ayarı varsa SmtpMailer (#65), yoksa
 * ConsoleMailer.
 */
@Global()
@Module({
  providers: [{ provide: Mailer, useFactory: () => createMailer() }],
  exports: [Mailer],
})
export class MailModule {}
