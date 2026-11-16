import { Global, Module } from '@nestjs/common';
import { createMailer, Mailer } from './mailer.js';

/**
 * E-posta gönderimi. Global: bildirimler gibi sonraki modüller de doğrudan kullanır.
 * Postacı `createMailer` ile seçilir: varsayılan ConsoleMailer, arayüz testlerinde OutboxMailer (karar #54).
 */
@Global()
@Module({
  providers: [{ provide: Mailer, useFactory: () => createMailer() }],
  exports: [Mailer],
})
export class MailModule {}
