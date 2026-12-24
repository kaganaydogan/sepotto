import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { workSettled } from '../common/background-jobs.js';
import { PrismaClient } from '../generated/prisma/client.js';

/** Kapanırken süren e-posta ve taramalar en çok bu kadar beklenir */
const SETTLE_LIMIT_MS = 10_000;

@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor() {
    super({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  }

  /**
   * Veritabanı EN SON kapanır (karar #106). Nest'in sırası: `onModuleDestroy` (zamanlayıcılar durur) → sunucu yeni istek almaz, süren
   * istekler biter → `onApplicationShutdown`. Bağlantı ilk adımda kapansaydı süren istekler ve onların başlattığı e-postalar
   * yarıda kalırdı.
   */
  async onApplicationShutdown() {
    if (!(await workSettled(SETTLE_LIMIT_MS))) new Logger('Kapanış').warn('Süren işler zamanında bitmedi; beklenmeden kapatılıyor.');
    await this.$disconnect();
  }
}
