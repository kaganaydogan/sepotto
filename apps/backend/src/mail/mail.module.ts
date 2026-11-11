import { Global, Module } from '@nestjs/common';
import { ConsoleMailer, Mailer } from './mailer.js';

/** E-posta gönderimi. Global: bildirimler gibi sonraki modüller de doğrudan kullanır. */
@Global()
@Module({
  providers: [{ provide: Mailer, useClass: ConsoleMailer }],
  exports: [Mailer],
})
export class MailModule {}
